# Session 77 Report — T-640 workstation continuation: the IndexedDB backup/restore + repeated-sync queued-snapshot proof (SYNC-305)

**Date:** 2026-12-04 · **Agent:** autonomous engineering session · **Base:** clean `main` at `db5913b7` (Website `6d22754` untouched — desktop-only change)
**Commits:** registration `27f353c4` (docs/recovery: task-registry Session 77 IN_PROGRESS + next-task ACTIVE, before any code) → implementation `ca75ca3d` (fix(sync): the queued-snapshot reconciliation + the proof suite) → closeout (this report + registries).

## The mandate and the unit chosen

The Session-75/76 handoffs named this session's queue head verbatim: *continue T-640's IndexedDB/workstation backup/restore and repeated-sync proof — restore an older backup after newer imports, re-import, push repeatedly, compare independent financial oracles; inspect `listInsertedForRun().entities` and `ExcelImportModal`'s mock-mode enqueue loop: those queued snapshots are workbook-derived and need explicit reconciliation against the now-refreshed stored coverage.*

## What was wrong (SYNC-305, proven RED before the fix)

The mock-mode enqueue loop queued ONLY the workbook-derived entities. When a run lands new payments for a student whose schedule already exists, the flush drops the already-present tranche rows and `refreshImportCoverage` (T-641) re-derives the STORED coverage from persisted receipts — but the queue kept pre-refresh amounts for those tranches. The strongest divergence case: an OLDER/subset workbook imported after a newer one — its own waterfall computes LOWER amounts, and those became the queue's LAST word. Measured RED (the new suite, phases 3–4):

- the queue's last T1 payload for `par-001|stu-001|tuition|1`: **40 000** vs the store's refreshed **80 000**;
- after six forced drains the recording server's T1 settled at **40 000** — the server-side settlement was silently REDUCED.

A second, subtler hazard surfaced during hardening: queue ids are `sync_<ms>_<random>`, and two same-identity entries enqueued in the same millisecond order randomly under the queue's primary-key iteration — a naive "append the refreshed snapshot" could still lose the last-write race by random tie-break (observed as a one-run flake, then eliminated by design).

## The fix (implementation `ca75ca3d`)

1. `RepositoryStorageAdapter` records each run's coverage-refreshed schedule — read back from the canonical repository stream AFTER the refresh (`observeByStudent`; only `imp-` rows whose label carries the server-derivable "Tranche N" identity) — exposed via `listCoverageRefreshedForRun(runId)`, cleared on `close()`. The FI/T0 registration row (« Frais d'inscription (FI) ») is deliberately excluded: `upsert_installment_from_import` derives no tranche identity from its label, so re-pushing it would INSERT a server duplicate (registered as **SYNC-306**, OPEN).
2. The enqueue loop is extracted verbatim from `ExcelImportModal` into `src/infrastructure/sync/import-sync-enqueue.ts` (`buildImportSyncBatchInputs`) — the exact production path, testable without React — with the reconciliation: each refreshed STORE snapshot **REPLACES** the same-identity workbook-derived installment inside the SAME batch. The queue's last word per tranche is the refreshed coverage by construction; a corrected-DEVIS conflict can no longer ride the queue either (the store's obligation wins — ADR-038's never-overwrite preserved).
3. The modal calls the seam; behavior is byte-identical for adapters without the coverage seam (legacy) and for Supabase mode (the enqueue only runs in mock mode).

## The proof (new suite `src/tests/integration/t640-workstation-backup-restore-sync.test.ts`, 5/5)

REAL ExcelJS workbooks (the 2026-2027 ETAT grid), the REAL `ImportEngine` + `RepositoryStorageAdapter` over the REAL mock repositories (delay-instant), the REAL `SyncService` + IndexedDB queue + AES-256 backup vault (fake-indexeddb), and a recording push handler modeling the canonical upsert identity semantics (payments by receipt — idempotent; installments by the label-derivable "Tranche N" identity; the FI row's insert-per-push documented).

Phases: (1) v1 import — store == independent hand-waterfall oracle for both students (AMRANI CE1: FI 25 000/T1 40 000/T2 23 000 due; BELKACIM 1AAM: T1 30 000); the OLDER backup taken; (2) v2 additional-payment import — store T1 refreshed to 80 000, queue consistent; (3) OLDER-subset re-import — the store never reduces (T-641) and, with the fix, the queue's last word stays 80 000 (exactly ONE T1 entry per run — the dedup invariant pinned); (4) six repeated drains — every receipt exact with one server row per receipt, per-tranche final == store == oracle, queue fully drained; (5) RESTORE the older backup (store reverts to 40 000; staging ARMED — production behavior), re-import v2, six more repeated drains — exact convergence (T1 back at 80 000 under both the staging and modal lanes).

The oracle is hand-derived from the variant definitions + the documented rules (the CALC-001 price matrix as data; the T-105 DEVIS backward cascade and the FI→T1→T2→T3 waterfall applied by hand) — never the pipeline's `deriveImportCoverage`.

RED/GREEN: with the adapter seam disabled, phases 3–4 fail exactly on the defect (2 failed / 3 passed); enabled, 5/5 — stable across three consecutive runs.

## Verification battery (all local offline; zero remote traffic)

- New suite 5/5 (RED→GREEN as above).
- Targeted families 217/217: t-640-commit-reconciliation 16 + t-641-import-coverage 16 + t-022 + t-171 (67/67); the backup/restore family t-300/t-415×3/t-581/t-505/t-487/t-305 (79/79); excel-import + sync-batch family (71/71).
- Full battery in 3 directory chunks (the unified single run exceeds this sandbox's 10-minute command cap): **6 407 passed / 17 environment skips** — 6 426 total = the Session-76 baseline 6 421 + these 5. Nine per-test 5 s timeouts under 4-worker contention (chunks 1–3) were each re-verified GREEN in isolation (the documented concurrency phenomenon; chunk 3 re-ran clean at 2 workers: 1 859/0); one file-level teardown error appeared only under full-directory chunk runs and never in any isolated rerun.
- Local offline PG lanes with the adapter change: `real-excel-import-local-pg` **6/6** and `real-excel-multiversion-import` **12/12** (PGlite harness, both workbooks, exact oracles).
- `npx tsc --noEmit` 0 · `npx tsc -p electron/tsconfig.json --noEmit` 0 · `npm run build` green (24.60 s) · `npm run lint` **0 errors / 1 398 warnings (baseline-identical)** · `npm run check:migrations` +0.

## Registered follow-ups (not expanded into, per the narrow-scope rule)

- **SYNC-306 (OPEN):** the FI/T0 registration row has no label-derivable identity in `upsert_installment_from_import` (insert-per-push). The seam excludes it (never re-pushed, never duplicated). Bounded remedy: extend the RPC identity (new migration) to recognise tranche 0, then lift the filter.
- **DATA-063 (OPEN):** the mock store's seeded academic calendar ends 2026-06-30 — current-anchor (Sept 2026..Mar 2027) mock-mode imports whose run triggers the coverage refresh fail closed on unknown years. The suite seeds a 2026-2027 year exactly like the PG harness; real deployments define years in Supabase. Remedy: a rolling current+next seed pair.

## Honest limits (TESTED maximum)

- The Layer-2 financial-equivalence pipeline was NOT re-run: no canonical financial derivation changed (`deriveImportCoverage`, the coverage seam contract, billing and allocation are untouched — the queue lane only), and the unified runner's Layer-1 alone exceeds this sandbox's command cap. The exact remaining check: `npm test` (the unified runner, Layers 0–3) on capable hardware.
- The standing owner-gated residuals remain: packaged Windows `.exe` execution and the rendered-browser matrix (the Session-76 handoff's environment lacked a Chromium binary; this session did not attempt a rendered check either).
- No remote Supabase traffic; no schema, RLS or migration change; no financial data mutation; the Website repository is untouched (desktop-only code paths — the sync/backup lane does not exist there).

## Next

1. The bounded students projection on `read_reconcile_inputs` (T-612's registered remainder).
2. T-612's rendered/Windows Auditor acceptance (owner-gated).
3. The Layer-2 equivalence rerun as the recorded residual check for this session.
4. SYNC-306 and DATA-063 as bounded follow-up tasks.
