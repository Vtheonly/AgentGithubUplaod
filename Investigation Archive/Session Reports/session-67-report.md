# Session67 — SCHED-117 contextual-hours setup reachability

2026-11-30. Clean synced main hub `b3807060` (the Session-66 closeout). The Session-64 lane's queue-head increment per handoff-session-66: **SCHED-117 — the contextual level/year weekly hours become reachable from every per-class curriculum surface, and the timetable preparation KPIs are rewired through the generation gates' own predicates.** Registered BEFORE code (problem-registry SCHED-117 OPEN + task-registry Session-67 IN_PROGRESS, commit `45178f2c`), fixed in `5ee2f419`, both pushed immediately. The Website repo is untouched this session (no shared contract changed).

## What was wrong (SCHED-117)

ADR-018 gives the tenant ONE contextual curriculum layer — `subject_configurations` per (subject × year × level × direction), editable in the Matières → Configurations panel including `weekly_hours`, and returned by the canonical `resolveSubjectConfiguration` resolver. Yet:

1. **The two teacher-assignment shortcuts hardcoded 2 h/week** (`teachers-tab.tsx`, `academic-year-detail-drawer.tsx`): both already called the resolver for the COEFFICIENT and silently discarded its `weeklyHours` — assigning Arabe through them wrote 2 h/week whatever the level's real program says (Arabe 5 h in 4AM became 2 h), and the generated timetable then under-scheduled every subject assigned through these shortcuts.
2. **The class-subjects modal defaulted Heures/semaine to 2** and never prefilled the level's configured value; the old `weeklyHours || 2` submit fallback silently manufactured 2 h from an invalid input.
3. **The card description promised « affichage du programme du niveau » but the body rendered nothing** — the contextual curriculum was invisible exactly where it answers "what program does this level follow?".
4. **The year-drawer « État de Préparation » tiles contradicted the generation gates**: « Salles & Classes » showed 100 % whenever classes existed (rooms never counted — the room_missing gate would refuse), there was NO curriculum readiness tile (the curriculum_missing / teacher_missing gates), and « EDT validés » counted classes with any PUBLISHED entry.
5. **The timetable schedule empty state** told the clerk the curriculum is "heures hebdomadaires des matières par classe" but gave neither the current preparation numbers nor any route to the setup.

## What was delivered

- **The contextual hours are the reachable default**: both shortcuts and the modal derive `weeklyHours` from `resolveSubjectConfiguration(...).weeklyHours` (2 kept ONLY as the no-context fallback — pinned green before and after). The modal prefills heures + coefficient on subject select; an invalid volume is refused in plain French (« Indiquez au moins 1 heure par semaine. ») instead of the old silent `|| 2`.
- **The promised « Programme du niveau » is displayed**: when the class has no assignments, the card shows the level's contextual program (matière, heures/sem, coef — plain French, no raw ids, one compact table) — the same values the modal prefills.
- **ONE canonical preparation summary** — `timetablePreparationSummary` at the academic-inputs assembly site (`domain/calc/timetable/academic-inputs.ts`), assembled from the SAME requirement projection (`timetableAcademicInputs`) and evaluated with the SAME input-violation predicates (`timetableInputViolations`) the generation gates use: a class is `ready` exactly when it has a program and no input violation references it. `timetableInputViolations` now accepts a null configuration (a fresh year skips ONLY the representability axis — never fabricated; byte-identical for every existing configured caller).
- **The legacy timetable KPI consumers rewired**: the year-drawer tiles (honest Salles & Classes counting ACTIVE rooms, a NEW « Programme des classes » tile, « EDT publiés » wording) and the timetable empty state (the same preparation numbers + a « Préparer les classes » button routed by academics-page to the classes tab) both consume the canonical summary — no parallel KPI logic.
- **`observeAllClassSubjects()`** joined the SubjectRepository contract (both the `repository.ts` UI-facing interface and the `academic-repository.ts` twin) + both repository implementations (mock: the shared academic store; Supabase: the EXISTING tenant-wide assignments cache — no new read path, refreshed on construction and after every assign/remove exactly as `observeByClass` already was).

## Evidence

- **RED→GREEN**: 16 failing controls before the fix (the missing export/literals/surfaces), all 17 green after (the 17th is the preserved-fallback pin, green before and after by design).
- **Full battery in 5 chunks**: **391 files (390 passed / 1 skipped), 6192 passed / 0 failed / 5 existing live skips** (Session66 6175 + SCHED-117 +17/+2 files, all accounted; the registered baseline moved in `scripts/test-baseline.json`).
- The chunk-2 **t-591 unbounded-read guard failure** was this session's own line-shift (the +7-line insertion moved the allowlisted attendance window past its fifth read) — repaired by re-aligning the allowlist entry (same five reads, same reason, window 1106–1175 → 1113–1182) and re-verified green 18/18; the guard now reports `OK: 12 raw site(s), 9 allowlisted, 0 active violations`.
- **Layer-2 financial equivalence GREEN baseline-identical** (810/0/10 · 774/0/10/36 · 784/820 · 820/820, canonical 319/319).
- Renderer tsc 0 · Electron tsc 0 · targeted eslint 0 errors (the new files warning-free; timetable-tab 13 / drawer 2 — exactly the pre-existing main baselines; the first draft's new exhaustive-deps instances were eliminated by computing the summary without a new useMemo consumer) · build 25.34 s · check:migrations +0.
- Full gate list: `docs/recovery/evidence/session-67/final-summary.json`.

## Consumers and preservation

The `assignSubjectToClass` write contract is untouched (both twins' persistence paths unchanged); the three strict gates, one solver/validator/storage, the SubjectConfigurationsPanel surface and the mock/Supabase cache parity are preserved. No SQL/migration/RLS/financial change; no remote Supabase traffic (OPS-015 honored).

## Honest limits

TESTED, not VERIFIED: no packaged Windows execution and no rendered Chromium matrix this increment (the standing owner-gated residual for the whole lane). No Docker in this environment → the local offline Supabase suites not rerun (the increment touches no persistence shape). The Website repo untouched (no shared contract changed).

## Next

The Session-64 lane remainder, in order: (3) the persistent structured issue/correction surface — persist the Gate-1/Gate-2 reasons with correction routes in plain French (generation failure is still only a toast); (4) the rendered/local-SQL/full-gate closeout of the whole lane. Then the standing queue: **T-637 (C-25 shared placement draft write/concurrency) → ARCH-054 → T-612/T-587/T-613**. No bulk dedup sweep; packaged acceptance stays manual; push every tested increment.
