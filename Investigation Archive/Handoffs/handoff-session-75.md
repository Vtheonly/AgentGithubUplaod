# Handoff — Session 75 → 76

T-641 / IMPORT-122 fixes stale coverage after accepted additional import payments. Registration `de36a12`; implementation `3648b71`; cross-app tranche evidence `73422a0`. Read the current `docs/recovery/session/next-task.md`, the T-641 card and `session-75-report.md` for exact commands and constraints.

## What now works

- Existing imported tranches refresh from persisted receipts and original obligations through the canonical allocator. The 145,000-vs-105,000 defect is fixed; remaining is exactly 115,000 in local SQL, Desktop and the actual Website helper.
- Older/subset workbooks cannot reduce settlement; changed payment/charge cells remain conflicts. Therapy/books/extra courses stay outside the schedule pool. Due amounts, dates, year stamps and metadata remain unchanged.
- Partial coverage writes retry safely, including when no receipt is new on the retry. The real SQL failure-on-second-UPDATE case recovers to 250,000 DZD exactly once; audit and zero duplicates verified. Reads are tenant/student scoped, paginated, fail-closed; writes compare the original revision.
- Focused gates 38 unit/repository + 12 multi-version PostgreSQL + 5 actual-workbook checks; SQL/Desktop/Website 25-family parity exact at a 356,222,800 DZD charge oracle; Website 775 tests + lint/build; both Desktop tsc; build 26.05 s; migration guard +0; equivalence sanity 820/820, canonical 319/319, zero discrepancies. Final full Desktop census: 6,395 passed / 0 failed / 5 existing skips; 408 files (407 passed / 1 skipped), 368.16 s (`npx vitest run --maxWorkers=4 --minWorkers=1`).

## Required next unit

1. Continue **T-640**'s IndexedDB/workstation backup/restore and repeated-sync proof. Restore an older backup after newer imports, re-import, push repeatedly, and compare independent financial oracles. Inspect `listInsertedForRun().entities` and `ExcelImportModal`'s mock-mode enqueue loop: those queued snapshots are workbook-derived and need explicit reconciliation against the now-refreshed stored coverage. This session did not certify them.
2. Continue the bounded students projection on `read_reconcile_inputs`.
3. G-DETECT-1..4 are already locally complete; do not redo the stale historical queue.

## Constraints

All DB execution stays LOCAL OFFLINE; zero remote traffic this session. No schema/RLS change. Do not replay incoming workbook amounts onto registered obligations, pool therapy/books into tuition, use random DB UUID ordering for FI ties, or claim an import has no partial writes after a coverage error. Manual/pending/custom histories, missing academic years, ownership inconsistencies or a projected paid reduction require review, not automatic rewriting. Existing NULL-year identical re-imports remain no-ops. TESTED maximum until the standing Windows packaged/rendered checks; 0006..0011 live apply stays deferred. The tsx CLI cannot open its Unix socket here: use `node --import tsx path/to/program.ts` for the existing equivalence programs.
