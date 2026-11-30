# Handoff — Session 71 → 72 (2026-12-01)

**Written by:** the Session-71 closeout run (Z.ai/GLM). **For:** the next execution session. **Read FIRST:** `docs/recovery/session/next-task.md` (the queue head), `docs/recovery/session/SESSION-STATE.md` (Session-71 final state), `docs/recovery/task-registry.md` (the Session-71 cards — all RESOLVED-TESTED).

## What now works (verified at HEAD `32437802`, local offline)

- **Check 7bis is YEAR-AWARE:** every FI encaissement and registration charge attributes to its academic year (the canonical INV-18 payment precedence + the INV-14 charge-date rule) and is judged against THAT year's own catalog — the ACTIVE config is the documented fallback, the grade is the grade AT TIME OF RECORD, each finding carries its « Base tarifaire » evidence line, a year without any catalog degrades honestly, and each consulted year config gets its own tension finding. The two-era false violation is dead.
- **ONE charge-resolution algorithm everywhere:** `domain/calc/reconcile/charge-resolution.ts` is the shared two-form resolver consumed by BOTH the diagnostics engine AND `crossCheckInstallments` — the repository reconciliation no longer manufactures false `INSTALLMENT_WITHOUT_LEDGER_ENTRY` from registration-flow `reg-…` charges; doubled charges are flagged through `Map<installment, LedgerEntry[]>` (length > 1). The mock resolves fully; Supabase resolves stamped charges (unstamped ones keep the documented warning until the RPC projects students).
- **The 360° dossier opens TARGETED:** the Student360Modal no longer subscribes nine whole-table streams — observeById / observeForStudent / observeByStudent / the payments+installments parent∪student union (deduped by id, population-identical) / the parent-scoped ledger; subjects + debt summaries come from the page's already-subscribed streams via the console's new optional props.
- The standing state from Session 70 (the T-587 year-attributed price basis, the symmetric FI tolerance, the studentByCode guard, the paid-population average, the unified locale/formatter path) — all re-verified green inside this session's battery.

## The session's verification gates

The full battery **401 files (400/1 skipped), 6303 passed / 0 failed / 5 existing live skips** (S70 6275 + 28 measured); Layer-2 equivalence GREEN baseline-identical (810/0/10 · 774/0/10/36 · 784/820 · 820/820, canonical 319/319); renderer + electron tsc 0; build 26.76 s; targeted eslint 0 errors (all pre-existing warning baselines identical via stash round-trips); check:migrations +0. Zero remote Supabase traffic; no SQL/migration/RLS change; the Website repo untouched.

## Honest no-work-needed findings this session (do NOT re-do them)

- The §16.1.5 truncated-reads leg was ALREADY delivered by T-591 (`reconcile()`'s trio + `collectDebtors()` ride the tenant-scoped RPCs with keyset fallbacks — verified at HEAD).
- The inspector-provider half of the §16.2.5 subscription dedup was ALREADY delivered by Session-60 (`useInspectionSource` + `sourceData` — the 9 analytics-tab streams never double-subscribe).

## The next queue head (Session 72, in order)

1. **The four G-DETECT acceptance gates** — G-DETECT-1: the FULL detector + inspector run against a clean import of EACH actual financial workbook INDIVIDUALLY (`Excel/Suivis clients  2026_2027.xlsx` ALONE and `Excel/2027-2026.xlsx` ALONE) produces zero false-positive findings per run. G-DETECT-2: the adversarial planted-error corpus (underpayment, overpayment, duplicate payment, devis mismatch, orphaned allocation, wrong academic year, tampered ledger) is 100 % detected with the correct rule attribution. G-DETECT-3: the canonical-bases census (year-attributed pricing ✓ built, the autiste schedule ✓ live, canonical INV-4 predicates, ONE documented debt basis, tenant-scoped un-truncated reads ✓ delivered by T-591) — verify + close. G-DETECT-4: the light theme + exports pass.
2. **T-613's light-theme remainder** — the inspector/console surfaces per the T-589/T-596 full-light mandate (BUG-075's frozen dark palette included).
3. **The bounded `read_reconcile_inputs` students-projection increment** — a small migration + RPC widening so UNSTAMPED form-B charges resolve in Supabase mode too (mock mode already does; the honest degradation is documented in the code).

The owner-gated window is UNCHANGED: apply migrations 0006–0011 TOGETHER on `gvuvibcsfjhwcjikgxql` (local offline verification is complete; OPS-015 holds until the owner green-lights), the packaged Windows/rendered Chromium passes, and the two owner decisions in `docs/recovery/unknowns.md` (the 0001 teacher grants; the DZD-vs-DA money-suffix convention).

## Hard rules recap for the next agent (the session's fresh lessons)

- A delegation wrapper must pass the FULL model rows through the shared index — never structural shadows: the erased `amountDue` made the engine's amount check compare `NaN > tol` and silently pass a mismatching charge as reconciled (the t-528 pin caught it; registered in the change-log).
- A test helper's `??` default swallows an explicit `null` override — overrides must spread LAST (the "unstamped" fixture was silently re-stamped and lied about the degradation control).
- A source-scan pin asserting a call shape must be re-pinned WITH the why annotated whenever the call's site changes shape for a registered reason (the locale-unification sentinel now pins the student-scoped call).
- Do not: pool multi-year tranches into one expected-annual comparison, guess an autiste track without recorded evidence, silently last-write-win a `studentByCode` duplicate, reintroduce a raw locale call in the analytics family, divide a paid-total by a mixed population, or subscribe a whole-table stream where a targeted observation exists.
