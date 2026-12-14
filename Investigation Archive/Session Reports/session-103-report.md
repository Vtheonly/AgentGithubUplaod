# Session 103 report · 2026-12-14 · Desktop 8163d9f3 · Website f7a4cae (unchanged)

## Scope and mandate

The ZAI brief after Session 102: inspect the existing pricing matrix,
negotiated reductions, discount controls and actual payment receipts BEFORE
changing discount behavior; then continue the remaining T-660/T-661/T-662
engineering. Local offline PostgreSQL only; RLS intact; no production access.

## 1. Pricing, reductions and receipt investigation (handoff §1)

Read-only source inspection + workbook evidence + a controlled receipt PDF;
recorded in `Investigation Archive/Findings and Hypotheses/S103-PRICING-DISCOUNT-RECEIPT-INVESTIGATION.md` (commit 655fcb50). Headlines:

- The Settings price matrix exists (six cards; per-year create/activate bar;
  ManagePricing-gated; the 2026-2027 seed equals the workbook matrix). The
  Settings `discounts` catalogue rows have NO effect on any charge: the devis
  engine consumes the constant sibling/early-payment rules, never
  `config.discounts`. The Remises card only adds/deletes catalogue rows
  (hard DELETE, no on/off switch, no inline edit).
- The negotiated `Remise négociée` is per student, per registration; it is
  subtracted once from the devis and from tranche 1 (clamped ≥ 0). After
  posting there is no UI to change it; the tranche-amount editor is a
  different, audited, reason-gated operation.
- Confirmed inconsistency (owner decision required, unchanged): in sticker
  mode the per-student quote keeps the full price while the family review
  subtotal subtracts the remise (S103 §3.1). Wired finding: Settings
  transport price edits do not affect new registrations (the basis matrix is
  used, not `transport_destinations`).
- The actual payment receipt (initial and reprint — same generator) shows net
  amounts and allocation only: NO gross/reduction/net breakdown, no remise
  line anywhere. The dialog's "Total avant remise" block is single_item-only
  and no production caller passes a positive `discountAmount`. The family
  statement also shows net only.
- The real imported payments (2,198, 162,713,000 DZD) carry `IMP-…` import
  provenance receipt numbers; `discount_applications` is empty; no ledger row
  carries a remise metadata key — the reduction lives inside the net tranche
  amounts by design.

Tests added (commit 8d9e3586): the positive per-year price-catalogue control
(two years with distinct grids → basis "config"; a year without configuration
→ documented "matrice" fallback; no catalogue → the honest unverified finding
preserved, 742 items) and the discount/receipt contract suite (100k+5k
subtracted once; clamped; sticker-mode subtotal discrepancy pinned; catalogue
inertness; receipt net-only + identical reprint).

## 2. T-660 — explicitly confirmed historical posting (commit c4ac7aed)

`ImportOptions.historicalPeriod` (only on a real import) + `checkHistoricalEtatPeriod`
+ `etatPeriodAnchorDate` in the preflight; the engine's beginTransaction uses
the period's own 1 September anchor so `checkedEtatYear`, the year-scoped keys
and the row-level anchors (obligations, dues, collection attribution) all land
in the confirmed year. The CRM modal gains the confirm-gated « Enregistrer
pour <année> » button (read-only preview → explicit confirmation → posting).

Verified on the disposable local PostgreSQL against the real `older-year`
workbook variant under TODAY'S clock (no fake timers):
- without the historical year in settings → clean refusal before any write;
- the normal lane still refuses a historical sheet;
- a mismatched explicit period is refused;
- the exact confirmed period posts: installments 5,956 → 11,912 (historical-year
  rows), payments 2,198 → 4,396 and ledger 3,342 → 6,684 with 2025-2026
  provenance, current-year rows/sums byte-identical, repeat idempotent;
- preflight unit suite 6/6; related regression suites 43/43; `tsc --noEmit` 0.

Full suite: **21/21** (301 s) with `ETAT_VARIANTS` + `ETAT_ORIGIN_CENSUS`.

## 3. T-661 — queue reconciliation after restore (commit 8163d9f3)

`scripts/schema-test/t661-queue-reconciliation.mjs` (migrations through
0020, authenticated roles, savepoint-simulated old-backup restore):
the stale offline batch is refused with the French review message (never
drained, never silently discarded), the already-synced entry replays as a
no-op, the fresh import lands the newer data under a new writer token, and
post-import replay stays gated. `t661-workbook-expiry.mjs`,
`t662-portal-isolation.mjs` and `npm run check:migrations` (20 files,
+0 vs origin) all pass on the same instance.

## 4. Cross-app parity

The sibling Website checkout at `../elimtiyaz-website` (f7a4cae) makes the
parity gate execute: **"Exact financial parity: SQL/Desktop 25 families;
Website 25"** over the real imported workbook. The Website repo itself is
unchanged this session.

## 5. Boundaries and honest status

- No production access, no hosted Supabase use, no RLS change, no deploy.
- T-660 remains TESTED for the local offline lane: two real periods,
  overlapping families, changed/identical payments and older-file semantics
  ride the same controls as before plus the new lane; backup restoration and
  mixed-client-version rollout checks remain open (packaged/Electron runs
  are not possible in this sandbox).
- T-661: queue reconciliation after restore TESTED at the SQL boundary;
  whole-workbook atomicity across separate HTTP requests remains open
  (per-batch atomicity is proven).
- T-662: not advanced this session beyond the passing portal-isolation
  script; two authenticated packaged editors after restart remain unproven
  here (no packaged Electron in this environment).
- Discount policy was deliberately NOT changed (owner decision pending on the
  sticker-mode subtotal discrepancy and the transport wiring gap).

## Commands

```
python3 docs/recovery/evidence/session-93/variants.py /tmp/zai-etat-variants
python3 docs/recovery/evidence/session-92/check-workbooks.py
node scripts/schema-test/local-pg.mjs start --fresh --port 55499
LOCAL_PG_REUSE=1 LOCAL_PG_PORT=55499 ETAT_ORIGIN_CENSUS=1 \
  ETAT_VARIANTS=/tmp/zai-etat-variants \
  npx vitest run src/tests/integration/real-excel-import-local-pg.test.ts  # 21/21
node scripts/schema-test/t661-queue-reconciliation.mjs
node scripts/schema-test/t661-workbook-expiry.mjs
node scripts/schema-test/t662-portal-isolation.mjs
npx tsc --noEmit
npm run check:migrations
```
