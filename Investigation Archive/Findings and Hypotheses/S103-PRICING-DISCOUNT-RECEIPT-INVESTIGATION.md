# S103 · Pricing matrix, negotiated reductions and payment-receipt investigation

**Session 103 · 2026-12-14 · Desktop 60d7b9c · Website f7a4cae · read-only investigation**

Mandate: the owner's Session 102 clarification and the ZAI brief §1. Establish how the
Settings price matrix, the negotiated reduction, the discount controls and the actual
payment receipts currently work BEFORE changing any discount behaviour. No discount
policy was changed and no new discount feature was added by this investigation.

Evidence: source inspection of the Desktop paths below, the real workbooks
(`Excel/Suivis clients  2026_2027.xlsx`, `Excel/2027-2026.xlsx`), the workbook
inspection CSVs, a disposable local PostgreSQL (PGlite 18.7, canonical migrations,
RLS intact) loaded with the real expanded ETAT workbook (19/19 integration checks
passed before the inspection), and a generated payment-receipt PDF whose text was
extracted and read. Numbers in this document were produced by the commands recorded
in `docs/recovery/evidence/session-103/` (to be committed with the code increments).

## 1. Where the price matrix lives and what it changes

| Surface | Path | Observed behaviour |
|---|---|---|
| Settings → Tarification | `features/settings/pricing-tab.tsx`, `features/settings/pricing/*` | Six cards: tuition (14 grades × 3 tranches + FI), transport (28 destinations), fees, complementary services, **Remises**, additional services. |
| Per-year bar | `features/settings/pricing/pricing-year-config-bar.tsx` | Lists each academic year that has a configuration; creates a new year (optionally cloned from the active one); activates a year behind a confirm dialog; previews a non-active year read-only. Exactly one config is active per tenant (migration 0117 partial unique index). |
| Permissions | `Permission.ManagePricing` (`core/rbac/permissions.ts:95`) | Viewing the tab requires ViewFinancials or ManagePricing; every edit control is disabled without ManagePricing (super_admin by default). FinancialOfficer can view, not edit. |
| Database | `pricing_configs`, `grade_level_tuition`, `transport_destinations`, `discounts`, `complementary_services`, `additional_services` | The 2026-2027 seed matches the workbook matrix (14 tuition rows, 28 transport rows, 5 discounts, 3 complementary, 7 additional). The local import tenant has no `pricing_configs` row of its own until a clerk creates/activates one. |
| Charge effect | `infrastructure/supabase/repositories/registration-billing-wires.ts:133` | `effectiveConfig = basis.academicYearStartYear === 2026 ? pricingConfig : null`. The active config's `registrationFeeByGrade` and `tuitionByGradeLevel` override the REAL matrix **only for 2026-2027 registrations**. For 2027+ (era B) the global config is deliberately ignored; the year-scoped config lane (T-587/ADR-025) is not wired yet. |
| Transport effect | `domain/calc/pricing/devis.ts` (`computeStudentDevisPlan`) | Transport is priced from `basis.transportMatrix` (the REAL matrix), **not** from `transport_destinations`. Editing a transport price in Settings therefore does not change a new registration's transport charge. This is a real wiring gap, not a display issue. |

## 2. The Remises card is a catalogue, not a charge control

- `features/settings/pricing/discounts-card.tsx` renders the rows returned by
  `repos.pricing.observe()` and exposes **add** and **remove** only. There is no
  enable/disable switch and no inline edit.
- `SupabasePricingRepository.removeDiscount` performs a hard `DELETE` by id
  (`supabase-pricing-repository.ts:898`). `is_active` is read but no UI path ever
  sets it to false. The seed's three fictional rules are inactive only because the
  seed inserts them that way.
- `addDiscount` stores `Math.abs(input.amount)` and always `applies_to: "total"`.
  The card's hint tells the clerk to enter a negative fixed amount, but the sign is
  discarded: entering `-10 000` or `10 000` stores the same `10 000`. The read side
  negates `fixed_amount` back for display.
- **No production charge path reads `config.discounts`.** `computeFamilyDevis`
  calls `evaluateAllSystemDiscounts` with the constant `SIBLING_PER_CHILD_AMOUNT`
  (5 000 DZD) and `EARLY_ANNUAL_RATE` (5 %); `findDiscountByCode`,
  `computeSiblingDiscount` and `applyDiscount` are exported but have no production
  callers. Consequence: adding, removing, increasing or decreasing a row in the
  Remises card has **no effect on any quote, registration, installment or balance**.
  Changing the `sibling_fixed` amount in the catalogue does not change the suggested
  sibling reduction.

## 3. The negotiated reduction (Remise négociée)

| Question | Answer |
|---|---|
| Where | CRM → Inscription groupée, step 2, per student: `Remise négociée (DZD)`; plus `Devis au prix affiché` (apply vs sticker exception). The re-enrollment modal (`features/crm/re-enrollment/re-enroll-modal.tsx`) has its own remise field and reuses the same engine. |
| Scope | One student, one registration (one academic year). Never family-wide or school-wide. |
| Before submission | Freely editable. The input strips non-digits, so blank and 0 both mean no reduction; a negative value cannot be typed. Increasing or decreasing before saving simply changes the preview. |
| Effect | `devis = FI + scolarité + transport − remise`, and the remise is deducted from **tranche 1 (V1) only**, clamped at zero. In era B (2027+) V1 contains the FI, so the reduction still lands on V1. |
| Sticker exception | `Devis au prix affiché` records the remise but does **not** subtract it from the annual devis; it is still subtracted from V1. |
| After posting | There is no UI to change the original remise. `features/financials/tranche-amount-edit-modal.tsx` adjusts a **tranche amount** with a mandatory reason (≥ 3 characters), a signed ledger adjustment and an audit row; that is a tranche adjustment, not a discount change. It refuses the over-covered case (new amount below paid + pending) and never moves existing payments. |
| Where it is visible | Wizard preview (per-student `Remise négociée` line), ledger entry metadata (`remise`, `remiseAppliedToDevis`), the registration audit. It is **not** rendered on the payment receipt or the family statement (see §5). |

### 3.1 A confirmed internal inconsistency (sticker mode)

`computeFamilyDevis` computes `subTotal = totalFi + totalTuition + totalTransport − totalRemise`
(`domain/calc/pricing/devis.ts:469`), while a per-student quote in sticker mode keeps the
full sticker price. With 100 000 DZD scolarité and a 5 000 DZD remise on one student:

- per-student `devis` = 105 000 DZD (remise recorded, not deducted);
- family `subTotal`/`grandTotal` = 100 000 DZD (remise deducted anyway);
- the two views disagree by 5 000 DZD.

This only affects the sticker exception (the workbook's two SEDIKI rows). It is a
presentation/consistency defect in the family review, not a charge error: the persisted
installment plan is 100 000 DZD once either way. It is recorded here for an owner
decision; it was not changed.

## 4. Sibling, early-payment and combined reductions

- **Sibling suggestion**: 5 000 DZD per additional child, computed from the child's
  position in the wizard list. It is a **display-level line only** — the family
  subtotal does not subtract it, because the workbook's negotiated remise already
  contains the sibling component. Subtracting it again was the historical
  double-discount defect (DUP-001), now prevented.
- **Early annual payment**: 5 % of Σ scolarité (FI and transport excluded) when every
  student pays `full_annual` and the payment date is on or before 30 June of the
  academic-year start year. Also display-level; the plan uses the fixed tranche
  stickers. The Devis sheet formula is `=+SUM(F15:F26)*0.05`.
- **Combined**: a manual remise plus the sibling/early lines can be displayed
  together, but only the manual remise changes the installment amounts. There is no
  double deduction and no negative charge: V1 is clamped at zero.
- **Excel**: column J is REMISE and column L (DEVIS ANNUEL) is already net of J. The
  importer deliberately does **not** post a second remise adjustment
  (`repository-adapter.ts:1881-1890`, the T-105/DATA-010 fix); it rebuilds the net
  tranches with the remise on V1. Re-import is idempotent.

## 5. What the actual payment receipt and reprint show

A controlled receipt was generated for a 95 000 DZD net tuition payment (the
100 000 DZD scolarité − 5 000 DZD manual reduction case, all other components zero).
The extracted PDF text contains, in order:

- `REÇU DE PAIEMENT`, receipt number, date, status, reference, `Encaissé par`;
- `PAYEUR` (name, code, phone);
- `DÉTAIL DU PAIEMENT`: `Paiement comptoir`, method, `Scolarité`, `95 000`;
- `TOTAL PAYÉ 95 000`;
- `AFFECTATION / COUVERTURE`: `Tranche 1 95 000`, `Par tranche : T1 95 000`,
  `Payé maintenant 95 000`, `Total attendu 95 000`, `Payé à ce jour (famille) 95 000`,
  `Prix justifié (net) 95 000`, `Reste à payer 0`, `Année scolaire : 2026-2027`;
- status banner, signature line, footer.

There is **no** `Total avant remise`, no `Remises appliquées`, no gross/reduction/net
breakdown and no mention of the negotiated reduction anywhere on the receipt. The
reprint paths (`receipts-tab.tsx`, `payment-detail-drawer.tsx`) call the same
`generatePaymentReceiptPdf` with the same coverage, so the reprint is identical.
The family statement (`account-statement.ts`) shows `Prix justifié (net)` and
`Reste à payer`, also without a reduction line.

The payment dialog's `Total avant remise` / `Remises appliquées` block
(`unified-payment-modal.tsx:838`) is rendered only for `single_item` contexts whose
line items carry a positive `discountAmount`. The only production callers that build
such line items are the therapy and club quotes, and all of them pass
`discountAmount: 0`. Tuition payments use `installment_tranche` with empty line items,
so the block never appears. A conditional dialog block is therefore not evidence of
receipt visibility.

## 6. Actual payment receipts in the data

The real expanded ETAT import produced 2 198 payments totalling 162 713 000 DZD,
with receipt numbers of the form `IMP-<student uuid>@<year>-V3` (import provenance),
not `REC-YYYY-NNNNNN`. Counter payments receive the sequential `REC-` number inside
`collect_and_allocate_payment`. Receipts are generated client-side on demand; the
database does not store PDF bytes. No `discount_applications` rows exist (0), and no
ledger row carries a `remise` metadata key in the imported data — the imported
workbook carries the reduction inside the net tranche amounts, not as a separate
adjustment.

## 7. Answers for the owner (plain language)

- **Increase or reduce a reduction**: only the negotiated per-student `Remise négociée`
  in the registration wizard (and the re-enrollment modal), before posting. After
  posting, the original reduction cannot be changed; a tranche amount can be adjusted
  with a mandatory reason and an audit trail.
- **Turn a reduction off**: there is no on/off switch. The Remises card only adds or
  deletes catalogue rows, and those rows do not affect charges. To remove a
  negotiated reduction before posting, set the field to 0 or blank. After posting,
  use a tranche adjustment with a reason.
- **Inspect a reduction**: the wizard preview, the ledger metadata and the registration
  audit. The payment receipt and family statement show only net amounts; they do not
  itemise the reduction.
- **Scope**: one student, one year. There is no family-wide or school-wide reduction
  control in the current application.
- **Receipt**: the receipt proves the amount paid and its allocation; it does not show
  the gross price, the reduction or the net price as separate lines. The same is true
  of the reprint and the family statement.

## 8. What this investigation did NOT establish

- Whether the institution has configured a price matrix for every academic year. The
  local import tenant has no `pricing_configs` row; the 2026-2027 seed matches the
  workbook, and no 2027-2028 configuration was available to inspect. A positive
  per-year read test is the next engineering step.
- Whether the school intends the sticker-mode family subtotal to differ from the
  per-student quote (§3.1). This needs an owner decision; the code was not changed.
- Whether the transport prices edited in Settings are meant to affect new
  registrations. Today they do not; only the REAL matrix is used. This is recorded as
  a wiring gap for a separate decision.
- A real discounted counter-payment PDF from a production receipt. The controlled
  local example above is the evidence; no production receipt was opened.

## 9. Commands and artifacts

- Workbook variants and totals: `python3 docs/recovery/evidence/session-93/variants.py /tmp/zai-etat-variants`
  and `python3 docs/recovery/evidence/session-92/check-workbooks.py` (both exit 0;
  1 139 named rows / 5 620 numeric cells for the expanded workbook, 390 / 2 063 for
  the legacy workbook).
- Real import baseline: `LOCAL_PG_REUSE=1 LOCAL_PG_PORT=55499 ETAT_ORIGIN_CENSUS=1
  ETAT_VARIANTS=/tmp/zai-etat-variants npx vitest run
  src/tests/integration/real-excel-import-local-pg.test.ts` — 19/19 passed
  (277.81 s).
- Pricing tables and payment census: `scripts/inspect-pricing-db.mjs` (outside the
  repository; the queries are reproduced in §1 and §6).
- Receipt probe: a temporary `npx tsx` script calling `computeStudentDevisPlan`,
  `computeFamilyDevis` and `generatePaymentReceiptPdf`, extracted with the
  repository's `src/tests/_helpers/pdf-text.ts`. The script was removed after the
  run; the assertions are being added as regression tests in the next increment.
