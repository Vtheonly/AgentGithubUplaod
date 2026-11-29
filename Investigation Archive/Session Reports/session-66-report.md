# Session 66 — SCHED-116: the canonical editable time grid (the actual period/break rows, preserved)

2026-11-30. Clean synced main hub 3a178ad5 (Session-65 closeout at tip) / Website 6d22754. Fresh Z.ai agent session continuing the Session-64 active lane (its queue-head "canonical editable time grid" increment). Registry + next-task updated BEFORE code (commit acd2845e); the baseline moved only after all green gates.

## Discovery (reproduced from code before the fix)

The `ConfigurationPanel` (Académique → Emploi du temps → Configuration) was a four-field SHAPE editor, not a ROWS editor. The load effect kept only `firstHour` / `periodCount` / `periodMinutes` / `afternoonStart` derived from the real rows; `save()` rebuilt the periods from those four fields with the fixed 12:15-lunch jump (`cursor >= 12 * 60 + 15`), the hard-coded 15-min mid-morning break after S2, uniform durations and `S1..SN` labels — then re-derived the breaks from the RECONSTRUCTED periods instead of preserving them. Both repository twins (`mock/repositories/timetable-repository.ts` + `supabase/repositories/supabase-timetable-repository.ts`) already accept explicit per-row `periods[]`/`breaks[]` verbatim — only the UI reconstructed. Consequence: loading any configuration whose rows differ from the seeded Algerian shape (varied per-period durations, a custom label, a 30-min morning pause, a 12:00–13:30 lunch) and pressing « Enregistrer la configuration » silently replaced every row with the idealized grid — data loss on the first save, with no warning and no way back. Registered as **SCHED-116** (problem-registry, OPEN before the fix) + the Session-66 task-registry entry, both in acd2845e.

## The fix (commit 979f8b27)

- `timetable-tab.tsx`: the panel now holds and renders the ACTUAL rows — one editable line per period (`Libellé` / `Début` / `Fin` + remove) and per break (`Après` select / `Libellé` / `Début` / `Fin` + remove). The four shape fields and the entire reconstruction (the 12:15 jump, the after-S2 15-min insert, the `lunchBoundary` inference) are DELETED.
- A fresh year (no configuration yet) seeds the Algerian profile rows AS DATA (`ALGERIAN_PERIODS` / `ALGERIAN_BREAKS` from the canonical `algerian-profile.ts` — the mirror of the 0109 §10 seed); no reconstruction logic anywhere.
- Add/remove: `Ajouter une période` appends a real row (start = the last end, same duration, label `S<N+1>`, capped at 12 — the 0109 DB CHECK); removing re-indexes 1..N and clamps break `after` values to the surviving range (clamp only — the clerk sees and adjusts; nothing silently dropped).
- Plain-French row validation with NO silent manufacture: strict `HH:MM` parsing (`parseHhmmStrict` — null on malformed, never a NaN coercion), « La période S1 doit se terminer après son heure de début. », « … commence avant la fin de la période précédente. », « La durée de la première période (N min) doit être entre 30 et 120 minutes… » (the `default_lesson_minutes` DB CHECK — the clerk is told, not clamped), the break placement/duration/label rules.
- `defaultLessonMinutes` = the first period's duration (the `periodMinutes()` semantic); `maxPeriodsPerDay` = the row count.
- Preserved: the BUG-011 `syncedId` sentinel sync, the school-day toggles, the label field, `canManage` gating, the busy state, the `onSaved`/`onError` reporting contract, the `saveConfiguration` repository contract (both twins untouched), the canonical model. The panel is exported for the regression suite.

## RED → GREEN evidence

RED (before the fix): the new `t-404-editable-time-grid.test.tsx` — **14 failing / 2 passing**. The core preservation pin failed exactly as predicted: the untouched save of the non-Algerian-shaped fixture returned the RECONSTRUCTED rows (uniform 60-min periods, « Pause » 10:00–10:15 instead of « Grande pause » 09:45–10:15, « Déjeuner » 12:15–13:30 instead of 12:00–13:30, the custom « Accueil » label lost); the row-editor/day-validation/source-scan controls failed on the missing surface. The 2 passing were coincidental-equivalence controls (the reconstruction of the default four fields reproduces the seeded count/duration by construction) + the `canManage` gate.

GREEN (after the fix): **16/16**. One test was repaired in-suite with a real behavioral note: a fresh year starts with NO school day selected (the panel's pre-existing initial state) — the fresh-year save control now selects the seeded week first, exactly as a clerk would.

## Full gates

- Renderer tsc 0 · Electron tsc 0 (each verified WITHOUT a pipe — the §15.69a trap was hit and corrected mid-session: `tsc | tail` reported tail's 0 while tsc had failed on the first spy-typing draft; the build caught it, the typing now infers through a typed `spyOnSaveConfiguration` helper).
- Targeted eslint: 0 errors; the new test file warning-free after the in-suite cleanups (an unused import + two empty-arrow warnings repaired); `timetable-tab.tsx` carries only its 13 pre-existing `exhaustive-deps` warnings (the untouched earlier sections).
- Focused neighborhood: 25 files / 265 tests green (all of `src/tests/academics` + the t-404 repository + all of `domain/calc/timetable` incl. every t-441 suite) + `t-441-generation-gates` 13/13.
- Full battery in chunks (the 10-minute tool limit forced a 5-way split): domain/core/cross-platform 82 files / 2689 · infrastructure 133 files / 1582 · features+performance+app 104 files / 1035 · security/shared/integration 36 passed + 1 skipped files / 375 passed + 5 skipped · ai/ui/rbac 33 files / 494. **Totals: 389 files (388 passed / 1 skipped), 6175 passed / 0 failed / 5 existing live skips** — Session-65's 6159 + this session's 16 new tests (1 file), all accounted; the registered baseline moved (`scripts/test-baseline.json`).
- Layer-2 financial equivalence pipeline GREEN, baseline-identical (desktop 810/0/10 · mirror 774/0/10/36 · tier-4 784/820 · sanity 820/820, canonical 319/319) — no financial code touched, verified equivalent anyway.
- `vite build` green 23.70 s · `check:migrations` +0 (no SQL touched).

## UI clarity (the owner's standing clutter rules)

The Configuration card now shows exactly what will be saved: one scannable line per period and per break with real labels and times, column headers on wide layouts, a one-line HH:MM hint, French validation messages that NAME the offending row. No raw IDs, no jargon, no dense explanatory walls.

## Honest limits (TESTED, not VERIFIED)

- No packaged Windows .exe execution and no rendered Chromium matrix this increment — the standing owner-gated residual, unchanged.
- No Docker in this environment → the local offline Supabase suites were not rerun; the increment touches no SQL, no migration, no persistence shape (the change is UI + validation only; both repository twins and their suites are untouched and green).
- The Website repo is untouched (no shared contract changed: the portal's published projection is read-side); no Website battery rerun this session.
- No remote Supabase traffic (OPS-015 honored).

## Commits

- `acd2845e` — the registration (SCHED-116 OPEN + Session-66 IN_PROGRESS + next-task header), pushed before any code.
- `979f8b27` — the fix + the 16-test suite + the baseline move, pushed immediately after the green gates.

## Next

The Session-64 lane remainder, in order: (2) central reachable curriculum/teacher setup + contextual level/year weekly hours (curriculum still loads only from `class_subjects` while teacher-assignment shortcuts hardcode 2 h — unify through the EXISTING class-subject and contextual-hours settings; rewire the legacy timetable KPI consumers); (3) persistent structured issue/correction surface (persist the Gate-1/Gate-2 reasons with correction routes in plain French); (4) the rendered/local-SQL/full-gate closeout of the whole lane. Then the standing queue: T-637 (C-25 shared placement draft write/concurrency) → ARCH-054 → T-612/T-587/T-613.
