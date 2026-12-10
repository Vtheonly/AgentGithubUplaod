# Session 81 — Direct inspection of compared payments

2026-12-10 continuation of T-646 / AUDIT-516. Hub baseline `21cb8e1f`, Website baseline `6d22754`, both on synchronized main. The initial exact-ID comparison links and existing `PaymentDetailDrawer` wiring were already on main. This session finished the availability check on the original shortcut in `13b79ab3`.

## Repair and regression

The existing finding-row shortcut used `recordIds.payment` alone. It could still open an unavailable payment even when the expanded comparison disabled that payment's link. The shortcut now uses the availability flag from the same resolved payment target. The expanded comparison continues to identify the unavailable record in French and can still open any available payment directly. Existing drawer selection, review evidence/fingerprints and financial inputs are preserved.

The regression failed on the pre-fix code with an observed callback to the missing payment. It passes after the fix, including a successful exact-ID click for the available payment. The selected t-511 / t-638 / t-644 / t-645 / t-646 suites passed 52/52, including 9/9 in the task suite.

## Workbook inputs

Using openpyxl's cached values for `ETAT 20262027` and Python's CSV reader for the adjacent exports under `Excel/`, compared nonblank pupil rows in column F. Compared nonblank numeric cell counts and decimal sums for DEVIS ANNUEL, FI, V1/V2, 2V, v3, 1T, T2, t3, TOTAL VERSEMENTS, TOTAL*CREANCE and DETTES. All 11 columns matched in both exports.

| Workbook | Named rows | Raw annual quote (DZD) | Total payments (DZD) | Receivables (DZD) | Debt (DZD) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2027-2026.xlsx | 1,139 | 356,882,800 | 162,807,000 | 193,983,800 | 636,500 |
| Suivis clients  2026_2027.xlsx | 390 | 113,503,800 | 55,227,100 | 58,276,700 | 15,000 |

These are source-sheet aggregates. The SQL import oracle applies the separately documented first-wins pupil identity rule to the raw rows before comparing the canonical persisted charges and payment columns.

## Chromium click-through

Ran the repository's `scripts/verify_t644_browser.mjs` with the installed Playwright Core and Chromium. The first two cold Vite page loads exceeded 30 seconds during concurrent checks. A disposable copy gave navigation 120 seconds and preserved all assertions. The run passed using the real 2027-2026 workbook: 2,198 payments, 5,956 installments, 3,342 ledger entries, 741 parents and 1,137 pupils. The harness planted one labelled duplicate expressly for comparison. The actual drawer read two distinct exact IDs and returned to the same search, page and expanded finding after both closes. The original fingerprint and financial inputs matched. Review retry saved one decision. Both original-workbook and comparison layouts passed 1024/1280/1920 px with zero document overflow, and observed zero page errors or external browser requests.

## Additional checks

- Website `npm run test` passed 775 tests across 62 files. `npm run lint`, `npx --no-install tsc --noEmit` and `npm run build` all exited 0. The build used a loopback Supabase URL, set for the command only.
- Desktop renderer and Electron TypeScript exited 0 (`npx --no-install tsc --noEmit` and `npx --no-install tsc -p electron/tsconfig.json --noEmit`). Targeted ESLint on both changed files produced zero findings.
- `npm test -- --layer=2,3 --skip-typecheck` passed its gating layers. Desktop 810 and mirror 774 passed, with 10 expected zero-payment cases per runner and 36 explicit mirror skips. Tier-4 comparison had 784 equivalent of 820, 36 skips and zero discrepancies. Sanity 820/820 and canonical assertions 319/319. Native Kotlin and environment-gated backend/live runner cases were skipped. The SQL import parity suite is separate.

## Local database checks

The repository's `scripts/schema-test/local-pg.mjs` harness ran the canonical Supabase SQL against local PGlite via the PostgreSQL wire protocol. The import used the authenticated database role and JWT claims under the existing RLS policies. Both same-file re-import and multi-version import were exercised. The two suites passed 21 controls across their final results. In the parallel run the six-attempt T-642 batch-sync check hit its original five-second limit. The complete SQL file reran 9/9 with `LOCAL_PG_PORT=5471 npx --no-install vitest run --maxWorkers=1 --minWorkers=1 src/tests/integration/real-excel-import-local-pg.test.ts`, with that check taking 4.077 seconds. The original assertions and timeout stayed in place.

- Workbook-to-SQL identity-adjusted annual charge exact at 356,222,800 DZD. Two repeated pupil identities explain the 660,000 DZD difference from the raw annual quote. FI and all six payment/tranche source columns matched their projected persisted amounts.
- Both export formats included all 2,198 payments, including every receipt in the PDF and the complete row and amount population in XLSX.
- All 25 sampled families matched across SQL, Desktop and the actual sibling Website canonical engine, with zero tolerance in the amount comparators.
- Original workbook local SQL Auditor census: 0 confirmed mismatches, duplicate events or unjustified amounts, 2 quote-review questions, 742 explicit evidence gaps and 2,391 reconciled explanations. This does not adjudicate the underlying source documents.

## Full Desktop run and limitations

The complete `npx --no-install vitest run --maxWorkers=2 --minWorkers=1` run reported 6,446 passed, two five-second timeouts and five existing skips across 414 files in 1,154.48 seconds. All four G-DETECT suites passed (42 controls). The two-server local SQL lifecycle test also passed.

The batch-sync timeout cleared on the unchanged full-file rerun described above. The revenue-label check in `t-e26-defect-batch.test.ts` timed out twice in isolated repeats before passing with the default limit on the final full-file rerun (22/22, affected check 4.834 seconds). The baseline checkout passed with that check at 4.914 seconds. A separate diagnostic run using `--testTimeout=15000` passed with the check at 4.369 seconds. Neither the tracked timeouts nor the assertions changed. The distinct final census is 6,448 passing controls and five existing skips, with both initial timeouts recovered in whole-file reruns. TEST-510 records the revenue-label time-budget sensitivity.

The Desktop `npm run build` and `npm run lint` exited 0. Lint reported 1,398 existing warnings. The append-only guard passed for 13 current and 152 archived migrations with zero additions.

The Chromium harness covers the actual Auditor and drawer with the workbook-derived fixture repositories. The local SQL harness covers the migrated PostgreSQL database layer with the existing RLS policies. The full authenticated FinancialsPage/Supabase Auth and REST journey and the Windows packaged Electron check remain unverified. This session used the renderer toolchain without the Electron binary after its install download was refused. Remote Supabase received no test traffic.

Resume T-612/T-613 with the full authenticated FinancialsPage Auditor journey, then its registered off-render-thread and hygiene acceptance. Windows packaged Electron, source-document adjudication and the separately deferred 0006–0013 deployment remain open. Keep the refreshed-FI replay exclusion until the server rollout is established.
