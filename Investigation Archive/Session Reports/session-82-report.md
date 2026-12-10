# Session 82 — Local authenticated Auditor readiness

2026-12-10. Approved T-612/T-613 continuation; hub synchronized from `21cb8e1f` to `2b39be39`, Website unchanged at `6d22754ad805a94450e0e08c7bb1923a818777a7`. Both main trees were clean before work. Registration `42c06191`; infrastructure evidence `a03164b9`. No application source, production configuration, financial record, RLS policy or canonical migration changed. T-646's direct payment inspection was already delivered by Session 81 and was not reimplemented.

## Actual stack attempt — BLOCKED_INFRASTRUCTURE / TEST-511

Prepared Supabase CLI 2.116.0, isolated scratch project `elimtiyaz-auditor-s82`, PostgreSQL 15, no seed or linked remote project, and all 13 canonical migrations copied with byte-identical SHA-256. Ran:

```sh
DOCKER_HOST=unix:///var/run/docker.sock DO_NOT_TRACK=1   /workspace/work/s82/bin/supabase start   --workdir /workspace/work/s82/stack   --exclude studio,postgres-meta,edge-runtime,logflare,vector,supavisor,imgproxy,mailpit
```

The rootless Docker VFS runtime had 7.9 GiB total storage and 3.8 GiB available. Optional services were excluded. Image retries passed transient registry rate limits, but unpacking failed with `failed to register layer: no space left on device`; observed availability reached 45 MiB. Auth and PostgREST images completed, but PostgreSQL/Storage/Realtime did not complete. **No services started, no Docker database migrations ran, no local Auth users were created and no authenticated page journey executed.** The runtime controls expose no disk-resize capability.

Stopped only this startup, ran its local stop/no-backup command and removed its two completed images. Docker inventory was empty before the attempt and again afterward: zero images, containers, volumes or build cache. Available storage recovered to about 3.0 GiB. No managed Docker internals were deleted or daemon replaced. Minimum required capacity is not certified; retry on a larger local runtime and confirm healthy services before browser work. No remote Supabase project was contacted for testing.

Evidence: [readiness and migration hashes](../../docs/recovery/evidence/session-82/stack-readiness.json), [filtered errors](../../docs/recovery/evidence/session-82/stack-errors.txt). This infrastructure failure blocks the authenticated acceptance leg, not a reproduced production finance defect. Existing fixture and PGlite checks cannot close it. T-612/T-613 remain open; no VERIFIED status is claimed.

## Independent checks

Passed before the full Desktop run:

- Desktop renderer `npx --no-install tsc --noEmit` and Electron `npx --no-install tsc -p electron/tsconfig.json --noEmit`: exit 0.
- Desktop `npm run lint`: exit 0, 0 errors / 1,398 existing warnings. `npm run build`: exit 0; existing chunk-size warning. Build-only Supabase URL was loopback, set only for that command.
- `npm run check:migrations`: 13 current / 152 archived, zero additions or modified migrations.
- `npm test -- --layer=2,3 --skip-typecheck`: gating layers GREEN. Desktop 810 passed, 10 expected error cases; mirror 774 passed, 10 expected error cases, 36 explicit skips. Tier-4 784/820 equivalent, 36 skips, zero divergence rows. Sanity 820/820, canonical 319/319, zero discrepancies. Actual native Kotlin/backend/live runners remained environment-gated.
- `node scripts/schema-test/t612-reconcile-identities.mjs`: 16/16 controls, 1,501-row population and no remote calls; canonical SQL RLS remains enabled, teacher/parent/anonymous denied. This is PGlite/database-role evidence, not an Auth server test.
- Website `npm run test`: 775/775 across 62 files; `npm run lint`, `npx --no-install tsc --noEmit`, `npm run build`: exit 0. Build-only public Supabase variables used loopback and a dummy local key.

`npx --no-install vitest run --maxWorkers=2 --minWorkers=1` completed in **509.33 seconds**, exit 0: **413 files passed / 1 skipped (414 total); 6,448 tests passed / 0 failed / 5 existing skips (6,453 total)**. One complete green run, no timeout edits, assertion changes or recovery reruns. The measured baseline is updated from Session 80's 6,439 to the existing Session 81 source's 6,448 controls; this session added no application tests.

The full run passed real workbook local SQL import/re-import 9/9, multi-version import 12/12 (21/21), two-server lifecycle isolation 1/1 and all four G-DETECT suites (42 controls). Runtime output confirmed the identity-adjusted annual charge oracle **356,222,800 DZD**, all **2,198 payments** in PDF/XLSX exports and exact **25-family SQL/Desktop/actual sibling Website** financial parity. The two duplicate pupil identities retain the documented first-wins projection; source evidence is not silently rewritten. These SQL tests use the repository's local PGlite PostgreSQL wire harness with canonical migrations and role/JWT claims. They do not run a Supabase Auth service.

The Chromium fixture harness was not rerun in Session 82; its Session 81 screenshots remain prior evidence, not this session's authenticated acceptance. Windows packaged Electron was not run. No source-document adjudication, remote rollout or real Kotlin execution is claimed.

The Python source comparison read cached `ETAT 20262027` workbook values with openpyxl and the adjacent UTF-8 CSV exports with csv.reader. It selected nonblank pupil names in column F, compared numeric-cell counts and exact Decimal sums for 11 columns: annual quote, debt, total payments, receivables, FI, V1, 2V, v3, 1T, T2 and t3. Both source pairs matched (1,139 and 390 named rows). Source hashes and per-column sums are in [workbook/CSV evidence](../../docs/recovery/evidence/session-82/workbook-csv.json). Raw source totals retain duplicate pupil rows; canonical SQL uses the existing first-wins identity projection.

## Remaining acceptance and handoff

Provision sufficient local image storage, repeat stack startup with unchanged migrations and verify healthy Auth/PostgREST/PostgreSQL/Storage/Realtime. Then create disposable staff, parent and foreign-tenant accounts using canonical roles, sign in through the real app, import/re-import the real workbook, and exercise the full FinancialsPage Auditor: exact payment drawer links for both comparison records, close/return context, persisted review and failed-save/retry, both app totals and denied cross-tenant/parent writes. Block non-loopback application traffic and retain network evidence. Never substitute mocked repositories, forged app sessions or isolated-card screenshots for this gate.

Only after the authenticated journey passes, resume the registered off-render-thread/hygiene acceptance. Windows packaged Electron, source-document adjudication and the deferred remote 0006–0013 rollout remain separate. Keep the refreshed-FI replay exclusion. Do not start broad deduplication or financial remediation as a workaround.
