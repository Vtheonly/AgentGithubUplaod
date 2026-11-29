# Session 65 — SCHED-115: scoped preflight/pins and the honest exhaustion split

2026-11-29. Clean synced main hub 26def54 (Session-64 increment 1 at tip) / Website 6d22754. Fresh Z.ai agent session continuing the Session-64 active queue (the "scoped-generation preflight/pins and genuinely feasible solver failures" increment — the first of its remaining coherent increments). Registry + next-task updated BEFORE code (commit c8b6f0e); baseline moved only after all green gates.

## Discovery (reproduced from code before the fix)

Both `generateTimetable` implementations called `analyzeTimetableFeasibility` on the BASE problem — before the `classIds` scope resolution, the carried assembly and the locked assembly that build the problem the solver actually consumes (`supabase-timetable-repository.ts` Gate 1 vs. the scope assembly; mock twin in the same shape). Three consequences, all reproduced:

1. The T-441 pin diagnostics (`pinned_entry_clash` / `pinned_entry_illegal` / `pinned_entry_excess`) could never fire from the real path: over-pinned or clashing reference rows surfaced only as the late generic « [Conflit] … cours en double » Gate 2 message (or a Gate 3 rollback).
2. In single-class regeneration, the necessary-condition math counted EVERY class's demand against raw availability — the carried pins were not subtracted, so the insufficiency message reported whole-school totals naming classes not being regenerated, and mis-stated the teacher's / room pool's real free capacity.
3. Gate 2's header said « Génération impossible — le solveur n'a pas pu produire… » even when Gate 1 proved nothing impossible — bounded deterministic-search exhaustion presented as mathematical impossibility (directly against the owner's "comprehensible insufficiency reasons" mandate).

Registered as **SCHED-115** (problem-registry, OPEN before the fix) + the Session-65 task-registry entry, both in c8b6f0e.

## The fix (commit 7253d35)

- `feasibility.ts`: the placement math (class capacity, teacher load, room fit, room pools, block fit) is scoped to `regenerateClassIds` — the solver's OWN semantics (`greedy-solver.ts` already scoped requirements and subtracted pinned coverage; the analysis now mirrors it, no second engine) — with locked + carried pins counted as coverage (only the REMAINDER is placement demand) and as occupancy (teacher / room-pool / class slots, and pins break break-free runs like unavailability). The pin-integrity and input-violation checks stay whole-problem (the persisted version is a complete school snapshot; Gate 3 validates the full set either way). Every no-scope / no-pin output is byte-identical (the pre-existing t-441 suites are untouched and green).
- Pin-aware French messages: « … n'a que 6 périodes libres (24 déjà occupées par des cours épinglés ou reportés) — il manque 14 périodes » (teacher), « exige encore 27 périodes hebdomadaires … 22 périodes sont libres (2 cours épinglés ou reportés déjà en place) » (class), « 0 créneaux libres (28 créneaux déjà occupés…) » (room pool), and the scoped carried-excess remedy names the class to regenerate (« régénérez aussi cette classe ou augmentez ses heures »).
- Both repositories run Gate 1 on the ASSEMBLED scoped problem (the same one the solver consumes) — the pin diagnostics now fire from the real path with their precise reasons, before any solve.
- Gate 2's header now distinguishes the families: « Génération incomplète — aucune impossibilité mathématique n'a été détectée par l'analyse préalable, mais le solveur n'a pas réussi à produire un emploi du temps complet et sans conflit (limite de la recherche déterministe, pas une preuve d'impossibilité). Essayez un périmètre plus réduit (une seule classe) ou allégez volumes horaires et indisponibilités : » — and `timetable-tab.tsx` derives the toast title from the same distinction (no more one-title-fits-both).

## RED → GREEN evidence

RED (before the fix, predicted shapes): 9 failing assertions across two files — the scoped false-block (`[Array(1)]` instead of `[]`), whole-school totals in the teacher/room-pool messages, the missing carried-excess remedy, the missing pin-occupancy numbers, no block-fit detection under pin-broken runs, no pin-visibility at Gate 1 (the over-pinned control received Gate 2's generic wording), and the old exhaustion header. One additional failure was a test-infrastructure artifact (the shared mock store's version count), repaired with a dedicated academic year inside the control itself.

GREEN (after the fix): the new `t-441-scoped-feasibility.test.ts` (8 controls) + the Gate 1 pin-visibility control + the stub-solver exhaustion control in `t-441-generation-gates.test.ts` — whose OLD fixture was discovered to actually trip Gate 1 (31 periods > 30 class slots; teacher 29 > 28), now asserted honestly, with the exhaustion path covered deterministically by a registered stub solver. Neighborhood 12 files / 151 passed.

## Full gates

- Full battery in chunks (the 10-minute tool limit): domain/core/cross-platform 82 files / 2689 · infrastructure 133 files / 1582 · features/perf/security/shared/integration/app 139+1 skipped files / 1394 passed + 5 skipped · ai/ui/rbac 33 files / 494. **Totals: 388 files (387 passed / 1 skipped), 6159 passed / 0 failed / 5 existing live skips** — Session-63's 6143 + Session-64 increment-1's +6 (2 files) + this session's +10 (1 file), all accounted; the registered baseline moved (scripts/test-baseline.json).
- Layer-2 financial equivalence GREEN, baseline-identical (desktop 810/0/10 · mirror 774/0/10/36 · tier-4 784/36/0 · sanity 820/820, canonical 319/319) — no financial code touched, verified equivalent anyway.
- Renderer tsc 0 · Electron tsc 0 · `vite build` 23.65 s · targeted eslint on all changed files 0 errors / 33 pre-existing warnings (moved lines; none on new code) · `check:migrations` +0 SQL changes.

## Honest limits (TESTED, not VERIFIED)

- No packaged Windows .exe execution and no rendered Chromium matrix this increment — the standing owner-gated residual, unchanged.
- No Docker in this environment → the local offline Supabase suites were not rerun; the increment touches no SQL, no migration, no persistence shape (all 133 infrastructure files green, including the repository and gates suites that exercise the changed paths against the mock twin).
- The Website repo is untouched (no shared contract changed: the portal's published projection is read-side SQL); no Website battery rerun this session.
- Design question registered in unknowns.md: whether input violations (teacher_missing etc.) should also scope in single-class mode — currently deliberately unscoped (they guard the complete-snapshot invariant); the owner should decide.

## Remaining queue

The Session-64 lane continues: canonical editable time grid (preserve actual rows — no fixed 12:15 reconstruction); contextual-hours setup reachability (class-subject + level/year weekly hours); persistent structured issue/correction surface (generation failure is still only a toast); rendered/local-SQL/full-gate closeout. Then the standing T-637 → ARCH-054 → T-612/T-587/T-613 queue. All increments pushed immediately; no remote Supabase traffic at any point.
