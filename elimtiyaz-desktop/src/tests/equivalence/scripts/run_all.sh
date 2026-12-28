#!/usr/bin/env bash
# Full pipeline: generate scenarios → run desktop → (optionally) run android → compare.
#
# --sanity verifies the desktop corpus alone. --with-android runs real Kotlin.
# Without either flag, compare against existing Kotlin results.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

SANITY=false
WITH_ANDROID=false
for arg in "$@"; do
  case "$arg" in
    --sanity) SANITY=true ;;
    --with-android) WITH_ANDROID=true ;;
  esac
done

if $WITH_ANDROID && $SANITY; then
  echo "Choose either --sanity or --with-android." >&2
  exit 2
fi
bash "$SCRIPT_DIR/run_desktop.sh"
if $WITH_ANDROID; then
  bash "$SCRIPT_DIR/run_android.sh"
fi
if $SANITY; then
  bash "$SCRIPT_DIR/run_comparison.sh" --sanity
else
  bash "$SCRIPT_DIR/run_comparison.sh"
fi
