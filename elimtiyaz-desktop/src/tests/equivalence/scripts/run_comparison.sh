#!/usr/bin/env bash
# Run the comparator after both sides have produced results.
#
# Usage:
#   ./scripts/run_comparison.sh             # compare desktop vs android
#   ./scripts/run_comparison.sh --strict    # treat warnings as errors
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
EQUIV_DIR="$(dirname "$SCRIPT_DIR")"
REPO_ROOT="$(cd "$EQUIV_DIR/../../.." && pwd)"
cd "$REPO_ROOT"

node --import=tsx src/tests/equivalence/comparison/comparator.ts "$@"

echo ""
echo "─── Comparator complete ───"
echo "Reports: src/tests/equivalence/reports/"
echo "Regression cases: src/tests/equivalence/regression/"
