#!/usr/bin/env bash
# Public CI: never emit raw workbook/persona logs, raw financial rows or secrets.
# Requires sibling checkouts and preinstalled dependencies. No production config.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
website="$(dirname "$root")/elimtiyaz-website"
test -f "$website/src/lib/canonical/portal-derive.ts"
# Fail closed if namespace isolation did not take effect.
test "$(ip -o link show | wc -l)" -eq 1
ip -o link show | grep -q ': lo:'
unset SUPABASE_ACCESS_TOKEN SUPABASE_SERVICE_ROLE_KEY SUPABASE_SECRET_KEY SUPABASE_URL
unset VITE_SUPABASE_URL VITE_SUPABASE_ANON_KEY VITE_SUPABASE_PUBLISHABLE_KEY VITE_USE_SUPABASE
unset NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY
logs="$(mktemp -d)"
trap 'rm -rf "$logs"' EXIT
unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy NO_PROXY no_proxy
export CI=true
failed=0
gate() {
  local label="$1"; shift
  local rc=0
  "$@" >"$logs/$label" 2>&1 || rc=$?
  printf '%s exit=%d\n' "$label" "$rc"
  if [[ "$label" == *vitest* ]]; then
    # Only aggregate counts and tracked suite paths, never case names or messages.
    python - "$logs/$label" "$rc" <<'PY'
import re, sys, subprocess
s = re.sub(r'\x1b\[[0-9;]*m', '', open(sys.argv[1], errors='replace').read())
tracked = set(subprocess.check_output(["git", "ls-files"], text=True).splitlines())
gate_failed = int(sys.argv[2]) != 0
emitted = 0
for line in s.splitlines():
    failed = re.match(r'^\s*FAIL\s+([a-zA-Z0-9_./-]+\.test\.tsx?)(?:\s|$)', line)
    if failed and failed[1] in tracked:
        print("Failing suite", failed[1])
        if gate_failed and emitted < 8:
            # Public check-run annotation: suite path only, same redaction
            # discipline as the log line above it.
            print("::error title=offline-verification::failing suite " + failed[1])
            emitted += 1
    if re.fullmatch(r'\s*(?:Test Files|Tests)\s+(?:\d+\s+(?:failed|passed|skipped)(?:\s+\|\s+)?)+\s*(?:\(\d+\))?\s*', line):
        print(line.strip())
        if gate_failed and emitted < 8:
            print("::error title=offline-verification::vitest " + line.strip())
            emitted += 1
PY
  fi
  if ((rc != 0)); then
    echo "::error title=offline-verification::gate $label exit=$rc"
    python "$root/scripts/ci/ci-diagnostics.py" "$logs/$label"
    failed=1
  fi
}
cd "$root/elimtiyaz-desktop"
gate desktop-types npx --no-install tsc --noEmit
gate desktop-electron-types npx --no-install tsc -p electron/tsconfig.json --noEmit
gate desktop-lint npm run lint
gate desktop-build env VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=local-ci-public-key npm run build
gate migration-guard npm run check:migrations
# Also exercise account changes with the packaged Supabase flags. Use the
# loopback-only namespace, synthetic identities and a repeatable shuffled order.
gate desktop-session-vitest env VITE_USE_SUPABASE=true VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=local-ci-public-key \
  npx --no-install vitest run --minWorkers=1 --maxWorkers=1 --sequence.shuffle --sequence.seed=662 \
  src/tests/infrastructure/t-640-portable-outbox.test.ts \
  src/tests/infrastructure/t-599-school-file.test.ts \
  src/tests/infrastructure/t-662-signout-queue-preservation.test.tsx \
  src/tests/infrastructure/t-022-sync-queue-correctness.test.ts \
  src/tests/infrastructure/t-171-sync-recovery.test.ts
gate desktop-vitest npx --no-install vitest run --maxWorkers=2 --minWorkers=1
if grep -Eq 'Exact financial parity: SQL/Desktop 741 families; Website 741\.' "$logs/desktop-vitest"; then
  echo "Sibling Website parity output present"
else
  echo "::error::Required sibling Website parity output absent"
  failed=1
fi
gate financial-equivalence npm test -- --layer=2,3 --skip-typecheck
gate finance-permissions node scripts/schema-test/t661-finance-permissions.mjs
gate local-personas node scripts/schema-test/t612-reconcile-identities.mjs
gate portal-reimport bash scripts/schema-test/portal-reimport.sh
cd "$website"
gate website-types npx --no-install tsc --noEmit
gate website-lint npm run lint
gate website-vitest npm run test
# Only the build may use this restricted Google Fonts bridge. All earlier
# tests run without any bridge listener or proxy environment.
python "$root/scripts/ci/font-build-bridge.py" relay "$1" &
relay_pid=$!
trap 'kill "$relay_pid" 2>/dev/null || true; rm -rf "$logs"' EXIT
for i in {1..50}; do
  if python -c 'import socket; s=socket.create_connection(("127.0.0.1",18765),.2); s.close()' 2>/dev/null; then break; fi
  sleep .1
done
kill -0 "$relay_pid"
gate website-build env \
  HTTPS_PROXY=http://127.0.0.1:18765 HTTP_PROXY=http://127.0.0.1:18765 \
  https_proxy=http://127.0.0.1:18765 http_proxy=http://127.0.0.1:18765 \
  NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 \
  NEXT_PUBLIC_SUPABASE_ANON_KEY=local-ci-public-key NEXT_TELEMETRY_DISABLED=1 npm run build
kill "$relay_pid"
trap 'rm -rf "$logs"' EXIT
if ((failed)); then
  echo "::error title=offline-verification summary::one or more offline gates failed; see the gate annotations for names and exit codes"
fi
echo "Scope: Docker-free PGlite/TS verification only, not actual Supabase Auth or full browser acceptance."
exit "$failed"
