import { BatchConditions } from "./batch-conditions";
// ============================================================================
// FILE: src/features/academics/timetable/timetable-tab.tsx
// ============================================================================
/**
 * The dedicated Timetable / Emploi du temps staff area — T-404.
 *
 * The canonical presentation surface for the generated schedule (ADR-020):
 *   - Emploi du temps : the class/teacher/room grid over the selected
 *     version (draft review or the published live EDT);
 *   - Essais & publication : generation trials, statistics, conflict
 *     explanations, and the review → approve → publish workflow;
 *   - Configuration : the school week + periods + breaks (the Algerian
 *     profile is seeded data — Sun–Thu, 6 periods — fully editable);
 *   - Salles : the room catalog (types + capacities);
 *   - Contraintes : hard/soft constraints (free days, unavailability…).
 *
 * Everything reads the ONE TimetableRepository — no page-local schedule
 * stores, no page-local algorithms (T-404 no-duplicate rule).
 */

import { tableLabel } from "../../../shared/ui/table-label";
import { ClassHandouts } from "./class-handouts";
import { useMemo, useState, useEffect } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  DoorOpen,
  GitBranch,
  ListChecks,
  Loader2,
  Plus,
  RefreshCw,
  School,
  Settings2,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useRepositories } from "../../../app/providers/repository-provider";
import { useAuth } from "../../../app/providers/auth-provider";
import { useObservable } from "../../../shared/hooks/use-observable";
import { useToast } from "../../../app/providers/toast-provider";
import { Button } from "../../../shared/ui/button";
import { Badge } from "../../../shared/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "../../../shared/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../shared/ui/select";
import { ConfirmModal } from "../../../shared/ui/unified-modal";
import { Permission } from "../../../core/rbac/permissions";
import { can } from "../../../core/rbac/session";
import { useCurrentAcademicYear } from "../hooks/use-current-academic-year";
import { TimetableGrid, type TimetableViewMode } from "./timetable-grid";
import { TimetableEntryDialog } from "./timetable-entry-dialog";
import {
  CLASS_TIMETABLE_STATUS_LABELS_FR,
  ROOM_TYPES,
  TIMETABLE_CONSTRAINT_KINDS,
  TIMETABLE_DAY_LABELS_FR,
  TIMETABLE_GENERATION_STAGE_LABELS_FR,
  TIMETABLE_VERSION_STATUS_LABELS_FR,
  readClassTimetableReports,
  readGenerationFailure,
  timetableCoveragePercent,
  timetableGenerationProgressPercent,
  type GenerationFailureReport,
  type Room,
  type TimetableBreak,
  type TimetableDay,
  type TimetablePeriod,
  type TimetableConstraint,
  type TimetableGenerationProgress,
  type TimetableScheduleEntry,
  type TimetableVersion,
} from "../../../domain/model/timetable";
import {
  ALGERIAN_BREAKS,
  ALGERIAN_PERIODS,
} from "../../../domain/calc/timetable/algerian-profile";
import type { ActorContext } from "../../../domain/repository/timetable-repository";
import { timetablePreparationSummary } from "../../../domain/calc/timetable/academic-inputs";

type SubTab = "schedule" | "trials" | "configuration" | "rooms" | "constraints";

const ROOM_TYPE_LABELS: Record<string, string> = {
  classroom: "Salle de classe",
  science_lab: "Labo sciences",
  computer_lab: "Salle info",
  language_lab: "Labo langues",
  sports: "Sport",
  library: "Bibliothèque",
  workshop: "Atelier",
  other: "Autre",
};

const CONSTRAINT_KIND_LABELS: Record<string, string> = {
  free_day: "Jour libre",
  unavailable_period: "Période indisponible",
  max_daily_lessons: "Max périodes / jour",
  max_weekly_hours: "Max heures / semaine",
  max_consecutive: "Max périodes consécutives",
  preferred_period: "Période préférée",
  avoid_first_period: "Éviter la 1re période",
  avoid_last_period: "Éviter la dernière période",
  prefer_morning: "Préférer le matin",
  prefer_afternoon: "Préférer l'après-midi",
  minimize_gaps: "Minimiser les trous",
};

/**
 * SCHED-117: optional route to the classes setup — wired by the academics
 * page (setTab("classes")) so the schedule empty state's preparation
 * numbers lead the clerk to the curriculum/teacher setup in one click.
 */
export function TimetableTab({ onOpenClasses }: { onOpenClasses?: () => void } = {}) {
  const repos = useRepositories();
  const { session } = useAuth();
  const toasts = useToast();
  const year = useCurrentAcademicYear();

  const [subTab, setSubTab] = useState<SubTab>("schedule");
  const [viewMode, setViewMode] = useState<TimetableViewMode>("class");
  const [viewEntityId, setViewEntityId] = useState<string>("__all__");
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // T-409: REAL generation progress — the live event stream from the
  // actual run (loading → preparing → placing → repairing → validating →
  // saving), never a timer. Null when no generation is in flight.
  const [genProgress, setGenProgress] = useState<TimetableGenerationProgress | null>(
    null,
  );
  const [adjustEntry, setAdjustEntry] = useState<TimetableScheduleEntry | null>(null);
  const [roomToDelete, setRoomToDelete] = useState<Room | null>(null);
  const [constraintToDelete, setConstraintToDelete] =
    useState<TimetableConstraint | null>(null);
  // T-441 — generation scope: "school" (whole school) or ONE class id
  // (single-class regeneration — the other classes' published/reference
  // schedule is carried over and can never be conflicted with).
  const [genScope, setGenScope] = useState<string>("school");
  // SCHED-118: the LAST refused generation — the persistent, dismissible
  // failure report (headline + reasons read from the canonical refusal
  // message by `readGenerationFailure`). Survives sub-tab switches; the
  // next successful generation or the Fermer button clears it. The
  // transient toast alone was the SCHED-114/118 gap.
  const [lastFailure, setLastFailure] = useState<GenerationFailureReport | null>(
    null,
  );

  const canManage = can(session, Permission.ManageSchoolYears);

  const actor: ActorContext = useMemo(
    () => ({ actorId: session?.userId ?? "", actorName: session?.displayName ?? "—" }),
    [session],
  );

  // ── Data ────────────────────────────────────────────────────────────────
  // T-408 (ACAD-509): the year context is canonical data — the synthetic
  // "ay-2025-2026" fallback was removed from the hook. READS fall back to
  // "" (matches no row in either implementation → the honest empty state);
  // WRITES are blocked by the no-year banner below.
  const yearId = year.id ?? "";
  const configuration = useObservable(
    () => repos.timetable.observeConfiguration(yearId),
    [yearId],
  );
  const rooms = useObservable(() => repos.timetable.observeRooms(), []) ?? [];
  const constraints =
    useObservable(() => repos.timetable.observeConstraints(yearId), [yearId]) ?? [];
  const versions =
    useObservable(() => repos.timetable.observeVersions(yearId), [yearId]) ?? [];
  const publishedEntries =
    useObservable(
      () => repos.timetable.observePublishedEntries(yearId),
      [yearId],
    ) ?? [];
  const allClasses = useObservable(() => repos.classes.observe(), []);
  const classes = useMemo(() => (allClasses ?? []).filter(
    c => c.academicYearId === yearId && c.isActive,
  ), [allClasses, yearId]);
  useEffect(() => {
    setSelectedVersionId(null);
    setViewEntityId("__all__");
    setGenScope("school");
    setAdjustEntry(null);
    setLastFailure(null);
  }, [yearId]);
  const subjects = useObservable(() => repos.subjects.observe(), []) ?? [];
  const personnel = useObservable(() => repos.personnel.observe(), []) ?? [];
  // SCHED-117: the tenant-wide class-subject assignments — the preparation
  // summary's fourth input (with classes/subjects/teachers already observed
  // above and the rooms/configuration below).
  const allAssignments =
    useObservable(() => repos.subjects.observeAllClassSubjects(), []) ?? [];

  // SCHED-117: the canonical preparation summary — the SAME requirement
  // projection and input-violation predicates the generation gates use
  // (domain/calc/timetable/academic-inputs.ts, the assembly site). Computed
  // while the empty state is shown (before the first generation) OR while
  // a refused generation's report is displayed (SCHED-118 — the failure
  // panel's correction routes derive from the SAME summary): a plain
  // derivation over already-observed arrays — deliberately NOT a new
  // useMemo consumer of the `?? []` observable expressions (the file's
  // pre-existing exhaustive-deps warning pattern stays at its baseline).
  const preparation =
    versions.length === 0 || lastFailure != null
      ? timetablePreparationSummary({
          classes: classes.map((c) => ({
              id: c.id,
              code: c.code,
              name: c.name,
              capacity: c.capacity,
              enrolledCount: c.enrolledCount,
            })),
          assignments: allAssignments,
          subjects,
          teachers: personnel.filter(p => p.staffCategory === "teacher" && p.status === "active").map((p) => ({
            id: p.id,
            name: `${p.firstName} ${p.lastName}`.trim(),
          })),
          rooms,
          configuration,
        })
      : null;

  // SCHED-118: the failure panel's correction routes — derived from the
  // SAME canonical preparation summary (no second readiness logic): the
  // configuration grid, the active-rooms catalog, and the classes/program
  // setup the generation gates actually refuse on.
  const failureCorrections: Array<{ label: string; onOpen: () => void }> = [];
  if (lastFailure && preparation) {
    if (preparation.configurationMissing) {
      failureCorrections.push({
        label: "Ouvrir la configuration",
        onOpen: () => setSubTab("configuration"),
      });
    }
    if (preparation.roomsMissing) {
      failureCorrections.push({
        label: "Gérer les salles",
        onOpen: () => setSubTab("rooms"),
      });
    }
    const classesToComplete =
      preparation.classesTotal - preparation.classesReady;
    if (classesToComplete > 0 && onOpenClasses) {
      failureCorrections.push({
        label: `Préparer les classes (${classesToComplete} à compléter)`,
        onOpen: onOpenClasses,
      });
    }
  }

  const selectedVersion: TimetableVersion | null = useMemo(() => {
    if (versions.length === 0) return null;
    if (selectedVersionId) {
      const selected = versions.find((v) => v.id === selectedVersionId);
      if (selected) return selected;
    }
    return versions.find((v) => v.status === "published") ?? versions[0];
  }, [versions, selectedVersionId]);

  const sheetSubtitle = [year.code, selectedVersion &&
    `v${selectedVersion.versionNumber} · ${TIMETABLE_VERSION_STATUS_LABELS_FR[selectedVersion.status]}`].filter(Boolean).join(" · ");
  const draftEntries = useObservable(
    () =>
      selectedVersion
        ? repos.timetable.observeEntries(selectedVersion.id)
        : { get: () => [] as TimetableScheduleEntry[], subscribe: () => () => {} },
    [selectedVersion?.id],
  ) ?? [];

  const entries =
    selectedVersion && selectedVersion.status !== "published"
      ? draftEntries
      : publishedEntries;

  // Names for the grid projections.
  const names = useMemo(
    () => ({
      classes: new Map(classes.map((c) => [c.id, c.name ?? c.code])),
      subjects: new Map(
        subjects.map((s) => [s.id, s.name] as [string, string]),
      ),
      teachers: new Map(
        personnel.map((p) => [p.id, `${p.firstName} ${p.lastName}`]),
      ),
      rooms: new Map(rooms.map((r) => [r.id, `${r.code} — ${r.name}`])),
    }),
    [classes, subjects, personnel, rooms],
  );

  const viewEntities = useMemo(() => {
    switch (viewMode) {
      case "class":
        return classes.map((c) => ({ id: c.id, label: c.name ?? c.code }));
      case "teacher":
        return personnel
          .filter((p) => p.staffCategory === "teacher")
          .map((p) => ({ id: p.id, label: `${p.firstName} ${p.lastName}` }));
      case "room":
        return rooms.map((r) => ({ id: r.id, label: `${r.code} — ${r.name}` }));
    }
  }, [viewMode, classes, personnel, rooms]);

  // T-409 / SCHED-111 — the class-first contract: "Par classe" ALWAYS has
  // an explicit class. The selector never offers "Tout afficher"; when no
  // valid class is selected (first open, stale id, mode switch), the FIRST
  // class is the default. The grid is scoped strictly to this id.
  const classViewEntityId = useMemo(() => {
    if (viewEntityId !== "__all__" && classes.some((c) => c.id === viewEntityId)) {
      return viewEntityId;
    }
    return classes[0]?.id ?? null;
  }, [viewEntityId, classes]);

  // T-410 / SCHED-112 — the SAME entity-mandatory contract for the teacher
  // and room projections: every selector offers ONLY individual entities
  // (NO "Tout afficher" — the owner's contract is one timetable per
  // class/teacher/room, never the universal all-classes mixed grid). A
  // stale or absent selection falls back to the FIRST entity.
  const teacherViewEntityId = useMemo(() => {
    const teachers = personnel.filter((p) => p.staffCategory === "teacher");
    if (
      viewEntityId !== "__all__" &&
      teachers.some((p) => p.id === viewEntityId)
    ) {
      return viewEntityId;
    }
    return teachers[0]?.id ?? null;
  }, [viewEntityId, personnel]);

  const roomViewEntityId = useMemo(() => {
    if (viewEntityId !== "__all__" && rooms.some((r) => r.id === viewEntityId)) {
      return viewEntityId;
    }
    return rooms[0]?.id ?? null;
  }, [viewEntityId, rooms]);

  // The resolved projection entity (never "__all__"; null only when the
  // mode has no entities at all — the grid then renders its honest empty
  // state, never the mixed grid).
  const projectedViewEntityId =
    viewMode === "class"
      ? classViewEntityId
      : viewMode === "teacher"
        ? teacherViewEntityId
        : roomViewEntityId;

  const selectedClassLabel = useMemo(() => {
    const cls = classes.find((c) => c.id === classViewEntityId);
    return cls ? (cls.name ?? cls.code) : null;
  }, [classes, classViewEntityId]);

  // T-410 / SCHED-112: the SELECTED CLASS's own validation report (from
  // the version's per-class statistics — each class validated
  // independently). Null when the version predates T-410 (honest absence)
  // or the class has no report.
  const selectedClassReport = useMemo(() => {
    if (!selectedVersion || viewMode !== "class" || !classViewEntityId) {
      return null;
    }
    return (
      readClassTimetableReports(
        selectedVersion.statistics as Record<string, unknown>,
      ).find((r) => r.classId === classViewEntityId) ?? null
    );
  }, [selectedVersion, viewMode, classViewEntityId]);

  const editable =
    canManage &&
    selectedVersion != null &&
    (selectedVersion.status === "draft" || selectedVersion.status === "in_review");

  // ── Actions ─────────────────────────────────────────────────────────────
  async function generate(fromVersionId?: string): Promise<void> {
    if (!year.id) {
      toasts.showError(
        "Aucune année scolaire active",
        "Définissez l'année scolaire courante avant de générer l'emploi du temps.",
      );
      return;
    }
    setBusy(true);
    // T-409: REAL generation progress — the live event stream from the
    // actual run (loading → preparing → placing → repairing → validating →
    // saving), never a timer.
    setGenProgress({
      stage: "loading",
      processed: 0,
      total: 0,
      message: "Chargement des données…",
    });
    try {
      const result = await repos.timetable.generateTimetable(
        {
          academicYearId: year.id,
          fromVersionId: fromVersionId ?? (genScope !== "school" ? selectedVersion?.id : null) ?? null,
          // T-441 — the generation scope: undefined = the whole school;
          // one class id = single-class regeneration (the other classes'
          // reference entries are carried and respected as immovable).
          ...(genScope !== "school" ? { classIds: [genScope] } : {}),
          // T-409: REAL progress from the actual run (solver work units +
          // persistence stages — never a timer).
          onProgress: setGenProgress,
        },
        actor,
      );
      if (result.ok) {
        // SCHED-118: a successful generation clears the persistent
        // failure report (the refusal is resolved — the panel must go).
        setLastFailure(null);
        const stats = result.value.statistics as Record<string, unknown>;
        const placed = Number(stats?.placedPeriods ?? 0);
        const required = Number(stats?.requiredPeriods ?? 0);
        const coverage = timetableCoveragePercent(placed, required);
        toasts.showSuccess(
          "Génération terminée",
          `${placed} périodes placées, ${result.value.unplacedCount} non placées — couverture ${coverage}% (essai ${result.value.versionNumber}).`,
        );
        setSelectedVersionId(result.value.id);
        setSubTab("trials");
      } else {
        // SCHED-115: the repository's message carries the distinction —
        // « Génération impossible » = Gate 1 proved it; anything else is
        // the solver's bounded-search exhaustion (« Génération incomplète »).
        // SCHED-118: the canonical reasons move into the PERSISTENT panel
        // (read verbatim by `readGenerationFailure`); the toast becomes
        // the short pointer — the transient wall-of-text toast was the
        // SCHED-114/118 defect.
        const failure = readGenerationFailure(result.error.message);
        setLastFailure(failure);
        const reasonCount = failure.reasons.length;
        toasts.showError(
          result.error.message.startsWith("Génération impossible")
            ? "Génération impossible"
            : "Génération incomplète",
          reasonCount > 0
            ? `${reasonCount} raison${reasonCount > 1 ? "s" : ""} — détail dans le panneau « Dernière génération refusée ».`
            : "Détail dans le panneau « Dernière génération refusée ».",
        );
      }
    } finally {
      setBusy(false);
      setGenProgress(null);
    }
  }

  async function workflow(
    version: TimetableVersion,
    action: "submit" | "approve" | "reject" | "publish" | "duplicate",
  ): Promise<void> {
    setBusy(true);
    try {
      const result =
        action === "submit"
          ? await repos.timetable.submitForReview(version.id, actor)
          : action === "approve"
            ? await repos.timetable.approveVersion(version.id, actor)
            : action === "reject"
              ? await repos.timetable.rejectVersion(version.id, actor)
              : action === "publish"
                ? await repos.timetable.publishVersion(version.id, actor)
                : await repos.timetable.duplicateVersionToDraft(version.id, actor);
      if (result.ok) {
        toasts.showSuccess(
          action === "publish"
            ? "Emploi du temps publié"
            : action === "duplicate"
              ? "Brouillon créé"
              : "Statut mis à jour",
          `Version ${result.value.versionNumber} → ${TIMETABLE_VERSION_STATUS_LABELS_FR[result.value.status]}`,
        );
        if (action === "duplicate") {
          setSelectedVersionId(result.value.id);
          setSubTab("schedule");
        }
      } else {
        toasts.showError("Action refusée", result.error.message);
      }
    } finally {
      setBusy(false);
    }
  }

  // ── Render helpers ──────────────────────────────────────────────────────
  const statusBadge = (status: TimetableVersion["status"]) => {
    const tone =
      status === "published"
        ? "bg-status-success/15 text-status-success"
        : status === "approved"
          ? "bg-primary/15 text-primary"
          : status === "draft"
            ? "bg-muted text-muted-foreground"
            : status === "in_review"
              ? "bg-status-warning/15 text-status-warning"
              : "bg-status-danger/10 text-muted-foreground";
    return (
      <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${tone}`}>
        {TIMETABLE_VERSION_STATUS_LABELS_FR[status]}
      </span>
    );
  };

  const violationsOf = (v: TimetableVersion): Array<{ severity: string; message: string }> => {
    const stats = v.statistics as Record<string, unknown>;
    const list = Array.isArray(stats?.violations)
      ? (stats.violations as Array<{ severity: string; message: string }>)
      : [];
    return list;
  };

  // T-410 / SCHED-112: the version's PER-CLASS timetable reports (each
  // class validated independently at generation time). Empty for versions
  // generated before T-410 — honest absence, never "all classes fine".
  const perClassReportsOf = (v: TimetableVersion) =>
    readClassTimetableReports(v.statistics as Record<string, unknown>);

  return (
    <div className="flex flex-col gap-3">
      {/* T-408 (ACAD-509): honest no-year guard — every timetable write
          surface is unreachable until an academic year is flagged current
          (never the removed synthetic "ay-2025-2026" fallback). */}
      {!year.id && (
        <div className="rounded-md border border-dashed border-border p-6 text-center">
          <p className="text-sm font-medium text-foreground">
            Aucune année scolaire active
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Définissez l'année scolaire courante dans Années scolaires avant de
            configurer ou générer l'emploi du temps.
          </p>
        </div>
      )}
      {/* ── Sub-tabs ─────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            ["schedule", "Emploi du temps", <CalendarDays key="i" className="h-3.5 w-3.5" />],
            ["trials", "Essais & publication", <GitBranch key="i" className="h-3.5 w-3.5" />],
            ["configuration", "Configuration", <Settings2 key="i" className="h-3.5 w-3.5" />],
            ["rooms", "Salles", <DoorOpen key="i" className="h-3.5 w-3.5" />],
            ["constraints", "Contraintes", <ListChecks key="i" className="h-3.5 w-3.5" />],
          ] as const
        ).map(([key, label, icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key as SubTab)}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === key
                ? "bg-primary/15 text-primary"
                : "text-muted-foreground hover:bg-accent/10 hover:text-foreground"
            }`}
          >
            {icon}
            {label}
          </button>
        ))}
      </div>

      {/* ── SCHED-118: the persistent last-generation failure report ── */}
      {lastFailure && (
        <Card className="border-status-danger/40">
          <CardContent className="py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-status-danger" />
                <span className="text-sm font-semibold text-foreground">
                  Dernière génération refusée
                </span>
                {lastFailure.reasons.length > 0 && (
                  <span className="rounded bg-status-danger/10 px-1.5 py-0.5 text-[10px] font-medium text-status-danger">
                    {lastFailure.reasons.length} raison
                    {lastFailure.reasons.length > 1 ? "s" : ""}
                  </span>
                )}
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setLastFailure(null)}
              >
                Fermer
              </Button>
            </div>
            <p className="mt-2 text-sm font-medium text-foreground">
              {lastFailure.headline}
            </p>
            {lastFailure.reasons.length > 0 && (
              <ul className="mt-2 max-h-44 space-y-1 overflow-y-auto">
                {lastFailure.reasons.map((reason, index) => (
                  <li
                    key={index}
                    className="text-xs leading-relaxed text-muted-foreground"
                  >
                    • {reason}
                  </li>
                ))}
              </ul>
            )}
            {failureCorrections.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Pour corriger :
                </span>
                {failureCorrections.map((correction) => (
                  <Button
                    key={correction.label}
                    size="sm"
                    variant="outline"
                    onClick={correction.onOpen}
                  >
                    {correction.label}
                  </Button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── T-409: REAL generation progress surface ────────────────── */}
      {genProgress && (
        <Card>
          <CardContent className="py-4">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                  <span className="text-sm font-medium text-foreground">
                    Génération de l'emploi du temps
                  </span>
                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                    {TIMETABLE_GENERATION_STAGE_LABELS_FR[genProgress.stage]}
                  </span>
                </div>
                <span className="text-xs font-semibold tabular-nums text-foreground">
                  {genProgress.total > 0
                    ? // Real percentage from actual work units — never a
                      // timer; held below 100% until the trial is persisted.
                      `${timetableGenerationProgressPercent(genProgress)}%`
                    : "…"}
                </span>
              </div>
              {/* progressPercent = round(processedWorkUnits / totalWorkUnits * 100) */}
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={`h-full rounded-full bg-primary transition-[width] duration-150 ${
                    genProgress.total <= 0 ? "animate-pulse" : ""
                  }`}
                  style={{
                    width: `${
                      genProgress.total > 0
                        ? Math.min(
                            99,
                            timetableGenerationProgressPercent(genProgress),
                          )
                        : 100
                    }%`,
                  }}
                />
              </div>
              <p className="text-[11px] text-muted-foreground">
                {genProgress.message}
                {genProgress.total > 0 && (
                  <span className="tabular-nums">
                    {"\u00a0("}
                    {genProgress.processed} / {genProgress.total} unités de travail)
                  </span>
                )}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── SCHEDULE ─────────────────────────────────────────────────── */}
      {subTab === "schedule" && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 py-3">
            <CardTitle className="flex items-center gap-2 text-sm">
              <CalendarClock className="h-4 w-4 text-primary" />
              Emploi du temps — {year.code ?? "année active"}
              {selectedVersion && (
                <span className="text-xs font-normal text-muted-foreground">
                  v{selectedVersion.versionNumber}
                </span>
              )}
              {selectedVersion && statusBadge(selectedVersion.status)}
              {/* T-409: the selected class is explicit and visible in the
                  class-first workflow. */}
              {viewMode === "class" && selectedClassLabel && (
                <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-foreground">
                  Classe : {selectedClassLabel}
                </span>
              )}
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={selectedVersion?.id ?? ""}
                onValueChange={(v) => setSelectedVersionId(v)}
              >
                <SelectTrigger className="h-8 w-56 text-xs">
                  <SelectValue placeholder="Version" />
                </SelectTrigger>
                <SelectContent>
                  {versions.map((v) => (
                    <SelectItem key={v.id} value={v.id} className="text-xs">
                      v{v.versionNumber} · {TIMETABLE_VERSION_STATUS_LABELS_FR[v.status]}
                      {v.label ? ` — ${v.label}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={viewMode} onValueChange={(v) => {
                setViewMode(v as TimetableViewMode);
                setViewEntityId("__all__");
              }}>
                <SelectTrigger className="h-8 w-32 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="class" className="text-xs">Par classe</SelectItem>
                  <SelectItem value="teacher" className="text-xs">Par enseignant</SelectItem>
                  <SelectItem value="room" className="text-xs">Par salle</SelectItem>
                </SelectContent>
              </Select>
              {/* T-409 / SCHED-111: the class projection has a MANDATORY
                  class selector — one class at a time, NO "Tout afficher"
                  option (a class timetable answers "what does THIS class
                  study at each period?"). */}
              {viewMode === "class" && (
                <Select
                  value={classViewEntityId ?? ""}
                  onValueChange={(v) => setViewEntityId(v)}
                >
                  <SelectTrigger className="h-8 w-56 text-xs">
                    <SelectValue placeholder="Classe" />
                  </SelectTrigger>
                  <SelectContent>
                    {classes.length === 0 ? (
                      <div className="px-2 py-1.5 text-xs text-muted-foreground">
                        Aucune classe
                      </div>
                    ) : (
                      viewEntities.map((e) => (
                        <SelectItem key={e.id} value={e.id} className="text-xs">
                          {e.label}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              )}
              {viewMode !== "class" && (
                <Select
                  value={projectedViewEntityId ?? ""}
                  onValueChange={(v) => setViewEntityId(v)}
                >
                  <SelectTrigger className="h-8 w-56 text-xs">
                    <SelectValue
                      placeholder={
                        viewMode === "teacher" ? "Enseignant" : "Salle"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {viewEntities.length === 0 ? (
                      <div className="px-2 py-1.5 text-xs text-muted-foreground">
                        {viewMode === "teacher"
                          ? "Aucun enseignant"
                          : "Aucune salle"}
                      </div>
                    ) : (
                      viewEntities.map((e) => (
                        <SelectItem key={e.id} value={e.id} className="text-xs">
                          {e.label}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              )}
              {canManage && (
                <>
                  {/* T-441 — generation scope: whole school (default) or ONE
                      class (single-class regeneration; the other classes'
                      reference schedule is carried immovably). */}
                  <Select
                    value={genScope}
                    onValueChange={setGenScope}
                    disabled={busy}
                  >
                    <SelectTrigger className="h-8 w-[150px] text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="school" className="text-xs">
                        École entière
                      </SelectItem>
                      {classes.map((c) => (
                        <SelectItem key={c.id} value={c.id} className="text-xs">
                          {c.name ?? c.code}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    disabled={busy}
                    onClick={() => generate()}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
                    Générer
                  </Button>
                </>
              )}
            </div>
          </CardHeader>
          <CardContent className="pb-4">
            {canManage && yearId && configuration && genScope === "school" && (
              <BatchConditions key={yearId} config={configuration} classes={classes} subjects={subjects}
                assignments={allAssignments} rooms={rooms} constraints={constraints} labels={ROOM_TYPE_LABELS}
                actor={actor} busy={busy} setBusy={setBusy} canAssign={can(session, Permission.ManageSubjects)}
                teachers={personnel.filter(p => p.staffCategory === "teacher" && p.status === "active")
                  .map(p => ({ id: p.id, label: (p.firstName + " " + p.lastName).trim() }))} />
            )}
            {/* T-410 / SCHED-112: the SELECTED CLASS's own validation strip —
                each class timetable is an independent, validated object
                (completeness + conflicts + gaps), not a cell inside one
                school-wide aggregate. */}
            {viewMode === "class" && selectedClassReport && (
              <div
                className={`mb-3 rounded-md border p-3 ${
                  selectedClassReport.status === "complete"
                    ? "border-status-success/30 bg-status-success/5"
                    : "border-status-warning/40 bg-status-warning/5"
                }`}
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      selectedClassReport.status === "complete"
                        ? "bg-status-success/15 text-status-success"
                        : "bg-status-warning/15 text-status-warning"
                    }`}
                  >
                    {CLASS_TIMETABLE_STATUS_LABELS_FR[selectedClassReport.status]}
                  </span>
                  <span className="text-[11px] font-medium text-foreground">
                    {`${selectedClassReport.placedPeriods}/${selectedClassReport.requiredPeriods} périodes requises`}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    couverture{" "}
                    {selectedClassReport.requiredPeriods > 0
                      ? `${selectedClassReport.coveragePercent}%`
                      : "—"}
                  </span>
                  <span
                    className={`text-[11px] ${
                      selectedClassReport.hardIssueCount > 0
                        ? "text-status-danger"
                        : "text-muted-foreground"
                    }`}
                  >
                    {selectedClassReport.hardIssueCount} problème(s) strict(s)
                  </span>
                  {selectedClassReport.softIssueCount > 0 && (
                    <span className="text-[11px] text-status-warning">
                      {selectedClassReport.softIssueCount} préférence(s) non
                      respectée(s)
                    </span>
                  )}
                  {selectedClassReport.gapPeriods > 0 && (
                    <span className="text-[11px] text-status-warning">
                      {selectedClassReport.gapPeriods} trou(s) dans la semaine
                    </span>
                  )}
                </div>
                {selectedClassReport.issues.length > 0 && (
                  <ul className="mt-2 flex flex-col gap-1">
                    {selectedClassReport.issues.slice(0, 6).map((issue, i) => (
                      <li
                        key={i}
                        className={`rounded border-l-2 px-2 py-1 text-[11px] ${
                          issue.severity === "hard"
                            ? "border-status-danger bg-status-danger/5"
                            : "border-status-warning bg-status-warning/5"
                        }`}
                      >
                        {issue.message}
                      </li>
                    ))}
                    {selectedClassReport.issues.length > 6 && (
                      <li className="px-2 text-[10px] text-muted-foreground">
                        + {selectedClassReport.issues.length - 6} autre(s)
                        problème(s) — voir la liste complète dans Essais &
                        publication.
                      </li>
                    )}
                  </ul>
                )}
              </div>
            )}
            {versions.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 rounded-md border border-dashed border-border p-12 text-center">
                <CalendarDays className="h-10 w-10 text-muted-foreground opacity-40" />
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Aucun emploi du temps généré pour {year.code ?? "l'année active"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Configurez les salles et les contraintes, puis lancez la génération
                    automatique (curriculum = heures hebdomadaires des matières par classe).
                  </p>
                  {/* SCHED-117: the honest preparation numbers from the
                      canonical summary — the SAME predicates the generation
                      gates use — plus the one-click route to the setup. */}
                  {preparation && (
                    <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs">
                      <span className="text-muted-foreground">
                        {preparation.classesWithProgram} /{" "}
                        {preparation.classesTotal} classes avec programme
                      </span>
                      {preparation.assignmentsMissingTeacher > 0 && (
                        <span className="text-status-warning">
                          {preparation.assignmentsMissingTeacher} matière(s)
                          sans enseignant
                        </span>
                      )}
                      <span className="text-muted-foreground">
                        {preparation.activeRooms} salle(s) active(s)
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  {canManage && (
                    <Button size="sm" disabled={busy} onClick={() => generate()}>
                      <Plus className="h-3.5 w-3.5" />
                      Générer l'emploi du temps
                    </Button>
                  )}
                  {canManage && onOpenClasses && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={onOpenClasses}
                    >
                      <School className="h-3.5 w-3.5" />
                      Préparer les classes
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <>
              {viewMode === "class" && classViewEntityId && (
                <ClassHandouts selected={classViewEntityId} configuration={configuration}
                  entries={entries} names={names} subtitle={sheetSubtitle} />
              )}
              <TimetableGrid
                subtitle={sheetSubtitle}
                configuration={configuration}
                entries={entries}
                viewMode={viewMode}
                viewEntityId={
                  // T-409 + T-410: EVERY projection is scoped to ONE
                  // explicitly selected entity — class, teacher or room.
                  // The universal all-classes mixed grid is never rendered.
                  projectedViewEntityId
                }
                names={names}
                editable={editable}
                onEntryClick={(e) => editable && setAdjustEntry(e)}
              />
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── TRIALS ───────────────────────────────────────────────────── */}
      {subTab === "trials" && (
        <div className="flex flex-col gap-3">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 py-3">
              <CardTitle className="flex items-center gap-2 text-sm">
                <GitBranch className="h-4 w-4 text-primary" />
                Essais de génération ({versions.length})
              </CardTitle>
              {canManage && (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    disabled={busy}
                    onClick={() => generate()}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Nouvel essai
                  </Button>
                  {selectedVersion && selectedVersion.status === "published" && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs"
                      disabled={busy}
                      onClick={() => workflow(selectedVersion, "duplicate")}
                    >
                      Dupliquer en brouillon
                    </Button>
                  )}
                </div>
              )}
            </CardHeader>
            <CardContent className="pb-4">
              {versions.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  Aucun essai — lancez une première génération.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {versions.map((v) => {
                    const stats = v.statistics as Record<string, unknown>;
                    const placed = Number(stats?.placedPeriods ?? 0);
                    const required = Number(stats?.requiredPeriods ?? 0);
                    return (
                      <div
                        key={v.id}
                        className={`rounded-md border p-3 ${
                          selectedVersion?.id === v.id
                            ? "border-primary/40 bg-primary/5"
                            : "border-border"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-foreground">
                              v{v.versionNumber}
                              {v.label ? ` — ${v.label}` : ""}
                            </span>
                            {statusBadge(v.status)}
                            <span className="text-[10px] text-muted-foreground">
                              solveur {v.solverId} {v.solverBuild ?? ""}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {v.status === "draft" && canManage && (
                              <>
                                <Button size="sm" variant="outline" className="h-7 text-[11px]" disabled={busy} onClick={() => workflow(v, "submit")}>
                                  Soumettre en révision
                                </Button>
                                <Button size="sm" variant="outline" className="h-7 text-[11px]" disabled={busy} onClick={() => workflow(v, "reject")}>
                                  Rejeter
                                </Button>
                              </>
                            )}
                            {v.status === "in_review" && canManage && (
                              <>
                                <Button size="sm" variant="outline" className="h-7 text-[11px]" disabled={busy} onClick={() => workflow(v, "approve")}>
                                  <ShieldCheck className="h-3 w-3" />
                                  Approuver
                                </Button>
                                <Button size="sm" variant="outline" className="h-7 text-[11px]" disabled={busy} onClick={() => workflow(v, "reject")}>
                                  Rejeter
                                </Button>
                              </>
                            )}
                            {v.status === "approved" && canManage && (
                              <Button size="sm" className="h-7 text-[11px]" disabled={busy} onClick={() => workflow(v, "publish")}>
                                Publier
                              </Button>
                            )}
                            {(v.status === "published" || v.status === "archived" || v.status === "rejected") && canManage && (
                              <Button size="sm" variant="outline" className="h-7 text-[11px]" disabled={busy} onClick={() => workflow(v, "duplicate")}>
                                Dupliquer en brouillon
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 text-[11px]"
                              onClick={() => {
                                setSelectedVersionId(v.id);
                                setSubTab("schedule");
                              }}
                            >
                              Examiner
                            </Button>
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                          <span>
                            {placed}/{required} périodes placées
                          </span>
                          {/* T-409: final COVERAGE — a separate metric from
                              generation progress (a finished computation can
                              legitimately produce an incomplete timetable). */}
                          <span>
                            couverture{" "}
                            {required > 0
                              ? `${timetableCoveragePercent(placed, required)}%`
                              : "—"}
                          </span>
                          {/* T-410: the per-class rollup — how many of this
                              trial's class timetables are internally
                              complete and conflict-free. */}
                          {perClassReportsOf(v).length > 0 && (
                            <span>
                              {perClassReportsOf(v).filter((r) => r.status === "complete").length}
                              /{perClassReportsOf(v).length} classes complètes
                            </span>
                          )}
                          {v.unplacedCount > 0 && (
                            <span className="text-status-danger">
                              {v.unplacedCount} bloc(s) non placé(s)
                            </span>
                          )}
                          {v.hardViolationCount > 0 && (
                            <span className="text-status-danger">
                              {v.hardViolationCount} violation(s) stricte(s)
                            </span>
                          )}
                          {v.softViolationCount > 0 && (
                            <span className="text-status-warning">
                              {v.softViolationCount} préférence(s) non respectée(s)
                            </span>
                          )}
                          {v.publishedAt && (
                            <span>publiée le {new Date(v.publishedAt).toLocaleDateString("fr-FR")}</span>
                          )}
                        </div>
                        {/* T-410 / SCHED-112 — THE OWNER CONTRACT: N classes
                            → N separate timetables. Each class of this trial
                            with its OWN independent validation: own coverage,
                            own attributed conflicts, own gaps, own status.
                            "Examiner" opens that class's own weekly grid. */}
                        {perClassReportsOf(v).length > 0 && (
                          <div className="mt-2 overflow-hidden rounded-md border border-border">
                            <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-1.5">
                              <span className="text-[11px] font-semibold text-foreground">
                                Emplois du temps par classe ({
                                  perClassReportsOf(v).length
                                })
                              </span>
                              <span className="text-[10px] text-muted-foreground">
                                chaque classe est validée indépendamment
                              </span>
                            </div>
                            <div role="region" aria-label={tableLabel("lessons")} tabIndex={0}
                              className="min-w-0 max-w-full focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring max-h-72 overflow-auto">
                              <table className="w-full text-[11px]">
                                <thead>
                                  <tr className="border-b border-border text-left text-[10px] font-medium text-muted-foreground">
                                    <th className="px-3 py-1.5">Classe</th>
                                    <th className="px-2 py-1.5">Périodes</th>
                                    <th className="px-2 py-1.5">Couverture</th>
                                    <th className="px-2 py-1.5">Problèmes</th>
                                    <th className="px-2 py-1.5">Trous</th>
                                    <th className="px-2 py-1.5">Statut</th>
                                    <th className="px-2 py-1.5"></th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {perClassReportsOf(v).map((r) => (
                                    <tr
                                      key={r.classId}
                                      className="border-b border-border/60 last:border-b-0"
                                    >
                                      <td className="px-3 py-1.5 font-medium text-foreground">
                                        {r.className}
                                      </td>
                                      <td className="px-2 py-1.5 tabular-nums text-muted-foreground">
                                        {r.placedPeriods}/{r.requiredPeriods}
                                      </td>
                                      <td className="px-2 py-1.5 tabular-nums text-muted-foreground">
                                        {r.requiredPeriods > 0
                                          ? `${r.coveragePercent}%`
                                          : "—"}
                                      </td>
                                      <td className="px-2 py-1.5 text-muted-foreground">
                                        {r.hardIssueCount > 0 && (
                                          <span className="text-status-danger">
                                            {r.hardIssueCount} strict(s)
                                          </span>
                                        )}
                                        {r.hardIssueCount > 0 &&
                                          r.softIssueCount > 0 &&" / "}
                                        {r.softIssueCount > 0 && (
                                          <span className="text-status-warning">
                                            {r.softIssueCount} préf.
                                          </span>
                                        )}
                                        {r.hardIssueCount === 0 &&
                                          r.softIssueCount === 0 &&
                                          "—"}
                                      </td>
                                      <td className="px-2 py-1.5 tabular-nums text-muted-foreground">
                                        {r.gapPeriods > 0 ? r.gapPeriods : "—"}
                                      </td>
                                      <td className="px-2 py-1.5">
                                        <span
                                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                            r.status === "complete"
                                              ? "bg-status-success/15 text-status-success"
                                              : "bg-status-warning/15 text-status-warning"
                                          }`}
                                        >
                                          {CLASS_TIMETABLE_STATUS_LABELS_FR[r.status]}
                                        </span>
                                      </td>
                                      <td className="px-2 py-1.5 text-right">
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          className="h-6 text-[10px]"
                                          onClick={() => {
                                            setSelectedVersionId(v.id);
                                            setViewMode("class");
                                            setViewEntityId(r.classId);
                                            setSubTab("schedule");
                                          }}
                                        >
                                          Examiner
                                        </Button>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}
                        {(v.unplacedCount > 0 || violationsOf(v).length > 0) && (
                          <details className="mt-2">
                            <summary className="cursor-pointer text-[11px] font-medium text-primary">
                              Explications des conflits ({violationsOf(v).length + v.unplacedCount})
                            </summary>
                            <ul className="mt-1 flex flex-col gap-1">
                              {violationsOf(v)
                                .slice(0, 50)
                                .map((violation, i) => (
                                  <li
                                    key={i}
                                    className={`rounded border-l-2 px-2 py-1 text-[11px] ${
                                      violation.severity === "hard"
                                        ? "border-status-danger bg-status-danger/5"
                                        : "border-status-warning bg-status-warning/5"
                                    }`}
                                  >
                                    {violation.message}
                                  </li>
                                ))}
                            </ul>
                          </details>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ── CONFIGURATION ────────────────────────────────────────────── */}
      {subTab === "configuration" && year.id && (
        <ConfigurationPanel
          configuration={configuration}
          academicYearId={year.id}
          canManage={canManage}
          actor={actor}
          onSaved={(msg) => toasts.showSuccess("Configuration", msg)}
          onError={(msg) => toasts.showError("Configuration", msg)}
        />
      )}

      {/* ── ROOMS ────────────────────────────────────────────────────── */}
      {subTab === "rooms" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 py-3">
            <CardTitle className="flex items-center gap-2 text-sm">
              <DoorOpen className="h-4 w-4 text-primary" />
              Salles ({rooms.length})
            </CardTitle>
            <RoomCreateButton canManage={canManage} actor={actor} />
          </CardHeader>
          <CardContent className="pb-4">
            {rooms.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Aucune salle configurée — ajoutez les salles de classe, laboratoires
                et ateliers (types + capacités).
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                {rooms.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-border p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {r.code} — {r.name}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {ROOM_TYPE_LABELS[r.roomType] ?? r.roomType}
                        {r.capacity != null ? ` · ${r.capacity} places` : ""}
                        {r.building ? ` · Bât. ${r.building}` : ""}
                        {!r.isActive ? " · inactive" : ""}
                      </p>
                    </div>
                    {canManage && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-status-danger"
                        onClick={() => setRoomToDelete(r)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── CONSTRAINTS ──────────────────────────────────────────────── */}
      {subTab === "constraints" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 py-3">
            <CardTitle className="flex items-center gap-2 text-sm">
              <ListChecks className="h-4 w-4 text-primary" />
              Contraintes ({constraints.length})
            </CardTitle>
            <ConstraintCreateButton
              canManage={canManage && !!year.id}
              actor={actor}
              academicYearId={year.id ?? ""}
              classes={classes.map((c) => ({ id: c.id, label: c.name ?? c.code }))}
              teachers={personnel
                .filter((p) => p.staffCategory === "teacher")
                .map((p) => ({ id: p.id, label: `${p.firstName} ${p.lastName}` }))}
              rooms={rooms.map((r) => ({ id: r.id, label: `${r.code} — ${r.name}` }))}
              configuration={configuration}
            />
          </CardHeader>
          <CardContent className="pb-4">
            {constraints.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Aucune contrainte — ajoutez les jours libres, indisponibilités et
                préférences (classes, enseignants, salles).
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {constraints.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <Badge
                        variant={c.severity === "hard" ? "destructive" : "secondary"}
                        className="text-[10px]"
                      >
                        {c.severity === "hard" ? "Stricte" : "Préférence"}
                      </Badge>
                      <span className="text-xs font-medium text-foreground">
                        {CONSTRAINT_KIND_LABELS[c.kind] ?? c.kind}
                      </span>
                      <span className="truncate text-[11px] text-muted-foreground">
                        {constraintDescription(c, names)}
                      </span>
                      {!c.isActive && <span className="text-[10px] text-muted-foreground">(inactive)</span>}
                    </div>
                    {canManage && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-status-danger"
                        onClick={() => setConstraintToDelete(c)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── Dialogs ──────────────────────────────────────────────────── */}
      {adjustEntry && (
        <TimetableEntryDialog
          entry={adjustEntry}
          configuration={configuration}
          version={selectedVersion}
          rooms={rooms}
          names={names}
          actor={actor}
          onClose={() => setAdjustEntry(null)}
        />
      )}

      <ConfirmModal
        open={roomToDelete != null}
        title="Supprimer la salle ?"
        description={
          roomToDelete
            ? `La salle « ${roomToDelete.code} — ${roomToDelete.name} » sera retirée du catalogue. Les cours affectés perdront leur salle.`
            : ""
        }
        confirmLabel="Supprimer"
        destructive
        onConfirm={async () => {
          if (!roomToDelete) return;
          const result = await repos.timetable.deleteRoom(roomToDelete.id, actor);
          if (!result.ok) {
            toasts.showError("Suppression impossible", result.error.message);
          }
          setRoomToDelete(null);
        }}
        onOpenChange={(open) => !open && setRoomToDelete(null)}
      />

      <ConfirmModal
        open={constraintToDelete != null}
        title="Supprimer la contrainte ?"
        description={
          constraintToDelete
            ? `La contrainte « ${CONSTRAINT_KIND_LABELS[constraintToDelete.kind] ?? constraintToDelete.kind} » sera supprimée.`
            : ""
        }
        confirmLabel="Supprimer"
        destructive
        onConfirm={async () => {
          if (!constraintToDelete) return;
          const result = await repos.timetable.deleteConstraint(
            constraintToDelete.id,
            actor,
          );
          if (!result.ok) {
            toasts.showError("Suppression impossible", result.error.message);
          }
          setConstraintToDelete(null);
        }}
        onOpenChange={(open) => !open && setConstraintToDelete(null)}
      />
    </div>
  );
}

// ============================================================================
// Constraint description helper
// ============================================================================

function constraintDescription(
  c: TimetableConstraint,
  names: {
    classes: ReadonlyMap<string, string>;
    teachers: ReadonlyMap<string, string>;
    rooms: ReadonlyMap<string, string>;
  },
): string {
  const scopeLabel =
    c.scope === "school"
      ? "tout l'établissement"
      : c.scope === "class"
        ? (names.classes.get(c.entityId ?? "") ?? "classe ?")
        : c.scope === "teacher"
          ? (names.teachers.get(c.entityId ?? "") ?? "enseignant ?")
          : (names.rooms.get(c.entityId ?? "") ?? "salle ?");
  const params = c.params as Record<string, unknown>;
  const day =
    typeof params.day === "string" &&
    Object.keys(TIMETABLE_DAY_LABELS_FR).includes(params.day)
      ? TIMETABLE_DAY_LABELS_FR[params.day as TimetableDay]
      : null;
  const period = typeof params.periodIndex === "number" ? `p${params.periodIndex}` : null;
  const max = typeof params.max === "number" ? `max ${params.max}` : null;
  const parts = [scopeLabel, day, period, max].filter(Boolean);
  return parts.join(" · ");
}

// ============================================================================
// Room creation (compact inline form)
// ============================================================================

function RoomCreateButton({
  canManage,
  actor,
}: {
  canManage: boolean;
  actor: ActorContext;
}) {
  const repos = useRepositories();
  const toasts = useToast();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [roomType, setRoomType] = useState<string>("classroom");
  const [capacity, setCapacity] = useState("");
  const [busy, setBusy] = useState(false);

  if (!canManage) return null;

  async function submit(): Promise<void> {
    if (code.trim() === "" || name.trim() === "") return;
    setBusy(true);
    try {
      const result = await repos.timetable.createRoom(
        {
          code: code.trim(),
          name: name.trim(),
          roomType: roomType as Room["roomType"],
          capacity: capacity.trim() === "" ? null : Number(capacity),
        },
        actor,
      );
      if (result.ok) {
        toasts.showSuccess("Salle ajoutée", `${result.value.code} — ${result.value.name}`);
        setOpen(false);
        setCode("");
        setName("");
        setCapacity("");
      } else {
        toasts.showError("Ajout impossible", result.error.message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button size="sm" className="h-8 text-xs" onClick={() => setOpen(true)}>
        <Plus className="h-3.5 w-3.5" />
        Ajouter une salle
      </Button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-lg border border-border bg-surface-panel p-5 shadow-xl">
            <h3 className="mb-3 text-sm font-semibold text-foreground">Nouvelle salle</h3>
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs">
                  Code
                  <input
                    className="rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                    placeholder="SAL-04"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  Capacité
                  <input
                    className="rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                    placeholder="30"
                    inputMode="numeric"
                    value={capacity}
                    onChange={(e) => setCapacity(e.target.value)}
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1 text-xs">
                Nom
                <input
                  className="rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                  placeholder="Salle 04 — Bâtiment A"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                Type
                <select
                  className="rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                  value={roomType}
                  onChange={(e) => setRoomType(e.target.value)}
                >
                  {ROOM_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {ROOM_TYPE_LABELS[t] ?? t}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setOpen(false)}>
                Annuler
              </Button>
              <Button size="sm" className="h-8 text-xs" disabled={busy} onClick={() => void submit()}>
                Ajouter
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ============================================================================
// Constraint creation (compact inline form)
// ============================================================================

function ConstraintCreateButton({
  canManage,
  actor,
  academicYearId,
  classes,
  teachers,
  rooms,
  configuration,
}: {
  canManage: boolean;
  actor: ActorContext;
  academicYearId: string;
  classes: Array<{ id: string; label: string }>;
  teachers: Array<{ id: string; label: string }>;
  rooms: Array<{ id: string; label: string }>;
  configuration: import("../../../domain/model/timetable").TimetableConfiguration | null;
}) {
  const repos = useRepositories();
  const toasts = useToast();
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<string>("class");
  const [entityId, setEntityId] = useState<string>("");
  const [kind, setKind] = useState<string>("free_day");
  const [severity, setSeverity] = useState<string>("hard");
  const [day, setDay] = useState<string>("sunday");
  const [periodIndex, setPeriodIndex] = useState<string>("1");
  const [max, setMax] = useState<string>("6");
  const [busy, setBusy] = useState(false);

  if (!canManage) return null;

  const entities = scope === "class" ? classes : scope === "teacher" ? teachers : rooms;
  const needsEntity = scope !== "school";
  const needsDay = kind === "free_day" || kind === "unavailable_period";
  const needsPeriod = kind === "unavailable_period" || kind === "preferred_period";
  const needsMax =
    kind === "max_daily_lessons" ||
    kind === "max_weekly_hours" ||
    kind === "max_consecutive";

  async function submit(): Promise<void> {
    const params: Record<string, unknown> = {};
    if (needsDay) params.day = day;
    if (needsPeriod) params.periodIndex = Number(periodIndex);
    if (needsMax) params.max = Number(max);
    setBusy(true);
    try {
      const result = await repos.timetable.createConstraint(
        {
          academicYearId,
          scope: scope as TimetableConstraint["scope"],
          entityId: needsEntity ? entityId || null : null,
          kind: kind as TimetableConstraint["kind"],
          severity: severity === "soft" ? "soft" : "hard",
          params,
        },
        actor,
      );
      if (result.ok) {
        toasts.showSuccess("Contrainte ajoutée", CONSTRAINT_KIND_LABELS[kind] ?? kind);
        setOpen(false);
      } else {
        toasts.showError("Ajout impossible", result.error.message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button size="sm" className="h-8 text-xs" onClick={() => setOpen(true)}>
        <Plus className="h-3.5 w-3.5" />
        Ajouter une contrainte
      </Button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-lg border border-border bg-surface-panel p-5 shadow-xl">
            <h3 className="mb-3 text-sm font-semibold text-foreground">Nouvelle contrainte</h3>
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs">
                  Portée
                  <select
                    className="rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                    value={scope}
                    onChange={(e) => {
                      setScope(e.target.value);
                      setEntityId("");
                    }}
                  >
                    <option value="school">Établissement</option>
                    <option value="class">Classe</option>
                    <option value="teacher">Enseignant</option>
                    <option value="room">Salle</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  Type
                  <select
                    className="rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                    value={kind}
                    onChange={(e) => setKind(e.target.value)}
                  >
                    {TIMETABLE_CONSTRAINT_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {CONSTRAINT_KIND_LABELS[k] ?? k}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {needsEntity && (
                <label className="flex flex-col gap-1 text-xs">
                  {scope === "class" ? "Classe" : scope === "teacher" ? "Enseignant" : "Salle"}
                  <select
                    className="rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                    value={entityId}
                    onChange={(e) => setEntityId(e.target.value)}
                  >
                    <option value="">— Choisir —</option>
                    {entities.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="flex flex-col gap-1 text-xs">
                Sévérité
                <select
                  className="rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value)}
                >
                  <option value="hard">Stricte (jamais violée)</option>
                  <option value="soft">Préférence (signalée si violée)</option>
                </select>
              </label>
              {needsDay && (
                <label className="flex flex-col gap-1 text-xs">
                  Jour
                  <select
                    className="rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                    value={day}
                    onChange={(e) => setDay(e.target.value)}
                  >
                    {(configuration?.schoolDays ?? (Object.keys(TIMETABLE_DAY_LABELS_FR) as TimetableDay[])).map((d) => (
                      <option key={d} value={d}>
                        {TIMETABLE_DAY_LABELS_FR[d]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {needsPeriod && (
                <label className="flex flex-col gap-1 text-xs">
                  Période
                  <select
                    className="rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                    value={periodIndex}
                    onChange={(e) => setPeriodIndex(e.target.value)}
                  >
                    {(configuration?.periods ?? []).map((p) => (
                      <option key={p.index} value={String(p.index)}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {needsMax && (
                <label className="flex flex-col gap-1 text-xs">
                  Maximum
                  <input
                    className="rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                    inputMode="numeric"
                    value={max}
                    onChange={(e) => setMax(e.target.value)}
                  />
                </label>
              )}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setOpen(false)}>
                Annuler
              </Button>
              <Button
                size="sm"
                className="h-8 text-xs"
                disabled={busy || (needsEntity && entityId === "")}
                onClick={() => void submit()}
              >
                Ajouter
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ============================================================================
// Configuration panel (school week / periods / breaks)
// ============================================================================

/** SCHED-116: the editable grid holds the ACTUAL canonical rows (one line
 *  per period / break, each with its own label + times). The previous
 *  four shape fields (1re période / Nb périodes / Durée période / Reprise
 *  après-midi) and their fixed 12:15-lunch / 15-min-after-S2
 *  reconstruction DESTROYED any configuration that differed from the
 *  seeded profile on save — the rows are the data, nothing is rebuilt. */
interface EditablePeriodRow {
  /** React list key (stable across re-indexing). */
  readonly key: number;
  index: number;
  label: string;
  /** HH:MM string — the input's own value. */
  start: string;
  end: string;
}

interface EditableBreakRow {
  readonly key: number;
  /** The period index this break follows (select value). */
  after: string;
  label: string;
  start: string;
  end: string;
}

let editRowKeySeq = 0;
function nextEditRowKey(): number {
  editRowKeySeq += 1;
  return editRowKeySeq;
}

function hhmm(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(
    minutes % 60,
  ).padStart(2, "0")}`;
}

/** Strict HH:MM parse — null when malformed (SCHED-116: never a NaN
 *  coercion; the clerk is told which row is wrong instead). */
function parseHhmmStrict(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

function toEditablePeriods(
  periods: readonly TimetablePeriod[],
): EditablePeriodRow[] {
  return [...periods]
    .sort((a, b) => a.index - b.index)
    .map((p) => ({
      key: nextEditRowKey(),
      index: p.index,
      label: p.label,
      start: hhmm(p.startMinutes),
      end: hhmm(p.endMinutes),
    }));
}

function toEditableBreaks(
  breaks: readonly TimetableBreak[],
): EditableBreakRow[] {
  return breaks.map((b) => ({
    key: nextEditRowKey(),
    after: String(b.afterPeriodIndex),
    label: b.label,
    start: hhmm(b.startMinutes),
    end: hhmm(b.endMinutes),
  }));
}

// Exported for the SCHED-116 regression suite (t-404-editable-time-grid):
// the panel is mounted directly with a controlled `configuration` prop.
export function ConfigurationPanel({
  configuration,
  academicYearId,
  canManage,
  actor,
  onSaved,
  onError,
}: {
  configuration: import("../../../domain/model/timetable").TimetableConfiguration | null;
  academicYearId: string;
  canManage: boolean;
  actor: ActorContext;
  onSaved: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const repos = useRepositories();
  const [label, setLabel] = useState(configuration?.label ?? "");
  const [selectedDays, setSelectedDays] = useState<string[]>(
    configuration?.schoolDays != null ? [...configuration.schoolDays] : [],
  );
  // The ACTUAL rows. A fresh year starts from the seeded Algerian profile
  // AS DATA (algerian-profile.ts — the canonical mirror of the 0109 §10
  // seed); a loaded configuration replaces them with its own rows below.
  const [periodRows, setPeriodRows] = useState<EditablePeriodRow[]>(() =>
    toEditablePeriods(ALGERIAN_PERIODS),
  );
  const [breakRows, setBreakRows] = useState<EditableBreakRow[]>(() =>
    toEditableBreaks(ALGERIAN_BREAKS),
  );
  const [busy, setBusy] = useState(false);

  // Sync when the loaded configuration arrives/changes.
  // BUG-011 (E2.7): the prop-change sync is an EFFECT guarded by the
  // syncedId sentinel (the exact original semantics — a user edit never
  // gets clobbered until a DIFFERENT configuration loads), never a
  // render-phase write.
  const [syncedId, setSyncedId] = useState<string | null>(null);
  useEffect(() => {
    if (configuration && configuration.id !== syncedId) {
      setSyncedId(configuration.id);
      setLabel(configuration.label);
      setSelectedDays([...configuration.schoolDays]);
      setPeriodRows(toEditablePeriods(configuration.periods));
      setBreakRows(toEditableBreaks(configuration.breaks));
    }
  }, [configuration, syncedId]);

  function updatePeriod(key: number, patch: Partial<EditablePeriodRow>): void {
    setPeriodRows((prev) =>
      prev.map((r) => (r.key === key ? { ...r, ...patch } : r)),
    );
  }

  function updateBreak(key: number, patch: Partial<EditableBreakRow>): void {
    setBreakRows((prev) =>
      prev.map((r) => (r.key === key ? { ...r, ...patch } : r)),
    );
  }

  function addPeriod(): void {
    setPeriodRows((prev) => {
      if (prev.length >= 12) return prev; // the 0109 DB CHECK on max_periods_per_day
      const last = prev[prev.length - 1];
      const lastStart = last ? parseHhmmStrict(last.start) : null;
      const lastEnd = last ? parseHhmmStrict(last.end) : null;
      // The new row's initial values DERIVE from the last real row (start
      // at its end, same duration) — an editable starting point, not a
      // silent reconstruction; save-time validation still applies.
      const duration =
        lastStart != null && lastEnd != null && lastEnd > lastStart
          ? lastEnd - lastStart
          : 60;
      const start = lastEnd != null ? lastEnd : 8 * 60;
      const nextIndex = prev.reduce((m, r) => Math.max(m, r.index), 0) + 1;
      return [
        ...prev,
        {
          key: nextEditRowKey(),
          index: nextIndex,
          label: `S${nextIndex}`,
          start: hhmm(start),
          end: hhmm(start + duration),
        },
      ];
    });
  }

  function removePeriod(key: number): void {
    const newCount = Math.max(1, periodRows.length - 1);
    setPeriodRows((prev) =>
      prev.length <= 1
        ? prev
        : prev.filter((r) => r.key !== key).map((r, i) => ({ ...r, index: i + 1 })),
    );
    // Keep every break attached to an existing period (clamp only — the
    // clerk sees and adjusts the row; nothing is silently dropped).
    setBreakRows((prev) =>
      prev.map((b) =>
        Number(b.after) > newCount ? { ...b, after: String(newCount) } : b,
      ),
    );
  }

  function addBreak(): void {
    setBreakRows((prev) => {
      // Starts after the second-to-last period at its real end (15 min) —
      // an editable starting point the clerk adjusts; save-time validation
      // still applies.
      const afterRow = periodRows[periodRows.length - 2] ?? periodRows[0];
      const afterIndex = afterRow?.index ?? 1;
      const afterEnd = afterRow ? parseHhmmStrict(afterRow.end) : null;
      const start = afterEnd != null ? afterEnd : 12 * 60;
      return [
        ...prev,
        {
          key: nextEditRowKey(),
          after: String(afterIndex),
          label: "Pause",
          start: hhmm(start),
          end: hhmm(start + 15),
        },
      ];
    });
  }

  function removeBreak(key: number): void {
    setBreakRows((prev) => prev.filter((r) => r.key !== key));
  }

  async function save(): Promise<void> {
    const days = selectedDays.filter((d): d is TimetableDay =>
      Object.keys(TIMETABLE_DAY_LABELS_FR).includes(d),
    );
    if (days.length === 0) {
      onError("Sélectionnez au moins un jour d'école.");
      return;
    }
    if (periodRows.length === 0) {
      onError("Définissez au moins une période.");
      return;
    }
    if (periodRows.length > 12) {
      onError("Le nombre de périodes ne peut pas dépasser 12.");
      return;
    }
    // SCHED-116: validate and pass the ACTUAL rows — no reconstruction.
    const periods: Array<{
      index: number;
      label: string;
      startMinutes: number;
      endMinutes: number;
    }> = [];
    let previousEnd: number | null = null;
    for (const row of periodRows) {
      const rowName = row.label.trim() || `n°${row.index}`;
      const start = parseHhmmStrict(row.start);
      const end = parseHhmmStrict(row.end);
      if (start == null || end == null) {
        onError(`La période ${rowName} : horaire invalide (utilisez le format HH:MM).`);
        return;
      }
      if (end <= start) {
        onError(`La période ${rowName} doit se terminer après son heure de début.`);
        return;
      }
      if (previousEnd != null && start < previousEnd) {
        onError(`La période ${rowName} commence avant la fin de la période précédente.`);
        return;
      }
      if (!row.label.trim()) {
        onError(`La période n°${row.index} doit avoir un libellé.`);
        return;
      }
      periods.push({
        index: row.index,
        label: row.label.trim(),
        startMinutes: start,
        endMinutes: end,
      });
      previousEnd = end;
    }
    // The first period's duration is the reference lesson length (the
    // periodMinutes() semantic) — the 0109 DB CHECK is 30..120, and the
    // clerk is told instead of a silent clamp.
    const firstDuration = periods[0].endMinutes - periods[0].startMinutes;
    if (firstDuration < 30 || firstDuration > 120) {
      onError(
        `La durée de la première période (${firstDuration} min) doit être entre 30 et 120 minutes — elle définit la durée de référence.`,
      );
      return;
    }
    const breaks: Array<{
      afterPeriodIndex: number;
      label: string;
      startMinutes: number;
      endMinutes: number;
    }> = [];
    for (const row of breakRows) {
      const after = Number(row.after);
      if (!Number.isInteger(after) || after < 1 || after > periods.length) {
        onError(
          `La pause « ${row.label.trim() || "sans nom"} » doit être placée après une période existante.`,
        );
        return;
      }
      const start = parseHhmmStrict(row.start);
      const end = parseHhmmStrict(row.end);
      if (start == null || end == null || end <= start) {
        onError(
          `La pause « ${row.label.trim() || "sans nom"} » : horaire invalide ou durée nulle (format HH:MM).`,
        );
        return;
      }
      if (!row.label.trim()) {
        onError("Chaque pause doit avoir un libellé.");
        return;
      }
      breaks.push({
        afterPeriodIndex: after,
        label: row.label.trim(),
        startMinutes: start,
        endMinutes: end,
      });
    }

    setBusy(true);
    try {
      const result = await repos.timetable.saveConfiguration(
        {
          academicYearId,
          label: label.trim() || "Configuration emploi du temps",
          schoolDays: days,
          periods,
          breaks,
          defaultLessonMinutes: firstDuration,
          maxPeriodsPerDay: periods.length,
        },
        actor,
      );
      if (result.ok) {
        onSaved(`Semaine ${result.value.schoolDays.length} jours × ${result.value.periods.length} périodes enregistrée.`);
      } else {
        onError(result.error.message);
      }
    } finally {
      setBusy(false);
    }
  }

  const allDays = Object.keys(TIMETABLE_DAY_LABELS_FR);

  return (
    <Card>
      <CardHeader className="py-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Settings2 className="h-4 w-4 text-primary" />
          Configuration de la semaine scolaire
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 pb-4">
        <p className="text-xs text-muted-foreground">
          Le profil algérien standard (dimanche→jeudi, 6 périodes de 08:00 à 15:00)
          est pré-chargé comme donnée — ajustez selon votre établissement.
        </p>
        <label className="flex flex-col gap-1 text-xs">
          Libellé
          <input
            className="rounded-md border border-border bg-background px-2 py-1.5 text-xs"
            value={label}
            disabled={!canManage}
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <div>
          <p className="mb-1.5 text-xs font-medium text-foreground">Jours d'école</p>
          <div className="flex flex-wrap gap-1.5">
            {allDays.map((d) => {
              const active = selectedDays.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  disabled={!canManage}
                  onClick={() =>
                    setSelectedDays((prev) =>
                      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d],
                    )
                  }
                  className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                    active
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border text-muted-foreground hover:border-primary/40"
                  }`}
                >
                  {TIMETABLE_DAY_LABELS_FR[d as TimetableDay]}
                </button>
              );
            })}
          </div>
        </div>
        {/* Périodes — the ACTUAL rows, one editable line each (SCHED-116) */}
        <div>
          <p className="mb-1.5 text-xs font-medium text-foreground">Périodes</p>
          <div className="mb-1 hidden grid-cols-[auto_1fr_auto_auto_auto] items-center gap-1.5 px-0 text-[10px] uppercase tracking-wide text-muted-foreground md:grid">
            <span className="w-6" />
            <span>Libellé</span>
            <span className="w-20">Début</span>
            <span className="w-20">Fin</span>
            <span className="w-7" />
          </div>
          <div className="flex flex-col gap-1.5">
            {periodRows.map((row) => (
              <div
                key={row.key}
                className="grid grid-cols-[auto_1fr_auto_auto_auto] items-center gap-1.5"
              >
                <span className="w-6 text-xs text-muted-foreground">
                  {row.index}
                </span>
                <input
                  aria-label={`Libellé ${row.label}`}
                  className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                  value={row.label}
                  disabled={!canManage}
                  onChange={(e) =>
                    updatePeriod(row.key, { label: e.target.value })
                  }
                />
                <input
                  aria-label={`Début ${row.label}`}
                  className="w-20 rounded-md border border-border bg-background px-2 py-1 text-xs"
                  value={row.start}
                  disabled={!canManage}
                  onChange={(e) =>
                    updatePeriod(row.key, { start: e.target.value })
                  }
                />
                <input
                  aria-label={`Fin ${row.label}`}
                  className="w-20 rounded-md border border-border bg-background px-2 py-1 text-xs"
                  value={row.end}
                  disabled={!canManage}
                  onChange={(e) => updatePeriod(row.key, { end: e.target.value })}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 w-7 p-0"
                  aria-label={`Supprimer ${row.label}`}
                  disabled={!canManage || periodRows.length <= 1}
                  onClick={() => removePeriod(row.key)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
            {canManage && (
              <Button
                variant="outline"
                size="sm"
                className="h-7 w-fit text-xs"
                disabled={periodRows.length >= 12}
                onClick={addPeriod}
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Ajouter une période
              </Button>
            )}
          </div>
        </div>
        {/* Pauses — the ACTUAL break rows (SCHED-116) */}
        <div>
          <p className="mb-1.5 text-xs font-medium text-foreground">Pauses</p>
          <div className="flex flex-col gap-1.5">
            {breakRows.map((row) => (
              <div
                key={row.key}
                className="grid grid-cols-[auto_1fr_auto_auto_auto] items-center gap-1.5"
              >
                <select
                  aria-label={`Après ${row.label}`}
                  className="rounded-md border border-border bg-background px-1.5 py-1 text-xs"
                  value={row.after}
                  disabled={!canManage}
                  onChange={(e) => updateBreak(row.key, { after: e.target.value })}
                >
                  {periodRows.map((p) => (
                    <option key={p.key} value={String(p.index)}>
                      après {p.label.trim() || `n°${p.index}`}
                    </option>
                  ))}
                </select>
                <input
                  aria-label={`Libellé ${row.label}`}
                  className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                  value={row.label}
                  disabled={!canManage}
                  onChange={(e) => updateBreak(row.key, { label: e.target.value })}
                />
                <input
                  aria-label={`Début ${row.label}`}
                  className="w-20 rounded-md border border-border bg-background px-2 py-1 text-xs"
                  value={row.start}
                  disabled={!canManage}
                  onChange={(e) => updateBreak(row.key, { start: e.target.value })}
                />
                <input
                  aria-label={`Fin ${row.label}`}
                  className="w-20 rounded-md border border-border bg-background px-2 py-1 text-xs"
                  value={row.end}
                  disabled={!canManage}
                  onChange={(e) => updateBreak(row.key, { end: e.target.value })}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 w-7 p-0"
                  aria-label={`Supprimer la pause ${row.label}`}
                  disabled={!canManage}
                  onClick={() => removeBreak(row.key)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
            {canManage && (
              <Button
                variant="outline"
                size="sm"
                className="h-7 w-fit text-xs"
                onClick={addBreak}
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Ajouter une pause
              </Button>
            )}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Format des horaires : HH:MM (ex. 08:00). Les périodes se suivent
          dans l'ordre et ne se chevauchent pas.
        </p>
        {canManage && (
          <div className="flex justify-end">
            <Button size="sm" className="h-8 text-xs" disabled={busy} onClick={() => void save()}>
              Enregistrer la configuration
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
