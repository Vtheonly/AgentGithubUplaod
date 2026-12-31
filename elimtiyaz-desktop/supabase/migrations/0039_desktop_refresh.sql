-- The desktop pages by tenant and (updated_at, id). Preserve existing RLS.
create index if not exists parents_desktop_cursor on public.parents (tenant_id, updated_at, id);
create index if not exists students_desktop_cursor on public.students (tenant_id, updated_at, id);
create index if not exists payments_desktop_cursor on public.payments (tenant_id, updated_at, id);
create index if not exists installments_desktop_cursor on public.installments (tenant_id, updated_at, id);
create index if not exists ledger_entries_desktop_cursor on public.ledger_entries (tenant_id, updated_at, id);

do $$
declare t text;
begin
  if exists (select from pg_publication where pubname = 'supabase_realtime' and not puballtables) then
    foreach t in array array['parents','students','expense_tickets'] loop
      if not exists (select from pg_publication_tables where pubname = 'supabase_realtime'
                     and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

create or replace function public.desktop_chat_unread(p_channels uuid[])
returns table(channel_id uuid, unread bigint)
language sql stable security invoker set search_path = pg_catalog, public
as $$
  select m.channel_id, count(*)
  from public.chat_messages m
  cross join (select public.current_user_profile_id() as id) me
  where m.channel_id = any(p_channels) and m.deleted_at is null
    and m.author_id <> me.id
    and not (m.read_by @> jsonb_build_array(jsonb_build_object('user_id',me.id)))
  group by m.channel_id
$$;
revoke all on function public.desktop_chat_unread(uuid[]) from public;
grant execute on function public.desktop_chat_unread(uuid[]) to authenticated;
