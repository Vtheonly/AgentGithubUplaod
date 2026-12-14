-- T-661: serialize workbook writes per tenant, including independent sessions of one account.
create table public.workbook_admission (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  attempt uuid,
  actor uuid,
  expires_at timestamptz
);
alter table public.workbook_admission enable row level security;
revoke all on public.workbook_admission from public, anon, authenticated;

create function public.begin_workbook_import() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  token uuid;
begin
  if auth.uid() is null or public.current_tenant_id() is null or
     public.has_any_role(array['super_admin','financial_officer']) is not true then
    raise insufficient_privilege;
  end if;
  insert into public.workbook_admission as a values
    (public.current_tenant_id(), gen_random_uuid(), auth.uid(), clock_timestamp()+interval '15 minutes')
  on conflict (tenant_id) do update set attempt=excluded.attempt, actor=excluded.actor,
    expires_at=excluded.expires_at
    where a.attempt is null or a.expires_at <= clock_timestamp()
  returning attempt into token;
  return token;
end $$;

create function public.end_workbook_import(p_attempt uuid) returns boolean
language sql security definer set search_path = '' as $$
  with released as (
    update public.workbook_admission set attempt=null, actor=null, expires_at=null
    where tenant_id=public.current_tenant_id() and actor=auth.uid() and attempt=p_attempt
    returning 1
  ) select exists(select from released)
$$;

create function public.check_workbook_writer() returns trigger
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
  elsif token is not null then
    raise exception 'Autorisation expirée. Vérifiez les données avant de reprendre.' using errcode='55000';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;

revoke all on function public.check_workbook_writer() from public, anon, authenticated;
revoke all on function public.begin_workbook_import(), public.end_workbook_import(uuid) from public, anon;
grant execute on function public.begin_workbook_import(), public.end_workbook_import(uuid) to authenticated;
do $$
declare relation text;
begin
  foreach relation in array array['parents','students','ledger_entries','payments','installments','academic_years'] loop
    execute format('create trigger workbook_writer before insert or update or delete on public.%I for each row execute function public.check_workbook_writer()',relation);
  end loop;
end $$;
