# Handoff — Session 77 → 78

Owner priority: the T-640 workstation lane (the Session-75/76 handoff queue head) is now CLOSED at the mock/IndexedDB layer. Registration `27f353c4`; implementation `ca75ca3d`. Read `session-77-report.md` and the SYNC-305 entry in `docs/recovery/problem-registry.md` first. No Website source change (desktop-only paths).

## Delivered

SYNC-305: the mock-mode sync queue's Excel-import tranche payloads are reconciled with the post-T-641 refreshed STORE coverage. The enqueue loop lives in `src/infrastructure/sync/import-sync-enqueue.ts` (`buildImportSyncBatchInputs` — the exact production path, testable without React); `RepositoryStorageAdapter.listCoverageRefreshedForRun(runId)` snapshots each run's refreshed schedule from the canonical repository stream, and the seam REPLACES each same-identity workbook-derived installment with the refreshed STORE snapshot inside the same batch. Deterministic by construction (same-millisecond queue-id ordering cannot let a stale row win the last write); a corrected-DEVIS conflict can no longer ride the queue (ADR-038 preserved — the store's obligation wins, corrections stay in the review lane).

RED was proven exactly on the defect before the fix: an older/subset workbook imported after a newer one made T1 40 000 the queue's last word while the store said 80 000, and six repeated drains reduced the recording server's settlement to 40 000. GREEN is stable across repeated runs, and the full mandate scenario — older-backup RESTORE after newer imports → re-import → repeated pushes, with the post-restore staging lane ARMED alongside the modal lane — converges exactly against the independent hand-waterfall oracle.

## Measured verification

New suite `t640-workstation-backup-restore-sync.test.ts` 5/5 (real workbooks, real engine/adapter/mock repositories, real SyncService + IndexedDB queue + AES-256 backup vault, a recording server modeling the canonical upsert identities). Targeted families 217/217. Full battery chunked by directory: 6 407 passed / 17 environment skips — 6 426 total = the Session-76 baseline 6 421 + 5; every per-test contention timeout re-verified green in isolation. Local offline PG lanes with the adapter change: 6/6 and 12/12. Renderer + Electron tsc 0; build 24.60 s; lint 0 errors / 1 398 warnings (baseline-identical); check:migrations +0. Zero remote traffic; no schema/RLS/migration change; no canonical financial derivation touched.

## Reproduction

From `elimtiyaz-desktop`:
- `npx vitest run src/tests/integration/t640-workstation-backup-restore-sync.test.ts` (the full scenario; RED reproduces by disabling `recordCoverageRefreshed` in the adapter's flush).
- `npx vitest run src/tests/integration/real-excel-import-local-pg.test.ts` (6 controls) and `src/tests/integration/real-excel-multiversion-import.test.ts` (12 controls) — PGlite harness, no Docker needed: `node scripts/schema-test/local-pg.mjs start --fresh --port 5433 &` if you need a manual instance (the suites spawn their own).
- Gates: `npx tsc --noEmit`; `npx tsc -p electron/tsconfig.json --noEmit`; `npm run build`; `npm run lint`; `npm run check:migrations`.
- NOTE for slower hardware: the full single-run `npx vitest run --maxWorkers=4 --minWorkers=1` exceeds a 10-minute command cap here — directory chunks were used; per-test 5 s timeouts under 4-worker contention are the documented flake class (isolate before attributing).

## Remaining priorities and honest limits

1. The bounded students projection on `read_reconcile_inputs` (T-612's registered remainder) is the next functional lane; then the owner-gated rendered/Windows Auditor acceptance (a working Chromium was NOT available in this environment either — no rendered claim is made).
2. The Layer-2 financial-equivalence rerun (`npm test`, the unified runner) is the recorded residual check for this session — no canonical derivation changed, so parity is expected baseline-identical; run it on capable hardware.
3. SYNC-306 (OPEN): the FI/T0 registration row has no label-derivable identity in `upsert_installment_from_import` (insert-per-push). The seam deliberately excludes it — never re-pushed, never duplicated. Bounded remedy: a new migration extending the RPC identity to tranche 0 (or an explicit `p_tranche_number` argument), then lift the adapter filter.
4. DATA-063 (OPEN): the mock store's seeded academic calendar ends 2026-06-30 — current-anchor mock-mode imports that trigger the coverage refresh fail closed without a covering year (the suite seeds 2026-2027 like the PG harness). Remedy: a rolling current+next seed pair.
5. Standing constraints unchanged: zero remote Supabase egress; migration 0012 stays local-only (coordinate with the deferred 0006–0011 window); never weaken RLS; never auto-rewrite money — conflicts ride the review lane.

No remote DB traffic, RLS weakening, old migration edits, financial data repair or broad cleanup. TESTED maximum until the required operational checks.
