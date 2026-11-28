-- T-638 / FIN-115 / ADR-038 — the persisted review lifecycle for payment
-- conflict findings (the financial auditor's actionable workflow).
--
-- One row per (tenant, finding_key): the CURRENT worker decision about a
-- conflict finding, with the fingerprint of the exact evidence it was
-- decided on. The decision HISTORY is the audit log the client writes
-- alongside every decision (repos.audit.log — 'payment.conflict_review');
-- this table is the suppression/elegibility state.
--
-- SAFETY CONTRACT (the owner's mandate, enforced client-side + by design):
--   - A review NEVER modifies a financial record — no payment, installment
--     or ledger column is touched. The actual correction rides the EXISTING
--     authorized workflows (the payment drawer's refund/void paths).
--   - A reviewed finding is suppressed ONLY while its evidence_hash still
--     matches the current finding's evidence — changed financial data
--     makes it eligible for re-evaluation (client predicate).
--   - No DELETE policy exists: decisions are upserted, never erased.
--
-- GATES HONORED: no RLS weakened (new table only); append-only chain (new
-- file 0009 — no old migration edited); tenant isolation via
-- current_tenant_id(); the staff-read/finance-write split mirrors the
-- audit-log lane. Local verification: the repository contract tests +
-- the append-only migration guard. Live application remains pending the
-- owner's OPS-015 window (with 0006/0007/0008).

create table public.payment_conflict_reviews (
  id uuid default public.gen_uuid() not null,
  tenant_id uuid not null,
  finding_key text not null,
  origin text not null,
  conflict_class text not null,
  resolution text not null,
  evidence_hash text not null,
  payment_ids text[] not null default '{}'::text[],
  note text,
  resolved_by uuid,
  resolved_by_name text,
  resolved_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint payment_conflict_reviews_pkey PRIMARY KEY (id),
  constraint payment_conflict_reviews_tenant_finding_unique UNIQUE (tenant_id, finding_key),
  constraint payment_conflict_reviews_tenant_not_null NOT NULL tenant_id,
  constraint payment_conflict_reviews_finding_not_null NOT NULL finding_key,
  constraint payment_conflict_reviews_origin_check CHECK (origin = ANY (ARRAY['auditor'::text, 'import'::text])),
  constraint payment_conflict_reviews_resolution_check CHECK (resolution = ANY (ARRAY[
    'reviewed'::text,
    'deferred'::text,
    'confirmed_distinct'::text,
    'confirmed_partial'::text,
    'confirmed_correction'::text,
    'confirmed_duplicate'::text]))
);

comment on table public.payment_conflict_reviews is 'T-638: the CURRENT worker decision per payment-conflict finding (unique per tenant+finding). The decision history is the audit log; this is the suppression/eligibility state. A review never modifies a financial record.';
comment on column public.payment_conflict_reviews.finding_key is 'The STABLE finding identity (the audit finding''s id, e.g. conflict:possible_duplicate:pay-a:pay-b).';
comment on column public.payment_conflict_reviews.evidence_hash is 'Fingerprint of the exact compared evidence at decision time. When the current finding''s evidence hash differs, the finding reappears for re-evaluation (changed financial data).';
comment on column public.payment_conflict_reviews.payment_ids is 'The implicated payment ids at decision time (provenance — never used to mutate anything).';

create index payment_conflict_reviews_tenant_idx on public.payment_conflict_reviews (tenant_id);

alter table public.payment_conflict_reviews enable row level security;

-- Staff read: every staff member who sees the financial diagnostics can
-- read the review state (the same audience lane as the audit-log selects).
create policy payment_conflict_reviews_select on public.payment_conflict_reviews
  for select
  to authenticated
  using (((tenant_id = public.current_tenant_id()) AND ( SELECT public.has_any_role(ARRAY['super_admin'::text, 'financial_officer'::text, 'support_staff'::text]) AS has_any_role )));

-- Financial roles write: recording a review decision is a financial
-- judgment (the audit-log write lane's role set).
create policy payment_conflict_reviews_write on public.payment_conflict_reviews
  for insert
  to authenticated
  with check (((tenant_id = public.current_tenant_id()) AND ( SELECT public.has_any_role(ARRAY['super_admin'::text, 'financial_officer'::text]) AS has_any_role )));

create policy payment_conflict_reviews_update on public.payment_conflict_reviews
  for update
  to authenticated
  using (((tenant_id = public.current_tenant_id()) AND ( SELECT public.has_any_role(ARRAY['super_admin'::text, 'financial_officer'::text]) AS has_any_role )))
  with check (((tenant_id = public.current_tenant_id()) AND ( SELECT public.has_any_role(ARRAY['super_admin'::text, 'financial_officer'::text]) AS has_any_role )));

-- No DELETE policy: decisions are upserted, never erased.

grant select on public.payment_conflict_reviews to authenticated;
grant insert, update on public.payment_conflict_reviews to authenticated;
