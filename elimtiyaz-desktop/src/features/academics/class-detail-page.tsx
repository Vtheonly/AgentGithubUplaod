// ============================================================================
// FILE: src/features/academics/class-detail-page.tsx
// ============================================================================
import { useEffect, useState, useMemo } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ClipboardCheck,
  GraduationCap,
  BookOpen,
  Users,
  Calendar,
  Award,
  StickyNote,
  UserCheck,
  UserPlus,
  Pencil,
} from "lucide-react";
import { useRepositories } from "../../app/providers/repository-provider";
import { useAuth } from "../../app/providers/auth-provider";
import { useToast } from "../../app/providers/toast-provider";
import { useObservable } from "../../shared/hooks/use-observable";
import { resolveSubjectConfiguration } from "../../domain/calc/academics/subject-config";
import { can } from "../../core/rbac/session";
import {
  GRADE_LEVEL_LABELS_FR,
  LEVEL_LABELS_FR,
  type AcademicLevel,
} from "../../domain/model/student";
import { PageHeader } from "../../shared/layout/page-header";
import { cn } from "../../shared/ui/cn";
import { Card, CardContent } from "../../shared/ui/card";
import {
  PageTabs,
  PageTabList,
  PageTab,
  PageTabContent,
} from "../../shared/layout/page-tabs";
import { Button } from "../../shared/ui/button";
import { Badge } from "../../shared/ui/badge";
import { trackLabelFr } from "../../domain/model/filiere";
import { Avatar, AvatarFallback } from "../../shared/ui/avatar";
import { StatusChip } from "../../shared/ui/status-chip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../shared/ui/select";
import { UnifiedModal } from "../../shared/ui/unified-modal";
import { FormField } from "../../shared/ui/form-field";
import { Input } from "../../shared/ui/input";
import { Textarea } from "../../shared/ui/textarea";
import { Permission } from "../../core/rbac/permissions";
import { ClassSubjectsTab } from "./class-subjects-tab";
import { ClassAttendanceTab } from "./class-attendance-tab";
import { ClassFollowup } from "./class-followup";
import { ClassGradesTab } from "./class-grades-tab";
// T-474: the shared student multi-select (the owner's class-roster mandate).
import { ClassStudentMultiSelect } from "./placement/class-student-multi-select";
import { StudentActionsMenu } from "../../shared/ui/student-actions-menu";
import { usePersonNavigation } from "../../shared/navigation/person-navigation-context";
import { NarrativeGeneratorButton } from "../../ai/ui/narrative-generator-modal";
import { HomeworkPushModal } from "./homework-push-modal";
import {
  PromotionClassReviewModal,
} from "./promotion-cycles/promotion-class-review-modal";
import type {
  PromotionCycle,
  PromotionCycleClass,
} from "../../domain/model/promotion-cycle";

const NO_SUBJECT = "__pick__";

export function ClassDetailPage() {
  const { classId } = useParams<{ classId: string }>();
  // T-444/UI-324: the new-UI roster button navigates through the global
  // person-navigation layer — the hook was called in 1cead9d without this
  // wiring (tsc 2304 'openStudent').
  const { openStudent } = usePersonNavigation();
  const [searchParams, setSearchParams] = useSearchParams();
  const highlightedStudentId = searchParams.get("studentId");
  const tabParam = searchParams.get("tab");
  const initialTab =
    tabParam === "subjects" ||
    tabParam === "attendance" ||
    tabParam === "suivi" ||
    tabParam === "grades"
      ? tabParam
      : tabParam === "notes"
        ? "grades"
        : "students";
  const [activeTab, setActiveTab] = useState<string>(initialTab);

  // BUG-026 (E2.6): ?tab= was read ONLY in the useState initializer — the
  // page never remounts on a same-route navigation, so a later deep link
  // with a DIFFERENT tab left the view stuck on the old one. Apply the
  // param whenever it APPEARS, then consume it (replace) so a stale URL
  // value can never fight the operator's own tab switches afterwards —
  // the dashboard-page idiom, made reactive.
  useEffect(() => {
    if (tabParam === null) return;
    setActiveTab(initialTab);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("tab");
        return next;
      },
      { replace: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabParam]);
  const navigate = useNavigate();
  const repos = useRepositories();
  const { session } = useAuth();
  const toast = useToast();

  const cls = useObservable(
    () => repos.classes.observeById(classId ?? ""),
    [classId],
  );
  const students = useObservable(
    () => repos.students.observeByClass(classId ?? ""),
    [classId],
  );
  const allStudents = useObservable(() => repos.students.observe(), []);
  const classSubjects = useObservable(
    () => repos.subjects.observeByClass(classId ?? ""),
    [classId],
  );
  const allSubjects = useObservable(() => repos.subjects.observe(), []);
  // T-345 (MATIERE-500/ADR-018): the context configurations.
  const subjectConfigurations = useObservable(
    () => repos.subjects.observeConfigurations(),
    [],
  );
  const personnel = useObservable(() => repos.personnel.observe(), []);

  const [homeworkOpen, setHomeworkOpen] = useState(false);
  const [openingCycle, setOpeningCycle] = useState(false);
  const [cycleReview, setCycleReview] = useState<{
    cycle: PromotionCycle;
    cycleClass: PromotionCycleClass;
  } | null>(null);

  // T-403: the contextual entry point — every promotion surface converges on
  // the ONE cycle workflow (open the existing active cycle for the class's
  // year, or create it), then opens THIS class's review step. No second
  // promotion engine, no one-shot out-of-cycle execution.
  async function openPromotionCycle() {
    if (!classId || !session) return;
    if (!cls?.academicYear) {
      toast.showError("Année manquante", "Vérifiez l’année scolaire de cette classe.");
      return;
    }
    setOpeningCycle(true);
    try {
      const cycleResult = await repos.promotionCycles.openOrCreateCycle({
        sourceAcademicYear: cls.academicYear,
        performedBy: session.userId,
        performedByName: session.displayName,
      });
      if (!cycleResult.ok) {
        toast.showError("Cycle indisponible", cycleResult.error.userMessage);
        return;
      }
      const classesResult = await repos.promotionCycles.getCycleClasses(cycleResult.value.id);
      if (!classesResult.ok) {
        toast.showError("Cycle indisponible", classesResult.error.userMessage);
        return;
      }
      const row = classesResult.value.find((c) => c.classId === classId);
      if (!row) {
        toast.showInfo(
          "Classe hors cycle",
          "Cette classe n'appartient pas à l'année du cycle (les classes de l'année ciblée n'entrent pas dans la promotion).",
        );
        return;
      }
      if (row.status === "processed" || row.status === "exception" || row.status === "skipped") {
        toast.showInfo(
          "Classe déjà traitée",
          `« ${row.className} » est ${row.status === "processed" ? "traitée" : row.status === "exception" ? "en dérogation" : "ignorée"} dans le cycle ${cycleResult.value.sourceAcademicYear} — rouvrez-la depuis le cycle si nécessaire.`,
        );
        return;
      }
      setCycleReview({ cycle: cycleResult.value, cycleClass: row });
    } finally {
      setOpeningCycle(false);
    }
  }
  const [assignHomeroomOpen, setAssignHomeroomOpen] = useState(false);
  const [editClassOpen, setEditClassOpen] = useState(false);
  const [addStudentOpen, setAddStudentOpen] = useState(false);
  const [selectedStudentToAdd, setSelectedStudentToAdd] = useState("");
  const [selectedHomeroomId, setSelectedHomeroomId] = useState("");
  const [customRoom, setCustomRoom] = useState("");
  const [classNameInput, setClassNameInput] = useState("");
  const [classNotesInput, setClassNotesInput] = useState("");
  const [gradeSubject, setGradeSubject] = useState<string>(NO_SUBJECT);
  // T-474 — the owner's class-roster mandate: the edit modal's student
  // multi-select. The selection is seeded from the CURRENT roster each time
  // the modal opens (see the open handler below) so the pre-checked state is
  // always live; saving applies the add/remove diff through the surface's
  // own persistence seam (updateStudent classId / null).
  const [rosterSelection, setRosterSelection] = useState<Set<string>>(
    new Set(),
  );

  function toggleRosterStudent(studentId: string) {
    setRosterSelection((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  }

  function replaceRosterSelection(ids: readonly string[]) {
    setRosterSelection(new Set(ids));
  }

  // T-474: the edit-modal submit is async-batched (class details + the
  // roster diff) — the modal's submit button shows the in-flight state.
  const [submittingClassEdit, setSubmittingClassEdit] = useState(false);

  const eligibleTeachers = useMemo(() => {
    return personnel.filter(
      (p) => p.staffCategory === "teacher" || p.roleId === "teacher",
    );
  }, [personnel]);

  // Available subjects for this level (shown if classSubjects is empty so grade entry is never blocked)
  const availableGradeSubjects = useMemo(() => {
    if (classSubjects.length > 0) {
      return classSubjects.map((cs) => {
        const s = allSubjects.find((sub) => sub.id === cs.subjectId);
        return {
          id: cs.subjectId,
          name: s?.name ?? cs.subjectId,
          code: s?.code ?? "",
          // T-345 (ADR-018): the canonical resolver replaces the fallback chain.
          coefficient: s
            ? resolveSubjectConfiguration({
                subject: s,
                configurations: subjectConfigurations,
                academicLevelId: cls?.academicLevelId ?? null,
                academicYearId: cls?.academicYearId ?? null,
              }).coefficient
            : cs.coefficient,
        };
      });
    }
    const level = cls?.level as AcademicLevel;
    const levelSubjs = allSubjects.filter((s) => s.level === level);
    return levelSubjs.length > 0 ? levelSubjs : allSubjects;
  }, [classSubjects, allSubjects, cls?.level]);

  // Students not currently in this class
  const unassignedStudents = useMemo(() => {
    return allStudents.filter(
      (s) => s.classId !== classId && s.status === "active",
    );
  }, [allStudents, classId]);

  // Deep-link from the student drawer's Pédagogique tab: scroll the
  // highlighted student into view once the roster has loaded.
  useEffect(() => {
    if (highlightedStudentId && students.length > 0) {
      const el = document.getElementById(`student-${highlightedStudentId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }, [highlightedStudentId, students]);

  if (!cls) {
    return (
      <div className="flex flex-col h-full">
        <PageHeader title="Classe introuvable" />
        <Button
          variant="outline"
          onClick={() => navigate("/academics")}
          className="mx-6 w-fit"
        >
          <ArrowLeft className="h-4 w-4" /> Retour aux classes
        </Button>
      </div>
    );
  }

  const canRollCall = can(session, Permission.RollCall);
  const canGrade = can(session, Permission.EnterGrades);
  const followup = cls.level === "lycee" && canGrade && session;
  const canHomework = can(session, Permission.AssignHomework);
  const canPromote = can(session, Permission.PromoteStudent);
  const canManageClass = can(session, Permission.ManageClasses);

  async function handleSaveHomeroom() {
    if (!cls) return;
    const teacher = eligibleTeachers.find((t) => t.id === selectedHomeroomId);
    const result = await repos.classes.updateClass(cls.id, {
      homeroomTeacherId:
        selectedHomeroomId === "__none__"
          ? null
          : selectedHomeroomId || cls.homeroomTeacherId,
      homeroomTeacherName:
        selectedHomeroomId === "__none__"
          ? null
          : teacher
            ? `${teacher.firstName} ${teacher.lastName}`
            : cls.homeroomTeacherName,
      room: customRoom.trim() || cls.room,
    });

    if (result.ok) {
      toast.showSuccess(
        "Enseignant principal assigné",
        `${teacher ? `${teacher.firstName} ${teacher.lastName}` : "Non désigné"} est responsable de ${cls.name}.`,
      );
      setAssignHomeroomOpen(false);
    } else {
      toast.showError("Échec", result.error.userMessage);
    }
  }

  async function handleSaveClassDetails() {
    if (!cls) return;
    setSubmittingClassEdit(true);
    // T-512 (GitHub issue #27): snapshot the roster diff BEFORE the first
    // await — the operator's intent at save-click time is the contract.
    // (BEFORE: the diff was computed after updateClass resolved, and the
    // checkboxes stayed interactive throughout, so a late click could be
    // acknowledged by the badge yet silently excluded from this diff.)
    const currentMemberIds = new Set(students.map((s) => s.id));
    const toAdd = [...rosterSelection].filter((id) => !currentMemberIds.has(id));
    const toRemove = [...currentMemberIds].filter((id) => !rosterSelection.has(id));
    try {
      const result = await repos.classes.updateClass(cls.id, {
        name: classNameInput.trim() || cls.name,
        room: customRoom.trim() || cls.room,
        notes: classNotesInput.trim() || null,
      });
      if (!result.ok) {
        toast.showError("Échec", result.error.userMessage);
        return;
      }

      // T-474: apply the roster diff — the students checked/unchecked in
      // the edit modal's multi-select. ADDED → updateStudent(classId) (the
      // same seam as « Ajouter un élève »); REMOVED → updateStudent(null).
      // Strict per-student error collection (the T-370 lesson: never
      // swallow a repository Result): a partial outcome is reported
      // honestly with the counts, and the failures are actionable by
      // re-opening the modal.
      let applied = 0;
      const failures: string[] = [];

      for (const studentId of toAdd) {
        const r = await repos.students.updateStudent(studentId, {
          classId: cls.id,
        });
        if (r.ok) applied += 1;
        else failures.push(r.error.userMessage);
      }
      for (const studentId of toRemove) {
        const r = await repos.students.updateStudent(studentId, {
          classId: null,
        });
        if (r.ok) applied += 1;
        else failures.push(r.error.userMessage);
      }

      if (failures.length === 0) {
        const changes = toAdd.length + toRemove.length;
        // DATA-064 (T-532): the roster diff just moved students in/out of
        // THIS class (and out of/into their previous classes) — refresh the
        // classes cache so the card counts follow the roster in the same
        // cycle (the mock recomputes inside updateStudent itself).
        if (changes > 0) {
          void (repos.classes as { refresh?: () => Promise<void> }).refresh?.();
        }
        toast.showSuccess(
          "Classe mise à jour",
          changes === 0
            ? "Les détails de la classe ont été modifiés."
            : `Détails modifiés · ${toAdd.length} élève(s) ajouté(s) · ${toRemove.length} retiré(s).`,
        );
        setEditClassOpen(false);
      } else {
        toast.showWarning(
          "Mise à jour partielle",
          `Détails enregistrés · ${applied} affectation(s) appliquée(s) · ${failures.length} en échec — réessayez. ${failures[0]}`,
        );
      }
    } finally {
      setSubmittingClassEdit(false);
    }
  }

  async function handleAddStudentToClass() {
    if (!selectedStudentToAdd || !classId || !cls) return;
    const stu = allStudents.find((s) => s.id === selectedStudentToAdd);
    if (!stu) return;

    const result = await repos.students.updateStudent(stu.id, {
      classId: classId,
    });

    if (result.ok) {
      // DATA-064 (T-532): same roster-write seam — the class card count
      // follows the roster in the same cycle.
      void (repos.classes as { refresh?: () => Promise<void> }).refresh?.();
      toast.showSuccess(
        "Élève ajouté",
        `${stu.firstName} ${stu.lastName} a été affecté(e) à ${cls.name}.`,
      );
      setAddStudentOpen(false);
      setSelectedStudentToAdd("");
    } else {
      toast.showError("Échec", result.error.userMessage);
    }
  }

  return (
    <div className="flex flex-col h-full">
      <PageHeader
        title={cls.name}
        description={`Niveau : ${GRADE_LEVEL_LABELS_FR[cls.gradeCode] ?? cls.gradeCode} (${LEVEL_LABELS_FR[cls.level]}) · Année ${cls.academicYear}`}
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate("/academics")}
          >
            <ArrowLeft className="h-4 w-4" /> Retour aux classes
          </Button>
        }
      />

      {cls.notes && (
        <div className="mx-6 mb-3 bg-muted/20 border border-border p-3 rounded-lg flex items-start gap-2.5 text-xs text-muted-foreground">
          <StickyNote className="h-4 w-4 text-primary shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-foreground mr-1">
              Notes de la classe :
            </span>
            <span>{cls.notes}</span>
          </div>
        </div>
      )}

      {/* Action Toolbar */}
      <div className="flex flex-wrap gap-2 px-6 pb-3 items-center">
        <Button
          variant="outline"
          size="sm"
          disabled={!canRollCall}
          onClick={() => navigate(`/academics/class/${classId}/roll-call`)}
        >
          <ClipboardCheck className="h-4 w-4" /> Appel (30 sec)
        </Button>

        {/* Grade Entry selector & button — always populated with available subjects */}
        <div className="flex items-center gap-1.5">
          <Select
            value={gradeSubject}
            onValueChange={setGradeSubject}
            disabled={!canGrade || availableGradeSubjects.length === 0}
          >
            <SelectTrigger className="h-8 w-56 text-xs">
              <SelectValue placeholder="Choisir une matière à noter…" />
            </SelectTrigger>
            <SelectContent>
              {availableGradeSubjects.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name} {s.code ? `(${s.code})` : ""} · Coef. {s.coefficient}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="sm"
            disabled={!canGrade || gradeSubject === NO_SUBJECT}
            onClick={() => {
              if (gradeSubject && gradeSubject !== NO_SUBJECT) {
                navigate(`/academics/class/${classId}/grades/${gradeSubject}`);
              }
            }}
          >
            <GraduationCap className="h-4 w-4" /> Saisir des notes
          </Button>
        </div>

        <Button
          variant="outline"
          size="sm"
          disabled={!canHomework}
          onClick={() => setHomeworkOpen(true)}
        >
          <BookOpen className="h-4 w-4" /> Diffuser un devoir
        </Button>

        {canManageClass && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setSelectedHomeroomId(cls.homeroomTeacherId ?? "__none__");
              setCustomRoom(cls.room ?? "");
              setAssignHomeroomOpen(true);
            }}
          >
            <UserCheck className="h-4 w-4" /> Assigner Enseignant Principal
          </Button>
        )}

        {canPromote && (
          <Button
            variant="default"
            size="sm"
            onClick={() => void openPromotionCycle()}
            disabled={openingCycle}
            title="Ouvre le cycle de promotion de l'année (la revue se fait classe par classe)"
          >
            <Award className="h-4 w-4" /> Ouvrir le cycle de promotion
          </Button>
        )}
      </div>

      <PageTabs
        value={activeTab === "suivi" && !followup ? "students" : activeTab}
        onValueChange={setActiveTab}
        className="flex-1 flex flex-col px-6 pb-6 min-h-0"
      >
        <PageTabList>
          <PageTab
            value="students"
            label="Élèves"
            icon={Users}
            count={students.length}
          />
          <PageTab
            value="subjects"
            label="Matières"
            icon={BookOpen}
            count={classSubjects.length}
          />
          <PageTab value="attendance" label="Présences" icon={Calendar} />
          <PageTab value="grades" label="Notes" icon={GraduationCap} />
          {followup && <PageTab value="suivi" label="Suivi pédagogique" icon={StickyNote} />}
        </PageTabList>

        <PageTabContent value="students">
          <Card>
            <CardContent className="p-0">
              <div className="border-b border-border p-3 flex items-center justify-between flex-wrap gap-2">
                <p className="text-sm font-medium text-foreground">
                  <strong className="text-primary">{students.length}</strong>{" "}
                  élève(s) inscrit(s) dans cette classe
                </p>
                <div className="flex items-center gap-2 flex-wrap">
                  {cls.filiereCode && cls.filiereCode !== "general" && (
                    <Badge variant="outline" className="font-normal">
                      Filière : {trackLabelFr(cls.filiereCode)}
                      {cls.specialiteCode ? ` — ${trackLabelFr(cls.specialiteCode)}` : ""}
                    </Badge>
                  )}
                  <Badge variant="outline">
                    Salle : {cls.room ?? "Non assignée"}
                  </Badge>
                  <Badge
                    variant="default"
                    className="bg-primary/10 text-primary border-primary/20"
                  >
                    Enseignant principal :{" "}
                    {cls.homeroomTeacherName ?? "Non désigné"}
                  </Badge>
                  {canManageClass && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => {
                          setSelectedStudentToAdd("");
                          setAddStudentOpen(true);
                        }}
                      >
                        <UserPlus className="h-3 w-3 mr-1" /> Ajouter un élève
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs text-primary"
                        onClick={() => {
                          setClassNameInput(cls.name);
                          setCustomRoom(cls.room ?? "");
                          setClassNotesInput(cls.notes ?? "");
                          // T-474: seed the multi-select from the LIVE roster —
                          // the members appear checked; unchecking removes on
                          // save, checking a candidate adds.
                          setRosterSelection(
                            new Set(students.map((s) => s.id)),
                          );
                          setEditClassOpen(true);
                        }}
                      >
                        <Pencil className="h-3 w-3 mr-1" /> Modifier la classe
                      </Button>
                    </>
                  )}
                </div>
              </div>
              <ul className="divide-y divide-border">
                {students.length === 0 ? (
                  <li className="p-6 text-center text-xs text-muted-foreground">
                    Aucun élève affecté à cette classe. Utilisez « Ajouter un
                    élève » pour inscrire des élèves.
                  </li>
                ) : (
                  students.map((s) => (
                    <li
                      key={s.id}
                      id={`student-${s.id}`}
                      className={cn(
                        "flex items-center gap-3 p-3 transition-colors",
                        highlightedStudentId === s.id
                          ? "bg-primary/15 border-l-4 border-l-primary"
                          : "hover:bg-accent/5",
                      )}
                    >
                      <Avatar className="h-9 w-9">
                        <AvatarFallback className="font-bold text-xs bg-primary/10 text-primary">
                          {s.firstName[0]}
                          {s.lastName[0]}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openStudent(s.id)}
                            className="text-sm font-semibold text-foreground hover:text-primary hover:underline text-left truncate"
                          >
                            {s.firstName} {s.lastName}
                          </button>
                          <span className="font-mono text-xs text-muted-foreground">
                            {s.code}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Né(e) le {s.birthDate}
                          {s.medicalNotes &&
                            ` · Notes médicales : ${s.medicalNotes}`}
                        </p>
                      </div>
                      <StudentActionsMenu student={s} />
                      <NarrativeGeneratorButton
                        student={s}
                        classId={classId!}
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        disabled={
                          !canGrade ||
                          !gradeSubject ||
                          gradeSubject === NO_SUBJECT
                        }
                        onClick={() => {
                          if (
                            gradeSubject &&
                            gradeSubject !== NO_SUBJECT
                          ) {
                            navigate(
                              `/academics/class/${classId}/grades/${gradeSubject}`,
                            );
                          } else {
                            toast.showWarning(
                              "Choisissez une matière",
                              "Sélectionnez d'abord une matière dans la liste ci-dessus.",
                            );
                          }
                        }}
                      >
                        <GraduationCap className="h-3.5 w-3.5" />
                      </Button>
                      <StatusChip
                        label={s.status === "active" ? "Actif" : s.status}
                        tone={s.status === "active" ? "success" : "neutral"}
                      />
                    </li>
                  ))
                )}
              </ul>
            </CardContent>
          </Card>
        </PageTabContent>

        <PageTabContent value="subjects">
          <ClassSubjectsTab classId={classId!} />
        </PageTabContent>

        <PageTabContent value="attendance">
          <ClassAttendanceTab classId={classId!} />
        </PageTabContent>

        {followup && activeTab === "suivi" && (
          <PageTabContent value="suivi">
            <ClassFollowup key={JSON.stringify([cls.tenantId,followup.userId,cls.academicYearId,cls.id])}
              cls={cls} students={students} assignments={classSubjects} user={followup.userId}
              subjects={allSubjects} configs={subjectConfigurations} />
          </PageTabContent>
        )}
        <PageTabContent value="grades">
          <ClassGradesTab classId={classId!} />
        </PageTabContent>
      </PageTabs>

      <HomeworkPushModal
        open={homeworkOpen}
        onOpenChange={setHomeworkOpen}
        presetClassId={classId}
      />
      {cycleReview && (
        <PromotionClassReviewModal
          cycle={cycleReview.cycle}
          cycleClass={cycleReview.cycleClass}
          open={!!cycleReview}
          onOpenChange={(o) => {
            if (!o) setCycleReview(null);
          }}
          onConfirmed={() => {
            // The students' grades/classes changed — force the reseed so the
            // roster reflects the promotion immediately (the T-370
            // cross-repo refresh seam — optional on the contract).
            // DATA-064 (T-532): promotion clears class_id for promoted /
            // graduated students — a ROSTER write on BOTH ends — so the
            // classes cache (the enrolledCount histogram) refreshes in the
            // same cycle, keeping the level cards and this page's roster
            // in agreement (the students-only refresh left the class cards
            // stale before this seam).
            void (repos.students as { refresh?: () => Promise<void> }).refresh?.();
            void (repos.classes as { refresh?: () => Promise<void> }).refresh?.();
          }}
        />
      )}

      {/* Modal: Assign Homeroom Teacher */}
      <UnifiedModal
        open={assignHomeroomOpen}
        onOpenChange={setAssignHomeroomOpen}
        size="md"
        icon={UserCheck}
        iconTone="primary"
        title={`Assigner l'enseignant principal — ${cls.name}`}
        description="Désignez l'enseignant responsable de la classe et modifiez la salle attribuée."
        submitLabel="Enregistrer"
        onSubmit={handleSaveHomeroom}
      >
        <div className="space-y-4">
          <FormField label="Enseignant principal" required>
            <Select
              value={selectedHomeroomId}
              onValueChange={setSelectedHomeroomId}
            >
              <SelectTrigger>
                <SelectValue placeholder="Sélectionner un enseignant" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">
                  — Aucun enseignant désigné —
                </SelectItem>
                {eligibleTeachers.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.firstName} {p.lastName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <FormField label="Salle de classe">
            <Input
              value={customRoom}
              onChange={(e) => setCustomRoom(e.target.value)}
              placeholder="Ex. Salle B12"
            />
          </FormField>
        </div>
      </UnifiedModal>

      {/* Modal: Edit Class Details */}
      <UnifiedModal
        open={editClassOpen}
        onOpenChange={setEditClassOpen}
        size="md"
        icon={Pencil}
        iconTone="primary"
        title={`Modifier les détails — ${cls.name}`}
        description="Modifiez le nom, la salle, les notes pédagogiques, ou la composition de la classe (cochez/décochez les élèves)."
        submitLabel="Enregistrer les modifications"
        submitLoading={submittingClassEdit}
        onSubmit={handleSaveClassDetails}
      >
        <div className="space-y-4">
          <FormField label="Nom de la classe" required>
            <Input
              value={classNameInput}
              onChange={(e) => setClassNameInput(e.target.value)}
              placeholder="Ex. 1ère AP - Section A"
            />
          </FormField>

          <FormField label="Salle de classe">
            <Input
              value={customRoom}
              onChange={(e) => setCustomRoom(e.target.value)}
              placeholder="Ex. Salle B12"
            />
          </FormField>

          <FormField label="Notes & Observations">
            <Textarea
              value={classNotesInput}
              onChange={(e) => setClassNotesInput(e.target.value)}
              placeholder="Remarques spécifiques, consignes ou aménagements..."
              rows={3}
            />
          </FormField>

          {/* T-474 — the owner's class-roster mandate: the pre-checked
              multi-select (the current roster) with search + eligibility
              filtering; the add/remove diff persists through
              updateStudent(classId / null) on save.
              T-512 (issue #27): disabled while the batch is in flight — the
              roster diff is frozen at save-click time. */}
          <ClassStudentMultiSelect
            gradeCode={cls.gradeCode}
            currentClassId={cls.id}
            currentClassName={cls.name}
            selectedIds={rosterSelection}
            onToggle={toggleRosterStudent}
            onReplaceSelection={replaceRosterSelection}
            disabled={submittingClassEdit}
          />
        </div>
      </UnifiedModal>

      {/* Modal: Add Student to Class */}
      <UnifiedModal
        open={addStudentOpen}
        onOpenChange={setAddStudentOpen}
        size="md"
        icon={UserPlus}
        iconTone="primary"
        title={`Ajouter un élève à ${cls.name}`}
        description="Affectez un élève inscrit dans l'établissement à cette classe."
        submitLabel="Ajouter l'élève"
        onSubmit={handleAddStudentToClass}
      >
        <div className="space-y-3">
          <FormField label="Sélectionner l'élève" required>
            <Select
              value={selectedStudentToAdd}
              onValueChange={setSelectedStudentToAdd}
            >
              <SelectTrigger>
                <SelectValue placeholder="Choisir un élève…" />
              </SelectTrigger>
              <SelectContent>
                {unassignedStudents.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.firstName} {s.lastName} ({s.code}) · {s.gradeLevel}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        </div>
      </UnifiedModal>
    </div>
  );
}
