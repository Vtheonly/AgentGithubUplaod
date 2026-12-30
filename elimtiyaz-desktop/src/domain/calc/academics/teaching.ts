import type { AcademicClass, ClassSubject, Subject, SubjectConfiguration } from "../../model/academic";
import type { Personnel } from "../../model/personnel";
import type { Teacher, TeacherStatus } from "../../model/teacher";
import { resolveSubjectConfiguration } from "./subject-config";

export function isTeachingStaff(p: Personnel) {
  return p.staffCategory === "teacher" || p.roleId === "teacher";
}

export function activeTeachingStaff(p: Personnel) {
  return isTeachingStaff(p) && p.status === "active";
}

// The online adapter projects a single personnel row (id === personnelId).
// Local profiles can have distinct IDs and statuses in successive years.
export function teacherDirectory(personnel: readonly Personnel[], teachers: readonly Teacher[], yearId?: string | null) {
  const profiles = new Map<string, Teacher>();
  for (const t of teachers) {
    if (t.id === t.personnelId || t.academicYearId === yearId) {
      if (!profiles.has(t.personnelId) || t.academicYearId === yearId) profiles.set(t.personnelId, t);
    }
  }
  const staff = new Map(personnel.map(p => [p.id, p]));
  const ids = new Set([...personnel.filter(isTeachingStaff).map(p => p.id), ...profiles.keys()]);
  return Array.from(ids, id => {
    const p = staff.get(id);
    const t = profiles.get(id);
    const status: TeacherStatus = p && p.status !== "active"
      ? p.status === "on_leave" ? "on_leave" : "inactive"
      : t?.status ?? "active";
    const firstName = p?.firstName ?? t?.firstName ?? "";
    const lastName = p?.lastName ?? t?.lastName ?? "";
    return {
      id, profileId: t?.id, firstName, lastName, name: (firstName + " " + lastName).trim(),
      code: t?.code ?? "", position: p?.position || "Enseignant", status,
      maxWeeklyHours: t?.maxWeeklyHours ?? p?.weeklyHoursTarget ?? 0,
    };
  }).sort((a,b) => a.name.localeCompare(b.name, "fr"));
}

export function teachingLoads(directory: ReturnType<typeof teacherDirectory>, classes: readonly AcademicClass[],
  assignments: readonly ClassSubject[], subjects: readonly Subject[]) {
  const groups = new Map(classes.map(c => [c.id, c.name]));
  const names = new Map(subjects.map(s => [s.id, s.name]));
  return directory.map(t => {
    const matches = (id: string | null) => !!id && (id === t.id || id === t.profileId);
    return {
      ...t,
      homeroomClasses: classes.filter(c => matches(c.homeroomTeacherId)).map(c => c.name),
      subjectClasses: assignments.filter(a => groups.has(a.classId) && matches(a.teacherId))
        .map(a => ({ id: a.id, className: groups.get(a.classId), subjectName: names.get(a.subjectId) ?? "Matière indisponible", hours: a.weeklyHours })),
    };
  });
}

export function classProgram(cls: AcademicClass, subjects: readonly Subject[], configurations: readonly SubjectConfiguration[]) {
  return subjects.filter(s => s.isActive).map(subject => ({
    subject,
    ...resolveSubjectConfiguration({subject, configurations, academicLevelId: cls.academicLevelId,
      academicYearId: cls.academicYearId, direction: cls.filiereCode || "general"}),
  })).filter(row => row.source === "configuration" || row.subject.level === cls.level);
}

export function subjectsForYear(yearId: string, classes: readonly AcademicClass[],
  assignments: readonly ClassSubject[], subjects: readonly Subject[], configurations: readonly SubjectConfiguration[]) {
  const groups = new Set(classes.filter(c => c.academicYearId === yearId).map(c => c.id));
  const ids = new Set(configurations.filter(c => c.isActive && c.academicYearId === yearId).map(c => c.subjectId));
  for (const row of assignments) if (groups.has(row.classId)) ids.add(row.subjectId);
  return subjects.filter(s => ids.has(s.id));
}
