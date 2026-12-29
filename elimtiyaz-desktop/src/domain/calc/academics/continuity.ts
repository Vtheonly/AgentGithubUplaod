import type { AcademicClass, AcademicHistoryEntry, Assessment } from "../../model/academic";
import type { GradeLevel, Student } from "../../model/student";
import { trackCompatible } from "../../model/filiere";
import { getNextGradeProgression } from "./promotion";
import { nextSchoolYearCode } from "./school-year";

export function acceptsRegistration(c: AcademicClass, yearId: string | null, grade: GradeLevel,
  stream?: string | null, specialty?: string | null) {
  return !!yearId && c.academicYearId === yearId && c.isActive && c.gradeCode === grade &&
    trackCompatible(stream, specialty, c.filiereCode, c.specialiteCode, grade);
}

// History is authoritative for completed years. A provisional placement or an
// expected grade is never itself a registration or a new student identity.
export function schoolPath(student: Student, cls?: AcademicClass | null) {
  const path = new Map<string, {
    year: string; grade: GradeLevel; section: string | null;
    history?: AcademicHistoryEntry; expected?: boolean;
  }>();
  if (cls && cls.id === student.classId && cls.academicYear) {
    path.set(cls.academicYear, {year:cls.academicYear, grade:cls.gradeCode, section:cls.name});
  }
  const history = [...(student.academicHistory ?? [])].sort((a,b) => a.academicYear.localeCompare(b.academicYear));
  for (const h of history) {
    path.set(h.academicYear, {year:h.academicYear, grade:h.gradeCode, section:h.className ??
      (cls?.id === h.classId && cls?.academicYear === h.academicYear ? cls.name : null), history:h});
  }
  const last = history.at(-1);
  if (last && student.status === "active") {
    const next = nextSchoolYearCode(last.academicYear);
    const grade = last.decision === "promoted" ? getNextGradeProgression(last.gradeCode).nextGradeCode :
      last.decision === "repeated" ? last.gradeCode : null;
    if (next && grade && !path.has(next) && (!cls || cls.academicYear < next)) {
      path.set(next,{year:next,grade,section:null,expected:true});
    }
  }
  return [...path.values()].sort((a,b) => a.year.localeCompare(b.year));
}

export function pupilYearMarks(records: readonly Assessment[], studentId: string, year: string) {
  return records.filter(a => a.studentId === studentId && a.academicYear === year);
}

export function belongsToClass(s: Student, cls: AcademicClass) {
  return s.tenantId === cls.tenantId && (s.classId === cls.id ||
    !!s.academicHistory?.some(h => h.classId === cls.id && h.academicYear === cls.academicYear));
}
