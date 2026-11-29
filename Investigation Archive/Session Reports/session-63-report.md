# Session 63 — remove rejected lettermark and auth outer frame

2026-11-29. Clean synced main hub b3cc3a0 / Website f6061db. Existing T-530/T-531/T-589 continuation, owner directive. Session62 accepted particle surface/placeholder refinement stays intact. Registry and next-task updated before source.

Inventory/plan: remove Desktop login/sidebar blue EI blocks and no residual empty tile; maintain visible school name and collapsed navigation controls. Remove auth enclosing border/shadow, retain proportion/tonal grouping and input focus affordances. Native Desktop png/ico still show gold EI: replace derived packaging icons with the existing pictogram, leave both canonical intro-logo files byte-identical. Website PWA/favicon are graduation-cap assets, not EI, so retain. Both particle wrappers and Desktop splash retry a programmatic EI fallback on image failure: stop that production fallback, let existing static pictogram/text provide graceful identity; shared engine API/physics remain untouched. No auth/data/SQL changes.

Acceptance: no EI letter tile or native EI icon; missing asset does not resurrect letters; responsive light/dark login has no enclosing outline/shadow and no unused brand spacing; expanded/collapsed sidebar navigation remains usable; existing mark, reduced-motion, timing and field readability preserved. Rendered proof, focused regressions, types/lint/build and final census to follow. Packaged Windows signoff remains a manual gap.

## First implementation increment

Source updated: Desktop login/sidebar initials removed; enclosing Desktop login border/shadow removed; collapsed sidebar has no empty brand placeholder. Native png/ico now derive from the existing pictogram (original intro-logo files untouched). Both app wrappers and Desktop splash stop on an image-load error instead of retrying the historical letter monogram; static identity/timers remain. Portal login uses tonal split without brand divider, canvas ring or card outline/shadow. Shared engine unchanged.

RED: two Desktop and one Website missing-image regressions failed before the change because initialize retried a monogram. GREEN: Desktop auth/startup/primitives 38/38; Website particle/identity/polish 58/58; both renderer typechecks exit0. Two old Website source assertions explicitly required the divider/glow; updated only those to the owner-requested borderless contract, preserving all behavior/brand/navigation pins. Actual rendered matrix and final full gates are underway; no completion claim yet.

Rendered Desktop light login personally inspected: no initials tile, no enclosing border/shadow; natural tonal split and original field focus remain. Actual mock sign-in and expanded/collapsed sidebar navigation passed; both screenshots inspected and saved in evidence/session-63. Collapsed sidebar has no empty logo band. Canonical intro-logo SHA-256 f80bf3d8799f46e37a854359851994443ce2d678e6249e41a785f97f34e85107 matches Desktop public/src and Website public; none modified. Derived ICO decodes at all six native sizes (256/128/64/48/32/16); packaging eyeball remains manual. Source increments d2f6d701 and Website6d22754 pushed before full gates. Remaining matrix/gates still running.

First extended browser pass completed all Desktop windows, expanded/collapsed navigation, both themes/reduced-motion and missing-image checks. It stopped at the first portal shadow assertion: Tailwind4 serializes shadow-none as multiple fully transparent zero-size layers instead of the literal none. This is a verifier representation error, not visible UI shadow. The verifier now accepts exactly none OR only transparent all-zero layers, retaining border-width and all behavior assertions. Full matrix rerun underway; first partial pass not claimed complete. No application source change.

## Completed actual-rendered matrix

Final local Chromium rerun passed eight windows: Desktop900/1280/1440/1920 and public portal1440 light/dark/reduced-motion +375mobile. Additional Desktop light/dark normal/reduced-motion, real mock sign-in, sidebar expand/collapse/navigation and both missing-image paths passed. No EI/EL tile or enclosing login border/visible shadow; zero page errors/document overflow. Nine nonloopback requests blocked; no remote Supabase access. Final rendered-matrix.json and representative screenshots retained. Personally inspected light/dark login, sidebar expanded/collapsed and borderless light portal. Full regression/type/lint/build sequence now running on frozen source; baseline not yet moved.

## Workspace restart recovery — final gates incomplete, source safe

The workspace restarted after the prior Desktop census had emitted 264 completed-suite lines with no failure lines. Its final report/build results were not saved: that run is INTERRUPTED, not a full pass. Previously observed real workbook9+8 and local-PG5 suites passed in that interrupted run; do not substitute them for final census evidence. All source and the complete actual-rendered matrix were already pushed through hub3f14fc06 / Website6d22754. Recovered those exact clean main tips; no new design/source change. Final census/types/lint/build rerun on the pushed source; Desktop4 workers and Website2 fit the restored9-CPU/10-GB runtime. Baseline remains Session62 until final measured green.

Recovery Website final gates GREEN: npm ci0; full Vitest62 files/775 passed/0 failed/0 skipped (27.68s process); renderer types0 (7.00s), lint0 (7.24s), strict production build0 (22.52s). Website source6d22754 unchanged. Compact exact evidence persisted in website-final-gates.json before waiting for Desktop. Baseline not yet advanced; Desktop census still running.

Recovery built-portal smoke GREEN: local Next production start, Chromium light1440/dark1440/light375; no initial tiles, border0 and only fully transparent zero-size shadow layers, zero viewport overflow, zero console/page errors. Production light screenshot personally inspected. No development overlay, no OAuth attempt, no remote requests. Production report/screenshots pushed before waiting for remaining Desktop gates.

Recovery Desktop complete full census GREEN: `npx vitest run --maxWorkers=4 --minWorkers=1`, 385 files (384 passed/1 skipped), **6143 passed/0 failed/5 existing T-094 live skips**, 270.36s Vitest (271.13s process). Both actual workbook9+8 and local-PG import/re-import/parity5 cases passed again; exact assertions retained. This complete run supersedes the interrupted census. Final Desktop types/lint/build/Electron/append-only gates still running; baseline waits for all-green.

## Final measured closeout — RESOLVED-TESTED

Desktop 385 files (384 passed / 1 skipped), 6143 passed / 0 failed / 5 existing live skips; Website 62 files / 775 passed / 0 failed. New delta Desktop+2/Website+1; no new test files. Baseline advanced ONLY after this complete green run, not from the interrupted census.

| Gate | Exit | Duration |
|---|---|---|
| `desktop-install` | 0 | 32.86 s |
| `desktop-full` | 0 | 271.13 s |
| `desktop-types` | 0 | 29.59 s |
| `desktop-lint` | 0 | 16.48 s |
| `desktop-build` | 0 | 49.94 s |
| `desktop-electron` | 0 | 1.52 s |
| `desktop-migrations` | 0 | 0.07 s |
| `website-install` | 0 | 18.94 s |
| `website-full` | 0 | 27.68 s |
| `website-types` | 0 | 7.00 s |
| `website-lint` | 0 | 7.24 s |
| `website-build` | 0 | 22.52 s |

Commands: both `npm ci`; Desktop `npx vitest run --maxWorkers=4 --minWorkers=1`; Website `npx vitest run --maxWorkers=2`; both `npx tsc --noEmit`, `npm run lint`, `npm run build`; Desktop `npm run build:electron` and `bash scripts/check-migrations-append-only.sh --base b3cc3a0`. JSON reporters collect evidence only. Desktop lint0 errors/1392 warnings; Website lint0. No existing migration changed.

The persisted eight-window actual-rendered matrix remains valid for the exact unchanged source: auth no enclosing border/visible shadow, no letter tiles, light/dark/reduced-motion/missing-image paths, actual mock sign-in/sidebar expanded+collapsed navigation, zero page errors/overflow. Existing strict-CSP React eval development warning was not silenced by weakening CSP. Additional built Website served locally via `node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3001`: light/dark1440 and light375, zero console/page errors/overflow, borderless card/no initials; real OAuth not invoked. All browser nonloopback traffic blocked. Production JSON/screenshots retained.

Real-data safety in this final full census: actual workbook9+8 and local PostgreSQL import/re-import/parity5 cases passed; exact assertions retained in real-workbook-regressions.json. No remote Supabase traffic, financial/academic/auth logic, data paths or SQL/RLS changes. Session61's separate independent exact-total/backend/equivalence programs remain PRIOR evidence, not newly claimed standalone runs.

Acceptance satisfied for this bounded T-530/T-531/T-589 continuation: login/sidebar initials removed, no unused collapsed-brand band; native PNG/ICO derive from existing pictogram and six sizes decode; auth uses borderless tonal grouping; image failure never retries a letter monogram. Original intro-logo bytes/engine/physics, auth/navigation/timing/focus, prior placeholder refinement and global app-border contract preserved. PWA cap icons already contain no initials and remain unchanged. All increments pushed immediately: source hubd2f6d701/Website6d22754, verifierf4638869, visual evidence3f14fc06, recoveryb1232f4e; final closeout follows.

TESTED, not VERIFIED: packaged Windows native-icon/startup/staff and deployed/real OAuth visual acceptance remain manual. Existing OPS-015 live migration/transport window untouched. T-612/T-587/T-613 year/pricing/trigger/debt-basis/G-DETECT-1..3 remain OPEN. Next T-637 → ARCH-054 → diagnostics remainder.

Final QA follow-through: two newly introduced empty test callbacks were intentionally suppressing an expected missing-asset diagnostic and flushing initialization. Added explanatory comments ONLY (executable code unchanged), removing their no-empty-function warnings. Auth regression rerun5/5 green; full Desktop lint rerun0 errors/1392 existing warnings (initial1394). Application build and full-census source unchanged; no broader repeated test run needed.
