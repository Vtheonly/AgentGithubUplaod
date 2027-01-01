import { GRADE_LEVEL_LABELS_FR } from "../../../domain/model/student";
import { useState } from "react";
import { useRepositories } from "../../../app/providers/repository-provider";
import { useToast } from "../../../app/providers/toast-provider";
import { Button } from "../../../shared/ui/button";
import type { AcademicClass, ClassSubject, Subject } from "../../../domain/model/academic";
import type { ActorContext } from "../../../domain/repository/timetable-repository";
import { classClosures, type FreeWindow } from "../../../domain/calc/timetable/class-closures";
import { ROOM_TYPES, TIMETABLE_DAY_LABELS_FR, type TimetableConfiguration,
  type TimetableConstraint, type TimetableDay, type Room } from "../../../domain/model/timetable";

type Props = {
  config: TimetableConfiguration;
  classes: readonly AcademicClass[];
  assignments: readonly ClassSubject[];
  subjects: readonly Subject[];
  teachers: { id: string; label: string }[];
  rooms: readonly Room[];
  labels: Record<string, string>;
  constraints: readonly TimetableConstraint[];
  actor: ActorContext;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  canAssign: boolean;
};

const field = "block mt-1 w-full rounded border bg-background p-2 text-foreground";
const clock = (m: number) => [Math.floor(m / 60), m % 60].map(n => String(n).padStart(2, "0")).join(":");

export function BatchConditions(p: Props) {
  const repos = useRepositories();
  const toast = useToast();
  const [scope, setScope] = useState("");
  const [day, setDay] = useState<TimetableDay | "">("");
  const [window, setWindow] = useState<FreeWindow>("afternoon");
  const [classId, setClassId] = useState("");
  const [assignmentId, setAssignmentId] = useState("");
  const grades = [...new Set(p.classes.map(c => c.gradeCode).filter(Boolean))];
  const targets = p.classes.filter(c => scope === "grade/" + c.gradeCode || scope === "class/" + c.id);
  const plan = day && classClosures(p.config, targets.map(c => c.id), day, window, p.constraints);
  const courses = p.assignments.filter(a => a.classId === classId && p.classes.some(c => c.id === classId));
  const course = courses.find(a => a.id === assignmentId);
  const options = p.classes.map(c => <option key={c.id} value={c.id}>{c.name || c.code}</option>);

  async function saveClosure() {
    if (!plan || !plan.rows.length || p.busy) return;
    p.setBusy(true);
    try {
      const result = await repos.timetable.createClassClosures(p.config.academicYearId, plan.rows, p.actor);
      if (result.ok) toast.showSuccess("Indisponibilités enregistrées", "Consultez les règles dans Contraintes.");
      else toast.showError("Enregistrement impossible", result.error.message);
    } catch {
      toast.showError("Connexion interrompue", "Vérifiez les contraintes avant de réessayer.");
    } finally { p.setBusy(false); }
  }

  return <details className="mb-3 rounded-md border p-3 text-xs">
    <summary className="cursor-pointer font-medium">Conditions du lot · niveaux, classes et matières</summary>
    <p className="my-3 text-muted-foreground">Enregistrez chaque règle avant de générer l’école entière.
      Les changements restent actifs pour cette année et les prochains essais. Les horaires déjà générés restent inchangés.</p>
    <fieldset disabled={p.busy} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <legend className="mb-2 font-medium">Temps libre obligatoire</legend>
      <label>Niveau ou classe<select className={field} value={scope} onChange={e => setScope(e.target.value)}>
        <option value="">Choisir…</option>
        {grades.map(g => <option key={g} value={"grade/" + g}>Toutes les classes de {GRADE_LEVEL_LABELS_FR[g] ?? g}</option>)}
        {p.classes.map(c => <option key={c.id} value={"class/" + c.id}>{c.name || c.code}</option>)}
      </select></label>
      <label>Jour<select className={field} value={day} onChange={e => setDay(e.target.value as TimetableDay)}>
        <option value="">Choisir…</option>
        {p.config.schoolDays.map(d => <option key={d} value={d}>{TIMETABLE_DAY_LABELS_FR[d]}</option>)}
      </select></label>
      <label>Créneau libre<select className={field} value={window} onChange={e => setWindow(e.target.value as FreeWindow)}>
        <option value="day">Journée entière</option><option value="morning">Matinée</option>
        <option value="noon">Midi (12 h – 13 h)</option><option value="afternoon">Après-midi</option>
      </select></label>
      <Button size="sm" className="self-end" disabled={!plan || !plan.rows.length} onClick={saveClosure}>Réserver le temps libre</Button>
      {targets.length > 0 && <p className="col-span-full" aria-live="polite">
        {targets.map(c => c.name || c.code).join(", ")}
        {plan && <> · {plan.periods.map(t => clock(t.startMinutes) + "–" + clock(t.endMinutes)).join(", ")}
          {plan.rows.length ? " · " + plan.rows.length + " règle(s) à ajouter" : " · Déjà libre"}</>}
      </p>}
    </fieldset>
    {p.canAssign && <fieldset disabled={p.busy} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <legend className="mb-2 font-medium">Affectation obligatoire pour une seule classe</legend>
      <label>Classe<select className={field} value={classId} onChange={e => { setClassId(e.target.value); setAssignmentId(""); }}>
        <option value="">Choisir…</option>{options}
      </select></label>
      <label>Matière<select className={field} value={assignmentId} onChange={e => setAssignmentId(e.target.value)}>
        <option value="">{classId && !courses.length ? "Programme à compléter" : "Choisir…"}</option>
        {courses.map(a => <option key={a.id} value={a.id}>{p.subjects.find(s => s.id === a.subjectId)?.name || "Matière sans nom"} · {a.weeklyHours} h</option>)}
      </select></label>
      {course && <Resources key={JSON.stringify([course.id, course.teacherId, course.requiredRoomType])} {...p} course={course} />}
    </fieldset>}
  </details>;
}

function Resources({ course, teachers, rooms, labels, busy, setBusy }: Props & { course: ClassSubject }) {
  const repos = useRepositories();
  const toast = useToast();
  const [teacherId, setTeacherId] = useState(course.teacherId ?? "");
  const [room, setRoom] = useState(course.requiredRoomType ?? "");
  const teacher = teachers.find(t => t.id === teacherId);
  const changed = teacherId !== course.teacherId || room !== (course.requiredRoomType ?? "");
  async function save() {
    if (!teacher || !changed || busy) return;
    setBusy(true);
    try {
      const result = await repos.subjects.updateAssignmentResources(course, {
        teacherId: teacher.id, teacherName: teacher.label, requiredRoomType: room || null,
      });
      if (result.ok) toast.showSuccess("Programme mis à jour", "Affectation enregistrée pour cette classe uniquement.");
      else toast.showError("Affectation impossible", result.error.message);
    } catch {
      toast.showError("Connexion interrompue", "Vérifiez le programme avant de réessayer.");
    } finally { setBusy(false); }
  }
  return <>
    <label>Enseignant imposé<select className={field} value={teacher?.id ?? ""} onChange={e => setTeacherId(e.target.value)}>
      <option value="">Choisir…</option>
      {teachers.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
    </select></label>
    <label>Salle obligatoire<select className={field} value={room} onChange={e => setRoom(e.target.value)}>
      <option value="">Sans exigence de type</option>
      {ROOM_TYPES.map(r => <option key={r} value={r}>{labels[r]} ({rooms.filter(s => s.isActive && s.roomType === r).length})</option>)}
    </select></label>
    <div className="col-span-full flex flex-wrap items-center gap-3">
      <Button size="sm" disabled={!changed || !teacher} onClick={save}>Enregistrer dans le programme</Button>
      {room && !rooms.some(s => s.isActive && s.roomType === room) &&
        <span role="alert">Aucune salle active de ce type. Ajoutez-en une avant la génération.</span>}
    </div>
  </>;
}
