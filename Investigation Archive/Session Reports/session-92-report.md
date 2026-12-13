## Session 92 — 2026-12-13

T-653 through T-658 (UI-358 through UI-363) RESOLVED-TESTED. Desktop 6,457 passed and five skipped. Website 779 passed. Both builds and typechecks passed. [Offline CI](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49089588713) includes authenticated repeat import and both exact payment links. See session-92-report.md and handoff-session-92.md.

- T-653 / UI-358 — Scattered balance labels. Aligned the portal and indexed both repositories. See docs/architecture/terminology.md.
- T-654 / UI-359 — Two tabs split the same workflow. One Reste à payer tab retains overview, family follow-up and legacy routes.
- T-655 / UI-360 — Incorrect threshold wording and cheque-only label. Inclusive 50,000 and 150,000 DA edges and pending transfers tested. Aligned RBAC and report descriptions.
- T-656 / UI-361 — Different scopes used the same label. Distinguished signed ledger, positive due, open tranches and parent credit.
- T-657 / UI-362 — Payment preview ignored pending coverage. Reused installmentRemaining, consolidated shortcuts and identified advances.
- T-658 / UI-363 — Wrong glossary export case silently skipped checks. All three languages now pass 1,671 keys each including 407 tooltip keys.

## Evidence

Desktop started at ee86cdf. Portal started at 6d22754. Changes were pushed to main in bounded increments.

- Portal 05248ac, 165d15f, bef591c. Desktop 167b64b, 9e2beab, adaf59b, 8459ab4, c3bfefd. [Inventory and scripts](../../docs/recovery/evidence/session-92/README.md) in e1337ba cover 2,372 source and configuration files, including 352 presentation files and 242 SQL files. The index reproduced byte for byte. Nonfinancial conventions are documented. Stored contracts and Excel headings remain compatible.
- Local full Vitest after the preview fix passed 6,457 with five skipped. The last glossary change passed 50 focused tests and both missing-key and missing-export negative controls. Desktop and Website typechecks, builds, lint, Electron typecheck and migration guard passed. Desktop lint still has warnings.
- The first CI run had one Desktop failure. The [rerun on adaf59b](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49089588713/job/151002834442) passed 6,454 Desktop and 779 Website tests before T-657 and T-658. Local SQL and Desktop matched charged, paid and outstanding totals for 25 sampled families at zero tolerance. The Website also matched adjustments. Signed-in parent UI parity remains open.
- [Authenticated local Supabase](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49089588713/job/151002834189) passed both balance views, both synthetic flagged rows, drawer returns, failed save retry and fresh login readback. Two Desktop imports of 2027-2026.xlsx produced unchanged counts of 741 parents, 1,137 students, 3,342 ledger entries, 2,198 payments and 5,956 installments. Payment total and installment due, paid and pending sums stayed unchanged.
- check-workbooks.py matched 1,139 named rows and 5,620 numeric cells in 2027-2026.xlsx plus 390 rows and 2,063 cells in Suivis clients  2026_2027.xlsx to the CSVs. All 22 column sums matched. Cached workbook values were used. Only the first workbook had the authenticated repeat check.
- Financial equivalence passed in CI. Locally the tsx IPC pipe was unavailable, so a temporary launcher used node --import=tsx. Sanity matched 820/820 and canonical 319/319, including expected zero-payment errors. TypeScript mirror covered 784 with 36 skips. Native Kotlin and separate backend and live runners remained gated.
- Demo Chromium checked legacy navigation and the payment form. Preview tests cover 50,000 due less 20,000 paid, 12,000 pending and 8,000 entered leaving 10,000. Screenshots use demo data. No hosted Supabase or packaged Windows checks ran.

Resume T-612/T-613 on imported findings, then TEST-511 parent boundaries. All six Session 90 acceptance gates remain. Preserve the refreshed FI exclusion.
