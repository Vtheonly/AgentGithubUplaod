/** The single academic-input projection for both timetable repositories. */
import type { AcademicClass, ClassSubject, Subject } from "../../model/academic";
import type { TimetableProblem, RoomType } from "../../model/timetable";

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
