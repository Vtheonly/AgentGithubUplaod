# Canonical Financial Rules

> The financial invariants of the system, reconstructed from the audited code and the (now removed) legacy `CANONICAL-FINANCIAL-LOGIC.md` spec, with §-references preserved where the audits cite them. These rules are **the** business rules: the SQL RPCs (canonical writer), the desktop TS engine (reference implementation), the Android Kotlin engine (mirror), and the website port must all satisfy them. Any behaviour change here requires an ADR and equivalence-suite runs.

## 1. Money & precision

- Currency is DZD. Desktop uses dinero.js; Android uses centime `Long`s; SQL uses numeric. Equality comparisons use a **0.001 DZD epsilon** (see overdue rule).

## 2. Identity codes — determinism (§7.1) [ADR-003]

- `parent_code` = `PAR-{year}-{4-char hash}` where the hash is **FNV-1a over the trimmed, non-empty identity fields (firstName|lastName|primaryPhone) joined by `|`** — deterministic, idempotent.
- `student_code` = `ELV-…` derived deterministically from `(parentId, displayName, firstName, lastName)`.
- Activation codes: deterministic variant is FNV-1a over `tenantId|parentCode`, mapped into a 6-digit range (canonical function `deterministicActivationCode`).
- Consequence: the same logical entity pushed/imported twice converges to one row (idempotent upsert). Random or sequential generators are **forbidden** — every remaining one is registered under `DRIFT-001`.
- ⚠ Open question on activation-code *entropy* (DB currently uses non-crypto `random()`, 7 digits): see `WEAK-100` / `UNKNOWN-008`.

## 3. Ledger & balances (INV-1)

- **Balances are never stored; they are always replayed** from `ledger_entries` (charges, payments, adjustments, refunds, reversals, transfers).
- Ledger entry types are exactly: `charge | payment | adjustment | refund | reversal | transfer`.
- The reference replay is the desktop `computeParentSummary`; the SQL `compute_parent_summary` (migration 0042) mirrors it; Android mirrors it; the website port replays fetched rows (⚠ limited to 500 — WEAK-022).

## 4. Waterfall allocation (INV-6)

- A payment allocates to outstanding installments **oldest-due-date first**, within the payment's category filter.
- Category filter semantics: `NULL` / absent = **all categories** (canonical). A specific category (tuition, transport, canteen, …) restricts allocation to that category's installments.
- Remaining installment amount (INV-4 family): `clampNonNegative(amount_due − amount_paid − amount_pending)` — uncleared pending funds reduce what the parent owes.
- **Every read surface MUST use the canonical helper for this formula** (desktop `installmentRemaining` / website `installmentRemainingAmount` / Android `Installment.remaining` / SQL `GREATEST(0, amount_due − amount_paid − amount_pending)`). Inline `due − paid` formulas in UI code are a registered defect class (DATA-008, fixed 2026-09-01) — do not reintroduce them.
- Overpayment → `parent_credit` adjustment (never negative installment amounts).
- ⚠ **parent_credit display semantics (DATA-009, open decision T-104):** the canonical writer books the FULL payment entry (−amount) plus a parent_credit adjustment (−unallocated) when a payment over-satisfies the schedule, so the raw ledger balance double-counts the credit (verified live 2026-09-01: 100k charge + −150k payment + −50k credit → balance −100k for a 50k overpayment). Read surfaces must derive the displayed "credit" from `totalUnallocatedCredit` (the true value), NOT from the raw negative balance, for parents overpaid through the canonical path. The 0062-reconciled historical corpus intentionally has no parent_credit entries (balance = −excess is already exact).

## 5. Overdue rule (INV-4)

- An account is overdue iff:
  1. `balance > 0.001 DZD`, AND
  2. the latest charge (`MAX(charge.at)`) predates `now`, AND
  3. the category due date (`overdueCategoryDueDates[account]`) predates `now`.
- The due-date map MUST be built (desktop `buildOverdueDueDateMap`) and passed to the summary computation — omitting it silently yields 0 overdue (the Android defect WEAK-007).
- "Days overdue" is measured from the due date, never from the charge creation date (Android violation: BUSINESS-007).

## 6. Reconciliation (INV-9)

- The reconciler MUST run **all 6 cross-checks**: `crossCheckPayments`, `crossCheckInstallments`, `crossCheckBalanceSum`, `crossCheckInstallmentPayments`, `crossCheckClearedBalance`, `crossCheckParentCredit`. "A reconciler that runs only 3 is broken." (Desktop currently runs 4 — BUSINESS-001.)

## 7. Payments & lifecycle

- Payment statuses: `pending, partial, paid, overdue, refunded, cancelled, pending_clearance, unpaid`.
- Terminal states `refunded` and `cancelled` are immutable; a refund cannot be un-refunded.
- Proof requirements: `method=check` ⇒ `proof_path + check_number + check_bank_name` required; `method=transfer` ⇒ `proof_path + transfer_reference` required (enforced by `enforce_payment_proof` trigger on INSERT; re-validating unchanged rows on UPDATE is a registered defect — WEAK-200).
- Collection is atomic: payment + ledger entry + waterfall updates + optional parent_credit + audit entry (canonical RPC `collect_and_allocate_payment`). Any path that writes less and reports success is a defect (BUSINESS-002/100).

## 8. Refunds (§7.2)

- Refund = **LIFO reversal** via `revert_payment_allocation`: creates compensating ledger entries and reverts installment allocations in reverse allocation order.
- A refund MUST carry the actor's identity and a meaningful reason (≥3 chars); hardcoded reasons or dropped actor identity are audit violations (BUSINESS-003, CROSS-102).
- Refunds of `refunded`/`cancelled` payments must be rejected (idempotency guard) — re-refunding creates duplicate reversals and negative `amount_paid` (BUSINESS-102).
- Refund state changes (payment status AND installment reverts) must propagate to the server so all platforms converge (CROSS-103).
- **ADR-033 (T-473 / PARITY-010, 2026-10-04) — the post-revert zero-paid status vocabulary is settled: `'unpaid'`.** A fully-reverted installment with `amount_paid = 0` and `amount_pending = 0` is re-classified from the due date at the evaluation clock: PAST due → `'overdue'`; FUTURE due → **`'unpaid'`** (never `'pending'`). Rationale: `'unpaid'` is the model's documented "no payment activity" state (payment.ts), the installments default (0007) and `create_manual_debt` (0137) vocabulary, the value that keeps the tranche INSIDE the server-side outstanding-debt views (0021/0022: `status IN ('unpaid','partial','overdue')`), and the desktop billing-breakdown display vocabulary; `'pending'` is reserved for UNCLEARED-FUNDS semantics (payment bank clearance / `pending_clearance`). All four implementations now agree: the SQL RPC (0034, already correct), the desktop engine (`lifo-reversal.ts`), the TS Kotlin mirror, and the corpus pins. The REAL Android Kotlin engine carries the same branch — a registered cross-repo follow-up.

## 9. Receipt numbers (§7.x) [ADR-004]

- Canonical format: `REC-YYYY-NNNNNN`, sequential per (tenant, year), generated **server-side, atomically** inside the canonical RPC (`MAX(suffix)+1`, zero-padded).
- Client-side numbering (random `PAY-YYYY-…`, per-device counters) is forbidden (DRIFT-011).

## 10. Discounts & pricing

- **CALC-001 (2026-09-12, 54th session): the canonical pricing source is the legacy workbook `Suivis clients  2026_2027.xlsx` — its RAW FORMULAS, not the retired fictional "Prices.md".** The extracted matrix lives in `src/domain/calc/pricing/school-price-matrix.ts` (desktop reference) and is pinned by the corpus suite `src/tests/domain/pricing/real-school-corpus.test.ts` (390 ETAT rows + 10 Devis quotes replayed). Key rules:
  - **FI per student, per grade** (never a flat family fee): PS/MS/GS 18 000 · CP–CM1 25 000 · CM2 30 000 · 1AAM–3AAM 25 000 · 4AAM 30 000 · 1ER/2EM 25 000 · 3EM 30 000 · AUTISTE 23 000.
  - **Scolarité per grade** (gross, FI excluded): MS 135 000 · GS 165 000 · CP 220 000 · CE1 240 000 · CE2 255 000 · CM1 265 000 · CM2 270 000 · 1AAM 305 000 · 2AAM 320 000 · 3AAM 330 000 · 4AAM 340 000 · 1ER 350 000 · 2EM 355 000 · 3EM 365 000 · AUTISTE 250 000.
  - **Tranche schedule: FI (at registration) + V2 + 2V + v3** where 2V = v3 ≈ 30% of the scolarité (fixed per class) and V2 ≈ 40% **minus the REMISE** — the remise lands on V2 ONLY (workbook S-column formulas: `=122000-J58`, `=132000-J57`, `=110000-J95`). Exact stickers per class in the matrix.
  - **Transport: 20 real towns in 6 tiers** (40 000/43 000/52 000/55 000/57 000/65 000) with the observed T1/T2/T3 splits (e.g. Zemmouri 30+15+12 = 57 000; Beni Amrane/Reghaïa/Ouled Heddadj/Lagata 30+20+15 = 65 000). The 4 legacy grouped zones remain resolvable for old data.
  - **Real services:** PSY1/PSY2, ORTH1/ORTH2, E-PLANT, Ratrapage, AUTISTE (the ETAT's actual billable columns). The fictional canteen/uniform/books/chess catalog is retired.
- **System discount engine has exactly 2 REAL rules** (CALC-001): `sibling_fixed` (−5 000 DZD per additional child — the DEFAULT component of the negotiated remise, visible in the J-column decompositions) and `full_annual` (early annual payment: **−5% of the FRAIS DE SCOLARISATION ONLY**, FI and transport excluded — the Devis formula `=+SUM(F…)*0.05`, before June 30). The previously-mirrored `passage_palier` (−10 000), `highest_average` (−10%) and `seniority_5y` (−5%) rules NEVER EXISTED at the school and are removed from the engine (desktop + Android) and deactivated in the DB (migration 0089). Discounts apply **once, on the gross scolarité**.
- **The negotiated REMISE is a manual input** (per student), not a formula — the school's real remises are individually negotiated (HEBBAZ 3 kids = 10 000 vs KOUBA 3 kids = 41 500). It is deducted from the devis total AND from the V2 tranche. **STICKER-PRICE special case** (2 rows in the workbook, SEDIKI l5/l6): the remise is recorded but NOT subtracted from the devis (`chargeStickerPrice` flag) while V2 still absorbs it.
- Pricing tables (migration 0006 + the CALC-001 realignment 0089: per-grade FI column, real grid, 20 towns, real services, 5% rate) drive NEW quotes; installment due dates come from the official tranche schedule (Sep 15 / Dec 15 / Mar 15 pattern) unless a custom schedule is set.
- **REMISE from the Excel workbook is ALREADY NET in the DEVIS (T-105 / DATA-010, 2026-09-01):** the workbook's `DEVIS ANNUEL` (column L) formula is `components − J` (raw formulas verified 390/390: e.g. row 2 `=25000+205000+35000-J2`, row 235 `=300000-J235`) — the devis charge imported from L is the net obligation and MUST NOT be accompanied by a second "Remise sur devis" −J ledger adjustment (that double-discounted 223 parents, Σ −9,709,700 DZD — repaired by migration 0063). The remise informs only the tranche proration (`OFFICIAL_TUITION_SCHEDULE × (1 − J/annual)`), never the ledger twice. NOTE (CALC-001): for FRESH imports the proration schedule is now the REAL matrix (V2/2V/v3) — see `repository-adapter.ts buildInstallmentRows`.
- **Corpus-to-workbook invariant (T-105):** for every parent of the source workbook — `netdue (charges+adjustments) == Σ(DEVIS + DETTES − REGLEMENTS)`, `paid == TOTAL VERSEMENTS (P = FI+V2+2V+v3+1T+T2+t3)`, `balance == TOTAL*CREANCE (Q = L − P)`; and for every student — `Σ installments amount_due == the student's ledger net obligation` (C3). Verified live 259/259 × 6 (`scripts/verify_t-105.sql`); the importer enforces the same shapes on fresh imports (`buildInstallmentRows` C3 reconciliation).

## 11. Audit trail (§7.6)

- **Every mutation MUST emit at least one audit entry** with `{action, entityType, entityId, actorId, actorRole, before, after}`; actions come from the canonical `AuditActions` registry (desktop `src/core/audit-actions.ts`, Android mirror `AuditActions.kt`).
- Audit-log write failures must NOT be silently swallowed (SEC-001).
- Actor identity and tenant must be the real session's, never hardcoded demo values (WEAK-011).

## 12. Tenant isolation

- Every financial row carries `tenant_id`; every query path filters by the caller's tenant; RPCs verify `p_tenant_id` against the payment/parent's actual tenant (violations registered: SEC-111, SEC-112, TENANT-*).

## 13. Synchronization semantics

- Sync pushes are idempotent upserts keyed by deterministic identity; a push must either succeed observably or stay queued — never report success for a rejected write (CROSS-200).
- Offline collections captured locally must eventually produce **the same server-side state** as an online collection through the canonical path (TARGET — ADR-005).

## 14. Parent billing breakdown — the itemized read-side derivation (T-164/166/167, 2026-09-05)

- The "Prestations facturées / Décomposition du prix" surfaces (desktop parent-drawer Finances tab, website portal `Facturation` tab, Android `ParentDetailScreen` card) are derived by ONE canonical engine per platform — never re-implemented in a component: desktop `domain/calc/payment/billing-breakdown.ts` (reference), website `src/lib/canonical/billing-breakdown.ts` (read-side port), Android `core/BillingBreakdown.kt` (mirror). All three are pinned by the same test vectors (the 285 000 DZD / 125 000 DZD headline: T1 114 000 paid, T2 85 500 with 11 000 → 74 500 remaining, T3 85 500 untouched, Σ remaining 160 000).
- **REAL installment rows are authoritative** (ADR-002): their `amount_paid`/`amount_pending` come from the server waterfall (`collect_and_allocate_payment`); clients render them verbatim and MUST NOT re-allocate. Attribution: per-student via `student_id`; single-child families inherit family-scoped rows/charges (legacy import shape).
- **The 40/30/30 synthesis is a display-only LAST resort**, used solely when a child has charges but zero physical tranche rows: amounts via `splitNetTuitionByOfficialSchedule` (exact conservation), due dates via the official Sept 15 / Dec 15 / Mar 15 calendar, and the cleared-payment coverage via ONE global `allocatePaymentToInstallments` call (chronological across ALL synthetic tranches — never child-by-child). It MUST be flagged (`isSynthetic`) and money already reflected on real rows MUST be reserved from the waterfall pool (`clearedPaid − Σ real amountPaid`) so no payment is counted as covering both a real and a synthetic tranche. The website port contains NO synthesis (read-only portal renders exactly what the server produced).
- **Adjustment diagnostics** (`describeAdjustment`) are shared wording across all three platforms: negative = "Crédit / Déduction" (remise), positive = "Débit / Majoration" (e.g. a discount reversal); blank legacy reasons render the italic system diagnostic — and since migration 0069 no NEW blank adjustment/reversal description can be written (DB CHECK: `length(btrim(description)) >= 3`).
- The billing academic year resolves in priority order: charge metadata `academicYear` → charge description regex → class placement → tenant current year → "2025-2026".

- **T-168 (2026-09-05, 27th session) — provenance + reconciliation contract (all three platforms):**
  - **Provenance classification is canonical:** every adjustments surface derives its labels from `classifyAdjustmentHistory` / `classifyAdjustmentRows` (TS) / `classifyAdjustmentHistory` (Kotlin) — never re-implemented in a component. Three classes with identical FR wording everywhere: `documented` (actual operator content — "Contenu réel…"), `reversal_pair` (a detected net-zero +X/−X counter-pass — "Contrepassation… Effet net sur le solde : nul"), `undocumented` (legacy blank row — "Non documenté… à auditer"). Pairing algorithm is frozen: chronological order (at, then id), FIFO pool per |amount|, opposite-sign matching ONLY (two same-sign entries never pair), zero amounts skip, caller's list order preserved.
  - **Reconciliation equation (INV-12):** every billing surface can explain the balance it shows: `grossBilled − adjustmentsCredit + adjustmentsDebit = netDue`; `netDue − clearedPaid − pendingPaid = derivedRemaining`; `derivedRemaining + bridge = serverOutstanding`. The `bridge` (shown only when |bridge| > 1) absorbs refunds/reversal-chains/legacy conventions and MUST be displayed when non-trivial — a surface is NOT allowed to show a server number with no derivation or a derivation that silently disagrees with the server balance.
  - **Itemization conservation (INV-13):** the itemized shopping list is exhaustive — `Σ byChild.billedTotal + unattributedTotal === totalBilled` (single-child families own their family-level rows; multi-child families list them in the explicit "Famille" block). No charge row may be rendered nowhere (DATA-015).
  - **Share-percentage parity (PARITY-001):** display ratios in mirrors MUST round identically to the TS reference (`Math.round(x*100)`); Kotlin integer division truncates (90 000/700 000 → 12 vs 13) and is forbidden for cross-platform figures.
  - **`sumPendingPayments`** (status-strict, mirrors `sumPaidPayments`) is the only sanctioned way to sum uncleared cheque/transfer money for the reconciliation footer.

## 15. Cross-year debt aging & payment-behavior status (T-405, 2026-09-22)

T-405 adds a canonical **debt-aging / payment-behavior status** derivation on TOP of the existing finance system. It creates NO new ledger, NO new balance formula, NO new payment history — every input is an existing canonical fact:

- **Outstanding per obligation** = the INV-4 family formula on REAL installment rows: `clampNonNegative(amount_due − amount_paid − amount_pending)` — the SAME number the Créances tab (`DebtRepository.observeSummary`) and the billing surfaces show. A parent's `outstandingAmount` = Σ remaining over their unpaid installments. Debt Aging MUST NOT show a different amount than the Finance tab.
- **Original due date** = the installment's `due_date`. **Debt age** is measured from the OLDEST outstanding obligation's due date (INV-4 basis: from the due date, never the charge creation date) and is **NEVER reset by a partial payment** — age is a property of the obligation, not of the balance.
- **Payment behavior** = the parent's non-reversed `payment` ledger entries (the same replay source as `computeParentSummary.totalPaid`). **Last payment** = MAX(`at`) over those entries. **Inactivity** = days since the last payment; a parent who has NEVER paid has inactivity measured from the oldest outstanding obligation's due date (the obligation has sat unpaid its whole life). Inactivity is clamped to the debt age only in the never-paid case (they are equal by construction there).
- **Origin academic year** (INV-14): attributed from the obligation's due date — if the date falls inside a known `academic_years` row's `[start_date, end_date]` for the tenant, that year's label is used; otherwise the Algerian school-year calendar convention applies (a date in July–December belongs to the `YYYY-(YYYY+1)` year, January–June to the `(YYYY-1)-YYYY` year). Historical due dates MUST keep their original year attribution — a later payment never rewrites the origin year.
- **Subsequent-year payment activity** (INV-15): a payment counts as "subsequent-year activity" when its `at` falls in an academic year STRICTLY LATER than the origin year of the parent's oldest outstanding obligation. This fact is REPORTED (count + total) and used in the status explanation; it is what separates "old debt + kept paying" from "old debt + stopped paying".

### 15.1 The canonical status levels (INV-16 — as amended by T-429 / DEBT-100, 2026-09-27, GitHub issues #24/#25)

> **THE T-429 AMENDMENT (the owner's audit mandate):** the status is now a **4-TIER, PURELY DUE-DATE-BASED aging hierarchy over the INV-4 remaining, with CONFIGURABLE thresholds** (the `system_settings` category `debt`, seeded by migration 0125 — grace 5 / yellow 15 / red 60 / active-payer window 15). The pre-T-429 rule 2 (a payment within 60 days → GREEN) is **REMOVED** — a recent payment must not mask accounts that remain millions of dinars past due. The payment-behavior facts (inactivity, last payment, subsequent-year activity) remain part of the ANALYSIS and appear in the explanation as an ANNOTATION (« Payeur actif — dernier paiement il y a N j »), never as a status input.

The ordered evaluation over `outstandingAmount` and `debtAgeDays` (from the oldest outstanding due date), using the configurable thresholds:

1. `outstandingAmount ≤ 0.001 DZD` → **GREEN** *(Soldé — the debt is resolved; INV-4 epsilon).*
2. `debtAgeDays ≤ grace_period_days` (default 5) → **GREEN** *(À échoir / En cours — nothing is past due beyond the tolerance window).*
3. `debtAgeDays ≤ threshold_yellow_days` (default 15) → **YELLOW** *(À surveiller — the account is behind but young).*
4. `debtAgeDays ≤ threshold_red_days` (default 60) → **ORANGE** *(Retard soutenu — sustained delinquency requiring attention).*
5. `debtAgeDays > threshold_red_days` (default 60) → **RED** *(Critique / Contentieux — beyond the red threshold).*

Invariants:

- **INV-16a (order matters, amended):** the tiers are evaluated top-down with NO GAPS (grace ≤ yellow ≤ red partitions the age axis); payment behavior NEVER dominates a tier.
- **INV-16b (never-paid parents):** `inactivityDays` defaults to `debtAgeDays` (a preserved FACT); the status itself no longer reads it.
- **INV-16c (no amount tiers):** the status is an aging classification, not a magnitude ranking — the amount is displayed, never a status input (beyond the 0.001 epsilon). No page may add amount-based status overrides.
- **INV-16d (explanation is part of the contract):** every computed status carries the derived factors (age, inactivity, last payment, subsequent-year activity, origin year) and a canonical reason string, so a UI can never show a bare color.
- **INV-16e (recency, not count — amended to an annotation):** "continued paying" is measured by the LAST payment's recency and presented as the « Payeur actif » annotation within `active_payer_grace_days` (default 15) — it QUALIFIES the explanation, never the level.
- **INV-16f (configurability, T-429):** the thresholds live in `system_settings` (category `debt`) per tenant; the engine applies the tenant's values with the documented defaults when unseeded; the SQL mirror reads the SAME rows (`debt_aging_thresholds()`), and the desktop's "Configuration des Créances" admin card edits them.

### 15.2 Where the calculation lives

One canonical calculation, mirrored per the established pattern (reference TS + SQL mirror + platform ports):

- **Reference implementation:** desktop `src/domain/calc/ledger/debt-aging.ts` (`computeDebtAgingAnalysis` + `computeDebtAgingStatus` + `DEFAULT_DEBT_AGING_THRESHOLDS`), pure and deterministic, pinned by unit fixtures that reproduce the task's two archetype parents (under T-429: BOTH archetypes are RED — the decoupling is itself pinned).
- **SQL mirror:** migration 0111 `compute_debt_aging_summary(p_as_of)` — as amended by migration 0125 (T-429): 0111's `compute_debt_aging_rows` remains the canonical FACTOR engine (obligations, payment replay, academic-year attribution); the `compute_debt_aging_summary` wrapper overrides ONLY the status/reason columns with the configurable 4-tier hierarchy (reading `debt_aging_thresholds()`), so statistics, reports, and the portal consume one server contract. The reason codes match the TS engine one-for-one (`resolved`, `not_due`, `watch`, `sustained_delinquency`, `critical_delinquency`).
- **The client contract (T-443 / DEBT-101, 2026-09-30):** migration 0133 adds the `applied_thresholds` jsonb column to `compute_debt_aging_summary` (the EXACT values that shaped each row's status/reason — camelCase `DebtAgingThresholds` keys) and the staff-gated light reader `read_debt_aging_thresholds()` (the SAME gate as the aging surface; `system_settings` SELECT stays RLS-restricted to super_admin/support_staff while the aging audience includes financial_officer — the thresholds must arrive through the aging surface's own contract, never a widened RLS policy). The desktop `DebtRepository.observeThresholds()` exposes the ACTIVE values reactively (Supabase: the light reader + the aging seed's applied values, which stay authoritative; mock: the documented DEFAULTS — mock mode has no settings backend). EVERY client-side derivation over these facts consumes that ONE stream: the aging mapper's explanation + parity cross-check (`mapDebtAgingRow`), the Statistics debt-triage edges (`deriveDebtTriage`), and the Finances « Seuils appliqués » legend.
- **The Statistics debt triage is a VIEW over the same thresholds (T-443):** `deriveDebtTriage(installments, now, thresholds?)` maps its action buckets onto the canonical tiers — `not_due` = age ≤ 0 · `current` (« à surveiller », transitory) = the grace+yellow window (≤ `yellowDays`) · `reminder` (« relance ») = the orange band (≤ `redDays`) · `chronic` (« intervention ») = beyond red; the call-list gate is `worst > redDays`. The bucket KEYS are stable; the LABELS are derived (`debtTriageLabels(thresholds)`). The pre-T-443 hardcoded edges (< 15 / 15–45 / > 45) are RETIRED — they contradicted the canonical defaults (a 50-day debt was orange in Finances but chronic in Statistiques) and never saw the tenant's configuration. The Android `StatisticsEngine.kt` mirror requires the same edge change (the registered cross-platform follow-up; the corpus's `then` blocks were regenerated through the documented generator).
- **Platform consumers** (Desktop UI, Website portal, future Android mirror, dashboards, search/filter, exports) render the same fields and labels — Green/Yellow/Orange/Red are PRESENTATION of this one calculation; page-local thresholds, color rules, or debt recomputations are a registered defect class (the DUP family).
- **The edit surface (T-443):** the thresholds are edited in Settings → Configuration → « Configuration des Créances » (SuperAdmin). The edit path enforces the row bounds (migration 0125's validation columns) and the CROSS-ROW INV-16a hierarchy (grace ≤ yellow ≤ red) client-side (`validateDebtThresholdUpdate`) — a violation is refused before it reaches the wire. Server-side cross-row enforcement does not exist (a jsonb column CHECK cannot see sibling rows); a direct REST edit that breaks the hierarchy is silently absorbed by the ordered evaluation (a tier becomes unreachable), so the admin card remains the sanctioned edit surface.

### 15.3 Status labels (FR, canonical wording)

GREEN = « Soldé / À échoir » · YELLOW = « À surveiller » · ORANGE = « Retard soutenu » · RED = « Critique / Contentieux » — identical wording on every surface that shows a debt status (the T-429 wording: green covers both the resolved and the not-yet-due tiers; the reason code disambiguates).

## 16. Personnel payroll cash-flow forecast & pre-payroll funding requirements (T-412 / ADR-024, 2026-09-25; second-round repairs 2026-09-26 — WORKFORCE-505/506)

T-412 adds the canonical **payroll forecast** — a READ-SIDE projection over the existing payroll facts (`personnel` + `salary_payments`, the T-369 persistence surface). It creates NO new tables, NO new ledger semantics, NO waterfall interaction: `salary_payments` stays OUT of `ledger_entries` and the historical "Flux Net Opérationnel (hors masse salariale)" basis is UNCHANGED (the T-411/FA-08 label is preserved — moving payroll into the ledger basis remains a separate owner decision requiring its own ADR + migration + equivalence run).

**The ONE canonical calculation** is `src/domain/calc/payroll/payroll-forecast.ts` (`computePayrollForecast`) — every surface (Personnel's « Paiements du Personnel à Venir », Finance's pre-payroll funding card, Statistics' monthly/quarterly trend) is a CONSUMER of its output; page-local forecast math is a registered defect class (§15.53a). The parity suite `src/tests/domain/calc/t-412-cross-page-parity.test.ts` pins the three views to identical values from identical inputs.

### 16.1 The semantic vocabulary (binding, FR labels included)

- **Vague de paie (payroll wave)** — one monthly payroll period `YYYY-MM`. The "current" period derives in **Africa/Algiers** (the Payroll tab's selector convention).
- **Eligibility (the PayrollManagement basis, reused)** — `status = "active"` AND `salary > 0` AND hired on/before the period's last day AND not terminated before the period's first day. The forecast's current-period expected payroll therefore EQUALS the Payroll tab's « Masse Salariale » KPI (same basis by construction). Note: `on_leave` staff are NOT on this basis (the tab's KPI excludes them) — including them is an owner decision, not a silent change. **Eligibility is evaluated PER PERIOD** (the WORKFORCE-505 repair, 98th session): a wave exists for every projected period with ≥ 1 eligible staff member — a roster whose staff are all hired from a future month (the pre-academic-year state) still gets its future waves; there is NO current-period gate on the wave set.
- **Masse salariale attendue (expected payroll)** — Σ current base salaries of the eligible staff. Future one-off bonuses/deductions are unknowable before their `salary_adjustments` rows exist — the projection is CURRENT-salary-only, and every surface renders that limitation.
- **Date de paiement canonique (canonical payment date)** — the LAST CALENDAR DAY of the period month (leap-safe). Actual `salary_payments.payment_date` overrides it for historical evidence.
- **Fonds requis (required cash)** — the expected payroll that must be available before the payment date.
- **Fonds sécurisés (secured/reserved)** — Σ `net_paid` of the period's `paid` + `pending` disbursement rows (committed funds; a pending bank transfer is reserved but not yet an actual outflow).
- **Besoin de financement restant (remaining funding requirement)** — `max(0, expected − secured)`. This is THE "required funds before each payroll date" figure (full expected for future waves — nothing is secured yet).
- **Disponibilité (readiness)** — `settled` (secured ≥ expected) / `partial` (0 < secured < expected) / `unfunded` (secured = 0 AND the canonical date has passed) / `upcoming` (secured = 0, date ahead).

### 16.2 Invariants

- **INV-17a (one engine):** Personnel, Finance and Statistics derive their payroll-forecast figures from the SAME `computePayrollForecast` output object; the Finance treasury block is a VERBATIM pass-through of the totals (the only derived value is `coverage30d` = `round(expectedInflow30d / requiredCash30d × 100)`, a presentation of two canonical numbers against each other — the inflow figure itself is NOT modified).
- **INV-17b (real data only):** historical waves carry ACTUALS from `salary_payments` (no anachronistic projection onto past rosters); months without recorded disbursements read as 0 in the trend; empty inputs → empty outputs → honest empty states (§15.49a).
- **INV-17c (the overdue carry-over):** periods between the LAST RECORDED PRE-CURRENT disbursement and the current period surface as phase `overdue` (readiness `unfunded`) — a missed payroll is never silently dropped. Guards: requires existing disbursement history (a fresh install fabricates nothing), capped by the history window (default 12 months), per-period eligibility. The amount is the today's-roster projection (the documented limitation applies). **The anchor is the last recorded period STRICTLY BEFORE the current period** (the WORKFORCE-506 repair, 98th session) — disbursements recorded for the CURRENT period can never mask earlier gaps (live-proven: a 2026-07 record + current-period rows → the 2026-08 gap surfaces). KNOWN LIMITATION (owner decision pending): INTERIOR gaps — months without rows BETWEEN two older recorded periods — do not surface (distinguishing "no payroll due that month", e.g. summer, from "payroll missed" requires the school's payroll-calendar convention).
- **INV-17d (reactive restatement):** the forecast is a pure function of the two canonical streams — personnel/salary/status/schedule changes restate every consumer automatically.
- **INV-17e (mid-month hires):** a hire landing on/before a period's last day is owed that FULL period (the tab's budget does not prorate — neither does the forecast); a termination removes the person from every period starting AFTER the termination date.

## 17. Year Tracking — the persisted academic-year attribution + the year-by-year financial history (T-436, 2026-09-29)

T-436 hardens the Year-Tracking feature (who owes money, how much, for what, and **which academic year the debt belongs to**) on TOP of the existing finance system, per the owner's issue. It creates NO second ledger, NO second balance formula, NO second allocation engine, NO second pricing system — every input stays an existing canonical fact, and the pricing layer it references is the EXISTING per-year pricing configuration (ADR-025: `pricing_configs.academic_year_id` — never a duplicate). The rule family extends §15 (T-405) the same way §15 extended §3/§4: by attributing and presenting, never by recalculating.

### 17.1 The three distinct year semantics (INV-18)

Year Tracking MUST distinguish THREE academic years, which are NEVER interchangeable:

- **The charge-belonging year** (`installments.academic_year_id`, migration 0127) — the academic year a charge/debt BELONGS to. Frozen at write time (creation/import/backfill). A later re-enrollment, a later payment, or a later échéance edit NEVER rewrites it.
- **The payment-made year** (`payments.academic_year_id`, migration 0127) — the academic year in which a payment was ACTUALLY collected (attributed from the collection date).
- **The settlement-target year** (`payment_allocations.academic_year_id`, migration 0127 — denormalized from the allocated installment AT ALLOCATION TIME) — the year of the DEBT an allocation settles. This is what makes "paid in 2026-2027 toward 2025-2026 debt" a first-class, immutable fact: the waterfall allocates to installments; the allocation records WHICH year's debt was settled.

Invariants:

- **INV-18a (attribution precedence — one rule):** a financial row's academic year is resolved by **persisted `academic_year_id` first, then the INV-14 date rule as the documented fallback**. There is exactly ONE precedence function per platform (TS: `attributeInstallmentAcademicYear` in `year-history.ts`; SQL: the COALESCE in the 0127-recreated engines). A NULL column falls back to INV-14 — the two rules are one attribution engine, not two competing systems.
- **INV-18b (the freeze):** once persisted, the attribution NEVER changes with due-date edits (`InstallmentRepository.updateDueDate` updates `due_date` only — the year column survives), re-enrollment, or later payments. This is the fix for DATA-051's silent re-attribution drift path.
- **INV-18c (never re-attribute old debt to a newer year):** an old debt's year is the CHARGE's year, not the payment's year, not the current year. The owner's example: a 2025-2026 20 000 DZD remainder settled by a payment collected in 2026-2027 is recorded as a 2026-2027 payment whose allocation targets 2025-2026 debt — BOTH years visible on the transaction.
- **INV-18d (cross-year settlement is derived from allocations, never assumed):** a payment "settles an older year's debt" ONLY via its `payment_allocations` rows (the waterfall's actual decisions — ADR-002/INV-6). No surface may infer settlement from amounts, balances, or dates alone.

### 17.2 Historical pricing preservation (INV-19)

- **INV-19a (INV-1 extension):** historical amounts are the STORED amounts — `installments.amount_due` is the price actually applied when the charge was created. NO read surface ever recalculates a historical charge from the CURRENT pricing configuration: activating a 2026-2027 config (0117) must never re-price 2025-2026 charges.
- **INV-19b (the pricing-config link):** a year's financial record carries the year's `pricing_configs` reference (ADR-025: one config per `(tenant, academic_year_id)` — `PricingRepository.listConfigs()`/`readForYear()`), so a review answers "which pricing configuration was active for that year, which prices were applied" WITHOUT duplicating any pricing logic — the config is referenced, its grids are read through the existing pricing repository.
- **INV-19c (the review tuple):** for any historical charge the surfaces can always show: the academic year (persisted attribution), the pricing configuration of that year (reference), the original amount (stored `amount_due`), what was paid (`amount_paid` + allocations), what remains unpaid (the INV-4 remaining). This is §15's "amounts are the Finance-tab numbers" rule restated per-year.

### 17.3 The canonical year-history derivation (INV-20)

One canonical read-side engine per platform (the TS reference: desktop `src/domain/calc/ledger/year-history.ts`; consumers render, never re-derive — §15.53a). For one parent, per academic year (ordered by year start):

- **Charges:** every installment attributed to the year, each with label, category, tranche wave, original `amount_due`, paid/pending split, INV-4 remaining, due date, and settlement status — `fully_paid` (with `settledAt` = the payment date that completed it, when derivable from allocations), `partially_paid`, or `outstanding`.
- **Year-end outstanding:** Σ INV-4 remaining over the year's charges **as of the year's end date** (or `now` while the year is open) — the balance the person carried OUT of that academic year. Computed with the same clamped formula as every other surface, at a pinned as-of clock (deterministic; never "now"-drifted for closed years).
- **Carried-forward debt:** the previous year's year-end outstanding that was still unpaid when this year began — the owner's "enrolled in a new year while still owing" figure. It is a PRESENTATION of the prior year's record, never a new balance.
- **Payments made in the year:** payments whose payment-made year is this year (total + list).
- **Cross-year settlements:** allocations whose payment-made year is LATER than the settlement-target year — each with the payment, the year it was made in, the target year, the installment settled, and the amount. These are ALSO visible on the OLDER year's record (the year that RECEIVED the settlement) as "settled later by payments from year X".
- **Students who left while owing / re-enrolled while owing:** flags derived from the year records — a year with year-end outstanding > 0 whose FOLLOWING year has no charges for the person = "left owing"; following year HAS charges = "re-enrolled owing". Derived facts, honestly labeled.
- **Balance evolution:** the chronological event stream (charge events at due date, payment events at payment date) with the running outstanding — the "how their financial state changed from one year to the next" view.

Invariants:

- **INV-20a (no new numbers):** every amount in the year history is either a stored column (`amount_due`, `amount_paid`, `amount_pending`), the INV-4 remaining (§15's formula, same rows), or an allocation row's `allocated_amount`. No surface may re-allocate (ADR-002), re-price (INV-19a), or net differently (§14's reconciliation equation stays available via the bridge on the parent's CURRENT totals).
- **INV-20b (as-of determinism):** closed-year figures are computed at the year's end date; open-year figures at the caller's clock. Same inputs + same clock → identical records (the T-405 purity contract).
- **INV-20c (history is append-only in spirit):** the engine NEVER mutates inputs; a later payment changes the CURRENT-year record and the settlement facts it truly affects (a 2027 payment settling 2025 debt updates the 2025 record's settlement status — because that is what actually happened — while the 2025 year-end outstanding AS OF 2025 stays what it was).
- **INV-20e (the per-year debt-origin breakdown — T-442/UI-323, 2026-09-29):** the year record additionally carries the per-service grouping and the per-payment coverage, both DERIVED (never re-derived client-side — §15.53a):
  - **`serviceBreakdown`** — the year's charges grouped by billable service: the registration FI (tuition, tranche 0 — a FEE, not a tranche, per the T-425 official model), the scolarité tranches (tuition, T1..T3), the transport tranches, and each OTHER service category individually (therapy, canteen, …). Each group carries chargeCount, the tranche waves present, and Σ amount_due / Σ amount_paid / Σ amount_pending / Σ INV-4 remaining over its charges. The groups PARTITION the year's charges (every charge in exactly one group — the presentation answers "exactly what those amounts covered").
  - **`coveredCharges` on every payment made in the year** — the payment's `payment_allocations` rows (the waterfall's actual decisions): charge label, category, the amount, and the SETTLEMENT-TARGET year resolved through the allocated installment's attributed year (INV-18c — the same resolution the cross-year settlement derivation applies; the `allocation.academic_year_id` precedence question remains DATA-056 M2, deliberately not re-decided here). The `coverageBasis` flag is honest: `"allocations"` when the rows exist; `"unavailable"` when they do not (the import-era corpus) — a bounced/refunded/cancelled payment's RETAINED allocation rows are NOT coverage (the CALC-003 fund-class rule).
  - **`outstandingStillOwedNow` per year + `priorYearsStillOwed` on the parent record** — the per-year composition of the prior-years debt: Σ current INV-4 remaining over each year's charges, enumerated per year (Σ entries === the unchanged single aggregate — INV-20a holds; still no new numbers).
  - **Surfaces:** the CRM parent drawer's « Historique par Année Scolaire » section (the « Services de l'année » block, the per-payment coverage lines, the per-year prior-debt chips) AND the Debt Aging drawer's « Par année » tab — the SAME canonical section component mounted on the debt surface (one engine, one rendering component, two surfaces).

### 17.4 Where the calculation lives

- **Reference implementation:** desktop `src/domain/calc/ledger/year-history.ts` (pure, deterministic) + the attribution precedence helpers; pinned by the T-436 multi-year fixture suite (`src/tests/domain/ledger/year-history.test.ts`) covering the owner's exact scenarios (partial payments, carried-forward debt across 2+ transitions, re-enrollment with debt, later-year settlement of older debt, price changes across years, leaving while owing, the attribution-precedence + freeze pins).
- **SQL side:** migration 0127 — the persisted columns + backfill + the canonical write paths stamping them (`collect_and_allocate_payment` recreated: payment year + allocation target year; `upsert_installment_from_import` recreated: the previously-dropped `p_academic_year` wired — DATA-052) + the 0126-recreated `compute_debt_aging_rows` re-based on the precedence (persisted → INV-14) so the debt-aging SQL mirror stays parity-pinned with the TS engine.
- **Platform consumers:** the CRM parent drawer's « Historique par Année Scolaire » section (the per-person year-by-year review), the Debt Aging drawer's per-obligation year facts (now precedence-attributed), and any future statistics/reporting surfaces — all CONSUMERS of the one engine.

## 18. Payment handling after re-enrollment — the target-year billing generation (T-437 / ADR-031, 2026-09-29)

> IMPLEMENTED (T-437, migration 0128 — GitHub issue #18 §7). When a
> re-enrollment is accepted, the new enrollment is connected to the correct
> financial structure for the TARGET academic year automatically — the user
> never re-creates the payment structure manually. This section creates NO
> second financial system: every generated row follows the official T-425
> tranche model, every amount stays client-derived (§15.39b — the canonical
> TS calc engine), and every year fact rides the T-436 attribution (§17).

### 18.1 The generation contract (INV-25)

- **INV-25a (the official model, unchanged):** the generated rows follow the ONE official model (T-425): FI at tranche 0 (when `includeRegistration`), exactly 3 tuition tranches V1/2V/v3 due Sept 15 / Dec 15 / Mar 15, 3 transport tranches when transport applies, NO 4th tranche (the DB CHECK stands). The builder is the SAME wire builder the `register_family_batch` path uses (EXTRACTED to one shared helper — never a second builder); the re-enrollment path calls it with the single continuing student.
- **INV-25b (the target-year pricing):** amounts derive from the TARGET year's pricing configuration (ADR-025: the active config when the target year is current; `readForYear(target)` otherwise). Historical-year prices are never applied to the new year, and the new year's generation never re-prices an old year (INV-19a).
- **INV-25c (the year stamp):** every installment row the re-enrollment writes carries `academic_year_id = <target year>` (the 0127 column — the charge-belonging year, frozen at write per INV-18b). The generation is therefore attributable on every year-aware surface (the Tranches tab's year scope, the §17 year history) with NO date-window ambiguity.
- **INV-25d (one transaction):** the re-enrollment composite (student placement update + billing legs + status flip + ONE audit) commits or rolls back TOGETHER (the `register_family_batch` atomicity contract). A failed generation leaves ZERO rows.

### 18.2 The old-debt separation (INV-26)

- **INV-26a (old debt stays old):** a previous-year obligation's `academic_year_id` (or its INV-14 attribution) is NEVER touched by the re-enrollment — the old debt remains attached to its original year (INV-18c). The re-enrollment generates ONLY the target year's charges; it never carries old balances into the new year's rows.
- **INV-26b (allocation preserves the distinction):** payments continue through the canonical waterfall (oldest-due-date first within the category filter — ADR-023): current-year charges and previous-year debt are settled in the ONE canonical order, and each allocation's settlement-target year (§17.1) records WHICH year's obligation was settled. A payment may settle new-year charges, old debt, or both — the allocation rows are the truth (INV-18d).
- **INV-26c (immediate visibility):** after the re-enrollment commits, the target year's payment plan + pending tranches are immediately visible on every year-aware surface (the parent drawer's Finances tab, the « Historique par Année Scolaire » section, the Tranches tab scoped to the year) — no refresh-migration, no manual re-opening step beyond the normal observable streams.

### 18.3 The add-child leg (the BUSINESS-109 repair)

- The wizard's `presetParent` add-child leg (an EXISTING parent gaining a new child) follows the SAME contract: the billing rows the steps-3/4 devis promised are PERSISTED through the same one-transaction composite (the existing parent is bound by its deterministic identity — never duplicated), with the current-year attribution per INV-25c. A shown devis must never be silently dropped (the DATA-019 convention, extended to this leg).

## 19. The canonical tranche-wave derivations — the per-(category × wave) stats, the POOLED all-categories analysis, and the non-wave summary (T-447, 2026-09-30)

**The module:** `src/domain/calc/payment/tranche-waves.ts` — ONE grouping core feeding THREE public derivations. Every surface that renders per-wave tranche state consumes these (§15.53a: a surface may PRESENT differently, never COMPUTE differently).

### INV-21a — the per-category stats (`deriveTrancheWaveStats`; the T-424 contract, unchanged)

Waves are `(category, trancheNumber)` pairs with `trancheNumber` in 1..3 (T-425: EXACTLY 3 tranches; tranche 0 = the FI registration fee, NULL/unnumbered and out-of-range rows are NON-WAVE rows — excluded everywhere, never coerced). `settledCount` follows `isInstallmentSettled` (INV-4); `remainingTotal` is the INV-4 remaining summed over the wave's rows; amounts round per-row once (the DZD integer domain); `overdueDebtorFamilyCount` counts only families with an unsettled, owing, PAST-DUE row (T-427: a future wave's current balance is "non soldée", never "en retard").

### INV-21b — the POOLED all-categories analysis (`derivePooledTrancheWaves`; T-447 / STATS-401)

The per-wave ALL-category pool — THE calculation the Statistics main wave cards AND the Finance Tranches strip consume (the exact-dinar parity by construction):

1. **Pooled family counts are SET UNIONS** across the wave's categories (a family owing tuition T1 AND transport T1 counts ONCE). Summing per-category counts double-counts — live-proven: 741 distinct families vs 1,054 summed counts on T1.
2. **`pendingTotal` (Σ `amountPending`) is a first-class output** — the mandate's `Total Due = Paid + Pending + Remaining` identity is verifiable at a glance.
3. **The reconciliation identity holds EXACTLY per wave: `dueTotal + overCoverageTotal = paidTotal + pendingTotal + remainingTotal`**, where `overCoverageTotal` = Σ per-row `max(0, paid + pending − due)` (funds beyond the row's due — parent credit ON the row). When it is 0 (the normal case) the identity is the plain form; when it is not, the reconciliation line states it.
4. **`collectedPct` = `round(paidTotal / dueTotal × 100)` — PARITY-001, NEVER clamped** (an over-covered wave reads > 100; the Finance strip's old `Math.min(100, …)` cap silently disagreed with the Statistics rate on the same rows and is retired).
5. **`perCategory` carries the wave's per-category stats** (tuition → transport → others, stable) — the audit trail that no revenue category is silently excluded.
6. **The derivation takes `nowEpochMs` explicitly** (§15.54d — never `Date.now()` inside).
7. Only waves with ≥ 1 row are returned; presentations fill the fixed T1..T3 slots via `emptyPooledWave`.

### INV-21c — the non-wave summary (`deriveNonWaveSummary`; T-447)

The rows the wave model excludes BY DESIGN — grouped by (kind × category) with `kind` = `fi` (tranche 0 — the registration fee, category "tuition") | `unnumbered` ("Année complète", custom schedule lines) | `out_of_range` (legacy pre-T-425 rows). The analysis surfaces them explicitly (FI first) so the coverage is complete and visible — never a silent drop. Waves + non-wave PARTITION the corpus exactly (every row counted once, every dinar accounted once: Σ waves remaining + Σ non-wave remaining = the raw INV-4 outstanding).

### INV-21d — the consumers

- **Statistics (the WaveVelocityCard):** the MAIN T1/T2/T3 grid renders the pooled rows (due/paid/pending/remaining + the reconciliation line + the per-category chips + the phase); the FI « Hors Tranches » section renders the non-wave groups; the per-category detail grid renders the per-category view models (`executive-statistics.deriveTrancheWaves` — the presentation mapper). FI is NEVER presented as part of T1 (§15.65a — presentation must not contradict the billing model).
- **Finance (the Tranches strip):** `installment-schedule-tab.deriveTrancheWaves` maps the canonical pooled rows to the strip's presentation (label/hint/isNextTarget/tuitionPct from `perCategory`) — no pooling math of its own.
- **Android:** the mirror port is a registered follow-up (§10 — the corpus `executive_statistics` + verify_t-338.sql are the cross-platform contract).

## 20. Manual debts — the canonical pre-existing-obligation write path (T-466 / DEBT-102, 2026-10-03)

**The rule:** a manually-recorded pre-existing debt ("this family owes 500 DZD for THIS
reason") is ONE canonical **installments row** — never a ledger-only escape, never a
per-surface structure. The row carries every mandate field: `parent_id` (the debtor
family) · `student_id` (the anchor — NOT NULL by schema; the family stays the debtor)
· `category` (the associated service/fee/purchase) · `label` (the reason — the debt's
own line-item text) · `amount_due` (> 0; `amount_paid`/`amount_pending` start 0) ·
`due_date` (the debt date) · `academic_year_id` (stamped at write time per ADR-30:
explicit code first, else the INV-14 window on the due date) · `status` (starts
`unpaid`) · `source_type = 'manual_entry'` + a deterministic `source_id`
(the reference; the note and external reference live on the twin ledger charge's
description + metadata).

**The non-wave class:** `tranche_number` is NULL on a manual debt (migration 0137 made
the column nullable). A NULL tranche is the documented T-424/DATA-042 NON-WAVE row —
excluded from every wave everywhere, never coerced into wave 1, and outside the 0129
identity index by its own predicate (manual debts never collide with tranche
identities; two manual debts of the same category coexist).

**The write path:** the `create_manual_debt` RPC (migration 0137, SECURITY DEFINER,
staff-gated like the aging surface) writes the installment row + the MATCHING ledger
charge entry (the billing-wire pattern — the account balance and the audit trail
include the new obligation) + the audit row, in one call. The desktop contract is
`InstallmentRepository.createManualDebt` (optional member, the `bulkImportInstallments`
convention; callers surface unavailability honestly — §15.15).

**The unified-data consequence (the architecture):** because every debt surface
derives from the installments table through the existing canonical engines, the
manual debt appears in the Créances summary, the « Suivi des Dettes » aging statuses,
Year Tracking (a non-tuition/non-transport category lands in the year's per-service
group), the Dashboard statistics, the CRM échéancier, and the payment waterfall
(collect allocates by `parent_id + category` — a manual row settles exactly like a
tranche) with ZERO per-surface wiring. There is deliberately no second debt store.

**Invariants:** INV-4 (the remaining is the same clamp) · INV-18b (the year stamp is
frozen at write time) · the label ≥ 3 chars and the amount > 0 are enforced at the
RPC (and mirrored in the desktop modal's schema). Credits are the OPPOSITE operation
and stay on the account-adjustment path (`adjust()` with a negative amount) — the
manual-debt modal creates obligations only.

## 21. Per-tranche amount adjustment — the canonical individual-amount write path (T-510 / DEBT-105, GitHub issue #31, 2026-10-13)

**The rule:** editing what a family owes for ONE specific tranche is ONE canonical write path — the
`adjust_installment_amount` RPC (migration 0152, APPLIED LIVE — the 0137 create_manual_debt conventions:
SECURITY DEFINER, staff-gated [super_admin / financial_officer / support_staff], tenant-scoped, the
FOR UPDATE row lock serialising concurrent adjustments on the same tranche). The input's
`p_new_amount_due` is the tranche's **NEW TOTAL due — an absolute amount, never a delta** (the issue's
explicit-meaning mandate; the UI labels it « Nouveau montant dû TOTAL … PAS un ajustement à
additionner »). The desktop contract is `InstallmentRepository.adjustAmountDue` (the optional-member
convention; the Supabase twin is a THIN client — payload + the canonical-mapper read-back; the mock
twin applies the same semantics through the createAdjustmentEntry/appendAudit factories).

**The three atomic writes (one call):**

1. **The installments row** — `amount_due := p_new_amount_due`, the status re-derived (§21.1 below),
   `paid_date` stamped only when becoming paid (the 0115 waterfall convention — a re-opened tranche
   keeps its historical settlement date). ONLY the intended row — never a sibling.
2. **The ledger adjustment entry** — the signed DELTA (`new − previous`) on the tranche's OWN account
   (`parent:{id}:category:{cat}:student:{student}` — the live charge convention), append-only. This
   preserves **the T-103 invariant** (Σ installments due == Σ charges + Σ adjustments, per family) BY
   CONSTRUCTION — the account-level and tranche-level balances cannot diverge through this path (the
   issue's consistency mandate). A decrease is the **remise class** (a negative adjustment — exactly
   the Excel import's discount semantics); an increase is the **majoration class** (CALC-001:
   penalties do not exist).
3. **The audit row** — `installment.amount_adjusted`: the before/after amounts + statuses + the
   amounts paid/pending + the resulting account balance + the resulting family Σ installments due +
   the actor + the reason + the timestamp (the issue's auditability mandate).

**The guards (fail-closed, before any write):** `p_new_amount_due >= 0` (the 0007 CHECK; 0 = the
full-waiver edge — the settled class) · the reason >= 3 chars (the BUSINESS-003 audit mandate) · the
row must exist in the tenant scope · **the delta <> 0** — the NO-OP GUARD: a repeated save of the SAME
value is rejected, so an applied adjustment can never be double-applied (the issue's
"repeated saves without duplicate adjustments or double application").

**The status re-derivation (§21.1 — the 0115 waterfall predicates + ADR-033, deterministic):**

| Priority | Condition | Status |
|---|---|---|
| 1 | `amount_paid >= new_amount_due` | `paid` (INV-4: cleared funds cover the new due) |
| 2 | `amount_pending > 0` | `pending_clearance` (uncleared funds in flight) |
| 3 | `amount_paid > 0` | `partial` |
| 4 | due date past | `overdue` (ADR-033) |
| 5 | otherwise | `unpaid` (ADR-033) |

⚠ **The pending-over-partial priority is REQUIRED** (T-510 discovery): the waterfall's own status is
write-order-dependent (the last allocation's cleared-ness decides between 'partial' and
'pending_clearance'), so a re-derivation is deterministic and honest ONLY under this priority — a row
with uncleared funds in flight is 'pending_clearance' regardless of its partial cleared funds. Both
the SQL RPC and the mock twin implement this exact order; the t-510 suite pins it.

**The over-covered case (§21.2 — the issue's "handle paid, partially paid, unpaid, and overpaid
tranches correctly" + "explicitly handle adjustments affecting already-paid or allocated amounts"):**
when `new_amount_due < amount_paid + amount_pending`, the change is ALLOWED and never silent — the
result carries `overcovered: true` + the `excess` (paid + pending − new due); the status becomes
`paid` (the INV-4 predicate), the canonical remaining clamps to 0, and **the excess is NEVER moved**
(no payment row rewrite, no allocation move, no tranche-to-tranche transfer, no payment history
rewrite — the issue's "do not silently move payments between tranches"). The ledger delta lands on
the tranche's account, so the account replay shows the over-coverage exactly like the reconciled
historical corpus class (DATA-009's documented "balance = −excess is already exact" semantics). The
compensations remain the owner's separate, explicit decisions: a canonical LIFO refund
(`revert_payment_allocation`) or an account-level credit (`adjust()` with a negative amount).

**The account-level relationship (§21.3):** the pre-existing `adjust()` path (the account-level
ledger correction) and this per-tranche path are COMPLEMENTARY, and their scopes are now stated
explicitly in the UI (the issue's "If an account-level adjustment is supported, show clearly how it
affects tranche amounts; do not silently redistribute it"): the account-level adjustment moves the
ledger balance ONLY — it never changes any tranche's amount due and is never redistributed among
tranches; the per-tranche amounts are edited tranche by tranche through this path, each with its own
reason and its own audit + ledger entry.

**Invariants:** INV-4 family (the remaining formula, the clamping, the settled predicate) · the
T-103 reconciliation (the delta lands on both sides) · INV-1 (the ledger stays append-only — every
adjustment is a NEW entry, nothing is rewritten) · ADR-033 (the status vocabulary) · the payments,
payment allocations, pending payments, credits, discounts, and historical transactions are NEVER
touched by this path (pinned by the t-510 suite's scenario 6 + 11).

## 22. Payment conflict & similarity detection — the explainable, never-automatic comparison (T-638 / FIN-115 / ADR-038, 2026-11-29)

**Rule:** payments without unique identifiers are compared by the ONE canonical engine
(`src/domain/calc/payment/payment-conflict.ts`) over ten attributes together (student id,
student name identity, family, amount, date-with-proximity, category, academic year,
installment link, receipt, import source cell, method). Every attribute yields an explicit
match / near / differ / **missing** verdict; the seven evidence weights sum to 1.00 and the
certainty is the weighted agreement — a missing attribute contributes ZERO, so missing
information REDUCES certainty and never establishes identity. Classification is nine fixed
precedence rules (`confirmed_duplicate`, `high_confidence_duplicate`, `possible_duplicate`,
`possible_partial_split`, `possible_correction`, `tranche_balance_discrepancy`,
`conflicting_information`, `insufficient_information`, `distinct`), each reason naming the
rule, the matches, the differences AND the gaps.

**The 5,000 + 5,000 = 10,000 rule:** equal amounts that TOGETHER cover a KNOWN expected
obligation while neither covers it alone classify `possible_correction` — with BOTH readings
named (a mis-keyed amount completed, or two planned installments). Never a duplicate class,
never an assumption. Unequal parts summing to the obligation classify `possible_partial_split`.
Without a KNOWN expected amount no obligation class is invented.

**Consumers:** (a) the financial auditor's near-miss lanes (`runWebhookDiagnostics` check 3b —
manual payments included, skipping every pair the legacy exact-tuple/shared-receipt lanes own);
(b) the workbook-import dry run (`analyzeImportPaymentConflicts` — the SAME shared ETAT
derivations the commit path uses; the idempotent re-import = same source cell + same amount vs
an EXISTING payment is counted, never warned; the commit is gated on an explicit, audited
acknowledgment when anything requires review).

**The review lifecycle** (migration `0009_payment_conflict_reviews`): one CURRENT decision per
(tenant, finding) — reviewed / deferred / confirmed_distinct / confirmed_partial /
confirmed_correction / confirmed_duplicate — with actor, note, implicated payment ids and an
evidence FINGERPRINT. A decision suppresses its finding ONLY while the fingerprint matches;
changed financial data re-opens it (`Données modifiées depuis l'examen`). Every decision writes
a `payment.conflict_review` audit-log entry.

**Invariants:** NEVER auto-merge/delete/overwrite/modify an uncertain record — the correction
rides the payment drawer's EXISTING authorized workflows; refunded/cancelled records are
excluded from pair candidates (already corrected); cross-family pairs are never candidates;
the certainty is an explanatory indicator, never a proof (worded so in every finding);
candidate generation is anchor-pruned (same amount / shared receipt / shared source cell /
shared known obligation) so large families compute no dead pairs.


## Auditor evidence safeguards (Session 76, T-612/T-613)

The read-only Auditor resolves a charge through compatible identity evidence and exactly one obligation candidate. Several year/wave candidates remain unverified; no array-order, matching-amount or receipt similarity guess establishes the link. Active charges through different canonical aliases of the same obligation are reviewed together; reversed originals are not active duplicates. Repeated unresolved source identities retain their separate duplicate signal.

Carried debt is distinct from this year's agreed price. A unique same-run DETTES/DEVIS_ANNUEL source pair may explain a schedule only with exact, same-subject/family and single-year decomposition. It does not establish the carried debt's original year or authorize a write. Automatic Excel alignment notes record an algorithmic adjustment, not a negotiated agreement. Source arithmetic inconsistencies and potential financial losses are separate assertions: an erroneous cached receivable formula does not by itself prove money lost.
