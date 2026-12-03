# Handoff — Session 76 → 77

Owner priority: improve and verify the actual Auditor beyond the previous G-DETECT-4 source/export census. Read session-76-report.md and evidence/session-76 first. Registration d4c93a3; implementation 4b4e9dd; unresolved-source preservation + whole persisted SQL Auditor 37f9a31. No Website source change.

## Delivered

T-612/T-613 bounded continuation / AUDIT-512/513. Compatible unique charge candidates only; ambiguous multi-wave links unverified; mixed-alias duplicate charges detected; reversed originals excluded; repeated unresolved sources still detected (the full census caught the initial regression; fixed). Minimal student identity projection in migration 0012 and old-reader keyset fallback. Prior-debt price false accusation repaired only with exact same-run quote/debt/schedule proof. Auto Excel alignment notes do not certify negotiated prices. UI actionable count no longer subtracts unrelated unknown reviews; explicit unknown-count posture; IMP identifiers only in support details.

Complete per-workbook evidence: 1119 old / 3135 new generated detector rows; every remaining non-reconciled finding and every finance warning has evidence/classification in the two JSON files. Source BERDAI row 840 Q840 incorrectly references L839-P839: -92000 DZD source discrepancy, no financial loss inferred. TASLGHOUA N814=394000 explains 664000 schedule as 270000 annual +394000 historical debt; old allowlist was wrong. OUAGED/BENADOUDA/BENHASSEL source quotes still require agreed terms; HEROUA/KHALEF identity contradictions remain ambiguous. Never auto-merge/delete or rewrite money based on those alerts.

## Measured verification

Local SQL projection/persona matrix 16/16 on 1501 students, all established staff roles + denied teacher/parent/anon, tenant/deleted-row isolation and RLS intact. Real workbook local SQL suite 6/6, including the WHOLE persisted Auditor matching the isolated input census (2 outliers,742 unknowns,2391 reconciled; zero confirmed/duplicate/unjustified/date errors). Actual re-import no-op; 356222800 DZD projected charge total exact; 25-family SQL/Desktop/actual Website parity; all 2198 payments in PDF/XLSX. Multi-version PostgreSQL 12/12. Website 775; both builds/tsc/lint; equivalence baseline-identical: sanity 820/820, canonical 319/319, tier4 zero discrepancies. Final Desktop:409 files (408 passed/1 skipped),6416 passed/0 failed/5 existing live skips,366.81s. Baseline+21 controls. Final build 27.75 s,lint 0 errors/1398 warnings.

## Reproduction

From elimtiyaz-desktop:
- `node scripts/schema-test/t612-reconcile-identities.mjs` (self-contained fresh local PG).
- `npx vitest run src/tests/integration/real-excel-import-local-pg.test.ts` (6 controls; fresh local DB).
- `AUDITOR_EVIDENCE_DIR=<absolute evidence output> npx vitest run src/tests/integration/g-detect-1-real-workbook-zero-false-positives.test.ts` (both workbooks independently, full finding census).
- `npx vitest run --maxWorkers=4 --minWorkers=1`; `npx tsc --noEmit`; `npm run build`; `npx tsc -p electron/tsconfig.json --noEmit`; `npm run lint`; `npm run check:migrations`.

Do not poll shared .local-pg.json for readiness: use the per-instance TCP port. pg returns Date objects; pass JSON/PostgREST ISO strings into production payment/installment mappers. The tsx CLI cannot create its Unix socket; run the same equivalence programs through `node --import tsx` and include `--generated` on Desktop/mirror runners. Avoid simultaneous heavy typechecks/builds/full suites; one redundant standalone tsc was killed137 under concurrency, whereas build/typechecks otherwise pass.

## Remaining priorities and honest limits

1. Auditor acceptance still needs actual rendered-browser/packaged Windows review. /usr/bin/chromium exists but its /usr/lib/chromium/chromium binary is missing; browser downloads were gateway-blocked. No screenshot is claimed. DOM tests pass. Complete T-612's registered off-render-thread/hygiene remainder after measuring the actual deployed workload; do not call all T-612/T-613 done from gate counts alone.
2. Adjudicate the source quotes/identity contradictions only with agreed terms, receipts and current authorized server evidence. Missing summaries/catalogs in isolated fixtures explain most unknowns and do not prove production debt.
3. Migration0012 remains LOCAL ONLY; old-reader fallback is tested. Coordinate it with the existing deferred0006–0011 apply window; never burn remote quota on repeated tests.
4. T-640's IndexedDB backup/restore/repeated-sync queued snapshot proof remains next separate functional lane (Session75 handoff); do not equate stored tranche correctness with queued payload correctness.

No remote DB traffic, RLS weakening, old migration edits, financial data repair or broad cleanup. TESTED maximum until required operational checks.
