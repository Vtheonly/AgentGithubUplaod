# Session 90 — Desktop financial review, school years and test stability

Baseline hub 8332fc5, Website 6d22754. No remote database, RLS change, payment repair or deployment.

## Resolved and tested locally

- T-647 / AUDIT-517 (196219a). A failed Result exposed a raw 409 through the FinancialsPage toast while the card itself preserved the note. On a fresh Chromium mock login, the real page opened both synthetic shared-receipt payments (53,211 and 53,212 DZD), kept the deferred decision and note after failure, hid the technical message and saved one decision with both IDs on retry.
- T-648 / DATA-065 (1923e10). The second DATA-063 entry incorrectly said 2026–27 was absent. Reproduced a different failure for September 2027 (null). Fresh mocks now append school years through next year using currentAcademicYear. Historical selection and unknown-date refusal remain unchanged. This does not address the unrelated live class-placement DATA-063.
- T-649 / TEST-510 (6cf5afc). Moved the revenue tool and mock graph imports into module collection. The monthly assertion fell from 4,332 ms to 304 ms locally. This shifts startup cost outside the test body. No timeout increase or assertion removal.

## Evidence

Desktop vitest run t-648 t-644 t-645 t-646 t-613-auditor t640-workstation real-excel-import-local-pg passed 41. The local PostgreSQL-compatible PGlite suite includes real workbook import/re-import. A second run of t-e26-defect-batch and the clock-pinned t-648 passed 23, including one repeated case (63 distinct tests). Desktop tsc --noEmit and npm run build passed. Targeted ESLint had zero errors and six warnings. Website vitest run --maxWorkers=2 passed 775.

Source check against the Session 83 ETAT columns used openpyxl cached values, csv and Decimal to two decimal places. Corresponding named-row positions matched (1,139 and 390). All 7,683 numeric cells matched by row and column, and all 22 sums matched the prior evidence. No formula recalculation or equivalence claim for the two distinct source versions.

## Authenticated acceptance

The first CI browser attempt (49020033260) denied its own local HTTP server. Reproduced ERR_NAME_NOT_RESOLVED and verified the renderer title after excluding literal 127.0.0.1 from the DNS denial (28427e9). The browser request allowlist remains loopback-only.

## Dashboard inspection

T-650 / UI-356. The financial dashboard's analytics risk card was squeezing the title and description to one word per line alongside the three inspection controls. The card now uses the existing ExecutiveCard vertical header option. Verified at 1600 × 1000 in Chromium with the built-in mock admin. At 1366 and 1280 viewport widths the card matched its scroll width (346 and 317 pixels respectively). The overview and analytics screenshots use the demo year 2025–26. No student or parent source data was uploaded. Dashboard vitest run t-503-indicator analytics-visuals executive-statistics t-613-trigger passed 93. Total focused Desktop coverage is 156 distinct tests.

## Disposable Supabase and Chromium

[Run 49020436585](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49020436585/job/150780524903) passed the staff journey. [Run 49020958428](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49020958428/job/150782219917) at 117ffa0 repeated it and added the actual workbook.

The finance officer signed in via Desktop, opened the two exact synthetic payments in the real FinancialsPage, returned from each drawer, retained the note and decision through a controlled HTTP 409, retried with an identical payload and verified both payment IDs, note, tenant and resolution using fresh authenticated REST. Independent two-tenant staff checks also passed.

A separate administrator logged into a clean browser context and disposable tenant. The actual workbook picker is under Élèves & Parents → Inscription groupée → Import Excel. Both 2027-2026.xlsx commits showed success. The second import preserved counts of parents (741), students (1,137), ledger entries (3,342), payments (2,198) and installments (5,956). SQL sum of payments and sums of installment due, paid and pending were unchanged. These comparisons establish repeat stability. The 1,139 named source rows are not a count of unique students.

The synthetic receipt exercise and real workbook exercise have distinct datasets. No parent portal login, physical Windows run or remote deployment claim. Local Supabase uses the existing CI-only PG15 projections.

## Regression follow-up

The initial broader runs showed one Desktop failure. The creation test in pedagogy-repositories.test.ts still assumed the now-seeded 2027–28 year was available. Reproduced 1/36 red locally. The test now creates a year beyond the last seed. Duplicate checks and counts remain in place. T-648 and pedagogy repository tests passed together (37/37). Commit 18200f7 adds the calendar and both test files to offline workflow path coverage.

[Final run 49022317730](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49022317730) at 18200f7 passed both jobs. The authenticated browser, workbook and SQL checks repeated with the same five counts. Desktop 6,449 passed, 0 failed, 5 skipped. Website 775 passed. Both builds, lint, typechecks, Electron types, migration guard, local personas and financial equivalence passed. The local full Desktop run also passed 6,449 with 5 skips and printed exact SQL/Desktop and Website parity for 25 families. These are calculation checks. Parent browser acceptance remains open.
