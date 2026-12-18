-- T-661. Keep a checkpoint independent of 0015 lease release and expiry.
-- Only a fresh, matching preview may replace the previous generation.
create table public.workbook_progress (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  attempt uuid not null unique,
  generation uuid not null default gen_random_uuid(),
  started_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz,
  writes jsonb not null default '{}',
  primary key (tenant_id,digest)
);
alter table public.workbook_progress enable row level security;
revoke all on public.workbook_progress from public, anon, authenticated;

create function public.workbook_checkpoint(p_digest text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare school uuid := public.current_tenant_id();
begin
  if auth.uid() is null or school is null or
     public.has_any_role(array['super_admin','financial_officer']) is not true then
    raise insufficient_privilege;
  end if;
  return jsonb_build_object(
    'generation', (select generation from public.workbook_progress where tenant_id=school and digest=p_digest),
    'incomplete', exists(select from public.workbook_progress where tenant_id=school and digest=p_digest and completed_at is null),
    'other_pending', exists(select from public.workbook_progress where tenant_id=school and digest<>p_digest and completed_at is null));
end $$;

create function public.track_workbook(p_attempt uuid, p_digest text, p_generation uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare school uuid := public.current_tenant_id();
begin
  perform 1 from public.workbook_admission where tenant_id=school and actor=auth.uid()
    and attempt=p_attempt and expires_at>clock_timestamp() for update;
  if not found then return false; end if;
  if (select generation from public.workbook_progress where tenant_id=school and digest=p_digest)
      is distinct from p_generation then return false; end if;
  insert into public.workbook_progress(tenant_id,digest,attempt) values(school,p_digest,p_attempt)
  on conflict (tenant_id,digest) do update set attempt=p_attempt, generation=gen_random_uuid(),
    started_at=clock_timestamp(), completed_at=null, writes='{}';
  return true;
end $$;

-- The counter and the business row commit or roll back together. No family
-- data is copied. Untagged edits and older clients never clear a checkpoint.
create function public.count_workbook_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare token text := nullif(current_setting('request.headers',true),'')::jsonb->>'x-workbook-attempt';
begin
  if token is not null then
    update public.workbook_progress
      set writes=jsonb_set(writes,array[tg_table_name::text],to_jsonb(coalesce((writes->>tg_table_name)::bigint,0)+1)),
          completed_at=null
      where tenant_id=new.tenant_id and attempt=token::uuid;
  end if;
  return null;
end $$;
do $$
declare relation text;
begin
  foreach relation in array array['parents','students','ledger_entries','payments','installments'] loop
    execute format('create trigger workbook_progress_write after insert or update on public.%I for each row execute function public.count_workbook_write()',relation);
  end loop;
end $$;

create function public.complete_workbook(p_attempt uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare school uuid := public.current_tenant_id();
begin
  perform 1 from public.workbook_admission where tenant_id=school and actor=auth.uid()
    and attempt=p_attempt and expires_at>clock_timestamp() for update;
  if not found then return false; end if;
  update public.workbook_progress set completed_at=clock_timestamp(), generation=gen_random_uuid()
    where tenant_id=school and attempt=p_attempt and completed_at is null;
  return found;
end $$;
revoke all on function public.count_workbook_write() from public, anon, authenticated;
revoke all on function public.workbook_checkpoint(text), public.track_workbook(uuid,text,uuid),
  public.complete_workbook(uuid) from public, anon;
grant execute on function public.workbook_checkpoint(text), public.track_workbook(uuid,text,uuid),
  public.complete_workbook(uuid) to authenticated;
