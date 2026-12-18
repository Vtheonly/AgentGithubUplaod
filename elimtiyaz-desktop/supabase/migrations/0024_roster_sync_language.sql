-- T-663. The 0001 cold/delta projection predates the 0016 language field.
-- Preserve the existing cursor and column order, appending only language.
-- A TABLE result change requires recreating the function. No CASCADE.
drop function public.pull_parents_for_sync(uuid,timestamptz,uuid,integer);
create or replace function public.pull_parents_for_sync(p_tenant_id uuid, p_since timestamp with time zone DEFAULT NULL::timestamp with time zone, p_after_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 500)
 RETURNS TABLE(id uuid, tenant_id uuid, parent_code text, first_name text, last_name text, display_name text, primary_phone text, secondary_phone text, email text, occupation text, address text, relationship text, is_active boolean, transport_destination text, city_tier text, created_at timestamp with time zone, updated_at timestamp with time zone, preferred_language text)
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO ''
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    p.id, p.tenant_id, p.parent_code, p.first_name, p.last_name, p.display_name,
    p.primary_phone, p.secondary_phone, p.email, p.occupation, p.address,
    p.relationship, p.is_active,
    p.transport_destination, p.city_tier,
    p.created_at, p.updated_at, p.preferred_language
  FROM public.parents p
  WHERE p.tenant_id = p_tenant_id
    AND p.deleted_at IS NULL
    AND (
      p_since IS NULL
      OR p.updated_at > p_since
      OR (p_after_id IS NOT NULL AND p.updated_at = p_since AND p.id > p_after_id)
    )
  ORDER BY p.updated_at ASC, p.id ASC
  LIMIT p_limit;
END;
$function$
;

-- Desktop sync must see the same rows as the authenticated table reads.
-- A client-supplied tenant filter is not a substitute for row policies.
do $$
declare rpc text;
begin
  foreach rpc in array array['pull_parents_for_sync','pull_students_for_sync',
    'pull_payments_for_sync','pull_ledger_entries_for_sync','pull_installments_for_sync'] loop
    execute format('alter function public.%I(uuid,timestamptz,uuid,integer) security invoker', rpc);
    execute format('revoke execute on function public.%I(uuid,timestamptz,uuid,integer) from public, anon', rpc);
    execute format('grant execute on function public.%I(uuid,timestamptz,uuid,integer) to authenticated, service_role', rpc);
  end loop;
end $$;
