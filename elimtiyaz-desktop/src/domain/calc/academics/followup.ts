import { belongsToClass } from "./continuity";
import type { AcademicClass, Assessment, ClassSubject, Subject, SubjectConfiguration } from "../../model/academic";
import type { Student } from "../../model/student";
import { evaluateStudentTermPerformance } from "./gpa";
import { resolveSubjectConfiguration } from "./subject-config";

export const terms = ["T1","T2","T3"] as const;
export const cellKey = (student: string, subject = "", index = -1) =>
  JSON.stringify([student, subject, index]);

// One catalogue for class review, grade entry and the annual register.
export function gradeCourses(cls: AcademicClass | null | undefined, assignments: readonly ClassSubject[],
  subjects: readonly Subject[], configs: readonly SubjectConfiguration[]) {
  if (!cls) return [];
  const assigned = assignments.filter(a => a.classId === cls.id);
  const catalog = subjects.filter(s => s.tenantId === cls.tenantId);
  const configured = catalog.filter(s => configs.some(c => c.isActive && c.subjectId === s.id &&
    c.academicLevelId === cls.academicLevelId && c.academicYearId === cls.academicYearId &&
    (c.direction === "general" || c.direction === cls.filiereCode)));
  const level = catalog.filter(s => s.level === cls.level);
  const selected = assigned.length ? catalog.filter(s => assigned.some(a => a.subjectId === s.id))
    : configured.length ? configured : level.length ? level : catalog;
  return selected.map(s => courseDetails(cls,s,assigned,configs));
}

function courseDetails(cls: AcademicClass, s: Subject, assignments: readonly ClassSubject[],
  configs: readonly SubjectConfiguration[]) {
  const a = assignments.find(a => a.subjectId === s.id);
  const config = resolveSubjectConfiguration({
    subject: s, configurations: configs, academicLevelId: cls.academicLevelId,
    academicYearId: cls.academicYearId, direction: cls.filiereCode || "general",
  });
  return { ...s, teacher: a?.teacherName, hours: a?.weeklyHours ?? config.weeklyHours,
    coefficient: config.coefficient, editable: true };
}

export function buildRegister(cls: AcademicClass, students: readonly Student[],
  assignments: readonly ClassSubject[], subjects: readonly Subject[],
  configs: readonly SubjectConfiguration[], assessments: readonly Assessment[]) {
  const catalog = subjects.filter(s => s.tenantId === cls.tenantId);
  const applicable = configs.filter(c => c.tenantId === cls.tenantId);
  const assigned = assignments.filter(a => a.classId === cls.id);
  const grades = assessments.filter(a => a.classId === cls.id && a.academicYear === cls.academicYear);
  const relevant = new Set([...assigned.map(a => a.subjectId), ...grades.map(g => g.subjectId)]);
  const courses = gradeCourses(cls,assigned,catalog,applicable);
  for (const s of catalog) {
    if (relevant.has(s.id) && !courses.some(c => c.id === s.id))
      courses.push({...courseDetails(cls,s,assigned,applicable),editable:false});
  }
  const rows = students.filter(s => belongsToClass(s, cls)).map(s => {
    const own = grades.filter(g => g.studentId === s.id);
    return {
      id: s.id, name: s.displayName || [s.firstName, s.lastName].join(" "), code: s.code,
      results: terms.map(term => {
        const records = own.filter(g => g.term === term);
        const performance = evaluateStudentTermPerformance(s.id, records, catalog, applicable, undefined, {...cls, direction:cls.filiereCode || "general"});
        return { term, records, average: performance.gpa, marks: new Map(records.map(g => [g.subjectId, g.subjectAverage])) };
      }),
    };
  });
  return { cls, rows, courses, missing: [...relevant].filter(id => !courses.some(s => s.id === id)).length };
}
export type SchoolRegister = ReturnType<typeof buildRegister>;
