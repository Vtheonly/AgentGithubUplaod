-- T-661. Preserve the original transactional dispatcher and its RLS checks.
-- Never expose the internal implementation as an alternative client RPC.
alter function public.sync_apply_batch(jsonb) rename to sync_apply_batch_v5_internal;
revoke all on function public.sync_apply_batch_v5_internal(jsonb) from public, anon, authenticated, service_role;

alter table public.workbook_admission add column last_admitted_at timestamptz;
create function public.remember_workbook_admission() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.attempt is not null then
    new.last_admitted_at := clock_timestamp();
  end if;
  return new;
end $$;
create trigger remember_workbook_admission before insert or update of attempt
  on public.workbook_admission for each row execute function public.remember_workbook_admission();

create function public.sync_apply_batch(p_mutations jsonb) returns jsonb
language plpgsql security definer set search_path = '' set statement_timeout = '60s' as $$
declare
  school uuid := public.current_tenant_id();
  m jsonb;
  prior public.sync_queue%rowtype;
  admitted timestamptz;
  results jsonb := '[]';
begin
  if school is null then raise insufficient_privilege; end if;
  if not exists (select from jsonb_array_elements(p_mutations) item where item->>'import_run_id' is not null) then
    return public.sync_apply_batch_v5_internal(p_mutations);
  end if;
  -- Serialize with admission and concurrent drains, even on a tenant's first write.
  insert into public.workbook_admission(tenant_id) values(school) on conflict do nothing;
  select last_admitted_at into strict admitted from public.workbook_admission
    where tenant_id=school for update;
  for m in select * from jsonb_array_elements(p_mutations) loop
    if m->>'import_run_id' is not null then
      if m->>'tenant_id' is distinct from school::text then raise insufficient_privilege; end if;
      select * into prior from public.sync_queue where id=m->>'id' for update;
      if found then
        if prior.tenant_id is distinct from school
          or prior.entity is distinct from m->>'entity'
          or prior.operation is distinct from coalesce(m->>'operation','insert')
          or prior.import_run_id is distinct from m->>'import_run_id'
          or prior.payload is distinct from m->'payload' then
          raise exception 'Cette modification diffère de la version enregistrée. Vérifiez le classeur.' using errcode='55000';
        end if;
        if prior.status='synced' then
          results := results || jsonb_build_object('id',prior.id,'status','synced');
          continue;
        end if;
      end if;
      if admitted is not null and (m->>'queued_at' is null or (m->>'queued_at')::timestamptz <= admitted) then
        raise exception 'Un autre import a commencé depuis cette modification. Vérifiez le classeur avant de reprendre.' using errcode='55000';
      end if;
    end if;
    results := results || public.sync_apply_batch_v5_internal(jsonb_build_array(m));
  end loop;
  return results;
end $$;
revoke all on function public.sync_apply_batch(jsonb) from public, anon;
grant execute on function public.sync_apply_batch(jsonb) to authenticated;
