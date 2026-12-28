#!/usr/bin/env bash
# Run the sibling Android suite against the desktop corpus without copying it.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
desktop="$(cd "$root/../../.." && pwd)"
android="${ANDROID_REPO_ROOT:-$desktop/../../elimtiyaz-android}"
run_corpus() {
  (cd "$android" && ANDROID_EQ_SCENARIOS="$1" ANDROID_EQ_OUTPUT="$root/results/android" \
    bash ./gradlew :app:testDebugUnitTest --rerun-tasks --tests '*AndroidEquivalenceTest')
}
run_corpus "$root/scenarios"
if [[ "${1:-}" != "--no-generated" ]]; then
  (cd "$desktop" && node --import=tsx "$root/generators/scenario_generator.ts" --count=500 --seed=42)
  run_corpus "$root/generated"
fi
