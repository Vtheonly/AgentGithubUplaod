# Session 75 report — T-641 / IMPORT-122

Date: 2026-12-03. Base: hub `cfb63c8`, Website `6d22754`; both clean on `main`. Registration pushed in `de36a12`; implementation pushed in `3648b71`; affected-tranche cross-app evidence pushed in `73422a0`.

## Delivered behavior

Additional accepted import receipts now refresh existing importer-owned tranche coverage. The reproduction measured 145,000 DZD in the books but 105,000 DZD on the schedule; after repair, coverage is 145,000 and remaining is 115,000 against the unchanged 260,000 obligation. The same stored tranche rows produce exactly 115,000 DZD in SQL, the Desktop remaining helper, and the actual sibling Website helper.

The refresh accepts no workbook amounts. It reads persisted receipts and original obligations, uses the canonical waterfall and the shared initial-import payment pool, preserves dates/year/due/metadata, and updates only coverage/status/settlement timestamp with an optimistic row revision guard. Stable import identifiers preserve FI-before-T1 ordering independently of random database UUIDs. Therapy, books and extra courses do not enter the tuition/transport pool. Payment/charge conflicts remain review records and cannot overwrite the books.

Failure evidence includes a real authenticated local-PostgreSQL run interrupted at the second coverage UPDATE: the first coverage write and the payment already existed, then two identical retries finished at exactly 250,000 DZD paid, three payment identities, no duplicates and audit present. Failed financial batches prevent refresh; failed single-row collect Results are now honored. Older/subset workbooks preserve richer stored settlement.

## Executed evidence

- `npx vitest run src/tests/infrastructure/t-640-commit-reconciliation.test.ts src/tests/infrastructure/t-641-import-coverage.test.ts --maxWorkers=1 --minWorkers=1`: 38/38 (22 + 16).
- `npx vitest run src/tests/integration/real-excel-multiversion-import.test.ts --maxWorkers=1 --minWorkers=1`: 12/12, including the recovery fault injection and the SQL/Desktop/actual Website tranche parity.
- Actual `Excel/2027-2026.xlsx`, import + identical re-import through canonical RPCs under the authenticated staff role on local PostgreSQL: 5/5; charge oracle 356,222,800 DZD exact, every payment-column sum exact, 2 same-identity workbook rows explicitly accounted for; SQL/Desktop/actual sibling Website ledger parity over 25 families. Inspector exports also contain all 2,198 payment rows.
- G-DETECT-1 individually imported both actual workbooks (`Suivis clients  2026_2027.xlsx` and `2027-2026.xlsx`): 6/6 gate checks passed. The combined focused run also passed the 9 year-identity checks; its first actual-workbook rerun exposed NULL-year legacy re-imports being incorrectly considered refresh candidates. Corrected to preserve their no-write contract; the actual-workbook suite then passed 5/5.
- Renderer and Electron `tsc --noEmit`: 0 errors. Desktop build 26.05 s. Full Desktop ESLint: 0 errors, 1,397 warnings; new helper/pool/test files have 0 warnings.
- Website `npm test`: 62 files, 775/775; `npm run lint` and `npm run build` pass. No Website source modification.
- `npm run check:migrations`: 11 canonical migration files, +0 additions/changes; zero SQL/RLS changes.
- Financial equivalence: the default launcher could not create the tsx CLI Unix socket (EPERM). The same generator, Desktop runner, Android mirror runner, tier4 comparator and sanity comparator were executed with `node --import tsx`. Desktop 810 passed / 0 failed / 10 expected error cases; mirror 774/0/10/36 reported skips; tier4 784/820 compared, zero discrepancies; sanity 820/820, canonical expectations 319/319. This is not a native Kotlin/Android run.
- Final full Desktop census: 6,395 passed / 0 failed / 5 existing skips; 408 files (407 passed / 1 skipped), 368.16 s (`npx vitest run --maxWorkers=4 --minWorkers=1`). The opening/intermediate full census was 6,372/0/5 across 407 files; final evidence is authoritative for the delivered tree.

## Boundaries and next work

Maximum status: TESTED. No remote Supabase traffic, migration apply, account mutation or deployment occurred. Windows packaged execution and the rendered-app matrix remain pending. No UI screen changed.

Automatic refresh is deliberately limited to attributable importer-owned histories. Manual receipts, pending/custom schedules, missing school-year evidence, ownership inconsistencies or a projected reduction are preserved for review rather than guessed. Existing NULL-year identical re-imports retain their former no-op behavior; new additions without attributable years fail honestly. Audit writes use the existing repository audit-mirror convention.

Next: the already-registered T-640 IndexedDB/workstation backup/restore and repeated-sync follow-up. Specifically verify queued payloads: `ExcelImportModal` queues `listInsertedForRun().entities` in mock mode, and those are workbook-derived snapshots; stored coverage correctness alone does not prove queued-payload correctness. Follow with the bounded `read_reconcile_inputs` students projection. G-DETECT-1..4 are already locally complete, despite stale historical queue pointers. The remote 0006..0011 apply window and packaged/rendered checks remain deferred.
