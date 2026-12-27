-- T-436 / DATA-056 M4. Keep installed grants, RLS context and result
-- columns. Check the exact function bodies before changing either reader.
-- The old entry_date DEFAULT now() existed before the BEFORE INSERT
-- trigger ran. It silently overwrote at on writes supplying only at.
-- Default inside the trigger so either explicit column survives. Preserve
-- entry_date precedence on conflicting explicit inputs and update semantics.
alter table public.ledger_entries alter column entry_date drop default;
create or replace function public.sync_ledger_at() returns trigger
language plpgsql set search_path = pg_catalog as $sync$
begin
  if tg_op = 'INSERT' then
    new.entry_date := coalesce(new.entry_date, new.at, now());
    new.at := new.entry_date;
  elsif new.entry_date is not null and new.at is distinct from new.entry_date then
    new.at := new.entry_date;
  elsif new.entry_date is null and new.at is not null then
    new.entry_date := new.at;
  end if;
  return new;
end
$sync$;

do $migration$
declare
  aging text := pg_get_functiondef('public.compute_debt_aging_rows(uuid,timestamptz)'::regprocedure);
  snapshot text := pg_get_functiondef('public.workstation_snapshot()'::regprocedure);
  year_columns constant text := 'ayw.id as ay_id, ayw.label, ayw.start_date';
  payment_columns constant text := 'select e.parent_id, e.entry_date, e.amount, e.source_id';
  old_filter constant text := 'where r.reverses_entry_id = e.id';
  old_snapshot constant text := 'receipt_number,payment_status,reverses_id,at,source_type,source_id from public.ledger_entries where tenant_id=school order by id';
begin
  if array_length(string_to_array(aging, year_columns),1) <> 2
     or array_length(string_to_array(aging, payment_columns),1) <> 2
     or array_length(string_to_array(aging, old_filter),1) <> 2
     or array_length(string_to_array(snapshot, old_snapshot),1) <> 2 then
    raise exception 'Unexpected aging or workstation projection';
  end if;
  -- Academic-year labels can be descriptive. Use the same code as Desktop.
  aging := replace(aging, year_columns,
    $years$ayw.id as ay_id, coalesce(nullif(btrim(ayw.code),''),ayw.label) as label, ayw.start_date$years$);
  -- A later import must not become a later payment. The canonical
  -- ledger mapper prefers the effective timestamp to the insert date.
  aging := replace(aging, payment_columns,
    'select e.parent_id, coalesce(e.at, e.entry_date) as entry_date, e.amount, e.source_id');
  execute replace(aging, old_filter, $filter$where r.tenant_id = e.tenant_id
                  and r.parent_id = e.parent_id
                  and (r.reverses_id in (e.id::text, e.entry_number)
                       or (r.reverses_id is null and r.reverses_entry_id = e.id))$filter$);
  -- EI2 stores the ledger UUID. Resolve the bounce writer's entry number
  -- inside this same snapshot, without adding fields to the file format.
  execute replace(snapshot, old_snapshot, $projection$receipt_number,payment_status,
      case when le.reverses_id is null then le.reverses_entry_id::text
           else coalesce((select original.id::text from public.ledger_entries original
             where original.tenant_id=le.tenant_id and original.parent_id=le.parent_id
               and original.entry_number=le.reverses_id), le.reverses_id) end as reverses_id,
      coalesce(le.at,le.entry_date) as at,source_type,source_id
      from public.ledger_entries le where tenant_id=school order by id$projection$);
end $migration$;
