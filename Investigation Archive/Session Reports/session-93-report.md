# Session 93 · Desktop tables, Origin Year and ETAT reliability

13 December 2026 · TESTED in part. Production readiness remains open. All databases were disposable loopback instances. No production access or schema deployment.

## What changed

- T-659. The shared table now has scoped headers, quieter separators, aligned figures, keyboard access to the scroll area, visible focus, wrapping controls and compact spacing. Twelve feature files use DataTable. The family debt table right-aligns amounts. A 1440 px browser rendered the entire 1106 px table. At 1024 and 800 px the panel measured 690 and 466 px for a 1017 px table. Right Arrow scrolled 40 px inside the panel and Enter sorted a column. The shell still reports a 1210 px root scroll width on narrower windows. The main and body widths stayed constrained. Custom tables outside the shared component have not all been reviewed.
- T-660. The portal previously attributed every obligation by date even when the database had saved an academic year. Its financial view now fetches the tenant’s accessible academic windows including archived rows and passes the installment identifier through the row mapper. Desktop and Website now include payments throughout the closing UTC day and prefer the most recent opening window on overlap. Portal regression tests reschedule a saved obligation and then settle it. The active SQL is the consolidated 0001 migration. Historical migrations 0111 and 0127 are provenance, not extra installation steps.
- T-661. The original modal enabled confirmation during analysis and continued on comparison failure. Roster reads can return empty after errors and payment caches can retain the previous snapshot. The modal now checks health, refreshes four collections, binds the preview digest to account and tenant, and compares again before commit. A changed snapshot, failed comparison or blocking validation requires correction or a new preview. Progress follows actual worksheet positions, write callbacks and the financial flush. Counts distinguish preview candidates from commit outcomes. Diagnostic identifiers are collapsed. The screen no longer promises complete rollback.

## Evidence

[First offline run](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49149135752) at bc1419e passed Desktop 6,460 with five skipped and Website 781. Both builds, both lints, renderer and Electron typechecks, migration guard, local personas and financial equivalence passed. The authenticated browser imported the real expanded workbook twice, compared five SQL counts and four sums, then rejected a preview after an independent parent edit. The extra edit used SQL as a test fixture. Authentication, both exact payment links, failed save and retry also passed.

| Data | First import | Repeat |
|---|---:|---:|
| Parents | 741 | 741 |
| Students | 1,137 | 1,137 |
| Ledger entries | 3,342 | 3,342 |
| Payments | 2,198 | 2,198 |
| Installments | 5,956 | 5,956 |

The independent workbook/CSV oracle matched 5,620 cells for 1,139 named expanded rows and 2,063 cells for 390 named legacy rows across 11 totals each. The projected annual quotes were 356,222,800 DZD for the expanded workbook. The SQL/Desktop/Website comparison matched 25 sampled families. The local auditor found two outliers for review. Its unverified records remain unverified.

[Reproduction and business rules](../../docs/recovery/evidence/session-93/README.md) cover the 30 private artifacts. Both real grids were dry-run with all 15 variants. Four files per layout were rejected for format, corruption, year or header. Missing name and invalid payment each produced a row 2 error. The other nine per layout passed with possible warnings. A first experimental generator moved a shared formula anchor, causing incorrect cached reads. The final generator leaves row 2 in place during reorder and removal. No personal files or raw test logs are committed.

Against the populated expanded database, reordering, duplication and removal preserved totals. Changed and contradictory payments raised the conflict count from two to three without overwriting the books. A 400 DZD addition produced 2,199 payments and 3,343 ledger entries. The new-family and partial-overlap controls each produced 742 parents, 1,138 students, 3,346 ledger entries, 2,201 payments and 5,960 installments. Their retries kept counts and sums stable. Separate multi-version tests exercise older-after-newer, format changes, interruptions, partial coverage and retry. Five workstation tests exercised backup restoration and repeated queue pushes. These tests do not reproduce a packaged Windows installation.

A local Chromium run exercised the four consecutive rejection cases and accepted the original again. The full in-browser mock import took approximately 52 seconds. This timing is a single observation, not a performance target. Vite emitted existing split-chunk and bundle size warnings.

The opt-in origin census matched all 634 families with open obligations against the authenticated SQL aging RPC. Both the earliest unpaid installment’s saved year and the independently summed outstanding balance matched. This check took roughly ten minutes in WebAssembly. It is a correctness result, not a native database latency measurement. The final local Desktop run with ETAT_VARIANTS passed 27 tests including the real workbook and backup replay. The post-change Vite build and TypeScript check passed. No RLS policy or previously applied migration was changed.

## Native failure and corrective migration

[Second run](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49149863618) passed the offline suite and simultaneous registration retries with five authenticated sessions across three users. Two accounts signed in twice. All five RPCs found the same existing registration and preserved counts and sums. A subsequent authenticated debt-aging request failed with HTTP 500 after 30.2 seconds. That run is a failed native acceptance, even though the concurrency probe passed.

The SQL attribution subquery compares payments.id::text with ledger_entries.source_id. A UUID primary key alone cannot index the text expression. New append-only migration 0014 adds an expression index including the tenant and academic year. With the same worksheet and 634 open families, PGlite went from 581,521 ms to 8,537 ms with zero discrepancies. The RPC timeout, financial formula, grants and RLS are unchanged. Run 0014 only as part of the coordinated release after reviewing the index build lock on the target installation.

The second origin test used an actual family with multiple open installments under the authenticated staff role. A backdated due date preserved the year. Assigning an archived 2001–2002 year moved the displayed origin. Covering that installment with a pending amount moved origin to the next still-open obligation and reduced the balance by precisely its remaining amount. SQL rollback restored the original due date, origin and balance. This is an isolated test of attribution, not permission to edit issued receipts.

The final Desktop change invalidates the Supabase installment repository’s calendar cache on refresh. Clerk validation checks the same three tuition dates used by the writer and binds their shared academic year ID to the preview. A missing or split year now blocks the operation. This conservative check covers the resolved ID, not calendar edits that produce an unchanged mapping. Twenty-seven focused calendar, seed-health and preflight tests passed. Both opt-in origin tests passed. The local browser rejected malformed files and accepted the original again after these changes.

## Native rerun and scope

[Native loopback acceptance at 3f08d93](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49151234897/job/151198355933) passed after applying migration 0014. The authenticated endpoint matched all 634 open families in 7.02 seconds with the original timeout. Both exact payment links, failed save and retry, duplicate import, changed preview and five concurrent registration replays passed again. This simulates five authenticated sessions on one local server. It does not test disconnected desktops merging divergent data. No production schema was touched.

The subsequent calendar-refresh guard at f9f6e1e was checked locally with focused tests, typechecking, a production build and a mock-browser invalid-to-valid file replacement. The native run predates that guard. The two applications remain separate repositories. Website changes are in 1894b16. Desktop and SQL increments are 9e5e75e, bc1419e, c59cec0, 3ea834a, af2a897, 3f08d93 and f9f6e1e.

## Remaining acceptance work

1. Replace the gap between comparison and mutation with a database-enforced version check and an atomic or resumable import protocol. Current independently committed financial batches can survive a failure. Reproduce two simultaneous first imports, divergent edits, a dropped connection during flush, and restart from a different desktop. Verify all financial rows and audit provenance.
2. Support historical ETAT periods explicitly, including year-scoped payment identity. The clerk guard currently refuses files outside the September anchor period. A date edit to an existing transaction has no general version history in an aggregated ETAT grid. Require review rather than inferring a correction from an amount. Check due-date edits on restored data, distinct payment-year IDs and archived-year visibility with a real portal parent.
3. Extend relationship checks and a full insert/update/unchanged plan beyond ETAT. Distinguish unresolved identities from placeholder families, keep missing formula caches visible and test changes to non-key headers. Run the entire legacy workbook sequence against a populated native database. The current test copies do not settle all conflicts or prove every family relationship.
4. Finish the narrow-window shell review and profile the real workbook on packaged Windows. The browser, PGlite and native loopback checks do not test packaged Electron, migration rollout or cloud synchronization.

The six pre-existing Session 90 release checks remain separate. Do not treat overlapping checks as a count of all historical registry rows. No broad similarity queue was executed.

## Full regression result

[Offline suite at 3f08d93](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49151234897/job/151198356207) passed 6,462 Desktop tests with seven skipped, and 781 Website tests. The two opt-in tests at that revision were run separately on the local emulator. Electron and renderer typechecks, both lints, builds, migration guard, financial equivalence and local personas passed. Local lint reported 1,400 warnings and zero errors. The focused checks for the later calendar change are recorded above.
