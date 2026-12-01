# Handoff — Session 72 → 73 (2026-12-01)

**Written by:** the Session-72 closeout run (Z.ai/GLM). **For:** the next execution session. **Read FIRST:** `docs/recovery/session/next-task.md` (the queue head), `docs/recovery/session/SESSION-STATE.md` (Session-72 final state), `docs/recovery/task-registry.md` (the Session-72 cards — all RESOLVED-TESTED).

## What now works (verified at HEAD `84092afc`, local offline)

- **The detector's findings over a clean import are TRUE:** the engine now knows the import form's own payment identity — the T-421 `IMP-{studentId}-{field}` receipt resolves its form-C ledger twin (`{studentId}:{FIELD}`) in check 1; the duplicate judgment's subject is the (student, FIELD) obligation in check 3b; the period anchors (Sept/Dec/Mar) are exempted from the future-date lane (they are projections, not collection claims). The three false-positive walls — 891/2198 pay-no-ledger, 114/182 dup-tuple, 273/735 pay-future — measured on the untouched engine, are dead and pinned dead by the G-DETECT-1 gate suite against the real workbook bytes (213,689 / 558,443 B).
- **G-DETECT-2's adversarial corpus is green:** the seven mandated plant classes (underpayment, overpayment, duplicate payment, devis mismatch, orphaned allocation, wrong academic year, tampered ledger) are each detected with the correct rule attribution and ZERO collateral drift over the real-workbook-clean baseline; the wrong-year plant proves the year-aware price lane live (the « Base tarifaire » evidence names the wrong year's own catalog).
- **G-DETECT-3's census is closed:** the five canonical bases verified at HEAD (year-attributed pricing, the autiste schedule, the INV-4/DUP-040 one-implementation scans, ONE debt basis, the tenant-scoped un-truncated reads) — NO engine change was needed; the axes are pinned by the census suite.
- **TEST-508 defused:** the t-596 numbers-equal gate's fixtures ride the run's clock (the month pin held on 2026-12-01, the bomb's first fire date); the Sept-2027 academic-year horizon is registered, not silently fixed.
- The standing state from Sessions 68-71 — all re-verified inside this session's battery.

## The session's verification gates

The full battery in 4 chunks **404 files (403/1 skipped), 6337 tests — 6332 passed / 0 failed / 5 existing live skips** (S71 6303 + 29 measured); the gate suites 6/6 + 7/7 + 16/16; the pinned t-511/t-528/t-529/t-638 controls 121/121; tsc 0; build 26.01 s; targeted eslint 0 errors (the new files warning-free); check:migrations +0. Zero remote Supabase traffic; no SQL/migration/RLS change; `payment-conflict.ts` and the import engine byte-untouched; the Website repo untouched.

## Honest no-work-needed findings this session (do NOT re-do them)

- The canonical bases needed NO engine change (the G-DETECT-3 census verified every axis at HEAD).
- The near-miss conflict engine needed NO change: the explored candidate-generation guard (skip distinct import source cells) was REVERTED — the t-638 preview pin proves distinct source cells can be the SAME obligation (V2+SEPTEMBRE = tranche 1 twice). The correct seam was the check-3b subject identity.

## The next queue head (Session 73, in order)

1. **G-DETECT-4 + T-613's light-theme remainder** — every inspector/console surface in the full-light primary theme (zero dark leftovers — BUG-075's frozen palette dead) + both export stacks complete, correctly-paginated, WinAnsi-safe (verified ≥ 100-row exports with é/è/Arabic). The T-638 export suites (t-632's legacy lane) are the starting pins.
2. **The bounded `read_reconcile_inputs` students-projection increment** — a small migration + RPC widening so UNSTAMPED form-B charges resolve in Supabase mode too (mock mode already does; the honest degradation is documented in the code).

The owner-gated window is UNCHANGED: apply migrations 0006–0011 TOGETHER on `gvuvibcsfjhwcjikgxql` (local offline verification is complete; OPS-015 holds until the owner green-lights), the packaged Windows/rendered Chromium passes, and the owner decisions in `docs/recovery/unknowns.md` (the 0001 teacher grants; the DZD-vs-DA money-suffix convention; the t-596 corpus's academic-year horizon after Sept 2027).

## Hard rules recap for the next agent (the session's fresh lessons)

- **Distinct import source cells are NOT proof of distinct obligations** — the duplicate judgment needs the OBLIGATION identity ((student, FIELD) for import rows); a candidate-generation skip swallows the genuine same-obligation class (the V2+SEPTEMBRE pin).
- **The price lane judges the TRANCHE SCHEDULE (installments), not the ledger charge amounts** — a devis-mismatch plant must tamper an installment's `amountDue`.
- **A test harness stub must honor the documented repository contracts** — the probe's `collect()` stamping `now` (instead of preserving `input.collectedAt`) manufactured 8 phantom near-miss conflicts; the real repository preserves the importer's period anchors.
- **Never trust a green battery without asking WHICH date it ran on** — TEST-508 passed on 2026-11-30 and failed on 2026-12-01; month/year boundaries are where date-dependent fixtures die.
- Do not: pool multi-year tranches into one expected-annual comparison, guess an autiste track without recorded evidence, silently last-write-win a `studentByCode` duplicate, reintroduce a raw locale call in the analytics family, divide a paid-total by a mixed population, or subscribe a whole-table stream where a targeted observation exists.
