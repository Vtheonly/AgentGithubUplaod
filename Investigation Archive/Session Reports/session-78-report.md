# Session 78 report — 2026-12-03

Started from clean synchronized hub `f32652f` and Website `6d22754` on main. Android read-only reference `9a414b1`. The owner's pasted investigation described T-640 work already shipped; the queue's student projection pointer was also stale (migration0012 and the keyset fallback were already present). Selected the registered SYNC-306 server defect, then fixed TEST-509 discovered during its required offline verification. No remote Supabase calls, live migration apply, financial repair, account mutation or RLS change.

## Delivered

- **T-642 / SYNC-306 backend TESTED**, registration `fc510a7`, implementation `165b190`. New immutable migration0013 replaces the existing upsert_installment_from_import with the same function signature/security attributes and write behavior. Its sole functional difference: the exact canonical `Frais d'inscription (FI)` label resolves tranche0. Bulk-import FI rows therefore match the established year-aware obligation identity on retry. Existing mobile provenance priority and Tranche N/custom-label behavior remain. Source-of-truth note updated.
- Three regression controls use actual imported workbook rows: six direct retries across same/different/absent workstation refs; six sync_apply_batch pushes without count/financial-total inflation; year/student separation, custom-label provenance and legacy NULL-year claiming. Every control rolls back its transaction. Added an academic-year window to the existing real-workbook harness so it exercises resolved-year identity too.
- **T-643 / TEST-509 RESOLVED-TESTED**, implementation `15937f5`. Concurrent local-PG servers previously shared one lifecycle marker; one server's cleanup deleted it and the others self-terminated. Each port now owns its watchdog marker. Explicit-port stop targets that server; default stop still follows the latest-instance pointer. Cleanup checks PID ownership; runtime markers are ignored by git. Real two-server regression proves the survivor accepts queries beyond the watchdog interval and that default stop works.
- Updated the T-575 exact migration inventory to include0013; the drift guard remains strict.

## Executed evidence

All commands below run from elimtiyaz-desktop unless stated otherwise.

| Check | Result |
|---|---|
| Pristine-main `npm run test:vitest -- --maxWorkers=2 --minWorkers=1` | 410 files;6421 passed,5 skipped;624.74s |
| T-642 pre-fix targeted real-workbook SQL run | 3 assertion failures: new FI identity inserted; batch counts inflated; next-year FI retry inserted again |
| `LOCAL_PG_PORT=5452 npx vitest run src/tests/integration/real-excel-import-local-pg.test.ts` after0013 | 9/9; actual workbook import/re-import and new controls |
| Final concurrent `npx vitest run src/tests/integration/real-excel-import-local-pg.test.ts src/tests/integration/real-excel-multiversion-import.test.ts --maxWorkers=2 --minWorkers=1` | 21/21;51.80s; verifies harness isolation under real imports |
| `npx vitest run src/tests/integration/local-pg-instance-isolation.test.ts` | RED before lifecycle fix; GREEN1/1 after,16.35s |
| Focused workstation-backup/sync + multiversion + t-593 + t-640 + t-591 | 5 files;78/78 |
| `node scripts/schema-test/t612-reconcile-identities.mjs` |16/16;1501 students,staff/teacher/parent/anon controls,RLS retained |
| Final core sweep (both SQL files excluded,3 workers) |408 files;6402 passed,1 failed,5 skipped;418.39s |
| `npx vitest run src/tests/infrastructure/t-575-preflight-target.test.ts` after inventory update |52/52;the sole core failure repaired |
| Renderer + Electron `tsc --noEmit` |0 errors,also rerun after new harness test |
| Desktop `npm run build` |pass,Vite25.25s |
| Desktop full lint after T-642 |0 errors,1398 existing warnings;new T-643 file/script separately linted with0 warnings |
| `npm run check:migrations` |13 canonical files;only0013 added;existing migrations unchanged |
| Website `npm test`,build,lint |775/775;strict production build and lint pass |

Final **disjoint file coverage**:411 files (410 passed,1 skipped),6425 passed,5 existing skips,0 unresolved failures. Calculation:core6402 passes minus51 passes from the initially failing52-test inventory file, plus its corrected52-pass rerun, plus21 SQL tests and1 new harness test =6425. Do not describe the earlier core invocation itself as green. The new harness file was created after that sweep enumerated its files and was tested separately. Baseline updated to6430 total tests.

### Financial and Auditor facts

Actual `Excel/2027-2026.xlsx` identity projection charge oracle **356222800 DZD** exactly matches local SQL. Payment fields also match:FI25000,V2 108606100,V2_ALT23938500,V3 19999900,T1 8496500,T2 851000,T3 702000. Re-import preserves financial identities/counts. Export adapters cover all2198 persisted payments, with complete PDF receipt census and exact spreadsheet amounts.

SQL/Desktop/actual sibling Website canonical financial summaries match exactly for25 sampled families. These are actual read-side calculations, not rendered-browser claims. Persisted Auditor census:confirmed_mismatch0,duplicate_event0,unjustified_amount0,date_semantic_conflict0,outlier_review2,unverified742,reconciled2391. The two outliers remain BENADOUDA and OUAGED; the TASLGHOUA394000 carried-debt explanation remains reconciled. Unverified findings are not certified errors or dismissed as harmless.

The full core run includes both original-workbook gates and the adversarial Auditor corpus. No UI screen changed in this session; existing plain-language presentation remained covered.

### Equivalence launcher constraint

Original `npm test -- --layer=2 --skip-typecheck` stopped before generation because tsx CLI IPC could not bind its Unix socket (EPERM). A temporary copy of the SAME unified runner in scripts/ replaced only `npx tsx` with `node --import tsx` and spread those launcher arguments; it was deleted afterward. No assertions/scenarios/production files were changed for that workaround. That run passed:desktop810/0 failed/10 expected error controls;mirror774/0 failed/10 error controls/36 documented skips;Tier4 784/820 equivalent +36 skips,0 discrepancy rows;sanity820/820,canonical319/319,0 discrepancies.

## Limits and handoff

T-642 is a tested SERVER repair, not a completed production rollout. Migration0013 is local-only and must join the deferred0006–0012 deployment window. Keep both current refreshed-FI enqueue exclusions until server support is deployed/proven; no historical duplicate cleanup or guessed financial correction. Desktop/Android signatures remain unchanged; Website remains read-only. UNKNOWN-029 FI re-enrollment policy is untouched.

T-612 rendered Auditor acceptance, Windows packaged checks and source-document adjudication remain. The remaining operational findings need original evidence. Do not reimplement the shipped student projection.

The Session-77 mock-calendar note needs revalidation: current pedagogy-seed.ts already contains2026-2027, and its DATA-063 ID collides with an older placement-data problem. The claim that every seed endsJune2026 is not established at this checkout. No speculative calendar change was made.
