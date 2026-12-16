# Session 104 · 2026-12-16 · local engineering results

Started on clean Desktop 9d0455c and Website f7a4cae after reading both standing briefs and the Session 103 handoff. No production database, deployment or RLS changes.

## Changes

- Website 76a3f11. Two same-millisecond subscribers shared a topic. Added distinct topics, account-scoped cleanup, current invalidation keys and a late-callback guard. The frozen-clock regression failed before the fix. All 784 Website tests, typecheck, changed-file lint and build passed.
- Desktop b00ee85. Corrected misleading V2 hints to the first tuition installment, removed a family name and preserved the financial rules.
- 77b4991. Historical review formerly returned before payment comparison and version capture. Compare using the selected period, require review and acknowledgement, check the selected year again under admission and refuse unchecked historical layouts. Failed historical comparisons retain inspection. 34 focused tests passed. The broader earlier selection passed 104 tests with overlap.
- 3940758. Six authenticated fixture users across two schools, then return to first family. Parent document metadata and private chat rows stayed scoped to the family/member, nonmember pupils saw none. Roster and payment controls passed.
- 04f7c29. ETAT_STOP_AFTER_CHUNK exercises each financial stream in an independent disposable database. After 500 ledger rows, no payment or installment had landed. After 500 payments, 3,342 ledger rows and zero installments had landed. After 500 installments, all 3,342 ledger and 2,198 payment rows had landed. All checkpoints retained 741 families and 1,137 pupils. Separate importers reached the full baseline and passed repeat, workbook and 25-family parity. Four selected tests per run, 12 passes. This is recoverability, not atomic visibility.
- b6d6a1a. Rendered a synthetic paid receipt, reprint and statement. Corrected text touching header fills, summary borders and separators. Aligned receipt amounts. Both PDF suites passed 29 tests. Initial and reprint raster images were identical. Both receipt and statement show 95,000 DA net and zero remaining, without an explicit reduction. See docs/recovery/evidence/session-104. This was generator testing, not printing from the packaged screens.
- c8af140. Three new local cutoff cases exposed a dropped family pricing input. 1AP with tuition configured at 100,000 DA and 5,000 DA negotiated used 220,000 DA as its base. Forwarded the classic-year input consistently with registration billing. A standalone JS probe of the calculation changed 215,000 to 95,000 DA while leaving the later-year basis unchanged. The probe stubbed unrelated discount lines. Full CI is tracked below.
- a4b485a. Mark the early payment suggestion as indicative, remove automatic deduction wording and the negative sign. Static review only. No new discount behavior.

## Data evidence

The original expanded and legacy workbook checks passed 11 totals each (1,139 and 390 named rows, 5,620 and 2,063 numeric cells). Separate cached Excel versus s23 CSV checks of numeric cells in I–L and R–Z matched 4,140 and 1,600 respectively. Generated 15 copies per format outside the repo. Tested 13 expanded variations in the populated SQL loop, not all 30.

The original local PGlite suite with ETAT_ORIGIN_CENSUS=1 and ETAT_VARIANTS passed 21/21. It ran after the engine guard and before the later pricing change. 741 families, 1,137 students, 2,198 payments, 3,342 ledger rows, 5,956 installments. Projected annual total 356,222,800 DA. Origin 634/634, SQL/Desktop/Website 25/25. Simulated prior-year posting added 2,198 payments worth 162,713,000 DA, 3,342 ledger rows and 5,956 installments. Repeating and rolling back passed. The current-year test compared amounts and counts, not every byte of each record.

Auditor control had 2,995 reconciled, 137 date warnings, two outliers, one unverified and zero confirmed mismatches, duplicate events or unjustified amounts. Positive disposable catalogue checks used 2026–27 and 2027–28. These do not certify school tariffs.

Migration guard, expiry, queue reconciliation after restore and portal probes passed. Desktop tsc and build passed through the PDF changes with existing build warnings. Financial sanity comparator 820/820 and 319/319 canonical, tier 4 reported 784 equivalent and 36 skipped. Both runners reported 10 errored cases in the accepted baseline. Kotlin, backend and live E2E layers were gated. The local tsx command hit a forbidden IPC socket, so the equivalent layer run used node --import tsx via a temporary launcher.

## CI and remaining checks

At closeout, [77b4991](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49831631521) passed local Supabase readiness including authenticated REST, packaged Electron import, stale confirmation and fresh workstation recovery. Offline verification remained in progress. Both jobs for [c8af140](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49833661129) remained in progress. The later French wording was outside these runs. The local executor disconnected, so final working-tree cleanliness is unconfirmed. Repository updates were continued through GitHub.

No production readiness claim. See [handoff](../Handoffs/handoff-session-104.md) for remaining checks including paired packaged editors after restart, historical restore, durable partial-workbook tracking and the reduction overflow decision.
