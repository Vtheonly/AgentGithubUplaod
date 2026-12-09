# Session 79 — Auditor review save reliability

Date: 2026-12-09. Task T-644 / AUDIT-514, bounded continuation of T-612/T-613. Base hub `075b1d27`; Website `6d22754`, unchanged. Registration commits `8697dbdf` and `b7b16c2f`; implementation `ecf7a1a5`. Status: TESTED after the final gates below; full operational acceptance remains open.

## Delivered

A clerk's Auditor decision and note disappeared as soon as Save was clicked, even when persistence subsequently failed. The row dispatched a void asynchronous callback and immediately reset both fields. The FinancialsPage handler returned void both after a repository Err and after success. A second row could replace the card's single pending marker.

The page now reports an explicit success boolean. The card serializes requests and freezes decision/note/save controls while a request is pending. The row awaits success before clearing; handled failures and rejected promises retain the draft and offer a concise French retry message. Canonical review repository, audit, evidence fingerprint and suppression behavior remain in use. No financial calculation, payment, installment, allocation, ledger entry, RLS policy or migration changed. The Website does not consume this staff review callback.

## Before/after proof

- Untouched-application full baseline: 411 files (410 passed / 1 skipped), 6,425 passed / 0 failed / 5 existing skips; 629.18 s. Command: `npx --no-install vitest run --maxWorkers=2 --minWorkers=1`. This completed before application repair.
- Five new async regressions fail before the fix, including one unhandled rejection. Browser RED independently shows empty decision/note during pending save, editable select and an unhandled rejected save. `evidence/session-79/pre-fix-review.json` records the observation.
- Focused post-fix command: `npx --no-install vitest run src/tests/features/financials/t-644-auditor-review-save.test.tsx src/tests/features/financials/t-638-review-lifecycle.test.tsx src/tests/features/financials/t-613-auditor-review-count.test.tsx --maxWorkers=2 --minWorkers=1`: 25/25 pass. Tests cover pending inputs, false result, rejection/retry, success-only reset and a second finding during an in-flight save.
- Actual Chromium acceptance: `PLAYWRIGHT_MODULE=<installed playwright-core module> T644_EVIDENCE_DIR=<hub>/docs/recovery/evidence/session-79 node --import tsx scripts/verify_t644_browser.mjs`. Uses the existing real-workbook import helper and actual card/CSS. At 1024/1280/1920 px: zero document overflow. Pagination and family search exercised. A labelled planted duplicate—not a claimed source-workbook defect—exercises thrown failure → false result → successful retry through the actual mock review repository: three attempts, one saved review, correct fingerprint suppression, exact retained decision/note, no financial-input changes, zero page errors or external requests. Screenshots and machine-readable evidence are committed.

## Final verification

`npx --no-install vitest run --maxWorkers=4 --minWorkers=1`: 412 files; raw run 6,428 passed / 2 timed out / 5 existing skips (588.17 s). The two failures were the unchanged t-382 BackupTab export and t-e26 monthly-revenue-schema checks, each exceeding the default 5 seconds under parallel load. Both passed at pristine baseline. After all other checks stopped, reran their ENTIRE files with `npx --no-install vitest run src/tests/features/t-382-export-workflow.test.tsx src/tests/domain/academics/t-e26-defect-batch.test.ts --maxWorkers=1 --minWorkers=1`: 41/41 passed (11.04 s), no assertion/timeout edits. Thus final disjoint coverage is **6,430 passed / 0 unresolved failures / 5 skips, 412 files** (+5 T-644 tests). This is aggregated evidence, not a claim that the single parallel command exited green.

`npm run build`: exit0, Vite 1m12s under shared load. `npm run lint`: 0 errors / 1,398 existing warnings; newly added files warning-free. `npm run check:migrations`: append-only guard OK, 13 current files (+0), 152 frozen archive files. Baseline updated from 6,425 to 6,430 only after the above measurement.

- `npx --no-install tsc --noEmit` and `npx --no-install tsc -p electron/tsconfig.json --noEmit`: exit 0 after repair.
- Website `npm run test`: 62 files / 775 passed; `npm run lint`, `npx --no-install tsc --noEmit` and `npm run build`: exit 0. Website source and origin SHA unchanged.
- `npm test -- --layer=2,3 --skip-typecheck`: GREEN. Desktop 810 passed/0 failed/10 expected error-equivalence cases; mirror 774 passed/0 failed/10 expected errors/36 explicit skips; tier4 784/820 compared, zero discrepancies; sanity 820/820; canonical 319/319. Native Kotlin/backend unified-runner/live-E2E layers explicitly environment-gated. Separate local SQL suites below did execute.

### Real Excel / offline PostgreSQL / both client engines

The full Desktop run includes `real-excel-import-local-pg.test.ts` and `real-excel-multiversion-import.test.ts`. The existing local PostgreSQL/PGlite wire harness applies the canonical migrations with the committed compatibility prologue; it is not the full Docker Supabase Auth/REST stack. No remote Supabase project is contacted.

Real-workbook SQL suite 9/9; multi-version/re-import SQL suite 12/12 (21/21 total), plus the real two-server isolation test1/1. Runtime oracle: `Workbook/DB parity exact: {"projected":{"DEVIS_ANNUEL":356222800,"FI":25000,"V2":108606100,"V2_ALT":23938500,"V3":19999900,"T1":8496500,"T2":851000,"T3":702000},"mergedRows":2}`. The independent charge projection is exactly **356,222,800 DZD**. Runtime console confirms **SQL/Desktop 25 families; Website 25**, using the ACTUAL sibling Website engine. Complete PDF/XLSX exports include all **2,198 payments**. The G-DETECT real-workbook gates also passed for each actual workbook individually. No combined-workbook masking and no remote database traffic.

Whole-workbook browser corpus: 2,198 payments, 5,956 installments, 3,342 ledger entries, 741 parents and 1,137 students. Original workbook has two quote-review questions, 742 explicitly unverified findings and 2,391 reconciled explanations. Those 742 are missing-summary/catalog coverage limits, not proven financial errors. No original document/negotiated quote or historical financial loss was invented.

## Discoveries and remaining work

- T-645 / AUDIT-515 registered OPEN: the planted shared-receipt finding exposes its IMP receipt/internal payment ids and raw cash/paid/createdAt terms in primary/expanded text even when technical support details are collapsed. Fix that one existing finding family’s display/projection with visible-text regression and browser proof; preserve ids/fingerprints/counts and money. It was not silently folded into this persistence fix.
- T-612/T-613 remain open overall: actual authenticated FinancialsPage journey, Windows packaged launch/acceptance, remaining off-render-thread/hygiene work, and operational source-document adjudication are not certified by this isolated card browser run.
- T-642 / SYNC-306 deployment/client FI enablement remains deferred with migrations 0006–0013. Existing FI replay exclusion stays in place. No remote rollout or historical duplicate repair was performed.
- Session-78 calendar follow-up was inspected: `pedagogy-seed.ts` already contains 2026-2027. The second DATA-063 claim is stale at this source; no speculative calendar change or duplicate “fix.”
- Electron binary download initially failed during `npm ci`; renderer/test dependencies were installed with `ELECTRON_SKIP_BINARY_DOWNLOAD=1`. This explicitly leaves native packaged Electron execution unverified. Existing browser Chromium is available, so the formerly blocked card-rendered leg was completed.
- No broad deduplication backlog, remote account/config/data mutation or RLS weakening. Repository remotes remain credential-free HTTPS; staged additions scanned for credential patterns. Final main/remote equality and clean status are recorded at closeout.
