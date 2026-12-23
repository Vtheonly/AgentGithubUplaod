-- T-661. Fail explicitly instead of returning partial amounts or an empty list.
-- Reuse the protected checkpoint lookup. NULL is a read barrier only, with
-- no digest, generation or other checkpoint data exposed to ordinary users.
create or replace function public.workbook_checkpoint(p_digest text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare school uuid := public.current_tenant_id();
  headers jsonb;
begin
  if p_digest is null then
    if not exists (select from public.workbook_progress
                   where tenant_id=school and completed_at is null) then
      return 'true'::jsonb;
    end if;
    headers := nullif(current_setting('request.headers',true),'')::jsonb;
    if public.has_any_role(array['super_admin','financial_officer']) and (
      exists (select from public.workbook_admission a
              join public.workbook_progress p using (tenant_id,attempt)
              where a.tenant_id=school and a.actor=auth.uid()
                and a.expires_at>clock_timestamp() and p.completed_at is null
                and a.attempt::text=headers->>'x-workbook-attempt')
      or exists (select from public.workbook_progress
                 where tenant_id=school and completed_at is null
                   and generation::text=headers->>'x-workbook-review')
    ) then
      return 'true'::jsonb;
    end if;
    raise exception 'Import inachevé. Les montants sont indisponibles.' using errcode='55000';
  end if;
  if auth.uid() is null or school is null or
     public.has_any_role(array['super_admin','financial_officer']) is not true then
    raise insufficient_privilege;
  end if;
  return jsonb_build_object(
    'generation', (select generation from public.workbook_progress where tenant_id=school and digest=p_digest),
    'incomplete', exists(select from public.workbook_progress where tenant_id=school and digest=p_digest and completed_at is null),
    'other_pending', exists(select from public.workbook_progress where tenant_id=school and digest<>p_digest and completed_at is null));
end $$;

create policy workbook_finance_ready on public.payments
  as restrictive for select to authenticated
  using ((select public.workbook_checkpoint(null) = 'true'::jsonb));

create policy workbook_finance_ready on public.ledger_entries
  as restrictive for select to authenticated
  using ((select public.workbook_checkpoint(null) = 'true'::jsonb));

create policy workbook_finance_ready on public.installments
  as restrictive for select to authenticated
  using ((select public.workbook_checkpoint(null) = 'true'::jsonb));

-- Owner-executed readers bypass RLS. Insert one check after existing
-- role and tenant checks. Refuse unexpected definitions instead of replacing
-- deployed calculations or changing execution privileges.
do $migration$
declare
  reader regprocedure;
  definition text;
  anchor constant text := $anchor$raise exception 'forbidden: no tenant context';
    end if;$anchor$;
begin
  foreach reader in array array[
    'public.read_payments_collection()'::regprocedure,
    'public.read_ledger_entries_collection()'::regprocedure,
    'public.read_installments_collection()'::regprocedure,
    'public.read_debt_summary_collection()'::regprocedure,
    'public.compute_debt_aging_summary(timestamptz)'::regprocedure,
    'public.read_dashboard_kpis(text,date,date,date)'::regprocedure,
    'public.read_dashboard_revenue_by_month(date,date)'::regprocedure,
    'public.read_dashboard_debt_aging(text,date)'::regprocedure
  ] loop
    definition := pg_get_functiondef(reader);
    if cardinality(string_to_array(definition, anchor)) <> 2
       or position('workbook_checkpoint' in definition) > 0 then
      raise exception 'Unexpected finance reader definition for %', reader;
    end if;
    execute replace(definition, anchor, anchor || E'\n    perform public.workbook_checkpoint(null);');
  end loop;
end $migration$;
