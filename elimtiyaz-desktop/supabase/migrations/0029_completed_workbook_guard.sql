-- T-661. Preserve 0015 writer ordering, trigger coverage and existing function grants.
create or replace function public.check_workbook_writer() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  school uuid;
  lease public.workbook_admission%rowtype;
  token text := nullif(current_setting('request.headers',true),'')::jsonb->>'x-workbook-attempt';
begin
  if tg_op='UPDATE' and old.tenant_id is distinct from new.tenant_id then
    raise insufficient_privilege;
  end if;
  school := case when tg_op='DELETE' then old.tenant_id else new.tenant_id end;
  -- The same lock orders concurrent edits and admission even on a school's first write.
  insert into public.workbook_admission(tenant_id) values(school) on conflict do nothing;
  select * into strict lease from public.workbook_admission where tenant_id=school for share;
  if lease.expires_at > clock_timestamp() then
    if token is distinct from lease.attempt::text or auth.uid() is distinct from lease.actor then
      raise exception 'Import en cours. Réessayez après sa fin.' using errcode='55P03';
    end if;
    -- complete_workbook holds the admission row FOR UPDATE until commit.
    -- A delayed request must not reopen a completed checkpoint before release.
    if exists (select from public.workbook_progress
               where tenant_id=school and attempt=lease.attempt and completed_at is not null) then
      raise exception 'Import déjà terminé. Vérifiez les données.' using errcode='55000';
    end if;
  elsif token is not null then
    raise exception 'Autorisation expirée. Vérifiez les données avant de reprendre.' using errcode='55000';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;

create or replace function public.track_workbook(p_attempt uuid, p_digest text, p_generation uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare school uuid := public.current_tenant_id();
begin
  perform 1 from public.workbook_admission where tenant_id=school and actor=auth.uid()
    and attempt=p_attempt and expires_at>clock_timestamp() for update;
  if not found then return false; end if;
  -- Each attempt can start only once. A retry needs a new reservation.
  if exists (select from public.workbook_progress where tenant_id=school and attempt=p_attempt)
    then return false; end if;
  if (select generation from public.workbook_progress where tenant_id=school and digest=p_digest)
      is distinct from p_generation then return false; end if;
  insert into public.workbook_progress(tenant_id,digest,attempt) values(school,p_digest,p_attempt)
  on conflict (tenant_id,digest) do update set attempt=p_attempt, generation=gen_random_uuid(),
    started_at=clock_timestamp(), completed_at=null, writes='{}';
  return true;
end $$;
