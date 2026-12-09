# Session 80 — Shared-receipt Auditor evidence clarity

Date: 2026-12-09. Task T-645 / AUDIT-515, continuing the Session-79 handoff. Base hub `44b0173f`; Website `6d22754`, unchanged. Registration `ff941a5e`; implementation `ff9b2923`. Maximum status TESTED; full authenticated-page, Windows and operational/live acceptance remain separate.

## What changed

The Auditor's shared-receipt finding exposed internal payment ids, generated receipt references and raw method/status/property names in its title and expanded evidence. Closing technical details could not hide these strings because they originated in the detector report itself.

A display-only projection now lives in the existing Auditor card. It uses canonical pupil/family display names, French category/method/status labels, date and currency formatters, and the original finding amount. The clerk sees each actual payment's person, service, amount, date and state. Missing category/person information is labelled as unknown; ids never substitute for names. Wording asks the clerk to compare supporting records before deciding whether correction is warranted. Original technical explanation/evidence and references remain available in the existing closed support section.

The original detector finding is still used for review persistence, hashing, suppression, counts, severity, navigation and amount. Its ids and original label/value evidence are immutable. This avoids invalidating previously saved reviews when presentation changes. The existing search additionally matches the visible title/pupil evidence while retaining receipt/id lookup. No second detector, financial calculation, backend contract, RLS policy, migration or Website implementation was introduced or changed.

## Reproduction and regression proof

- Entry: clean synchronized main at `44b0173f`, with the previous session's measured 6,430-test baseline. This session's pre-repair focused baseline passed 34/34 (`t-511-webhook-diagnostics-ui`, `t-638-review-lifecycle`, `t-644-auditor-review-save`, two workers).
- Initial new suite: five failures / one passing original-payload/hash control against the old UI. Both IMP and ordinary receipt references leaked; original technical explanation was not in support; the reviewed-row title and missing-name handling were wrong. An additional search control separately failed before extending the existing filter.
- Nine permanent T-645 controls cover both receipt forms, original support evidence, original callback/hash and financial-input immutability, existing-review suppression, visible-title/pupil/receipt search, per-payment cross-family names, nullable category and missing names. Final focused evidence: 46 distinct controls across the projection/review/UI neighborhood, including the final projection file 9/9. Typecheck caught the nullable category contract; the final implementation labels it “Service non renseigné” without inventing a service.
- Actual Chromium command: `PLAYWRIGHT_MODULE=<installed playwright-core index.mjs> T644_EVIDENCE_DIR=<hub>/docs/recovery/evidence/session-80 node --import tsx scripts/verify_t644_browser.mjs`. Reuses and extends the existing browser harness, importing the REAL workbook through the existing G-DETECT helper, rendering the actual card/CSS, and using the actual mock review repository.
- Browser passes at 1024/1280/1920 px for BOTH original-workbook and expanded shared-receipt layouts, with zero document overflow. Visible title/evidence contain no raw ids/receipt/cash/paid/createdAt; opening support reveals original references; visible-title search works. A labelled duplicate is planted solely to exercise the review lane, not asserted of the original workbook. Thrown failure → false result → successful retry saves exactly one review with the ORIGINAL evidence fingerprint; existing suppression and retained-draft behavior pass; financial inputs unchanged; zero page errors or external requests.

## Final checks

`npx --no-install vitest run --maxWorkers=2 --minWorkers=1`: **412 files passed / 1 skipped (413 total); 6,439 tests passed / 0 failed / 5 existing skips (6,444 total)**, 536.99s, exit0. This is one complete green run, with no timeout edits, assertion weakening or serial recheck required. The measured baseline moves from 6,430 to 6,439 (+9 T-645 controls).

- Renderer `npx --no-install tsc --noEmit`, Electron `npx --no-install tsc -p electron/tsconfig.json --noEmit`: exit0. New/affected files targeted lint: 0 errors/warnings. Full Desktop `npm run lint`: 0 errors / 1,398 existing warnings.
- Desktop `npm run build`: exit0; Vite 18.25s. `npm run check:migrations`: 13 current files, 152 archive files, +0 changes/additions.
- Website `npm run test`: 62 files / 775 passed. `npm run lint`, `npx --no-install tsc --noEmit` and `npm run build`: exit0, including strict build typechecking. No Website source change.
- `npm test -- --layer=2,3 --skip-typecheck`: GREEN. Desktop 810 passed/0 failed/10 expected error-equivalence cases; mirror 774 passed/0 failed/10 expected errors/36 explicit skips; tier4 784/820 compared with zero discrepancies; sanity 820/820 and canonical 319/319. Native Kotlin and unified-runner live/backend layers explicitly environment-gated; separate local SQL execution is recorded below.

The full run executed both local PostgreSQL real-workbook suites: 9/9 plus multi-version/re-import 12/12 (21/21 total), and the real two-server lifecycle test 1/1. Runtime evidence confirms the independent annual-charge projection **356,222,800 DZD** exactly, all **2,198 payments** represented in complete PDF/XLSX exports, and exact financial parity for **25 families across SQL/Desktop/actual sibling Website engine**. Each original workbook's G-DETECT gate also passed independently. Original-workbook browser streams contain 2,198 payments, 5,956 installments, 3,342 ledger entries, 741 parents and 1,137 students; the original census remains 2 quote-review questions, 742 explicit evidence gaps and 2,391 reconciled explanations. The planted duplicate changes only its declared acceptance scenario, never the source workbook or real financial records.

## Limits and next work

T-645 is a bounded display repair for SHARED-RECEIPT findings, not a blanket cleanup of every other Auditor finding family. The detector's original classification is preserved. The isolated Chromium card harness is not a full authenticated FinancialsPage or Windows Electron check. The local PostgreSQL/PGlite canonical-migration harness is not the full Supabase Auth/REST stack. No remote Supabase traffic or remote migration/account/config change occurred.

Next local work: T-612/T-613's remaining authenticated Auditor journey and off-render-thread/hygiene acceptance. Windows packaged execution, source-document adjudication of the outstanding quote questions, and T-642/SYNC-306 deployment/client enablement with deferred migrations 0006–0013 remain open. Keep the refreshed-FI exclusion until rollout support is established. No financial data was repaired automatically and no broad deduplication sweep was performed.

Evidence: `docs/recovery/evidence/session-80/` contains screenshots and structured browser/final verification. Session-80 handoff and the root registries carry the same scope and remaining gates. Both repositories' clean main/remote equality and credential-free remotes are checked after pushing closeout.
