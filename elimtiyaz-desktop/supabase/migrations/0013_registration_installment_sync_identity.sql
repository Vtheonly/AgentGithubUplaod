-- 0013_registration_installment_sync_identity.sql — T-642 / SYNC-306
-- Replayed FI snapshots must match the existing registration obligation.
-- Extend the EXISTING import upsert only: identical signature, privileges,
-- security attributes, provenance priority, year matching and write fields.
-- No grants, RLS changes, financial repairs or client replay enablement.
-- Apply with the deferred migration window before lifting the client's FI
-- refreshed-snapshot exclusion; old servers must remain protected.

create or replace function public.upsert_installment_from_import(p_tenant_id uuid, p_parent_id text, p_installment_ref text DEFAULT NULL::text, p_student_id text DEFAULT NULL::text, p_category text DEFAULT 'tuition'::text, p_label text DEFAULT NULL::text, p_amount_due numeric DEFAULT NULL::numeric, p_amount_paid numeric DEFAULT NULL::numeric, p_amount_pending numeric DEFAULT NULL::numeric, p_due_date date DEFAULT NULL::date, p_paid_date date DEFAULT NULL::date, p_status text DEFAULT 'unpaid'::text, p_academic_cycle text DEFAULT NULL::text, p_academic_year text DEFAULT NULL::text)
 RETURNS TABLE(installment_id uuid, was_inserted boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_id uuid;
    v_inserted boolean := false;
    v_existing uuid;
    v_parent uuid := public.resolve_parent_ref(p_tenant_id, p_parent_id);
    v_student uuid := public.resolve_student_ref(p_tenant_id, p_student_id);
    v_tranche int;
    v_label text := NULLIF(TRIM(COALESCE(p_label, '')), '');
    -- T-436 (DATA-052): the year id the parameter resolves to — an explicit
    -- code/label match against the tenant's academic_years first, then the
    -- INV-14 window on due_date; NULL when unresolvable (the read-side
    -- precedence fallback applies).
    v_year_id uuid := NULL;
BEGIN
    IF v_parent IS NULL THEN
        RAISE EXCEPTION 'upsert_installment_from_import: unresolvable parent ref %', p_parent_id;
    END IF;

    -- T-436: resolve p_academic_year (code or label match, tenant-scoped).
    IF p_academic_year IS NOT NULL AND NULLIF(TRIM(p_academic_year), '') IS NOT NULL THEN
        SELECT ay.id INTO v_year_id
          FROM public.academic_years ay
         WHERE ay.tenant_id = p_tenant_id
           AND (ay.code = p_academic_year OR ay.label = p_academic_year)
         ORDER BY ay.start_date DESC
         LIMIT 1;
    END IF;
    -- INV-14 window fallback on the due date when no explicit match.
    IF v_year_id IS NULL AND p_due_date IS NOT NULL THEN
        v_year_id := public.resolve_academic_year_id_for_date(p_due_date, p_tenant_id);
    END IF;

    -- T-642 / SYNC-306: the canonical importer emits this exact FI label
    -- for tranche 0. A free-text mention of FI is not identity evidence.
    -- Preserve the established Tranche N parser and all other labels.
    v_tranche := COALESCE(
        (SELECT NULLIF(regexp_replace(v_label, '\D', '', 'g'), '')::int WHERE v_label ~ 'Tranche\s*\d+'),
        CASE WHEN v_label = 'Frais d''inscription (FI)' THEN 0 END
    );

    -- Identity 1: mobile source provenance (source_type='android_sync', source_id=local ref)
    IF p_installment_ref IS NOT NULL AND TRIM(p_installment_ref) <> '' THEN
        SELECT id INTO v_existing
          FROM public.installments
         WHERE tenant_id = p_tenant_id
           AND source_type = 'android_sync'
           AND source_id = p_installment_ref
         LIMIT 1;
    END IF;

    -- Identity 2: canonical tranche identity (0032 bulk-import index columns)
    -- — T-437 (DATA-054): YEAR-AWARE. When the call resolves a year, the
    -- lookup prefers the EXACT-year row, then a NULL-year (claimable legacy)
    -- row; a DIFFERENT-year row is a different obligation — never matched
    -- (previously the year-blind match would UPDATE the previous year's
    -- tranche instead of inserting the new year's).
    IF v_existing IS NULL AND v_student IS NOT NULL AND v_tranche IS NOT NULL THEN
        SELECT id INTO v_existing
          FROM public.installments
         WHERE tenant_id = p_tenant_id
           AND parent_id = v_parent
           AND student_id = v_student
           AND category = COALESCE(NULLIF(p_category, ''), 'tuition')
           AND tranche_number = v_tranche
           AND (v_year_id IS NULL OR academic_year_id IS NULL OR academic_year_id = v_year_id)
         ORDER BY (academic_year_id = v_year_id) DESC NULLS LAST
         LIMIT 1;
    END IF;

    IF v_existing IS NOT NULL THEN
        UPDATE public.installments
           SET parent_id       = COALESCE(v_parent, parent_id),
               student_id      = COALESCE(v_student, student_id),
               category        = COALESCE(NULLIF(p_category, ''), category),
               label           = COALESCE(v_label, label),
               amount_due      = COALESCE(p_amount_due, amount_due),
               amount_paid     = COALESCE(p_amount_paid, amount_paid),
               amount_pending  = COALESCE(p_amount_pending, amount_pending),
               due_date        = COALESCE(p_due_date, due_date),
               paid_date       = COALESCE(p_paid_date, paid_date),
               status          = COALESCE(NULLIF(p_status, ''), status),
               academic_cycle  = COALESCE(p_academic_cycle, academic_cycle),
               academic_year_id = COALESCE(v_year_id, academic_year_id),
               source_type     = COALESCE(source_type, 'android_sync'),
               source_id       = COALESCE(source_id, p_installment_ref),
               updated_at      = now()
         WHERE id = v_existing;
        v_id := v_existing;
    ELSE
        v_id := public.gen_uuid();
        v_inserted := true;
        INSERT INTO public.installments (
            id, tenant_id, parent_id, student_id, category, label,
            tranche_number, amount_due, amount_paid, amount_pending,
            due_date, paid_date, status, academic_cycle,
            academic_year_id,
            source_type, source_id,
            created_at, updated_at
        ) VALUES (
            v_id, p_tenant_id, v_parent, v_student,
            COALESCE(NULLIF(p_category, ''), 'tuition'), v_label,
            v_tranche, p_amount_due,
            COALESCE(p_amount_paid, 0), COALESCE(p_amount_pending, 0),
            p_due_date, p_paid_date,
            COALESCE(NULLIF(p_status, ''), 'unpaid'),
            p_academic_cycle,
            v_year_id,
            CASE WHEN p_installment_ref IS NOT NULL THEN 'android_sync' END,
            p_installment_ref,
            now(), now()
        );
    END IF;

    RETURN QUERY SELECT v_id, v_inserted;
END;
$function$
;
comment on function upsert_installment_from_import(uuid,text,text,text,text,text,numeric,numeric,numeric,date,date,text,text,text) is 'Idempotent upsert for installments. Identity: (1) android_sync source provenance, (2) the canonical tranche identity (tenant, parent, student, category, tranche_number) — YEAR-AWARE since 0129 (T-437/DATA-054): with a resolved year, an exact-year row is preferred, then a NULL-year claimable row; a different-year row is a different obligation. p_academic_year wired since 0127 (DATA-052).';
