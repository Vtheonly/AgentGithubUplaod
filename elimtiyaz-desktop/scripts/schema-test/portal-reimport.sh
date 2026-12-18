#!/usr/bin/env bash
# Each probe uses its own transaction and rolls it back before disconnecting.
set -euo pipefail
cd "$(dirname "$0")"
export LOCAL_PG_PORT=55499
log=$(mktemp)
node local-pg.mjs start --fresh --port "$LOCAL_PG_PORT" >"$log" 2>&1 &
server=$!
cleanup() {
  kill "$server" 2>/dev/null || true
  wait "$server" || true
  rm -f "$log"
}
trap cleanup EXIT
for ((i=0; i<900; i++)); do
  kill -0 "$server" || exit 1
  if grep -Fq "local-pg: READY" "$log"; then
    timeout 120 node t662-portal-isolation.mjs
    timeout 120 node t663-reimport-placeholder-preservation.mjs
    timeout 120 node t661-workbook-expiry.mjs
    timeout 120 node t661-queue-reconciliation.mjs
    exit 0
  fi
  sleep 0.2
done
echo 'Disposable database did not become ready' >&2
exit 1
