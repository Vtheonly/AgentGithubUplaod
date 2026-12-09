# Handoff — Session 80 → 81

T-645 / AUDIT-515 is RESOLVED-TESTED after the final verification below. Registration `ff941a5e` → implementation `ff9b2923` → documentation closeout. Website remains `6d22754`, unchanged. Read Session-80 report and evidence/session-80/verification.json for exact commands and limits.

## Delivered

Shared-receipt findings now show actual pupil/family names, amounts, French service/method/status labels and dates. Raw receipts/payment ids/property names are confined to the existing CLOSED technical section, together with original explanation/evidence. The display projection stays in the EXISTING card; the detector report is untouched. Review callbacks/hash/suppression use ORIGINAL findings, so old reviews remain valid. Visible title/pupil search works and receipt lookup remains. Unknown category/person fields are labelled unknown, not inferred. Other finding families are deliberately unchanged.

Nine new regression controls; focused 46 distinct passing controls. Actual Chromium clean + expanded shared-receipt layouts at 1024/1280/1920 have zero document overflow. Browser visible-text checks, opening/closing original support, search, thrown failure/false/success retries, one saved canonical mock review, original fingerprint and unchanged financial inputs all pass; zero page errors/external requests. The duplicate is a labelled plant for acceptance, not an accusation about the original workbook.

`npx --no-install vitest run --maxWorkers=2 --minWorkers=1`: **412 files passed / 1 skipped (413 total); 6,439 tests passed / 0 failed / 5 existing skips (6,444 total)**, 536.99s, exit0. This is one complete green run, with no timeout edits, assertion weakening or serial recheck required. The measured baseline moves from 6,430 to 6,439 (+9 T-645 controls).

Both app builds/types/lint pass (Desktop 0 errors / 1,398 existing warnings; new files 0 warnings). Website 775 tests. Local SQL 21/21; oracle 356,222,800 DZD; all 2,198 exports; actual 25-family SQL/Desktop/Website parity exact. Layer2 green: desktop810,mirror 774 (+36 explicit skips),tier4 zero discrepancies,sanity 820/820,canonical 319/319. No native Kotlin or full Docker Supabase Auth/REST claim.

## Next bounded local work

Continue **T-612/T-613**, specifically the remaining full authenticated FinancialsPage Auditor journey, then its registered off-render-thread/hygiene work. Do not reimplement the completed G-DETECT gates, original student projection, T-644 persistence fix or T-645 display projection. The shared-receipt browser harness remains isolated-card evidence, not full application/authenticated/Windows acceptance. Follow the root task registry and unknowns before choosing the exact next increment.

Standing external/operational limits: Windows packaged execution; source-document adjudication of the two quote-review questions and evidence gaps; T-642/SYNC-306 deferred migrations 0006–0013 rollout BEFORE client FI replay enablement. Keep the exclusion until server support is established. No remote database traffic, account/config mutation, automatic financial repair, migration/RLS change or bulk deduplication was performed.

## Reproduction

- Projection: `npx vitest run src/tests/features/financials/t-645-shared-receipt-presentation.test.tsx --maxWorkers=1 --minWorkers=1`.
- Review/UI neighborhood: t-511-webhook-diagnostics-ui + t-638-review-lifecycle + t-644-auditor-review-save + t-613-auditor-review-count + the above projection suite.
- Browser: `PLAYWRIGHT_MODULE=<installed playwright-core index.mjs> T644_EVIDENCE_DIR=<evidence dir> node --import tsx scripts/verify_t644_browser.mjs`. Reuses the existing harness; variable name retained for compatibility. Chromium binary defaults to `/usr/bin/chromium`; scratch files/loopback Vite server are owned and cleaned by the script. External traffic is blocked and a missing workbook/browser fails loudly.
- SQL: `npx vitest run src/tests/integration/real-excel-import-local-pg.test.ts src/tests/integration/real-excel-multiversion-import.test.ts --maxWorkers=2 --minWorkers=1`.
- Financial equivalence: `npm test -- --layer=2,3 --skip-typecheck`. Native Kotlin is environment-gated; TS mirror skips are explicitly reported.

Use two workers for full suite on this host; keep typecheck/build/lint out of the simultaneous full run. No assertions, skips or test timeouts were weakened.

## Important constraints

`paymentConflictEvidenceHash` hashes evidence LABELS as well as values. Never “polish” detector evidence strings merely to change the UI. Keep originals for reviews/support and project clerk wording separately. `Payment.category` is nullable; the display must say “Service non renseigné” instead of guessing tuition. Existing canonical formatters and names/labels remain the authority. The one production detector consumer is this card; the Website has no Auditor mutation consumer and needed no parallel implementation.
