/** The single academic-input projection for both timetable repositories. */
import type { AcademicClass, ClassSubject, Subject } from "../../model/academic";
import type { Room, RoomType, TimetableConfiguration, TimetableProblem } from "../../model/timetable";
import { timetableInputViolations } from "./constraints";

type ClassInput = Pick<AcademicClass, "id" | "code" | "name" | "capacity" | "enrolledCount">;
type AssignmentInput = Pick<ClassSubject, "classId" | "subjectId" | "teacherId" | "weeklyHours" | "consecutivePeriods" | "requiredRoomType">;

export function timetableAcademicInputs(input: {
  classes: readonly ClassInput[];
  assignments: readonly AssignmentInput[];
  subjects: readonly Pick<Subject, "id" | "name">[];
  teachers: readonly { id: string; name: string }[];
}): Pick<TimetableProblem, "classes" | "teachers" | "requirements" | "lockedEntries"> {
  const classes = new Map(input.classes.map(c => [c.id, c]));
  const subjects = new Map(input.subjects.map(s => [s.id, s.name]));
  const teachers = new Map(input.teachers.map(t => [t.id, t.name]));
  return {
    classes: input.classes.map(c => ({ id: c.id, code: c.code, name: c.name, capacity: c.capacity })),
    teachers: input.teachers,
    requirements: input.assignments.filter(a => classes.has(a.classId)).map(a => {
      const cls = classes.get(a.classId)!;
      return {
        classId: a.classId, subjectId: a.subjectId, teacherId: a.teacherId,
        weeklyHours: a.weeklyHours, consecutivePeriods: a.consecutivePeriods ?? 1,
        requiredRoomType: (a.requiredRoomType ?? null) as RoomType | null,
        className: cls.name || cls.code, subjectName: subjects.get(a.subjectId) ?? "Matière non renseignée",
        teacherName: a.teacherId ? teachers.get(a.teacherId) ?? null : null,
        // Existing students occupy seats, not the class's theoretical maximum.
        // A future class with no roster retains its planned capacity conservatively.
        classSize: cls.enrolledCount > 0 ? cls.enrolledCount : cls.capacity,
      };
    }),
    lockedEntries: [],
  };
}

/* ── SCHED-117: the canonical timetable preparation summary ───────────── */

/** Per-class setup readiness (plain values — no ids leak into the UI). */
export interface TimetablePreparationClassStatus {
  readonly classId: string;
  /** The class's display name (name, else code) — clerk-facing. */
  readonly className: string;
  /** The class has at least one requirement (a program row exists). */
  readonly hasProgram: boolean;
  /** Has a program AND no input violation references the class. */
  readonly ready: boolean;
}

/**
 * The ONE preparation-KPI derivation (SCHED-117): the year-drawer readiness
 * tiles and the timetable empty state consume THIS, never a parallel
 * computation. It is assembled from the SAME requirement projection
 * (`timetableAcademicInputs`) and evaluated with the SAME input-violation
 * predicates (`timetableInputViolations`) the generation gates use — a
 * class is `ready` exactly when the generation would not refuse on its
 * curriculum/teacher/hours axes.
 *
 * `configuration === null` (a year with no active grid yet) skips ONLY the
 * representability axis — see `timetableInputViolations`; the generation
 * path itself refuses a missing configuration before any placement.
 */
export interface TimetablePreparationSummary {
  readonly classesTotal: number;
  readonly classesWithProgram: number;
  readonly classesReady: number;
  readonly assignmentsMissingTeacher: number;
  readonly assignmentsHoursNotRepresentable: number;
  readonly activeRooms: number;
  readonly curriculumMissing: boolean;
  readonly roomsMissing: boolean;
  readonly configurationMissing: boolean;
  readonly perClass: readonly TimetablePreparationClassStatus[];
}

export function timetablePreparationSummary(input: {
  classes: readonly ClassInput[];
  assignments: readonly AssignmentInput[];
  subjects: readonly Pick<Subject, "id" | "name">[];
  teachers: readonly { id: string; name: string }[];
  rooms: readonly Room[];
  configuration: TimetableConfiguration | null;
}): TimetablePreparationSummary {
  const base = timetableAcademicInputs({
    classes: input.classes,
    assignments: input.assignments,
    subjects: input.subjects,
    teachers: input.teachers,
  });
  const violations = timetableInputViolations({
    classes: base.classes,
    teachers: base.teachers,
    requirements: base.requirements,
    rooms: input.rooms,
    constraints: [],
    lockedEntries: base.lockedEntries,
    configuration: input.configuration,
  });

  const blockedClasses = new Set<string>();
  let assignmentsMissingTeacher = 0;
  let assignmentsHoursNotRepresentable = 0;
  for (const v of violations) {
    if (v.kind === "teacher_missing") assignmentsMissingTeacher += 1;
    else if (v.kind === "weekly_hours_not_representable") assignmentsHoursNotRepresentable += 1;
    else continue;
    if (typeof v.refs.classId === "string") blockedClasses.add(v.refs.classId);
  }

  const programClassIds = new Set(base.requirements.map(r => r.classId));
  const perClass: TimetablePreparationClassStatus[] = base.classes.map(c => ({
    classId: c.id,
    className: c.name || c.code,
    hasProgram: programClassIds.has(c.id),
    ready: programClassIds.has(c.id) && !blockedClasses.has(c.id),
  }));
  const activeRooms = input.rooms.filter(r => r.isActive).length;

  return {
    classesTotal: perClass.length,
    classesWithProgram: perClass.filter(c => c.hasProgram).length,
    classesReady: perClass.filter(c => c.ready).length,
    assignmentsMissingTeacher,
    assignmentsHoursNotRepresentable,
    activeRooms,
    curriculumMissing: base.requirements.length === 0,
    roomsMissing: activeRooms === 0,
    configurationMissing: input.configuration == null,
    perClass,
  };
}
