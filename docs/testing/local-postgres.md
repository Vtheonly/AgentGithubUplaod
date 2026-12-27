# scripts/schema-test — the LOCAL OFFLINE Supabase harness (T-625)

The permanent, in-repo home of the local-offline database harness the
migration charter (Rule 3) and the `0001` header (`§PLATFORM PRECONDITIONS`)
always referenced. It turns "test against a local Supabase first, never burn
remote egress" into a one-command reality.

**Zero network I/O beyond 127.0.0.1.** No Supabase project is ever contacted
(OPS-015 / G2 safe by construction).

## What it is

| File | Role |
|---|---|
| `0000_local_compat.sql` | The platform-preconditions prologue: roles (`anon`/`authenticated`/`service_role`), the Supabase grant model (broad table grants via default privileges + RLS as the guard), the `auth` schema (`auth.users` stub + `uid()`/`jwt()`/`role()` claim shims over `request.jwt.claims`), the `storage` schema (buckets/objects + `foldername`/`filename`/`extension`), the `supabase_realtime` publication. Creates NO `public` content — the chain owns all of it. |
| `local-pg.mjs` | Boots PGlite (PostgreSQL 18.7 wasm, in-memory) with the five contrib extensions, applies the prologue + the canonical chain `0001..0005` byte-untouched (the single documented exception: `create extension pgjwt` is skipped in-memory — created-never-called; the charter's skip-guard), prints the Rule-3 census, and serves the PostgreSQL wire protocol on a local TCP port so the existing `pg`-Client tooling works unmodified. |
| `wire-smoke.mjs` | The end-to-end sanity: production-faithful auth simulation (SET ROLE authenticated + JWT claims), the canonical import RPCs idempotently, `generate_receipt_numbers`, `collect_and_allocate_payment`, `compute_parent_summary`, RLS visibility + tenant isolation. |

## Usage

```bash
# 1. The census (apply the chain from scratch + print every Rule-3 axis)
node scripts/schema-test/local-pg.mjs census

# 2. Serve the database on the wire (the backend_runner default port)
node scripts/schema-test/local-pg.mjs start --fresh --port 5433 &

# 3. Connect with anything that speaks PostgreSQL
#    postgresql://postgres@127.0.0.1:5433/postgres
npx tsx financial-tests/equivalence/backend/backend_runner.ts
npx vitest run src/tests/integration/real-excel-import-local-pg.test.ts

# 4. Stop
node scripts/schema-test/local-pg.mjs stop
```

Each server owns `.local-pg-<port>.json` next to the scripts (T-643).
`stop --port N` targets that instance; plain `stop` uses the latest-started
instance pointer `.local-pg.json`. Shutdown removes only state owned by its
PID, so independent ports keep running. Probe the intended TCP port for
readiness; the shared pointer never proves instance readiness. `--fresh`
(the default) is a brand-new in-memory instance — data lives only for the
server's lifetime, so every test run starts from the pristine chain.

## The verification suites that ride the harness (T-626)

```bash
node scripts/schema-test/local-pg.mjs start --fresh --port 5433 &

# 1. The real-Excel import + RE-IMPORT E2E (spawns its own server on 5435
#    unless LOCAL_PG_PORT says otherwise — self-contained):
npx vitest run src/tests/integration/real-excel-import-local-pg.test.ts

# 2. The 320-scenario cross-platform backend equivalence runner:
npx tsx financial-tests/equivalence/backend/backend_runner.ts \
  --host 127.0.0.1 --port 5433 --user postgres --database postgres
#    → 282 passed / 38 skipped (app-layer) / 0 errored

# 3. The sync round-trip (Android-style push ↔ canonical state ↔ pull):
EQ_SKIP_PROVISION=1 EQ_HOST=127.0.0.1 EQ_PORT=5433 \
  npx tsx financial-tests/equivalence/integration/sync_round_trip.ts
#    → 21/21

# 4. The import-parity probe (one import + the name-by-name diff against
#    the documented identity projection — the diagnostic that localizes
#    any workbook↔DB mismatch):
npx tsx scripts/schema-test/probe-import-parity.mjs 5433

node scripts/schema-test/local-pg.mjs stop
```

## The single-backend discipline (IMPORTANT for test authors)

PGlite multiplexes every socket connection into ONE PostgreSQL session:
`SET ROLE` and session-scoped `set_config` are GLOBAL to the server. The
production-faithful pattern is therefore:

1. **Seed as postgres first** (tenant, `auth.users` row, profile update,
   role assignment) — the chain's trigger auto-creates the profile when the
   auth user is inserted; update it, never double-insert.
2. **Then switch once**: `set role authenticated` +
   `set_config('request.jwt.claims', …, false)` carrying
   `{sub, role: 'authenticated', app_metadata: {tenant_id}}`.
3. Run all work under RLS exactly like PostgREST does per request.
4. Test-fixture cleanup that trips the append-only `audit_logs` trigger:
   `set session_replication_role = replica` first (or just restart fresh —
   the database is throwaway).

## Census of record (chain 0001..0005 @ PGlite 0.5.17 / PG 18.7)

Matches the 2026-11-22 audit of record
(`docs/recovery/t-a2-chain-from-scratch-validation-2026-11-22.md`) on every
axis: 99 tables · 14 views · 5 matviews · 157 functions · 89 triggers ·
242 public policies · 99 RLS-enabled tables · 513 indexes · 226 FKs ·
4 sequences · 11 storage buckets · 11 roles / 54 permissions / 145
role_permissions · every seed axis exact · the 54001 gate 5/5 (RLS helpers
SECURITY DEFINER + `search_path=public`) · migrations registered 1 (the
local shape — `0001` self-registers).

Statement counts are a liveness axis (splitter-method dependent): this
splitter applies 2,347 (0001) + 11 + 2 + 2 + 8, skipping exactly one
statement (pgjwt).

## Exact workbook probe (Session 61)

`PROBE_TWICE=1 node --import tsx scripts/schema-test/probe-import-parity.mjs 5437 [workbook-path]` verifies each workbook independently. Name comparison keys reuse the canonical `splitFullName` whitespace handling and sum all alias groups; a double space must not fabricate a missing/extra student. Amounts remain the independent raw-workbook identity projection versus SQL, with ZERO tolerance. Any missing/extra name, per-name amount difference or total difference now returns nonzero. Re-import must keep business counts stable and reject no rows. Financial storage, source workbooks and canonical identity rules are unchanged.

### T-661 · committed chunk recovery

Run from elimtiyaz-desktop with the original expanded workbook, a sibling Website checkout and LOCAL_PG_REUSE unset. Each process boots its own disposable PGlite instance. Keep raw logs private.

```bash
for stream in ledger payments installments; do
  ETAT_STOP_AFTER_CHUNK="$stream" npx vitest run real-excel-import-local-pg -t 'IMPORT #1|RE-IMPORT #2|TOTALS PARITY' || exit 1
done
```

The progress callback throws after 500 committed rows in the selected stream. A separate importer recovers and repeats. This exercises durable SQL writes and fresh repository instances, without simulating process termination or a backup restore.

### Workbook changes and historical periods

Run from `elimtiyaz-desktop` with Python 3.10 or later, lxml, the desktop dependencies and the sibling website checkout. The generator reads both original workbooks under `Excel/` and refuses an existing output directory or a destination inside the repository. The disposable copies contain school records. Keep them and the test log private.

```bash
(
  set -eu
  unset LOCAL_PG_REUSE
  umask 077
  scratch=$(mktemp -d)
  trap 'rm -rf -- "$scratch"' EXIT
  export ETAT_VARIANTS="$scratch/cases" ETAT_FIXED_CENSUS=1 ETAT_ORIGIN_CENSUS=1
  python3 scripts/schema-test/workbook-variants.py "$ETAT_VARIANTS"
  node node_modules/vitest/vitest.mjs run src/tests/integration/real-excel-import-local-pg.test.ts --minWorkers=1 --maxWorkers=1
)
```

Check that all 21 cases run. The suite validates the original financial totals, the oldest open obligations, historical periods, invalid rows and repeated imports. Confirm that the output includes the website comparison before claiming three-way parity.
