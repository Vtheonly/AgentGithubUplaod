-- T-663 (Session 108) / IMPORT-123. The repeat-import phone clobber.
--
-- buildEtatParentInput sends the DATA-006-class placeholder '(inconnu)'
-- ("no phone in the workbook") as p_primary_phone on EVERY ETAT import,
-- including repeats. 0016's UPDATE branch treats any non-empty
-- p_primary_phone as authoritative, so a re-import of a workbook whose NEM
-- column is empty for a family RESET a clerk's manually corrected phone to
-- '(inconnu)' — the same "repeat imports overwrite the clerk's manual
-- choice" hazard 0016 removed for preferred_language (its own header:
-- "preserve the clerk's choice on matches").
--
-- The fix is one clause in the UPDATE branch: the '(inconnu)' placeholder
-- marks missing data, never a value to write. A real workbook phone still
-- updates (the school's corrected-sheet flow), and new families still get
-- the placeholder on INSERT (unchanged). The function is recreated
-- verbatim from 0016 with only that CASE extended.

create or replace function public.upsert_parent_from_import(p_tenant_id uuid, p_parent_code text, p_first_name text, p_last_name text, p_display_name text DEFAULT NULL::text, p_primary_phone text DEFAULT NULL::text, p_secondary_phone text DEFAULT NULL::text, p_email text DEFAULT NULL::text, p_occupation text DEFAULT NULL::text, p_address text DEFAULT NULL::text, p_relationship text DEFAULT NULL::text, p_preferred_language text DEFAULT 'fr'::text, p_is_active boolean DEFAULT true, p_transport_destination text DEFAULT NULL::text, p_city_tier text DEFAULT NULL::text, p_activation_code text DEFAULT NULL::text)
 RETURNS TABLE(out_parent_id uuid, out_parent_code text, out_was_inserted boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_id             uuid;
  v_code           text := COALESCE(NULLIF(TRIM(p_parent_code), ''),
                                   'PAR-' || EXTRACT(YEAR FROM now())::int || '-' || UPPER(SUBSTRING(MD5(RANDOM()::text), 1, 6)));
  v_existing       uuid;
  v_inserted       boolean := false;
  v_first          text := COALESCE(NULLIF(TRIM(p_first_name), ''), '');
  v_last           text := COALESCE(NULLIF(TRIM(p_last_name), ''), '');
  v_disp           text := COALESCE(NULLIF(TRIM(p_display_name), ''), NULLIF(TRIM(v_first || ' ' || v_last), ''));
  v_phone          text := COALESCE(NULLIF(TRIM(p_primary_phone), ''), '(inconnu)');
  v_act_code       text := NULLIF(TRIM(COALESCE(p_activation_code, '')), '');
BEGIN
  SELECT p.id INTO v_existing
  FROM public.parents p
  WHERE p.tenant_id = p_tenant_id
    AND p.parent_code = v_code
    AND p.deleted_at IS NULL
  LIMIT 1;

  IF v_existing IS NULL AND v_phone <> '(inconnu)' THEN
    SELECT p.id INTO v_existing
    FROM public.parents p
    WHERE p.tenant_id = p_tenant_id
      AND p.primary_phone = v_phone
      AND p.deleted_at IS NULL
    LIMIT 1;
  END IF;

  IF v_existing IS NULL AND v_disp IS NOT NULL THEN
    SELECT p.id INTO v_existing
    FROM public.parents p
    WHERE p.tenant_id = p_tenant_id
      AND p.display_name = v_disp
      AND p.deleted_at IS NULL
    LIMIT 1;
  END IF;

  IF v_existing IS NULL AND p_email IS NOT NULL AND TRIM(p_email) <> '' THEN
    SELECT p.id INTO v_existing
    FROM public.parents p
    WHERE p.tenant_id = p_tenant_id
      AND p.email = TRIM(p_email)
      AND p.deleted_at IS NULL
    LIMIT 1;
  END IF;

  IF v_existing IS NOT NULL THEN
    UPDATE public.parents p SET
      first_name            = COALESCE(NULLIF(TRIM(p_first_name), ''), p.first_name),
      last_name             = COALESCE(NULLIF(TRIM(p_last_name), ''), p.last_name),
      display_name          = COALESCE(v_disp, p.display_name),
      -- IMPORT-123: '(inconnu)' is the no-data placeholder, never a value
      -- to write back. A re-import without a workbook phone preserves the
      -- clerk's manual phone exactly as 0016 preserves their language.
      primary_phone         = CASE WHEN p_primary_phone IS NOT NULL AND TRIM(p_primary_phone) <> ''
                                    AND TRIM(p_primary_phone) <> '(inconnu)'
                                  THEN p_primary_phone ELSE p.primary_phone END,
      secondary_phone       = COALESCE(p_secondary_phone, p.secondary_phone),
      email                 = COALESCE(NULLIF(TRIM(p_email), ''), p.email),
      occupation            = COALESCE(NULLIF(TRIM(p_occupation), ''), p.occupation),
      address               = COALESCE(NULLIF(TRIM(p_address), ''), p.address),
      relationship          = COALESCE(p_relationship, p.relationship),
      is_active             = p_is_active,
      transport_destination = COALESCE(NULLIF(TRIM(p_transport_destination), ''), p.transport_destination),
      city_tier             = COALESCE(NULLIF(TRIM(p_city_tier), ''), p.city_tier),
      updated_at            = now()
    WHERE p.id = v_existing;
    v_id := v_existing;
  ELSE
    INSERT INTO public.parents (
      tenant_id, parent_code, first_name, last_name, display_name,
      primary_phone, secondary_phone, email, occupation, address,
      relationship, is_active, transport_destination, city_tier, preferred_language
    ) VALUES (
      p_tenant_id, v_code, v_first, v_last, v_disp,
      v_phone, p_secondary_phone, p_email, p_occupation, p_address,
      p_relationship, p_is_active,
      NULLIF(TRIM(COALESCE(p_transport_destination, '')), ''),
      NULLIF(TRIM(COALESCE(p_city_tier, '')), ''),
      COALESCE(NULLIF(lower(trim(p_preferred_language)), ''), 'fr')
    )
    RETURNING id INTO v_id;
    v_inserted := true;
  END IF;

  -- 0037: populate activation_codes so the parent can bind their web account.
  -- Idempotent on (tenant_id, code). Skips when the code is already bound to
  -- another parent (never hijack an existing binding).
  IF v_act_code IS NOT NULL THEN
    INSERT INTO public.activation_codes (tenant_id, code, parent_id, issued_at, expires_at)
    VALUES (p_tenant_id, v_act_code, v_id, now(), now() + interval '365 days')
    ON CONFLICT (tenant_id, code) DO UPDATE
      SET parent_id = EXCLUDED.parent_id
    WHERE public.activation_codes.bound_to_auth_user_id IS NULL;
  END IF;

  RETURN QUERY SELECT v_id, v_code, v_inserted;
END;
$function$
;
