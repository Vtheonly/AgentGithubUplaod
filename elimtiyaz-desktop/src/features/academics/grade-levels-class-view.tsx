import { activeTeachingStaff } from "../../domain/calc/academics/teaching";
import { schoolTemplates } from "../../domain/model/school-followup";
// ============================================================================
// FILE: src/features/academics/grade-levels-class-view.tsx
// ============================================================================
import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  Plus,
  ChevronDown,
  ChevronRight,
  Users,
  Building2,
  StickyNote,
  Filter,
  School,
  CheckCircle2,
  Sparkles,
  GraduationCap,
} from "lucide-react";
import { Card, CardContent } from "../../shared/ui/card";
// E6.7 (UI-U7a): the shared expandable primitive — the clickable-div
// header + dead chevron button anti-pattern becomes a REAL trigger
// (role=button, tabindex, Enter/Space, aria-expanded — Radix-owned).
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "../../shared/ui/collapsible";
import { Button } from "../../shared/ui/button";
import { Badge } from "../../shared/ui/badge";
import { Input } from "../../shared/ui/input";
import { Textarea } from "../../shared/ui/textarea";
import { FormField } from "../../shared/ui/form-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../shared/ui/select";
import {
  UnifiedModal,
  type UnifiedModalProps,
} from "../../shared/ui/unified-modal";
import { useRepositories } from "../../app/providers/repository-provider";
import { useObservable } from "../../shared/hooks/use-observable";
import { useCurrentAcademicYear } from "./hooks/use-current-academic-year";
import { useToast } from "../../app/providers/toast-provider";
import { useAuth } from "../../app/providers/auth-provider";
import {
  GRADE_LEVELS,
  GRADE_LEVEL_LABELS_FR,
  LEVEL_LABELS_FR,
  type GradeLevel,
  type AcademicLevel,
} from "../../domain/model/student";
import type { AcademicClass } from "../../domain/model/academic";
import {
  getFilieresForGrade,
  getSpecialitesForFiliere,
  normalizeTrackCode,
  trackLabelFr,
  findSpecialite,
} from "../../domain/model/filiere";
import { ClassPlacementStudioModal } from "./placement/class-placement-studio-modal";
import { ClassStudentMultiSelect } from "./placement/class-student-multi-select";

type Alert = NonNullable<UnifiedModalProps["alert"]>;

export function GradeLevelsClassView({ canCreate }: { canCreate: boolean }) {
  const navigate = useNavigate();
  const repos = useRepositories();
  const allClasses = useObservable(() => repos.classes.observe(), []) ?? [];
  const years = useObservable(() => repos.academicYears.observeAll(), []);
  const current = years.find(y => y.isCurrent && !y.isArchived);
  const [yearFilter, setYearFilter] = useState("");
  const yearId = yearFilter || current?.id || "all";
  const classes = allClasses.filter(c => yearId === "all" || c.academicYearId === yearId);
  const allowCreate = canCreate && !!current && yearId === current.id;
  const [cycleFilter, setCycleFilter] = useState<string>("all");
  const [collapsedLevels, setCollapsedLevels] = useState<
    Record<string, boolean>
  >({});
  const [createClassOpen, setCreateClassOpen] = useState(false);
  const [presetGradeLevel, setPresetGradeLevel] = useState<GradeLevel | null>(
    null,
  );
  const [placementStudioOpen, setPlacementStudioOpen] = useState(false);
  const [selectedGradeForPlacement, setSelectedGradeForPlacement] =
    useState<GradeLevel | null>(null);

  const classesByGrade = GRADE_LEVELS.reduce(
    (acc, grade) => {
      acc[grade] = classes.filter((c) => c.gradeCode === grade);
      return acc;
    },
    {} as Record<GradeLevel, AcademicClass[]>,
  );

  function toggleLevelCollapse(gradeCode: string, collapsed: boolean) {
    setCollapsedLevels((prev) => ({ ...prev, [gradeCode]: !collapsed }));
  }

  function openCreateForGrade(gradeCode?: GradeLevel) {
    setPresetGradeLevel(gradeCode ?? null);
    setCreateClassOpen(true);
  }

  const visibleGradeLevels = GRADE_LEVELS.filter((grade) => {
    if (cycleFilter === "all") return true;
    if (cycleFilter === "prescolaire") return grade.startsWith("prescolaire");
    if (cycleFilter === "primaire") return grade.endsWith("ap");
    if (cycleFilter === "cem") return grade.endsWith("am");
    if (cycleFilter === "lycee") return grade.includes("annee");
    return true;
  });

  return (
    <div className="space-y-4">
      <Card className="border-0 shadow-sm">
        <CardContent className="p-3 flex items-center justify-between gap-3 flex-wrap">
          <select className="rounded-lg bg-muted px-3 py-2 text-sm" aria-label="Année des classes"
            value={yearId} onChange={e => setYearFilter(e.target.value)}>
            <option value="all">Toutes les années</option>
            {years.map(y => <option key={y.id} value={y.id}>{y.code || y.label}{y.isArchived ? " · Archivée" : y.isCurrent ? " · En cours" : ""}</option>)}
          </select>
          <div className="flex flex-wrap items-center gap-2">
            <Filter className="h-4 w-4 text-muted-foreground ml-1" />
            <span className="text-xs font-medium text-muted-foreground">
              Filtrer par cycle :
            </span>
            <div className="flex flex-wrap gap-1">
              {[
                { id: "all", label: "Tous les cycles" },
                { id: "prescolaire", label: "Préscolaire" },
                { id: "primaire", label: "Primaire (1AP-5AP)" },
                { id: "cem", label: "CEM (1AM-4AM)" },
                { id: "lycee", label: "Lycée (1A-3A)" },
              ].map((c) => (
                <Button
                  key={c.id}
                  size="sm"
                  variant={cycleFilter === c.id ? "default" : "ghost"}
                  className="h-7 text-xs"
                  onClick={() => setCycleFilter(c.id)}
                >
                  {c.label}
                </Button>
              ))}
            </div>
          </div>
          {allowCreate ? (
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="default"
                className="h-7 text-xs bg-primary hover:bg-primary/90 text-primary-foreground font-semibold"
                onClick={() => {
                  setSelectedGradeForPlacement(null);
                  setPlacementStudioOpen(true);
                }}
              >
                <Sparkles className="h-3.5 w-3.5 mr-1" />
                Répartition des élèves
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => openCreateForGrade()}
              >
                <Plus className="h-3.5 w-3.5 mr-1" />
                Nouvelle classe
              </Button>
            </div>
          ) : null}
          <span className="text-xs text-muted-foreground font-mono">
            {classes.length} classe(s) affichée(s)
          </span>
        </CardContent>
      </Card>

      <div className="space-y-3">
        {visibleGradeLevels.map((gradeCode) => {
          const levelClasses = classesByGrade[gradeCode] ?? [];
          const isCollapsed = collapsedLevels[gradeCode] ?? (levelClasses.length === 0);
          const label = GRADE_LEVEL_LABELS_FR[gradeCode] ?? gradeCode;
          return (
            <Collapsible key={gradeCode}
              asChild
              open={!isCollapsed}
              onOpenChange={() => toggleLevelCollapse(gradeCode, isCollapsed)}
            >
              <Card key={gradeCode} className="overflow-hidden border-0 shadow-sm">
                {/* asChild: the trigger is the header DIV (role=button via
                  Radix) — a native <button> trigger would nest the header's
                  action buttons inside a button (invalid HTML, the inner
                  buttons unclickable — the t-474 catch). */}
                <CollapsibleTrigger asChild>
                  <div className="flex items-center justify-between p-3.5 gap-2 flex-wrap cursor-pointer select-none hover:bg-muted/30 transition-colors text-left w-full">
                    <div className="flex items-center gap-3">
                      <span className="p-0.5 rounded text-muted-foreground">
                        {isCollapsed ? (
                          <ChevronRight className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </span>
                      <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                        <span>{label}</span>
                        <Badge
                          variant="outline"
                          className="font-normal text-xs"
                        >
                          {levelClasses.length} classe(s)
                        </Badge>
                        {Array.from(
                          new Set(
                            levelClasses
                              .map((c) => c.filiereCode)
                              .filter(
                                (f): f is string => !!f && f !== "general",
                              ),
                          ),
                        ).map((f) => (
                          <Badge
                            key={f}
                            variant="secondary"
                            className="font-normal text-[10px]"
                          >
                            {trackLabelFr(f)} (
                            {
                              levelClasses.filter((c) => c.filiereCode === f)
                                .length
                            }
                            )
                          </Badge>
                        ))}
                      </h3>
                    </div>
                    <div className="flex items-center gap-1">
                      {allowCreate && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs text-primary hover:bg-primary/10"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedGradeForPlacement(gradeCode);
                            setPlacementStudioOpen(true);
                          }}
                          title={`Répartir les élèves de ${label}`}
                        >
                          <Users className="h-3.5 w-3.5 mr-1" />
                          Répartir
                        </Button>
                      )}
                      {allowCreate && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            openCreateForGrade(gradeCode);
                          }}
                        >
                          <Plus className="h-3.5 w-3.5 mr-1" />
                          Ajouter une classe à ce niveau<span className="sr-only"> · {label}</span>
                        </Button>
                      )}
                    </div>
                  </div>
                </CollapsibleTrigger>
                <CollapsibleContent asChild>
                  <CardContent className="p-4">
                    {levelClasses.length === 0 ? (
                      <div className="py-6 text-center text-xs text-muted-foreground bg-muted/30 rounded-lg">
                        Aucune classe créée pour le niveau {label}.
                        {allowCreate && (
                          <div className="mt-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-xs text-primary"
                              onClick={() => openCreateForGrade(gradeCode)}
                            >
                              + Créer la première classe de {label}
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                        {levelClasses.map((cls) => (
                          <div
                            key={cls.id}
                            onClick={() =>
                              navigate(`/academics/class/${cls.id}`)
                            }
                            className="rounded-xl bg-card p-4 shadow-sm hover:shadow-md hover:bg-accent/5 transition-all cursor-pointer flex flex-col justify-between space-y-3 group"
                          >
                            <div className="space-y-1">
                              <div className="flex items-start justify-between gap-2">
                                <p className="font-semibold text-sm text-foreground group-hover:text-primary transition-colors">
                                  {cls.name}
                                </p>
                                <Badge
                                  variant="secondary"
                                  className="text-[10px] shrink-0 font-mono"
                                >
                                  {cls.academicYear}
                                </Badge>
                              </div>
                              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                                <Building2 className="h-3.5 w-3.5" />
                                Salle : {cls.room ?? "Non assignée"}
                              </p>
                              {cls.filiereCode &&
                                cls.filiereCode !== "general" && (
                                  <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                                    <GraduationCap className="h-3.5 w-3.5" />
                                    {trackLabelFr(cls.filiereCode)}
                                    {cls.specialiteCode
                                      ? ` — ${trackLabelFr(cls.specialiteCode)}`
                                      : ""}
                                  </p>
                                )}
                            </div>
                            {cls.notes && (
                              <div className="text-xs text-muted-foreground bg-muted/30 p-2 rounded border border-border/50 line-clamp-2 italic">
                                <StickyNote className="h-3 w-3 inline mr-1 text-primary" />
                                {cls.notes}
                              </div>
                            )}
                            <div className="pt-2 border-t border-border/50 flex items-center justify-between text-xs">
                              <span className="text-muted-foreground flex items-center gap-1">
                                <Users className="h-3.5 w-3.5 text-primary" />
                                <strong className="text-foreground">
                                  {cls.enrolledCount}
                                </strong>{" "}
                                élève(s)
                              </span>
                              <span className="text-primary group-hover:translate-x-0.5 transition-transform flex items-center">
                                Détails{" "}
                                <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </CollapsibleContent>
              </Card>
            </Collapsible>
          );
        })}
      </div>

      <CreateClassModal
        open={createClassOpen}
        onOpenChange={setCreateClassOpen}
        presetGradeCode={presetGradeLevel}
      />
      <ClassPlacementStudioModal
        open={placementStudioOpen}
        onOpenChange={setPlacementStudioOpen}
        presetGradeLevel={selectedGradeForPlacement}
      />
    </div>
  );
}

function CreateClassModal({
  open,
  onOpenChange,
  presetGradeCode,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  presetGradeCode?: GradeLevel | null;
}) {
  const repos = useRepositories();
  const toast = useToast();
  const { session } = useAuth();
  const personnel = useObservable(() => repos.personnel.observe(), []) ?? [];
  const currentYear = useCurrentAcademicYear();

  const [gradeCode, setGradeCode] = useState<GradeLevel>(
    presetGradeCode ?? "1ap",
  );
  const [section, setSection] = useState("Section A");
  const [customName, setCustomName] = useState("");
  const [room, setRoom] = useState("");
  const [teacherId, setTeacherId] = useState("");
  const [notes, setNotes] = useState("");
  // T-401: the new class's classification ("" = untagged / cours commun).
  const [filiereCode, setFiliereCode] = useState("");
  const [specialiteCode, setSpecialiteCode] = useState("");
  const [alert, setAlert] = useState<Alert | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // T-474: the students to link to the class at creation time (the owner's
  // class-roster mandate — a real persistence link, applied right after
  // createClass succeeds through the surface's own seam:
  // repos.students.updateStudent(id, { classId })).
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(
    new Set(),
  );

  function toggleStudent(studentId: string) {
    setSelectedStudentIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  }

  function replaceStudentSelection(ids: readonly string[]) {
    setSelectedStudentIds(new Set(ids));
  }

  // The canonical catalog for the selected grade — never a page-local list.
  const filieres = getFilieresForGrade(gradeCode);
  const specialites = getSpecialitesForFiliere(filiereCode || null);

  // BUG-011 (E2.7): the preset adoption is an EFFECT (guarded by open +
  // the inequality — the exact original semantics), never a render-phase
  // write.
  useEffect(() => {
    if (presetGradeCode && gradeCode !== presetGradeCode && open) {
      setGradeCode(presetGradeCode);
    }
  }, [presetGradeCode, gradeCode, open]);

  const derivedLevel: AcademicLevel =
    gradeCode.startsWith("prescolaire") || gradeCode.endsWith("ap")
      ? "primaire"
      : gradeCode.endsWith("am")
        ? "cem"
        : "lycee";

  const derivedName = customName.trim()
    ? customName.trim()
    : `${GRADE_LEVEL_LABELS_FR[gradeCode] ?? gradeCode} - ${section}`;

  async function handleSubmit() {
    if (!session) return;
    setSubmitting(true);
    setAlert(null);

    // T-512 (GitHub issue #27): the submitting state now spans the WHOLE
    // batch — the year/level validation, createClass, AND the per-student
    // assignment loop — through the finally block below. BEFORE this,
    // setSubmitting(false) ran right after createClass, leaving the
    // multi-select interactive while the sequential student writes were
    // still in flight (~0.7s per student live): a checkbox clicked in that
    // window was acknowledged by the badge but silently discarded by the
    // running loop's click-time closure — the live "one-less-student"
    // registration symptom (the owner's 2026-10-12 audit trail: three
    // consecutive 1→0 / 4→3 / 5→4 reproductions). The multi-select is
    // disabled while submitting, so the selection can NEVER change under a
    // batch that already captured it.
    try {
      await handleSubmitBatch();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitBatch() {
    const teacher = personnel.find((p) => p.id === teacherId);
    const code = `CLS-${gradeCode.toUpperCase()}-${section.replace(/\s+/g, "").toUpperCase()}-${Date.now().toString(36).slice(-3)}`;

    // T-408 (ACAD-509): the year context is canonical data too. BEFORE this
    // the payload carried the stale literal `academicYear: "2025-2026"`
    // (workstream A: "remove stale literal-year payload assumptions") and a
    // missing current year fell back to the synthetic "ay-2025-2026" id —
    // the ACAD-506 defect class one layer up. Fail loud with a clean error
    // when no academic year is flagged current; never fabricate one.
    if (!currentYear.id || !currentYear.code) {
      setAlert({
        tone: "error",
        title: "Aucune année scolaire active",
        description:
          "Aucune année scolaire n'est définie comme active. Définissez l'année courante dans Années scolaires avant de créer une classe.",
      });
      return;
    }

    // T-408 (ACAD-506): resolve the REAL academic_levels uuid for the grade.
    // BEFORE this the payload faked `academicLevelId: \`al-${gradeCode}\`` — a
    // mock-era string that the live uuid column rejects (22P02 → HTTP 400,
    // the owner's console report). Fail loud when the catalog has no row for
    // the grade — never send a fabricated id.
    const levelResult = await repos.academicLevels.getByGradeCode(gradeCode);
    if (!levelResult.ok || !levelResult.value) {
      setAlert({
        tone: "error",
        title: "Niveau introuvable",
        description: levelResult.ok
          ? `Le catalogue academic_levels n'a pas de ligne pour le code « ${gradeCode} » — vérifiez la migration du catalogue académique.`
          : levelResult.error.userMessage,
      });
      return;
    }

    const result = await repos.classes.createClass({
      academicYearId: currentYear.id,
      academicLevelId: levelResult.value.id,
      code,
      name: derivedName,
      gradeCode,
      level: derivedLevel,
      gradeYear: 1,
      section,
      // T-407 fix: normalize through the CANONICAL normalizer — picking the
      // catalog's « Générale » option (code "general") previously persisted
      // the literal "general" instead of the canonical NULL (the SQL layer
      // normalizes it away server-side, but the wire must carry the
      // canonical form — mock mode has no server to fix it).
      filiereCode: normalizeTrackCode(filiereCode),
      specialiteCode: normalizeTrackCode(specialiteCode),
      room: room.trim() || null,
      capacity: null,
      homeroomTeacherId: teacherId || null,
      homeroomTeacherName: teacher
        ? `${teacher.firstName} ${teacher.lastName}`
        : null,
      notes: notes.trim() || null,
      // T-408 (ACAD-509): the display year comes from the CANONICAL current
      // year — never the stale "2025-2026" literal (Supabase persists via
      // academic_year_id; mock mode stores this derived code).
      academicYear: currentYear.code,
      isActive: true,
    } as Omit<AcademicClass, "id" | "tenantId" | "enrolledCount">);

    if (result.ok) {
      // T-474: link the selected students to the NEWLY created class through
      // the existing persistence seam (updateStudent classId — the same call
      // the class-detail « Ajouter un élève » dialog makes). Strict
      // per-student error collection (the T-370 lesson: a repository Result
      // is never swallowed): a partial outcome is reported honestly and the
      // failure list is actionable from the class page.
      //
      // T-512 (issue #27): the loop iterates the CLICK-TIME closure set —
      // the multi-select is disabled while this runs (see handleSubmit), so
      // the selection the operator SAW on submit is EXACTLY the selection
      // that persists. Every selected student is either written or reported
      // — never silently dropped.
      const newClassId = result.value.id;
      let assignedCount = 0;
      const failedStudents: string[] = [];
      for (const studentId of selectedStudentIds) {
        const assignResult = await repos.students.updateStudent(studentId, {
          classId: newClassId,
        });
        if (assignResult.ok) assignedCount += 1;
        else failedStudents.push(assignResult.error.userMessage);
      }

      // DATA-064 (T-532, GitHub issue #32 §6): the per-student link loop is
      // a ROSTER write — refresh the classes cache so the newly created
      // class card's enrolledCount reflects the students just linked (the
      // Supabase histogram captured at createClass time predates the loop —
      // the card showed 0 next to this toast's "N élève(s) affecté(s)"
      // before this seam; the mock recomputes inside updateStudent itself).
      if (assignedCount > 0) {
        void (repos.classes as { refresh?: () => Promise<void> }).refresh?.();
      }

      toast.showSuccess(
        "Classe créée",
        failedStudents.length === 0
          ? `« ${derivedName} » a été ajoutée au niveau ${GRADE_LEVEL_LABELS_FR[gradeCode]}${assignedCount > 0 ? ` · ${assignedCount} élève${assignedCount > 1 ? "s" : ""} affecté${assignedCount > 1 ? "s" : ""}` : ""}.`
          : `« ${derivedName} » créée · ${assignedCount} élève(s) affecté(s) · ${failedStudents.length} affectation(s) en échec — réessayez depuis la page de la classe.`,
      );
      if (failedStudents.length > 0) {
        toast.showError(
          "Affectations partiellement échouées",
          failedStudents[0],
        );
      }
      onOpenChange(false);
      setCustomName("");
      setNotes("");
      setSelectedStudentIds(new Set());
    } else {
      setAlert({
        tone: "error",
        title: "Échec de création",
        description: result.error.userMessage,
      });
    }
  }

  const teachers = personnel.filter(
    activeTeachingStaff,
  );

  return (
    <UnifiedModal
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      variant="dialog"
      icon={School}
      iconTone="primary"
      title="Créer une nouvelle classe"
      description="Ajoutez une classe indépendante sous le niveau scolaire de votre choix. Aucune limite de nombre d'élèves ou de classes."
      submitLabel="Créer la classe"
      submitIcon={CheckCircle2}
      submitLoading={submitting}
      onSubmit={handleSubmit}
      alert={alert}
      onDismissAlert={() => setAlert(null)}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Niveau Scolaire" required>
            <Select
              value={gradeCode}
              onValueChange={(v) => setGradeCode(v as GradeLevel)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GRADE_LEVELS.map((g) => (
                  <SelectItem key={g} value={g}>
                    {GRADE_LEVEL_LABELS_FR[g]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label="Section / Groupe" required>
            <Input
              value={section}
              onChange={(e) => setSection(e.target.value)}
              placeholder="Ex. Section A, Groupe 2"
            />
          </FormField>
        </div>
        {derivedLevel === "lycee" && (
          <FormField label="Modèle du classeur de suivi (facultatif)">
            <select className="w-full bg-muted rounded-lg p-2 text-sm" value="" disabled={submitting}
              onChange={e => {
                const model = schoolTemplates.find(t => t.grade === gradeCode && t.label === e.target.value);
                if (!model) return;
                setFiliereCode(model.stream);
                setSpecialiteCode(model.specialty);
                setSection(model.specialty ? model.section + " · " + findSpecialite(model.specialty)?.labelAr : model.section);
              }}>
              <option value="">Préremplir la section, la filière et la spécialité…</option>
              {schoolTemplates.filter(t => t.grade === gradeCode).map(t =>
                <option key={t.label} value={t.label}>{trackLabelFr(t.stream)}{t.specialty && " · " + trackLabelFr(t.specialty)} · Groupe {t.section.match(/\d+$/)?.[0] ?? "1"}{t.warning && " ⚠"}</option>)}
            </select>
          </FormField>
        )}
        <FormField
          label="Nom de la classe (optionnel)"
          hint="Aperçu auto : '3ème AP - Section A'"
        >
          <Input
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder={derivedName}
          />
        </FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Enseignant principal">
            <Select
              value={teacherId || "__none__"}
              onValueChange={(v) => setTeacherId(v === "__none__" ? "" : v)}
            >
              <SelectTrigger>
                <SelectValue placeholder="Non désigné" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">— Non désigné —</SelectItem>
                {teachers.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.firstName} {p.lastName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label="Salle de classe">
            <Input
              value={room}
              onChange={(e) => setRoom(e.target.value)}
              placeholder="Ex. Salle B12"
            />
          </FormField>
        </div>
        {/* T-401 — the new class's academic classification (the canonical
            catalog filtered by the selected grade). */}
        {filieres.length > 1 && (
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Filière" hint="Cours commun si aucune sélection">
              <Select
                value={filiereCode || "__general__"}
                onValueChange={(v) => {
                  setFiliereCode(v === "__general__" ? "" : v);
                  setSpecialiteCode("");
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Cours commun" />
                </SelectTrigger>
                <SelectContent>
                  {filieres.map((f) => (
                    <SelectItem key={f.code} value={f.code}>
                      {f.labelFr}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            {specialites.length > 0 && (
              <FormField label="Spécialité">
                <Select
                  value={specialiteCode || "__none__"}
                  onValueChange={(v) =>
                    setSpecialiteCode(v === "__none__" ? "" : v)
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Aucune" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">— Aucune —</SelectItem>
                    {specialites.map((sp) => (
                      <SelectItem key={sp.code} value={sp.code}>
                        {sp.labelFr}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            )}
          </div>
        )}
        <FormField
          label="Notes & Observations"
          hint="Remarques spécifiques, emploi du temps, ou consignes"
        >
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ex. Cours renforcés en mathématiques, salle équipée de projecteur..."
            rows={3}
          />
        </FormField>
        {/* T-474 — the owner's class-roster mandate: select the students who
            belong to the class at creation time. Eligibility follows the
            selected grade level above; the picker widens on demand.
            T-512 (issue #27): disabled while the batch is in flight — the
            selection is frozen at submit time. */}
        <ClassStudentMultiSelect
          gradeCode={gradeCode}
          selectedIds={selectedStudentIds}
          onToggle={toggleStudent}
          onReplaceSelection={replaceStudentSelection}
          disabled={submitting}
        />
      </div>
    </UnifiedModal>
  );
}
