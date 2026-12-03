# Handoff — Session 78 → 79

Read Session-78 report and the current queue first. Work was pushed incrementally:fc510a7 registration →165b190 T-642 backend identity fix →15937f5 T-643 harness lifecycle fix. Final evidence/inventory/baseline closeout follows these commits.

## What now works locally

The canonical import upsert recognizes exact `Frais d'inscription (FI)` as tranche0. Replaying actual bulk-import FI snapshots, with different or absent workstation refs, updates one existing obligation. Six direct/six batch pushes keep counts and totals stable. Years/students/custom labels/provenance/NULL-year claims are covered. New migration0013, no signature/security/RLS changes.

Local PostgreSQL instances no longer terminate each other through the shared lifecycle pointer. Each port owns its watchdog; `stop --port N` targets that instance. Plain stop keeps its latest-instance meaning. Keep probing the intended TCP port for readiness. Both real-workbook SQL suites now pass concurrently21/21; real two-server shutdown regression1/1.

Final disjoint411-file coverage6425 passed/5 existing skips. The core sweep had one stale exact migration-list expectation; added0013 and reran all52 tests in that file green. No unresolved failure. Both builds/types/lint,Website775,equivalence zero discrepancies. Exact356222800 DZD charge projection,all2198 payment exports,25-family SQL/Desktop/actual Website parity. Detailed commands and honest aggregation in session-78-report.md.

## Next work and boundaries

1. **T-642 deployment/client enablement:**0013 is NOT remotely applied. Coordinate with deferred0006–0012. Keep the existing FI refreshed-snapshot exclusion in repository-adapter.ts and import-sync-enqueue.ts until the server supports tranche0 identity. Only then lift it and extend the workstation proof to FI paid-later changes through both sync lanes. SYNC-306 remains OPEN for this operational/client leg. Never enable FI replay against old servers or auto-repair historical duplicates.
2. **T-612 operational acceptance:** actual rendered Auditor review,Windows package check,and source-document adjudication. Existing0012 student projection + old-reader tenant/deleted-row keyset fallback are already implemented and16/16 locally rechecked. Do not duplicate that work.
3. **Revalidate the stale mock-calendar note:** pedagogy-seed.ts includes2026-2027. The second DATA-063 entry conflicts with the earlier placement-data ID and claims an expiry not supported by the current source. Reproduce before changing seeds or allocating a corrected finding ID.

Zero remote Supabase traffic/account mutation/live migration apply or RLS weakening. T-643 is resolved locally; T-642 backend maximumTESTED,rollout pending. No new UI layout was introduced. The two genuine Auditor outlier reviews and742 unverified findings remain evidence-dependent; do not mass-dismiss or silently modify money.

Reproduce offline SQL:
`npx vitest run src/tests/integration/real-excel-import-local-pg.test.ts src/tests/integration/real-excel-multiversion-import.test.ts --maxWorkers=2 --minWorkers=1`

Reproduce harness isolation:
`npx vitest run src/tests/integration/local-pg-instance-isolation.test.ts`

The tsx CLI IPC restriction can block the unified equivalence launcher. The report records the successful temporary `node --import tsx` substitution; source runner and assertions stay unchanged.
