# Session 76 — Auditor evidence verification and accuracy repairs

Date: 2026-12-03. Scope: the owner's Auditor re-inspection, continuing T-612/T-613/T-638. Base hub 38e2a4c; Website 6d22754 (unchanged). Registration d4c93a3; implementation 4b4e9dd; preservation/persisted-SQL follow-up 37f9a31. **TESTED maximum; no production database reads/writes or migration apply.**

## What the earlier gate did and did not establish

Session 73 established a source census for light-theme tokens and complete, WinAnsi-safe exports. It made no production change and did not adjudicate every financial finding against original cells. Sessions 72–75 supplied important engine/import fixes, but the G-DETECT-1 allowlist still called TASLGHOUA's carried-debt price warning a true anomaly. This session independently checked the source row and disproved that interpretation.

## Delivered behavior

- **AUDIT-512:** a charge PK must agree with known family/student/category evidence. Several candidate registration waves are explicitly unverified; array order never chooses an obligation/year. Both reconcilers use the same candidate resolver. Active PK and registration aliases for one obligation are counted together; reversed originals are excluded. The full census caught a regression in the independent repeated-source check for unresolved references; that check was restored, preserving the old BUG-021 guarantee as well as the new matching guards.
- **Student identity evidence:** append-only migration 0012 extends the existing gated `read_reconcile_inputs` with minimal, live, tenant-scoped student identities. The client walks the student projection with 1000-row keyset pages when an older reader lacks it. A read failure returns an error rather than a falsely certified reconciliation. Staff gates, RLS, existing financial projections and all old migration bytes are preserved.
- **AUDIT-513:** annual price checks recognize carried debt only when a unique same-run original quote and prior-debt charge, same family/student, one attributable tuition year, and exact schedule arithmetic prove the decomposition. Unknown/multi-year/foreign evidence does not suppress outliers. Automatic `Alignement devis Excel (T-105)` notes are provenance, not proof of negotiated prices; genuine negotiated schedules remain supported.
- **T-613 presentation:** reviewing an uncertain finding no longer subtracts another actionable mismatch from the summary. Remaining unknowns display an amber non-verifiable count rather than a green clean status. Generated IMP receipt identifiers move from the main table to collapsed support references. New identity/ambiguity/prior-debt explanations use concise French, names, dates, amounts, hypotheses and concrete investigation steps. No review or audit action changes money.
- **Verification reliability:** T-626 readiness now probes its own TCP endpoint instead of the shared `.local-pg.json` file. Running multiple offline suites reproduced the old state-file race. The full persisted-workbook Auditor now has its own integration control alongside totals, re-import and actual Website parity.

## Complete available-workbook census

Each workbook was imported ALONE. The evidence files contain every non-reconciled detector finding and every import finance warning, workbook SHA-256, detection-rule counts, evidence, candidate original rows/cells and explicit limits. Healthy/reconciled rows are counted separately. The optional evidence writer is part of the existing G-DETECT-1 suite, not another detector.

| Population | Old workbook before/after | New workbook before | New workbook after |
|---|---:|---:|---:|
| Generated detector rows, including healthy explanations | 1119 | 3133 | 3135 |
| Reconciled explanations | 864 | 2388 | 2391 |
| Unverified (missing server summaries/catalog in the isolated audit) | 254 | 742 | 742 |
| Price outliers needing source documents | 1 | 3 | 2 |
| Import finance warnings | 1 | 6 | 6 |

New-workbook delta: remove the one false current-price accusation, add three independently explained carry-forward rows; total grows by two. Nothing disappears silently. The remaining source quote questions are BENHASSEL (old workbook) and BENADOUDA/OUAGED (new workbook). The engine's own `legitimate_large` or `suspicious` labels are not accepted as independent proof of a financial mistake or valid agreement.

| Independently classified non-healthy detector rows plus import warnings | Old | New |
|---|---:|---:|
| Confirmed source inconsistency | 0 | 1 |
| Ambiguous / evidence unavailable | 255 | 747 |
| Duplicate warning about the same quote | 1 | 2 |
| Proven false positives remaining in these classified populations | 0 | 0 |
| Proven financial losses | unknown | unknown |

The ambiguous totals include routine missing-summary/catalog coverage findings; they are **not** 1002 confirmed financial errors. Every warning remains in the evidence files with its classification, source cells and duplicate relationship where established. No historical/resolved error or separately validated negotiated agreement was inferred from incomplete source records. TASLGHOUA's repaired current-price warning is a documented **pre-fix false positive**, not counted as a remaining error.

### Specific original-cell checks

- `2027-2026.xlsx`, `ETAT 20262027`, row 814, TASLGHOUA NAILA: L814 = 300000, N814 = 394000 carried debt. Tuition waves = 664000 = 270000 annual tuition + 394000 prior debt; the 30000 registration fee accounts for the gross quote's other term. Previously the detector called the entire 394000 a price inflation. No original year of that debt is fabricated.
- Same sheet, row 840, BERDAI MAROUAN: L840 = 318000, P840 = 127000, so the receivable should be 191000. Q840 is 99000 and its formula references **L839-P839**. Source discrepancy = -92000 DZD. This confirms a spreadsheet inconsistency; it does not prove the persisted balance is wrong or that 92000 was lost. No workbook/business row was automatically changed.
- Same sheet, OUAGED ARIS row 954: L954 formula `2650000-J954`, cached 2645000. The value is in the original workbook; typo versus exceptional agreed terms remains ambiguous. BENADOUDA row 647 and BENHASSEL old-workbook row 110 likewise require the original agreed quote/transport terms.
- HEROUA rows 770/771 and KHALEF rows 1065/1090 retain contradictory values. Similar names, phone evidence and amounts are not proof that one row should be deleted; their classifications stay ambiguous.

## Verification

- Focused pre-closeout neighborhood: 9 files / 184 passed; red controls reproduced the charge, summary, prior-debt and automatic-note defects. Additional unresolved-source preservation control and persisted-SQL control added during full verification.
- `node scripts/schema-test/t612-reconcile-identities.mjs`: **16/16**. 1501-row projection; super_admin/financial_officer/support_staff permitted; teacher/parent/anon denied; foreign and deleted students excluded; minimal keys only; RLS retained; reusable `scripts/verify_t-612.sql` executed verbatim.
- Real workbook local PostgreSQL suite after persisted-Auditor extension: **6/6**. Whole persisted Auditor census: 0 confirmed mismatches, 0 duplicate events, 0 unjustified amounts, 0 date conflicts; 2 quote outliers, 742 explicit unknowns, 2391 reconciled explanations, matching the isolated-workbook report.
- Real multi-version local PostgreSQL suite: **12/12**, including interrupted coverage recovery. Identical re-import remains a no-op, stable counts and no rejected rows.
- Original-workbook/DB charge projection **356222800 DZD** exactly (raw 356882800, documented 660000 first-wins identity-merge difference). SQL/Desktop/actual sibling Website exact for **25 families**. Real inspector PDF/XLSX export includes all **2198 payments**.
- Website **775/775**, strict typecheck/lint/build passed. No Website code change or second Auditor engine.
- Final serialized `npx tsc --noEmit` and Electron tsc passed. Desktop build 27.75s; full lint 0 errors / 1398 existing-or-recorded warnings. Migration guard: 12 files, old files unchanged.
- Default equivalence launcher encountered the documented tsx CLI Unix-socket EPERM. Same programs ran through `node --import tsx`: Desktop 810/0/10 expected-error cases; mirror 774/0/10/36 explicit skips; tier4 784/820, zero discrepancies; sanity 820/820, canonical 319/319.
- Final full Desktop census: **409 files (408 passed / 1 skipped), 6416 passed / 0 failed / 5 existing live skips**, 366.81s. Baseline6395 +21 new controls: resolver+7, pricing+5, student-reader+5, summaryUI+3, whole-persisted-Auditor+1. First full run caught one lost repeated-source check (6413 passed/1 failed); repaired without weakening its assertion, then the entire final tree passed. A concurrent standalone tsc was killed137 for resources; the final serialized `npx tsc --noEmit` retry passed (exit0), followed by the migration guard.

## Honest limits and next work

No remote production finding census was taken: all DB work used the local PostgreSQL/PGlite harness and the canonical fresh migration chain. This is not the Docker Supabase Auth/REST stack. Migration 0012 has not been applied remotely; the client's old-reader fallback is tested. Coordinate the existing deferred 0006–0011 window with 0012 rather than implying deployment happened.

Actual Chromium screenshots could not run: `/usr/bin/chromium` is a launcher whose `/usr/lib/chromium/chromium` binary is missing. Playwright's headless-browser download failed through the gateway (400/blocked responses). No screenshot or packaged Windows verification is claimed; DOM interaction tests and source theme/export controls passed. Native Kotlin was not run.

The complete production-history classification still needs original receipts/agreed terms, configured catalogs and current server evidence in an authorized operational window. The 742 isolated-workbook unknowns are expected missing inputs, not conclusions about production debt. T-612's registered off-render-thread execution/hygiene remainder and packaged/rendered acceptance should not be declared complete just because G-DETECT gates pass. T-640's IndexedDB backup/restore/repeated-sync snapshot proof remains a separate queued task. No bulk deduplication cleanup or automatic financial correction was attempted.
