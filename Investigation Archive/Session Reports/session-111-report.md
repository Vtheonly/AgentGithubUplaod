# Session 111 · 24 December 2026 · T-661 and T-575

**TESTED locally. Production remains on hold.** Desktop b8d83f3 and Website 9f28af7. No hosted access, production writes, identity migration or UI changes.

## Access and migrations

The 0031 local catalog permitted anonymous execution on all eight guarded finance readers and SELECT on three ledger-related tables. Existing tenant checks and RLS still applied. This established excessive grants, without demonstrating disclosure. Migration 0032 removes anonymous access at the privilege layer. The updated preflight rejects inherited function execution, column-only grants and direct client privileges on private workbook state.

The local permission harness ran all 32 migrations, rejected incomplete history, passed seven checks with simulated CLI registrations, asserted eight role denials and detected three injected grant regressions. Portal isolation, pending import protection, expiry, queue replay and reimport probes passed. The append-only migration guard, changed-file lint, Desktop and Electron type checks, Vite build, Website type check and Next build passed. Desktop passed 128 focused tests. Website passed 784 with one skipped. The financial comparator found zero differences in 784 comparable scenarios, with 36 skipped. The sandbox blocked the tsx IPC socket, so the same runner used node --import=tsx. Kotlin, external backend and live E2E lanes were gated.

## Fresh Excel build

The 0031 and 0032 manifests differed only by migration count. All three workbooks supplied 14 sheets and 3,206 populated rows. Both editions replayed with stable counts and receipts. The reopened 0032 archive linked 2,198 current and 891 comparison receipts one-to-one to ledger entries. Current totals were 741 families, 1,137 students, 3,342 ledger entries and 5,956 installments. The separate comparison edition had 253 families and 390 students. No payments were merged. The program excluded 197 exact matches and 455 changed amounts. The independent Excel/CSV check matched 7,683 numeric cells and 22 totals.

The real Excel integration suite passed 15 tests with six conditional skips. Vitest initially rejected the symlinked Website path. Repeating with the actual sibling checkout at elimtiyaz-website passed 741 SQL comparisons, 2,198 explicit payment links and 25 sampled cross-client summaries. An additional read-only check on the reopened archive compared every family in each tenant under its authenticated local import account. SQL compute_parent_summary, Desktop computeParentSummary and Website portalFinancialSummary agreed exactly on charges, paid amounts and outstanding balances for 741 current and 253 comparison families. Both clients agreed on adjustments. This checks calculation engines, without browser or Windows acceptance.

[CI run 51567112052](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/51567112052) started on b8d83f3. Check both job conclusions before advancing. Keep the private build outside Git.
