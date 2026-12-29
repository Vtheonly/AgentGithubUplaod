import type { AcademicClass, Assessment, ClassSubject, Subject, SubjectConfiguration } from "../../model/academic";
import type { Student } from "../../model/student";
import { evaluateStudentTermPerformance } from "./gpa";
import { resolveSubjectConfiguration } from "./subject-config";

export const terms = ["T1","T2","T3"] as const;
export const cellKey = (student: string, subject = "", index = -1) =>
  JSON.stringify([student, subject, index]);

export function buildRegister(cls: AcademicClass, students: readonly Student[],
  assignments: readonly ClassSubject[], subjects: readonly Subject[],
  configs: readonly SubjectConfiguration[], assessments: readonly Assessment[]) {
  const catalog = subjects.filter(s => s.tenantId === cls.tenantId);
  const applicable = configs.filter(c => c.tenantId === cls.tenantId && c.direction === "general");
  const assigned = assignments.filter(a => a.classId === cls.id);
  const grades = assessments.filter(a => a.classId === cls.id && a.academicYear === cls.academicYear);
  const relevant = new Set([...assigned.map(a => a.subjectId), ...grades.map(g => g.subjectId)]);
  if (!assigned.length) {
    for (const c of applicable) {
      if (c.isActive && c.academicLevelId === cls.academicLevelId && c.academicYearId === cls.academicYearId)
        relevant.add(c.subjectId);
    }
  }
  const courses = catalog.filter(s => relevant.has(s.id)).map(s => {
    const a = assigned.find(a => a.subjectId === s.id);
    const config = resolveSubjectConfiguration({
      subject: s, configurations: applicable, academicLevelId: cls.academicLevelId,
      academicYearId: cls.academicYearId,
    });
    return { ...s, teacher: a?.teacherName, hours: a?.weeklyHours ?? config.weeklyHours, coefficient: config.coefficient };
  });
  const rows = students.filter(s => s.classId === cls.id && s.tenantId === cls.tenantId).map(s => {
    const own = grades.filter(g => g.studentId === s.id);
    return {
      id: s.id, name: s.displayName || [s.firstName, s.lastName].join(" "), code: s.code,
      results: terms.map(term => {
        const records = own.filter(g => g.term === term);
        const performance = evaluateStudentTermPerformance(s.id, records, catalog, applicable, undefined, cls);
        return { term, average: performance.gpa, marks: new Map(records.map(g => [g.subjectId, g.subjectAverage])) };
      }),
    };
  });
  return { cls, rows, courses, missing: [...relevant].filter(id => !courses.some(s => s.id === id)).length };
}
export type SchoolRegister = ReturnType<typeof buildRegister>;
