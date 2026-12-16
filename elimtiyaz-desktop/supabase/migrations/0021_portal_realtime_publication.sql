-- T-337 / REALTIME-105: add the five portal read-model tables to the
-- supabase_realtime publication. The parent portal's realtime subscriptions
-- (website use-realtime.ts) target notifications, installments, payments,
-- ledger_entries and homework; none were in the publication, so every
-- subscription was silently inert (live probe: assessments-era census, 0
-- delivered events vs audit_logs 1). chat_messages/chat_channels are already
-- published. Realtime applies each subscriber's RLS SELECT policy (0019)
-- to postgres_changes events, so publication membership does not widen any
-- parent's visibility: installments/payments/ledger_events remain scoped to
-- the family, notifications to the recipient/role/tenant broadcast set, and
-- homework to the class-readable rows. Idempotent per-table guards mirror
-- 0001 section 12 exactly (create-if-absent publication, add-if-absent
-- tables), so replays and partial pre-existing memberships stay safe.

do $$
begin
  if not exists (select from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  if not exists (select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
  if not exists (select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='installments') then
    alter publication supabase_realtime add table public.installments;
  end if;
  if not exists (select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='payments') then
    alter publication supabase_realtime add table public.payments;
  end if;
  if not exists (select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='ledger_entries') then
    alter publication supabase_realtime add table public.ledger_entries;
  end if;
  if not exists (select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='homework') then
    alter publication supabase_realtime add table public.homework;
  end if;
end;
$$;
