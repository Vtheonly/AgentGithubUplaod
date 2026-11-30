# Handoff — Session 70 → 71 (2026-11-30)

**Written by:** the Session-70 closeout run (Z.ai/GLM). **For:** the next execution session. **Read FIRST:** `docs/recovery/session/next-task.md` (the queue head), `docs/recovery/session/SESSION-STATE.md` (Session-70 final state), `docs/recovery/task-registry.md` (the Session-70 cards — all RESOLVED-TESTED).

## What now works (verified at HEAD, local offline)

- The diagnostics engine's price audit is YEAR-AWARE: per-year pricing configs, the INV-18a attribution partition, the autiste schedule for the recorded track, the grade at time of record, the flat matrix as the documented last resort, the « Base tarifaire » banner on the card, two-era reconciliation.
- The FI deviation gate is symmetric (both directions, the dedicated 0.3 default ratio) — moderate overcharges AND undercharges flag; the autiste-fallback margin stays silent by default.
- The `studentByCode` resolution refuses ambiguous codes (both holders named in the honest unverified finding — no silent cross-wiring).
- The 360° payment-history card: the average and the « X paiement(s) réel(s) » label ride the SAME paid population as « Total payé »; the methods summary + the 15-payment list keep the honest all-payments population.
- The analytics engine speaks ONE money-formatting path (the canonical `formatDzdPlain` + the §15.3 scrub — NaN-safe, U+202F-free); the 2020..2035 sentinel pair is unified and pinned.

## The measured state at close

- Full battery: **399 files (398 passed / 1 skipped), 6275 passed / 0 failed / 5 existing live skips** — the baseline moved with the exact attribution (+16 tasks 1-3, +12 tasks 4-5).
- Layer-2 equivalence GREEN baseline-identical · both tsc 0 · build 23.68 s · targeted eslint 0 errors (new files warning-free) · check:migrations +0.
- No SQL/migration/RLS/financial-engine change this session; the Website repo UNTOUCHED; zero remote Supabase traffic.

## What was NOT fact-checked against remote/live this session (and why)

Per OPS-015/G2 (the standing egress charter): everything ran on the local working tree. The diagnostics increments are pure-engine/UI derivations over the canonical streams — the §16.2.5 cards' RED→GREEN proofs are behavioral (the corpus fixtures reproduce the exact defect shapes). The Excel workbooks remain the corpus of record for the G-DETECT gates (the NEXT session's acceptance lane runs them per workbook individually — that lane owns the live cross-check).

## The immediate next queue (Session 71, in order)

1. **T-612's year threading of check 7bis** — the ACTIVE-config FI-payment compliance lane onto the per-year basis (the lane T-587's stage deliberately left untouched; the guarded seam is `webhook-diagnostics.ts`'s check 7bis block — thread the year the way `auditPriceBasis` now does).
2. **The truncated reads (§16.1)** — the un-truncated tenant-scoped integrity reads (BUG-072's class) + the dual-reconciler unification.
3. **T-613's inspector/console remainder** — the 9 double-subscribed streams deduplicated (props, not re-subscription), the Student360Modal's targeted on-open fetches (PERF-507's class), the light-theme pass.
4. **The four G-DETECT acceptance gates** — zero false errors per workbook INDIVIDUALLY (Excel/Suivis clients  2026_2027.xlsx ALONE then Excel/2027-2026.xlsx ALONE), the adversarial planted-error corpus 100 %, the canonical-bases census, the light-theme + exports.

## Standing owner-gated residuals (unchanged)

- The 0006–0011 live-apply window (TOGETHER on gvuvibcsfjhwcjikgxql) + the packaged studio/editor passes.
- The owner decisions in unknowns.md: the 0001 teacher view_roster/view_academics grants; the DZD-vs-DA money-suffix convention (NEW this session); UNKNOWN-032/033 (the admin1-3 accounts; the credentials.md plaintext).

## Hard-won session lessons (do not relearn)

- The PersonNavigationProvider EAGERLY mounts the global master drawers — their hooks run with `open=false`; test harnesses stub them (see the t-613 population suite's mock block).
- A "NO raw locale call" source pin is strictest when the file's own comments do not NAME the retired call — reword comments, not pins.
- t-e45's pinned-output comparison holds the créance reason's formatting bytes — re-pin (with the why) whenever the money-string convention changes.
- The diagnostics neighborhood's measured test count at the pre-Session-70 tree: 95 across the four touched files (the worktree method — `git worktree add <path> <sha>` + a node_modules symlink — measures any historical state's suite in seconds).

## Repo state at handoff

- `main` at the docs-closeout commit (this set); every increment pushed; `git status` clean.
- The Website repo untouched at `6d22754` (verified — no shared contract changed this session).
