// ============================================================================
// FILE: src/features/academics/teachers-tab.tsx
// ============================================================================
import { useState, useMemo } from "react";
import { Plus, Search, UserCheck, School, BookOpen } from "lucide-react";
import { Card, CardContent } from "../../shared/ui/card";
import { Button } from "../../shared/ui/button";
import { Badge } from "../../shared/ui/badge";
import { Input } from "../../shared/ui/input";
import { FormField } from "../../shared/ui/form-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../shared/ui/select";
import { UnifiedModal } from "../../shared/ui/unified-modal";
import { StatusChip } from "../../shared/ui/status-chip";
import { useRepositories } from "../../app/providers/repository-provider";
import { useObservable } from "../../shared/hooks/use-observable";
import { classProgram, teacherDirectory, teachingLoads } from "../../domain/calc/academics/teaching";
import type { AcademicYear } from "../../domain/model/academic";
import { STAFF_CATEGORY_LABELS_FR } from "../../domain/model/personnel";
import { can } from "../../core/rbac/session";
import { Permission } from "../../core/rbac/permissions";
import { useToast } from "../../app/providers/toast-provider";
import { useAuth } from "../../app/providers/auth-provider";

import {
  GRADE_LEVEL_LABELS_FR,
  LEVEL_LABELS_FR,
} from "../../domain/model/student";
import { TEACHER_STATUS_LABELS_FR } from "../../domain/model/teacher";

type TeacherRow = ReturnType<typeof teachingLoads>[number];

export function TeachersTab({ year }: { year?: AcademicYear }) {
  const repos = useRepositories();
  const years = useObservable(() => repos.academicYears.observeAll(), []);
  const selected = years.find(y => year ? y.id === year.id : y.isCurrent && !y.isArchived);
  if (!selected) return <p className="p-4 text-sm">Aucune année scolaire active.</p>;
  return <YearTeachers key={selected.id} currentYear={selected} />;
}

function YearTeachers({ currentYear }: { currentYear: AcademicYear }) {
  const repos = useRepositories();
  const toast = useToast();
  const { session } = useAuth();
  const canManage = !currentYear.isArchived && can(session, Permission.ManageClasses);
  const canRegister = canManage && can(session, Permission.ManagePersonnel);
  const [status, setStatus] = useState("all");
  const assignments = useObservable(() => repos.subjects.observeAllClassSubjects(), []);

  const personnel = useObservable(() => repos.personnel.observe(), []) ?? [];
  const teachers = useObservable(() => repos.teachers.observe(), []) ?? [];
  const allClasses = useObservable(() => repos.classes.observe(), []) ?? [];
  const allSubjects = useObservable(() => repos.subjects.observe(), []) ?? [];

  // T-345 (MATIERE-500/ADR-018): the context configurations.
  const subjectConfigurations = useObservable(
    () => repos.subjects.observeConfigurations(),
    [],
  );

  const [search, setSearch] = useState("");
  const [assignModalTarget, setAssignModalTarget] = useState<TeacherRow | null>(
    null,
  );
  const [selectedClassId, setSelectedClassId] = useState("");
  const [assignmentType, setAssignmentType] = useState<"homeroom" | "subject">(
    "homeroom",
  );
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [addTeacherModalOpen, setAddTeacherModalOpen] = useState(false);
  const [selectedPersonnelId, setSelectedPersonnelId] = useState("");

  const classes = useMemo(() => allClasses.filter(c => c.academicYearId === currentYear.id), [allClasses, currentYear.id]);
  const teacherRows = useMemo(() => teachingLoads(teacherDirectory(personnel, teachers, currentYear.id),
    classes, assignments, allSubjects), [personnel, teachers, currentYear.id, classes, assignments, allSubjects]);
  const annual = repos.teachers.registrationMode === "annual";
  const candidates = personnel.filter(p => p.status === "active" && (annual
    ? p.staffCategory === "teacher" && !teacherRows.some(t => t.id === p.id && t.profileId)
    : p.staffCategory !== "teacher" && !teachers.some(t => t.personnelId === p.id)));
  const targetClass = classes.find(c => c.id === selectedClassId && c.isActive);
  const program = targetClass ? classProgram(targetClass, allSubjects, subjectConfigurations) : [];
  const existing = assignments.filter(a => a.classId === selectedClassId);
  const filtered = teacherRows.filter((t) => {
    if (status !== "all" && t.status !== status) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      `${t.firstName} ${t.lastName}`.toLowerCase().includes(q) ||
      t.code.toLowerCase().includes(q) ||
      t.subjectClasses.some(a => [a.className, a.subjectName].join(" ").toLowerCase().includes(q)) ||
      t.homeroomClasses.join(" ").toLowerCase().includes(q)
    );
  });

  async function handleAssignSubmit() {
    if (!assignModalTarget || !selectedClassId || !session) return;
    if (!canManage || !targetClass || !teacherRows.some(t => t.id === assignModalTarget.id && t.status === "active")) {
      toast.showWarning("Affectation impossible", "Vérifiez la classe et le statut de l’enseignant.");
      return;
    }

    if (assignmentType === "homeroom") {
      const result = await repos.classes.updateClass(targetClass.id, {
        homeroomTeacherId: assignModalTarget.id,
        homeroomTeacherName: `${assignModalTarget.firstName} ${assignModalTarget.lastName}`,
      });

      if (result.ok) {
        toast.showSuccess(
          "Enseignant principal assigné",
          `${assignModalTarget.firstName} ${assignModalTarget.lastName} est maintenant responsable de la classe ${targetClass.name}.`,
        );
        setAssignModalTarget(null);
        setSelectedClassId("");
      } else {
        toast.showError("Échec", result.error.userMessage);
      }
    } else {
      if (!selectedSubjectId) {
        toast.showWarning("Sélection requise", "Veuillez choisir une matière.");
        return;
      }
      const resolved = program.find(row => row.subject.id === selectedSubjectId);
      if (!resolved) return;
      const subj = resolved.subject;
      const previous = existing.find(a => a.subjectId === selectedSubjectId);
      const teacher = { teacherId: assignModalTarget.id, teacherName: assignModalTarget.name };
      const result = previous
        ? await repos.subjects.updateAssignmentResources(previous, {
            ...teacher, requiredRoomType: previous.requiredRoomType,
          })
        : await repos.subjects.assignSubjectToClass({
            ...teacher, classId: targetClass.id, subjectId: selectedSubjectId,
            weeklyHours: resolved.weeklyHours ?? 2, coefficient: resolved.coefficient,
          });

      if (result.ok) {
        toast.showSuccess(
          "Matière assignée",
          `${assignModalTarget.firstName} ${assignModalTarget.lastName} enseigne ${subj?.name ?? "la matière"} en ${targetClass.name}.`,
        );
        setAssignModalTarget(null);
        setSelectedClassId("");
        setSelectedSubjectId("");
      } else {
        toast.showError("Échec", result.error.userMessage);
      }
    }
  }

  async function handleAddTeacherSubmit() {
    if (!selectedPersonnelId || !session) return;
    const p = candidates.find((pers) => pers.id === selectedPersonnelId);
    if (!p || !canRegister) return;

    // T-408 (ACAD-509): no synthetic year context — a missing current year
    // blocks teacher registration with a clean error instead of fabricating
    // the removed "ay-2025-2026" fallback id/code.
    if (!currentYear.id || !currentYear.code) {
      toast.showError(
        "Aucune année scolaire active",
        "Définissez l'année scolaire courante avant d'enregistrer un enseignant.",
      );
      return;
    }

    const res = await repos.teachers.createTeacher(
      {
        personnelId: p.id,
        code: `ENS-${currentYear.code.slice(0, 4)}-${p.id.slice(-3).toUpperCase()}`,
        academicYearId: currentYear.id,
        academicYearCode: currentYear.code,
        status: "active",
        maxWeeklyHours: p.weeklyHoursTarget || 18,
      },
      session.userId,
      session.displayName,
    );

    if (res.ok) {
      toast.showSuccess(
        "Enseignant ajouté",
        `${p.firstName} ${p.lastName} est enregistré comme enseignant.`,
      );
      setAddTeacherModalOpen(false);
      setSelectedPersonnelId("");
    } else {
      toast.showError("Échec", res.error.userMessage);
    }
  }

  return (
    <div className="school-register space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-sm">Affectations · {currentYear.code}</h3>
        <select aria-label="Statut des enseignants" className="bg-muted rounded-lg px-3 py-2 text-xs" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="all">Tous les statuts</option>
          {Object.entries(TEACHER_STATUS_LABELS_FR).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      <Card className="border-0 shadow-sm">
        <CardContent className="p-3 flex items-center justify-between gap-3 flex-wrap">
          <div className="relative flex-1 min-w-0 basis-52">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher par nom d'enseignant, code, classe..."
              className="pl-9 h-8 text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground font-mono">
              {filtered.length} enseignant(s) au total
            </span>
            {canRegister && candidates.length > 0 && (
              <Button
                size="sm"
                onClick={() => { setSelectedPersonnelId(""); setAddTeacherModalOpen(true); }}
                className="h-8 text-xs"
              >
                <Plus className="h-3.5 w-3.5 mr-1" />
                Ajouter un enseignant
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {filtered.length === 0 ? (
        <Card className="border-0 shadow-sm">
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Aucun enseignant ne correspond à cette sélection.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))]">
          {filtered.map((t) => (
            <Card
              key={t.id}
              className="min-w-0 break-words p-4 space-y-3 border-0 shadow-sm hover:shadow-md transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-foreground">
                    <bdi dir="auto">{t.name}</bdi>
                  </h3>
                  <p className="text-xs text-muted-foreground">{t.position}</p>
                </div>
                {t.code && <Badge variant="outline" className="text-[10px] font-mono">
                  {t.code}
                </Badge>}
              </div>

              <div className="space-y-1 text-xs">
                <div className="flex items-center gap-1.5 text-muted-foreground">
                  <School className="h-3.5 w-3.5 text-primary shrink-0" />
                  <span>
                    <strong>Classes principales :</strong>{" "}
                    {t.homeroomClasses.length > 0 ? (
                      <span className="text-foreground font-medium">
                        <bdi>{t.homeroomClasses.join(", ")}</bdi>
                      </span>
                    ) : (
                      "Non assigné"
                    )}
                  </span>
                </div>
              </div>

              <div className="rounded-xl bg-muted/50 p-3 text-xs space-y-2">
                <p className="flex gap-2 items-center font-medium"><BookOpen className="size-4 text-primary" />
                  {t.subjectClasses.reduce((sum, a) => sum + a.hours, 0)} h de cours / semaine
                  {t.maxWeeklyHours > 0 && <span className="text-muted-foreground">· max. {t.maxWeeklyHours} h</span>}
                </p>
                {t.subjectClasses.map(a => <div key={a.id} className="flex justify-between gap-2">
                  <span><bdi>{a.className}</bdi> · <bdi>{a.subjectName}</bdi></span>
                  <span className="shrink-0">{a.hours} h</span>
                </div>)}
              </div>
              <div className="pt-2 flex flex-wrap gap-2 items-center justify-between">
                <StatusChip
                  label={
                    TEACHER_STATUS_LABELS_FR[
                      t.status as keyof typeof TEACHER_STATUS_LABELS_FR
                    ] ?? "Actif"
                  }
                  tone={t.status === "active" ? "success" : t.status === "on_leave" ? "warning" : "neutral"}
                />
                {canManage && t.status === "active" && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => {
                      setAssignModalTarget(t);
                      setAssignmentType("homeroom");
                      setSelectedSubjectId("");
                      setSelectedClassId("");
                    }}
                  >
                    <UserCheck className="h-3.5 w-3.5 mr-1" />
                    Assigner à une classe
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Modal: Assign teacher to a class */}
      {assignModalTarget && (
        <UnifiedModal
          open={!!assignModalTarget}
          onOpenChange={(o) => !o && setAssignModalTarget(null)}
          size="md"
          icon={UserCheck}
          iconTone="primary"
          title={`Assigner ${assignModalTarget.firstName} ${assignModalTarget.lastName} à une classe`}
          description="Désignez cet enseignant comme responsable principal ou enseignant de matière."
          submitLabel="Valider l'affectation"
          onSubmit={handleAssignSubmit}
        >
          <div className="space-y-4">
            <FormField label="Rôle pédagogique" required>
              <Select
                value={assignmentType}
                onValueChange={(v) =>
                  setAssignmentType(v as "homeroom" | "subject")
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="homeroom">
                    Enseignant principal (Responsable de classe)
                  </SelectItem>
                  <SelectItem value="subject">Enseignant de matière</SelectItem>
                </SelectContent>
              </Select>
            </FormField>

            <FormField label="Classe à assigner" required>
              <Select
                value={selectedClassId}
                onValueChange={id => { setSelectedClassId(id); setSelectedSubjectId(""); }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Choisir une classe…" />
                </SelectTrigger>
                <SelectContent>
                  {classes.filter(c => c.isActive).map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name} ({LEVEL_LABELS_FR[c.level]} -{" "}
                      {GRADE_LEVEL_LABELS_FR[c.gradeCode]})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            {assignmentType === "subject" && (
              <FormField label="Matière enseignée" required>
                <Select
                  value={selectedSubjectId}
                  onValueChange={setSelectedSubjectId}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Choisir la matière…" />
                  </SelectTrigger>
                  <SelectContent>
                    {program.map(({subject: s, coefficient}) => {
                      const row = existing.find(a => a.subjectId === s.id);
                      return <SelectItem key={s.id} value={s.id}>
                        <bdi>{s.name}</bdi> · Coef. {row?.coefficient ?? coefficient}
                        {row?.teacherId && row.teacherId !== assignModalTarget.id && " · Remplacer " + (row.teacherName || "l’enseignant")}
                      </SelectItem>;
                    })}
                  </SelectContent>
                </Select>
              </FormField>
            )}
          </div>
        </UnifiedModal>
      )}

      {/* Modal: Add/Register teacher from Personnel */}
      {addTeacherModalOpen && (
        <UnifiedModal
          open={addTeacherModalOpen}
          onOpenChange={setAddTeacherModalOpen}
          size="md"
          icon={Plus}
          iconTone="primary"
          title="Ajouter un enseignant"
          description={annual ? "Créer le profil annuel d’un enseignant du personnel."
            : "Le collaborateur passera dans la catégorie Enseignants pour toutes les années."}
          submitLabel="Créer le profil enseignant"
          onSubmit={handleAddTeacherSubmit}
        >
          <div className="space-y-3">
            <FormField label="Membre du personnel" required>
              <Select
                value={selectedPersonnelId}
                onValueChange={setSelectedPersonnelId}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Sélectionner un collaborateur…" />
                </SelectTrigger>
                <SelectContent>
                  {candidates.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.firstName} {p.lastName} (
                      {p.position || STAFF_CATEGORY_LABELS_FR[p.staffCategory]})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </div>
        </UnifiedModal>
      )}
    </div>
  );
}