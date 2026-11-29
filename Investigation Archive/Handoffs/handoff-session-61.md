# Session 61 — active verification checkpoint

Date: 2026-11-29. Continue the same owner-directed Dashboard + single Payment UI scope; do not duplicate tasks. Source is pushed (last application change bc346c9; verification runner/test allowance through db5d377). Read session-61-report.md and the Session-60 inventory.

Completed: final rendered matrix and expanded successful pointer move/resize/save/full-reload matrix; both production builds/types/lint; actual SQL/Desktop/Website parity for 25 real families and all 2198 real receipts exported. Evidence JSON/screenshots are in docs/recovery/evidence/session-61/.

Initial complete census: 384 files / 6137 passed / 1 failed / 5 skipped. Sole failure was unchanged T-512 E’s 1-second batch-close race. db5d377 aligns it with the SAME suite’s existing 12-second allowance; assertions unchanged, targeted case and whole seven-case suite now GREEN. A fresh whole run is underway. Baseline has NOT moved yet.

Remaining final gates (run sequentially if the transient process is gone):

1. Desktop: `npx vitest run --maxWorkers=2 --minWorkers=1` — measure complete counts before updating scripts/test-baseline.json. Expect the new six Session-60 and two Session-61 regressions above the measured 6130 opening tests; do not invent counts.
2. Website: `npx vitest run --maxWorkers=2` (Vitest 4 rejects Desktop’s --minWorkers flag; first command executed zero tests). Source remains d0bbc699.
3. Actual workbook offline probes: boot `node scripts/schema-test/local-pg.mjs start --fresh --port 5437`; run `PROBE_TWICE=1 node --import tsx scripts/schema-test/probe-import-parity.mjs 5437` for WB2, then the same command with `../Excel/Suivis clients  2026_2027.xlsx` as final argument for WB1. Fresh local PG per probe; require stable counts, zero rejected rows, mismatched names 0 and diff 0. No live connections.
4. Canonical backend runner with --host 127.0.0.1 --port 5437 --user postgres --database postgres; sync_round_trip.ts with EQ_SKIP_PROVISION=1 EQ_HOST=127.0.0.1 EQ_PORT=5437; restart local PG fresh for each.
5. Unified equivalence wrapper again hit tsx IPC EPERM. Run the SAME generator (seed42/count500), desktop + mirror (--generated), tier4 and sanity comparators via `node --import tsx`; use the wrapper’s exact arguments/copy procedure. No application/dependency change to bypass it.
6. Check migrations against e242561, zero secrets in added lines, clean Website/Hub status and immediate push. Then finalize this handoff/report, session log, task/problem/change-log and SESSION-STATE/next-task.

Current scope remains IN_PROGRESS until these gates complete. Windows packaged Electron staff journeys and rendered authenticated Website remain explicit manual gaps; status TESTED, never VERIFIED. T-612/T-587/T-613’s separate year/trigger/debt-basis work remains OPEN. T-637/ARCH-054 follow the owner UI priority per the current queue.
