-- Session 109. Run once as the project database owner on an isolated
-- candidate after 0035. No business rows, identifiers or secrets in output.
begin transaction isolation level repeatable read read only;
set local statement_timeout = '5s';
set local lock_timeout = '1s';
set local search_path = pg_catalog;
with expected as (
  select lpad(n::text,4,'0') version from generate_series(1,35) n
), history as (
  select version from supabase_migrations.schema_migrations
), guarded as (
  select unnest(array[
    'public.read_payments_collection()','public.read_ledger_entries_collection()',
    'public.read_installments_collection()','public.read_debt_summary_collection()',
    'public.compute_debt_aging_summary(timestamptz)','public.read_dashboard_kpis(text,date,date,date)',
    'public.read_dashboard_revenue_by_month(date,date)','public.read_dashboard_debt_aging(text,date)'
  ])::regprocedure as fn
), checks as (
  select 'migration_versions_0001_to_0035' as check_name, not exists (
    select from expected e full join history h using(version)
    where e.version is null or h.version is null) as ok
  union all
  select 'finance_read_policies', count(*) = 3
  from pg_policy p join pg_class c on c.oid=p.polrelid
  where c.oid in ('public.payments'::regclass,'public.installments'::regclass,'public.ledger_entries'::regclass)
    and not has_any_column_privilege('anon',c.oid,'select')
    and has_table_privilege('authenticated',c.oid,'select')
    and c.relrowsecurity and p.polname='workbook_finance_ready'
    and not p.polpermissive and p.polcmd='r' and 'authenticated'::regrole=any(p.polroles)
    and pg_get_expr(p.polqual,p.polrelid) like '%workbook_checkpoint%'
  union all
  select 'eight_guarded_rpcs', bool_and(
    position('perform public.workbook_checkpoint(null)' in pg_get_functiondef(fn)) > 0
    and not has_function_privilege('anon',fn,'execute')
    and has_function_privilege('authenticated',fn,'execute')) from guarded
  union all
  select 'checkpoint_private', not has_function_privilege('anon','public.workbook_checkpoint(text)','execute')
    and not exists (
      select from (values ('anon'::name), ('authenticated'::name)) roles(r)
      cross join (values ('public.workbook_progress'::regclass), ('public.workbook_admission'::regclass)) private_tables(t)
      where has_any_column_privilege(r,t,'select,insert,update,references')
         or has_table_privilege(r,t,'delete,truncate,trigger'))
    and has_function_privilege('authenticated','public.workbook_checkpoint(text)','execute')
  union all
  select 'sync_uses_rls', count(*)=3 and bool_and(not p.prosecdef
    and not has_function_privilege('anon',p.oid,'execute')
    and has_function_privilege('authenticated',p.oid,'execute'))
  from pg_proc p where p.oid in (
    'public.pull_payments_for_sync(uuid,timestamptz,uuid,integer)'::regprocedure,
    'public.pull_installments_for_sync(uuid,timestamptz,uuid,integer)'::regprocedure,
    'public.pull_ledger_entries_for_sync(uuid,timestamptz,uuid,integer)'::regprocedure)
  union all
  select 'no_pending_import', not exists (select from public.workbook_progress where completed_at is null)
  union all
  select 'no_active_lease', not exists (select from public.workbook_admission where expires_at > now())
)
select check_name, ok is true as passed from checks order by check_name;
rollback;
