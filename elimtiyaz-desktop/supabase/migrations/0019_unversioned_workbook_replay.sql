-- T-661. Retain the 0017 dispatcher contract and reject unversioned offline overwrites.
create or replace function public.sync_apply_batch(p_mutations jsonb) returns jsonb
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
      -- Offline workbook batches originate in unconfigured mode. They have
      -- no server revision. Device time cannot prove freshness after admission.
      -- Already acknowledged, identical mutations returned above remain safe.
      if admitted is not null then
        raise exception 'Un import a déjà eu lieu. Ouvrez le classeur et vérifiez son aperçu avant de reprendre.' using errcode='55000';
      end if;
    end if;
    results := results || public.sync_apply_batch_v5_internal(jsonb_build_array(m));
  end loop;
  return results;
end $$;
revoke all on function public.sync_apply_batch(jsonb) from public, anon;
grant execute on function public.sync_apply_batch(jsonb) to authenticated;
