# Session 72 Report — the G-DETECT-1/2/3 acceptance gates (the import-form payment identity: three false-positive classes dead) + the TEST-508 time-bomb defuse

**Date:** 2026-12-01 · **Agent:** Z.ai autonomous engineering agent (GLM) · **Base:** clean clone at `9361f42f` (Session-71's HEAD), branch `main`, incremental verified pushes (never force-push). Website repo cloned clean, verified UNTOUCHED. Zero remote Supabase traffic (the §15.4/OPS-015 discipline held: every test, build, and gate run against the local offline tree).

## Scope selection (Step 1)

The Session-71 closeout's queue head named the four G-DETECT acceptance gates first. The session registered tasks 1-3 (G-DETECT-1/2/3) BEFORE code (`2ae165b4`) and delivered all three; G-DETECT-4 (the light theme + exports pass) is honestly QUEUED as the Session-73 queue head — tasks 1-3 consumed the session's bounded scope (one engine module reworked, three gate suites authored, one discovered test defect fixed).

## The measurement that opened the gate (the probe no one had ever run)

No test had EVER pointed the FULL detector at a clean import of the real workbooks — the integration suites verified the import, the domain suites verified the engine with synthetic fixtures, and the intersection was blind. The G-DETECT-1 measurement probe (a fresh per-workbook in-memory bundle through the canonical ImportEngine, then `runWebhookDiagnostics` over the imported streams) found the detector walling false positives on EVERY clean import:

| False-positive class | OLD workbook (Suivis clients 2026_2027) | NEW workbook (2027-2026) | The engine's false claim |
|---|---|---|---|
| `confirmed_mismatch:pay-no-ledger` | **891** (every payment) | **2 198** (every payment) | « Paiement sans écriture de grand livre — invisible pour tout solde » |
| `duplicate_event:dup-tuple` | **114** | **182** | « la signature d'un événement rejoué » (equal tranche amounts on the shared anchor date) |
| `date_semantic_conflict:pay-future` | **273** | **735** | « Des espèces ne peuvent pas être encaissées à une date future » (the period anchors) |

The real App shows these same walls after a real import — the gate exists precisely to force this dialogue.

## Task 1 — G-DETECT-1 (§16.3): zero false-positive findings per real workbook INDIVIDUALLY (`abebd8b7`)

**The root cause:** the engine predates the T-421 deterministic import receipts — its payment identity never learned the import form's own conventions. Three bounded increments in `webhook-diagnostics.ts` (no signature change, the pure-function contract intact):

1. **Check 1 — the import-stem twin resolution.** `importPaymentStem(p)` parses the T-421 receipt `IMP-{studentId}-{field}` (the field constants are dash-free — FI, V2, V2_ALT, V3, T1..T3, PSYn, ORTHn, SEPTEMBRE, DECEMBRE, MARS, REGLEMENTS_DETTES, COURS_SUP, LIVRES, CLUB, SORTIES — the receipt's LAST dash separates the field); the context indexes `type="payment" AND sourceType="bulk_import"` entries by sourceId (the form-C stems `{studentId}:{FIELD}`); the twin resolves through the stem when the canonical `sourceType="payment"` twin is absent. NO twin in EITHER form keeps the genuine partial-write finding (a real import defect the check must keep catching); the (a) evidence line names both forms; the (b)/(c)/(d)/(e)/(f) consistency checks then run against the import twin exactly as against a canonical twin (amount, parent, status, sign — all reconcile by construction).
2. **Check 3b — the (student, FIELD) obligation identity.** The duplicate judgment's subject partition becomes `importPaymentStem(p) ?? p.studentId ?? NULL`: two DISTINCT fields are two DISTINCT deterministic obligations (the `(sourceType, sourceId)` uniqueness contract already forbids a same-stem duplicate; each payment's own reconciled finding carries its twin traceability); the SAME field twice with distinct receipts stays the genuine duplicate it is. The sibling predicate is re-based on TRUE student ids (`new Set(group.map(p => p.studentId))`) — an import group of one student's two fields is NOT a sibling set; `importSubjectLabel` renders the field in the genuine-duplicate label (« champ d'import V2 »).
3. **Check 2 — the period-anchor projection exemption.** An import-form payment's `collectedAt` is the documented PERIOD ANCHOR (Sept/Dec/Mar of the academic year), not a claimed collection timestamp — the « espèces ne peuvent pas être encaissées à une date future » claim is FALSE for these rows by the import's own convention. The lane exempts them; the t-511 pin's NON-import row keeps the finding; the as-of-balance protection stays with the recon lane (the t-511 scenario's interplay).

**The explored-and-REVERTED path (recorded as a lesson):** a candidate-generation guard in `payment-conflict.ts` (skip pairs with distinct import source cells) broke the t-638 import-preview pin — « the same student carrying V2 AND SEPTEMBRE (the same tranche 1 twice) → a high-confidence duplicate ». Distinct source cells are NOT proof of distinct obligations; the OBLIGATION identity is what the duplicate judgment needs (the check-3b subject partition delivers it for the audit lane). The guard was reverted; `payment-conflict.ts` is byte-untouched at HEAD.

**The harness lesson:** the probe's own stub initially stamped `collectedAt: now` (violating the documented `CollectPaymentInput.collectedAt` contract — « the repository uses now() ONLY when omitted ») and manufactured 8 phantom near-miss conflicts (all pairs collapsing onto the run date). The shared harness `src/tests/_helpers/g-detect-bundle.ts` honors the contract; the 8 conflicts vanished — a harness fix, not an engine fix.

**The gate suite (6/6):** workbook byte-size pins (213,689 / 558,443 — the §17.3 pins); each workbook imports into its OWN fresh bundle (no combined-run masking); the census assertions — ZERO confirmed_mismatch / duplicate_event / unjustified_amount / date_semantic_conflict; the true-anomaly allowlist by family name (OLD: BENHASSEL's ×2.3 « legitimate_large » devis note; NEW: BENADOUDA + TASLGHOUA + OUAGED's price outliers + the S47 import-warning family with the ZIREG LEA negative control); the honest-degradation classes ONLY (`unverified:recon-nosrv` 253/741 + `unverified:price-noconfig` ×1 — every unverified id must start with one of the two documented prefixes); determinism (the same bundle audits identically). RED proof: the git-stash round-trip fails both gate tests on the pre-change engine.

## Task 2 — G-DETECT-2 (§16.3): the adversarial planted-error corpus (`abebd8b7`)

The suite (7/7) plants each mandated class ONE AT A TIME, in isolation, over the real-workbook-clean baseline (the OLD bundle — the plants are pure input fixtures; the engine is pure):

| Plant | The tamper | The required attribution | The drift guard |
|---|---|---|---|
| underpayment | payment.amount − 4 321 (unique — no tuple collisions) | `confirmed_mismatch:pay-amt` (+4 321 quantified) | +1 confirmed_mismatch ONLY |
| overpayment | payment.amount + 5 321 | `confirmed_mismatch:pay-amt` | +1 confirmed_mismatch ONLY |
| duplicate payment | the same receipt registered twice (new id) | `duplicate_event:dup-receipt` (critical) | +1 duplicate_event ONLY |
| devis mismatch | one tranche's `amountDue` → 2 000 000 (a non-BENHASSEL student) | `outlier_review:price-outlier:<studentId>` | +1 outlier_review ONLY |
| orphaned allocation | an allocation referencing a nonexistent payment | `confirmed_mismatch:alloc-nopay` | +1 confirmed_mismatch ONLY |
| wrong academic year | an FI payment re-dated into a year whose catalog contradicts it (two internally-consistent per-year catalogs supplied) | the `price-fi-pay` lane, evidence naming the WRONG year's own catalog | exactly one new actionable finding, the planted payment's |
| tampered ledger amount | the import twin's amount tampered toward zero | `confirmed_mismatch:pay-amt` (the ledger-side variant) | +1 confirmed_mismatch ONLY |

The drift guard (`assertOnlyPlantDrift`) asserts the planted census differs from the baseline ONLY through the plant's own class — zero collateral false-positive drift. The wrong-year plant is the year-aware price lane's live proof (the payment conforms in its own year; re-dated, it is caught against the WRONG year's catalog — the G-DETECT-3 axis-1 behavioral companion). RED proof: the suite's beforeAll fails on the pre-change engine (the baseline's confirmed_mismatch = the measured 891).

**The mapping discovery:** the price lane judges each student's imported TRANCHE SCHEDULE (the installments stream — the devis's expression), NOT the ledger charge amounts; the devis-mismatch plant therefore tampers an installment's `amountDue` (the first plant version tampered the DEVIS_ANNUEL charge and produced nothing — the census suite's documentation records the correct seam).

## Task 3 — G-DETECT-3 (§16.3): the canonical-bases census — verify + close (`abebd8b7`)

The census suite (16/16) verifies the five mandated axes AT HEAD with source-scan pins + cited behavioral suites (which run in the same battery — checkable citations):

1. **Year-attributed pricing:** both year inputs declared; the INV-18a attribution imported from debt-aging and defined ONLY there (the whole-tree scan — no second implementation); the `priceBasis` census exposed; the behavioral pins in t-529's T-587/T-612 controls + G-DETECT-2's wrong-year plant.
2. **The autiste schedule LIVE:** REAL_TUITY_AUTISTE/REAL_FI_AUTISTE consumed by the engine, exported by the matrix, detected from the RECORDED class name (`isAutisteTrack(record.classe, record.option)`) — never guessed, never the grade matrix.
3. **The INV-4/DUP-040 predicates:** `installmentRemaining` implemented ONCE (queries.ts — the analytics twin verified as the documented DELEGATING wrapper calling `canonicalInstallmentRemaining`, its header pinning « never a second implementation »); `detectPaymentConflicts` defined once and consumed by exactly the three documented lanes (the engine, the import preview, itself); the legacy exact-tuple lane kept as the documented strict subset.
4. **ONE debt basis:** the debt-aging evaluation clock + t-517's as-of partition (the status-strict/conservative controls) + Session-69's t-arch052 mock-aging controls — cited and present.
5. **The tenant-scoped un-truncated reads:** `read_reconcile_inputs` in the Supabase twin + migration 0003's tenant-scoped RPC + the keyset fallbacks; t-591 cited (the behavioral pin).

NO engine change was needed for any axis — the census verified and closed; a failing axis would have been a defect card (none fired).

## The discovered defect — TEST-508: the t-596 month-boundary time bomb (`84092afc`)

The battery's features chunk failed `t-596-numbers-equal.test.tsx` — **on the UNTOUCHED engine** (the git-stash round-trip isolated it from this session's engine change): the fixture hardcoded PAY_1/PAY_2 in November 2026 while `monthlyRevenue` derives the current month from the real clock → the exact 55 000 pin failed on 2026-12-01 (the bomb's first fire date; the Session-71 battery ran on 2026-11-30 and passed). The numbers-EQUAL property itself was never broken (both surfaces derive together — the defect is the absolute month pin). A SECOND bomb in the same fixture: INS_B's fixed 2026-12-15 due date flips its « à échoir » status to overdue on that date, breaking the 265 000 overdue pin two weeks later. Registered in the problem-registry BEFORE the fix; the fix makes the time-relative facts ride the RUN's clock (PAY_1/PAY_2 in the run's current month; INS_B due now+30d); the Sept-2027 academic-year horizon honestly recorded, NOT silently fixed. The fixed suite passes 3/3 on the bomb's first fire date.

## The verification lane (all local offline, zero remote egress)

- **The gates:** G-DETECT-1 6/6 · G-DETECT-2 7/7 · G-DETECT-3 16/16 · t-596 3/3 — with RED proofs on record for every suite (git-stash round-trips against the pre-change engine).
- **The neighborhoods:** domain/payment 328/328 (includes the census suite); the pinned t-511/t-528/t-529/t-638 controls 121/121; integration + financials + reconcile 337/5-skips; features+app+ui+shared 1,343/1,343; infrastructure+integration 1,810/5-skips; cross-platform+rbac+security+performance 1,745/1,745.
- **The full battery in 4 chunks: 404 files (403 passed / 1 skipped), 6337 tests — 6332 passed / 0 failed / 5 existing live skips** (Session-71 6303 + 29 measured — the three new gate suites; the accounting is exact).
- Renderer tsc 0; `vite build` 26.01 s; targeted eslint 0 errors with the NEW FILES warning-free (the 9 initial stub warnings eliminated by honoring the interface signatures with fewer parameters — the TS parameter-bivariance idiom); `check:migrations` +0 (the chain unchanged at 11 files).
- **Honest limits (TESTED, not VERIFIED):** no packaged Windows .exe execution and no rendered Chromium matrix this session (the standing owner-gated residual); the 0006..0011 live-apply window unchanged (owner-gated, OPS-015); no Layer-2 equivalence rerun (no shared contract changed — the detector is a pure consumer); no Website battery rerun (no shared contract changed); G-DETECT-4 + T-613's light-theme remainder NOT started (queued).

## Boundaries honored

No SQL/migration/RLS change; `payment-conflict.ts` byte-untouched (the explored guard REVERTED); the import engine byte-untouched (the false positives were ENGINE defects, fixed in the engine — the workbooks are forensic evidence, never edited); the read-only charter and the pure-function contract of the engine preserved; the Website repo untouched; zero remote Supabase traffic.

## What the owner should know

1. **The inspector's findings after a real import are now trustworthy** — the three false-positive walls (every-payment « sans écriture », the equal-tranche « doublon », the anchor-date « futur ») are dead, and the gate suite pins them dead against the real workbook bytes.
2. The remaining census on a clean import is exactly: the real data's OWN anomalies (the allowlist — OUAGED's ×9.5 devis, TASLGHOUA's dettes>devis, BERDAI's créance invariant, HEROUA/KHALEF's twin rows, the BENHASSEL/BENADOUDA large-devis notes) + the two honest-degradation classes (no price catalog → one coverage finding; no DebtSummary stream → the per-parent « solde serveur non disponible » posture — the app supplies DebtSummary from the page's streams, so in the real App this class appears only before the debt engine runs).
3. The queue head for Session 73: G-DETECT-4 (the inspector/console full-light theme + the ≥ 100-row WinAnsi-safe exports) + the bounded `read_reconcile_inputs` students-projection increment.
