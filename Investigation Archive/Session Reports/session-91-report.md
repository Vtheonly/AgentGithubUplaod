# Session 91 — Auditor navigation and Encaissement coverage

Baseline 56daeca. Owner request supersedes the direct-drawer behavior of T-646. The broader Session 90 acceptance queue remains separate.

## T-651 / AUDIT-518 — 5a1fa8d

The primary receipt shortcut and each evidence link now select the existing Paiements tab, using the selected payment ID to filter the real table to exactly one record. An unavailable record cannot fall back to a different payment. Selecting the row still opens the ordinary details drawer. Retour au diagnostic keeps the same expanded comparison and unsaved decision and note. Tous les paiements exits the focused view and restores the unfiltered list.

Chromium exercised a shared receipt with two distinct amounts (53,211 and 53,212 DZD) beyond the first page of mock payments. Each link landed on the correct single row with no automatic dialog. Clicking the amount opened that payment. Each return retained the deferred note. The full list restored the search and 15 first-page records. The T-511 wiring check now accepts the inactive diagnostic panel being kept mounted during the visit and checks the payment navigation callback.

## T-652 / UI-357 — 42c3f6b

The old relative-width segments clipped the name and hid the date for a nearly settled tranche. Its 500 DZD marker collided with zero. A wrapping legend now gives each tranche its full name, date and selected allocation above a proportional track. The labels and fill reuse the same per-tranche preview values. Small boundary ticks are omitted near zero and the last tick respects its actual position when the balance is less than the scale maximum. No financial rules, snap amounts or persistence paths changed.

Chromium at 1024, 1280 and 1440 pixels showed all three dates and labels without horizontal overflow. Selected 79,500 DZD was shown as 500, 79,000 and 0. Regression tests cover a covered tranche, pending funds, a tiny balance and the numeric tick positions.

## Local evidence

Desktop vitest run src/tests/features/financials t-498-desktop-audit passed 157/157 across 16 files. tsc --noEmit and npm run build passed. Scoped ESLint found zero errors and five existing warnings in financials-page.tsx. No production database access or policy changes.

[Authenticated job](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49025693446/job/150797543517) passed on 5a1fa8d. Both staff links opened the expected Paiements row. Both ordinary drawers, both returns, the forced failure and the identical retry with fresh authenticated readback passed. A separate tenant's real workbook import and repeat preserved five counts (741 parents, 1,137 students, 3,342 ledger entries, 2,198 payments, 5,956 installments) and four sums on disposable Supabase.

[Offline regression](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49025693446/job/150797543207) passed. Desktop 6,451 passed, 0 failed, 5 skipped. Website 775 passed. Desktop, Electron and Website typechecks, both lint and build steps, the migration guard, financial equivalence and local personas passed.
