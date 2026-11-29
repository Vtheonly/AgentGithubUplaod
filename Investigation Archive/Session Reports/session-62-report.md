# Session 62 — startup/login cohesion and placeholder clarity

Date: 2026-11-29. Clean main: hub 867566b / Website d0bbc699. Existing task continuation T-530/T-531/T-589 (UI-344/UI-345/UI-352). Read rules, task contracts and current implementation before edits.

Root findings: both particle wrappers and Desktop splash paint rgba(36,37,38,.22) every frame; the splash also overlays a fixed charcoal gradient, ignoring light/custom surfaces. Desktop login has two strong bordered containers under the intentional T-546 slate border contract. Placeholders use the same muted text as ordinary secondary content; the password’s sample dots also imitate a filled field. Keep global strengthened borders elsewhere, exact logo bytes/engine parity/physics, splash timing/dismissal, authentication and workflows. Refine presentation only, using active surfaces and existing components.

Acceptance: coherent startup/login in light/dark, no opaque charcoal box on light, recognizable same brand mark and reduced-motion/static fallback; restrained auth divisions; placeholder visibly distinct from typed text, readable and keyboard focus clear; no auth/timing/data changes. Rendered evidence and exact commands will follow. No financial tests against remote projects.

## First coordinated increment — focused TESTED

RED controls: three Desktop regressions (login/splash frame compositing and empty hint semantics) failed before the fix; the portal’s frame-compositing regression also failed (5 prior tests passed). GREEN: Desktop startup/theme/primitives/auth four suites 61/61; Website particle/identity/polish three suites 57/57. Both renderer typechecks exit 0.

Both React wrappers now erase old trail alpha (destination-out) and restore source-over before drawing particles; no opaque charcoal pixels or shared-engine changes. The Desktop splash also drops the fixed charcoal radial overlay. Same static asset remains for unready/reduced-motion/no-canvas cases, with light multiply/dark invert-screen compositing; hidden only after the live field is ready. Desktop honors reduced-motion in its wrapper too. Exact engine/physics and asset bytes unchanged. Desktop login keeps its two-column workflow but uses one restrained outer frame, tonal brand pane and vertically centered form. Global strengthened app border token is untouched. Shared Input/Textarea hints have a semantic theme-derived color and italic style; actual values stay normal. Email/password examples are localized FR/EN/AR and no longer look like prefilled credentials.

Actual local Chromium: before/after splash + login captured; after 1440×900 light/dark and filled state inspected, no page errors. Light placeholder color(srgb 0.387232 0.409965 0.459168) vs entered rgb(15,23,41); dark placeholder color(srgb 0.637416 0.645250 0.660184) vs entered rgb(248,250,252). Original charcoal box gone; keyboard focus ring remains clear. More desktop sizes, reduced-motion/portal rendered checks and full regression/build gates follow this immediate source push. No auth/data/financial/network logic changes.

Rendered before/after evidence saved in docs/recovery/evidence/session-62 (light, dark, splash, first computed-style report). Canonical logo MD5 independently checked equal on both apps: a1efb238f3c433968f6b267db9b8cb9e. Engine modules unmodified in both diffs. Existing fixed global slate border remains deliberately unchanged; only auth framing is restrained. The repeatable auth browser runner is added (independent Playwright/Chromium paths, localhost-only); expanded multi-context pass still running. The first serverless single-process driver was interrupted before completion; the rerun removes --single-process for reliable independent contexts. No all-matrix pass is claimed at this checkpoint.

## Expanded actual-rendered verification — passed

The completed local Chromium matrix is preserved in `docs/recovery/evidence/session-62/rendered-matrix.json`: Desktop at 900×720, 1280×720, 1440×900 and 1920×1080; public Website at 1440×900 light/dark, light reduced-motion and 375×812. Zero horizontal overflow, zero page errors. Desktop light/dark normal/reduced motion correctly keeps the static mark until readiness and stops decorative motion when requested. Actual empty hints, normal typed text, keyboard focus, and the existing mock sign-in flow were checked. Public portal OAuth entry remains present; no real sign-in was attempted. Eight nonloopback browser requests were blocked; no remote Supabase reads or writes. The light hint contrast against its field is 5.545:1. Personally inspected Desktop normal light/dark/splash, static reduced-motion and Website light/dark screenshots.

The Next development server emitted its existing React eval diagnostic under the strict CSP. Browser checks passed without adding unsafe-eval or changing CSP; production build is a separate final gate. Full frozen-source regression/type/lint/build checks are now running sequentially, with no all-green claim until their measured completion.

Desktop frozen-source full battery completed GREEN: `npx vitest run --maxWorkers=2 --minWorkers=1` with JSON reporter, **385 files (384 passed / 1 skipped), 6141 passed / 0 failed / 5 existing live-only skips**, 492.27 s Vitest duration (493.18 s process). New Desktop delta +3 tests / +1 file. Both real workbook suites and actual local-PG import/re-import/parity suite passed. Website/full final checks still underway; baseline deliberately waits for all gates.

## Final frozen-source gates — TESTED

Desktop 385 files (384 passed / 1 skipped), 6141 passed / 0 failed / 5 explicit T-094 live skips; Website 62 files / 774 passed / 0 failed. Three new Desktop behavioral regressions and one Website regression account for the measured increase from Session 61 (6138→6141, 773→774); no baseline was changed before the all-green run.

| Gate | Exit | Duration |
|---|---|---|
| `auth-desktop-full` | 0 | 493.18 s |
| `auth-portal-full` | 0 | 26.42 s |
| `auth-desktop-types` | 0 | 28.29 s |
| `auth-electron-types` | 0 | 1.04 s |
| `auth-portal-types` | 0 | 6.75 s |
| `auth-desktop-lint` | 0 | 16.65 s |
| `auth-portal-lint` | 0 | 7.77 s |
| `auth-desktop-build` | 0 | 49.95 s |
| `auth-portal-build` | 0 | 22.62 s |
| `auth-migrations` | 0 | 0.06 s |

Commands: Desktop `npx vitest run --maxWorkers=2 --minWorkers=1`; Website `npx vitest run --maxWorkers=2`; both `npx tsc --noEmit`, `npm run lint`, `npm run build`; Desktop `npm run build:electron`; append-only `bash scripts/check-migrations-append-only.sh --base 867566b`. JSON reporter additions only collect evidence. Desktop lint: 0 errors / 1392 existing warnings; Website lint exit 0. The append-only guard found no SQL changes.

Real-data safety: the two real workbook import suites (9 + 8 cases) and the actual local PostgreSQL import/re-import/parity suite (5 cases) passed again within the full battery. Exact assertion statuses are retained in `real-workbook-regressions.json`. No remote Supabase access, financial/academic rules, SQL/RLS, authentication code, or shared particle-engine changes. Session 61's separate independent exact-total oracle and backend/equivalence counters remain prior evidence; this cosmetic increment does not falsely claim those entire standalone programs reran.

Production follow-through: `node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3001` served the actual built Website locally and inspected in Chromium at 1440×900 light/dark and 375×812 light. Zero overflow or page errors; OAuth entry present, ready canvas rendered, no Next development overlay or React eval/hydration diagnostic. All nonloopback requests blocked; no OAuth handoff. `production-portal.json` and production screenshots distinguish this check from the earlier development matrix.

### Acceptance and handoff

The bounded owner-requested T-530/T-531/T-589 continuation is **RESOLVED-TESTED**, not VERIFIED. The charcoal rectangle/gradient is removed, the startup/login surfaces follow the active theme, auth framing is restrained, empty hints are readable and distinct from actual values, and reduced-motion/unready static identity remains present. Exact logo MD5/engine physics, splash duration/dismissal, keyboard focus, sign-in behavior and global strengthened app borders are preserved. No duplicate task, dependency or component system.

Packaged Windows staff visual acceptance and deployed Website/real Google OAuth acceptance remain unexecuted. Public built portal was rendered; authenticated financial portal was not part of this presentation-only change. Existing live migration/transport OPS-015 and T-612/T-587/T-613 year/pricing/trigger/debt-basis backlog remain OPEN. Next bounded repository queue: T-637 → ARCH-054 → separate diagnostics remainder. No bulk audit cleanup.

Incremental source pushes: hub ccd377a / 084c21e / 4be6b59 / 2b34c33 / 904fed8; Website d722280 / f6061db. Final evidence/closeout commit follows this report. See handoff-session-62.md.
