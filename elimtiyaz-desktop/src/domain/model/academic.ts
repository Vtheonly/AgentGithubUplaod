import type { AcademicLevel, GradeLevel } from "./student";

export type AcademicCycle = "prescolaire" | "primaire" | "cem" | "lycee";
export type AcademicTerm = "T1" | "T2" | "T3";
export type TermStructure = "semester" | "trimester" | "quarter";

export interface AcademicYear {
  readonly id: string;
  readonly tenantId: string;
  readonly code: string; // e.g. "2025-2026"
  readonly label: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly termStructure: TermStructure;
  readonly isCurrent: boolean;
  readonly isArchived: boolean;
}

export interface AcademicLevelModel {
  readonly id: string;
  readonly tenantId: string;
  readonly cycle: AcademicCycle;
  readonly gradeCode: GradeLevel;
  readonly labelFr: string;
  readonly labelAr: string | null;
  readonly yearNumber: number;
  readonly sortOrder: number;
  readonly isActive: boolean;
}

export interface AcademicClass {
  readonly id: string;
  readonly tenantId: string;
  readonly academicYearId: string;
  readonly academicLevelId: string;
  readonly code: string; // e.g. "CLS-3AP-B"
  readonly name: string; // e.g. "3ème AP - Section B"
  readonly gradeCode: GradeLevel;
  /** T-401: the class's academic stream (null/absent = untagged/general). */
  readonly filiereCode?: string | null;
  /** T-401: the class's spécialité (null/absent = none). */
  readonly specialiteCode?: string | null;
  readonly level: AcademicLevel;
  readonly gradeYear: number;
  readonly section: string; // e.g. "Section B"
  readonly room: string | null;
  /** Maximum student capacity. `null` = unlimited. */
  readonly capacity: number | null;
  readonly enrolledCount: number;
  readonly homeroomTeacherId: string | null;
  readonly homeroomTeacherName: string | null;
  readonly notes: string | null; // Custom notes/observations per class
  readonly academicYear: string;
  readonly isActive: boolean;
}

export interface Subject {
  readonly id: string;
  readonly tenantId: string;
  readonly code: string;
  readonly name: string;
  readonly nameAr: string | null;
  /**
   * T-407 (ADR-018): NULL on catalog IDENTITY rows — the subject is
   * configured per level/year/direction via subject_configurations; the
   * legacy cycle column is context, not identity, and is NOT authoritative
   * once a configuration row exists.
   */
  readonly cycle: AcademicCycle | null;
  readonly level: AcademicLevel;
  readonly coefficient: number;
  readonly passingGrade: number;
  readonly isExtracurricular: boolean;
  readonly isActive: boolean;
  /**
   * FK → Teacher (the primary teacher for this subject).
   *
   * Per user spec: "Every subject (matière) must be assigned to a teacher."
   * This is the PRIMARY teacher; additional qualified teachers are linked
   * via TeacherSubjectAssignment.
   *
   * NOTE: This references the Teacher entity (which references Person/Account),
   * NOT the account directly. Nullable during creation but must be assigned
   * before the subject can be activated.
   */
  readonly teacherId: string | null;
  /** Denormalized teacher display name (read from Teacher→Personnel at assignment). */
  readonly teacherName: string | null;
  /**
   * FK → AcademicYear. Root context.
   * Subjects are scoped per academic year so the catalog can evolve
   * (new subjects added, old ones retired) without affecting historical data.
   */
  readonly academicYearId: string;
  readonly academicYearCode: string;
}

export interface ClassSubject {
  readonly id: string;
  readonly classId: string;
  readonly subjectId: string;
  readonly teacherId: string | null;
  readonly teacherName: string | null;
  readonly weeklyHours: number;
  readonly coefficient: number;
  /** T-404 (0109 §6): consecutive-period blocks (double-period labs). Default 1. */
  readonly consecutivePeriods?: number;
  /** T-404 (0109 §6): required room type for this subject in this class. */
  readonly requiredRoomType?: string | null;
}

/**
 * The component-weight recipe of a subject's term average (ADR-018).
 * Each weight ≥ 0; a 0-weight component does not participate. The sum
 * must be > 0. `cc` is the contrôle continu (المراقبة المستمرة) weight —
 * the continuous-assessment mark that Algerian term averages are built
 * from; it counts toward the official GPA exactly like any other
 * component when its weight is positive.
 */
export interface GradingRecipe {
  readonly devoir1: number;
  readonly devoir2: number;
  readonly examen: number;
  readonly cc: number;
}

/**
 * The DEFAULT recipe — bit-identical to the historical (D1 + D2 + 2×Ex) / 4
 * engine (cc weight 0 = excluded). Matches the SQL default of
 * `subject_configurations.grading_recipe` (migration 0094) and the
 * `assessments.coefficient_*` snapshot defaults (migrations 0041/0094).
 */
export const DEFAULT_GRADING_RECIPE: GradingRecipe = {
  devoir1: 1,
  devoir2: 1,
  examen: 2,
  cc: 0,
};

/**
 * A context-specific subject configuration (ADR-018 / MATIERE-500):
 * ONE row per (subject, academic year, academic level, direction) —
 * "Mathematics in 5AP, 2026-2027, general direction". This is where the
 * coefficient, the per-bulletin subject code, the passing grade, the
 * extracurricular flag and the grading recipe LIVE. The `subjects` table
 * carries the subject's IDENTITY (code + names); these rows carry the
 * context. Coefficient changes here never rewrite historical results —
 * assessment rows snapshot the resolution at entry.
 */
export interface SubjectConfiguration {
  readonly id: string;
  readonly tenantId: string;
  readonly subjectId: string;
  readonly academicYearId: string;
  readonly academicLevelId: string;
  /** Filière / شعبة — 'general' until classes carry a real direction. */
  readonly direction: string;
  /** The coefficient of the subject in THIS context. */
  readonly coefficient: number;
  /** Per-bulletin identifier for this context; falls back to Subject.code. */
  readonly subjectCode: string | null;
  readonly passingGrade: number;
  /** Whether the subject counts toward the official GPA in THIS context. */
  readonly isExtracurricular: boolean;
  readonly gradingRecipe: GradingRecipe;
  readonly weeklyHours: number | null;
  readonly isActive: boolean;
}

export interface Assessment {
  readonly id: string;
  readonly studentId: string;
  readonly classId: string;
  readonly subjectId: string;
  readonly term: AcademicTerm;
  readonly academicYear: string;
  readonly devoir1: number | null;
  readonly devoir2: number | null;
  readonly examen: number | null;
  /**
   * Contrôle continu (المراقبة المستمرة) — the continuous-assessment mark
   * (0-20), participating in the subject average only when the resolved
   * recipe gives it a positive weight (ADR-018). `null` = not entered.
   */
  readonly cc: number | null;
  readonly subjectAverage: number | null;
  /** The subject coefficient SNAPSHOT at entry — never retroactively
   * rewritten (ADR-018 §3: configs change, history does not). */
  readonly coefficient: number;
  /** The component-weight snapshot at entry. */
  readonly coefficientDevoir1: number;
  readonly coefficientDevoir2: number;
  readonly coefficientExamen: number;
  readonly coefficientCc: number;
  readonly enteredBy: string;
  readonly enteredAt: string;
}

export type AttendanceStatus =
  | "present"
  | "absent_excused"
  | "absent_unexcused"
  | "late";
export type AttendanceSession = "morning" | "afternoon" | "both";

export interface AttendanceRecord {
  readonly id: string;
  readonly studentId: string;
  readonly classId: string;
  readonly date: string;
  readonly session: AttendanceSession;
  readonly status: AttendanceStatus;
  /**
   * VAULT §09.01 — arrival time logged when status = "late" ("Tapping LATE
   * opens an inline time selector to log the arrival time"). Mirrors the
   * backend `attendance_records.arrival_time` column (migration 0004).
   */
  readonly arrivalTime?: string | null;
  readonly note: string | null;
  readonly recordedBy: string;
  readonly recordedAt: string;
  readonly syncedAt: string | null;
  /**
   * T-040 (ATT-101): the parent-submitted absence-justification workflow
   * (columns added by migration 0043). The 4-state loop is
   * none → submitted → accepted/rejected — parents submit from the web
   * portal, staff review from THIS desktop app (observeJustifications +
   * reviewJustification on AttendanceRepository).
   */
  readonly justificationStatus?: JustificationStatus;
  readonly justificationNote?: string | null;
  readonly justificationPath?: string | null;
  readonly justificationDriveLink?: string | null;
  readonly justificationReviewedBy?: string | null;
  readonly justificationReviewedAt?: string | null;
}

/** T-040: the 4-state justification workflow (migration 0043 check constraint). */
export type JustificationStatus = "none" | "submitted" | "accepted" | "rejected";

export interface Homework {
  readonly id: string;
  readonly classId: string;
  readonly subjectId: string;
  readonly subjectName: string;
  readonly teacherId: string;
  readonly teacherName: string;
  readonly title: string;
  readonly description: string;
  readonly dueDate: string;
  readonly attachments: readonly string[];
  readonly academicYear: string;
  readonly createdAt: string;
  readonly pushedAt: string | null;
  readonly acknowledgedCount: number;
}

export type PromotionDecision =
  | "promoted"
  | "repeated"
  | "graduated"
  | "transferred";

export interface AcademicHistoryEntry {
  readonly id?: string;
  readonly studentId: string;
  readonly academicYear: string;
  readonly cycle: AcademicCycle;
  readonly level: AcademicLevel;
  readonly gradeCode: GradeLevel;
  readonly gradeYear: number;
  readonly classId: string | null;
  readonly className: string | null;
  readonly gpa: number | null;
  readonly rank: number | null;
  readonly decision: PromotionDecision;
  readonly narrative: string | null;
  /** T-401: the classification in force during the archived year (stamped by execute_batch_promotion). */
  readonly filiereCode?: string | null;
  /** T-401: the spécialité in force during the archived year. */
  readonly specialiteCode?: string | null;
  readonly recordedAt?: string;
}

export const ATTENDANCE_STATUS_LABELS_FR: Record<AttendanceStatus, string> = {
  present: "Présent",
  absent_excused: "Absence excusée",
  absent_unexcused: "Absence non excusée",
  late: "Retard",
};

export const ATTENDANCE_STATUS_SHORT: Record<AttendanceStatus, string> = {
  present: "P",
  absent_excused: "AE",
  absent_unexcused: "AN",
  late: "R",
};

export const SESSION_LABELS_FR: Record<AttendanceSession, string> = {
  morning: "Matin",
  afternoon: "Après-midi",
  both: "Les deux",
};

export const PROMOTION_DECISION_LABELS_FR: Record<PromotionDecision, string> = {
  promoted: "Promu(e)",
  repeated: "Redouble",
  graduated: "Diplômé(e)",
  transferred: "Transféré(e)",
};

export const DEFAULT_PASSING_GRADE = 10.0;

/**
 * Canonical subject average — (D1 + D2 + 2×Ex) / 4.
 *
 * CANONICAL RULES (cross-platform equivalence):
 * 1. The average is only computable when ALL THREE marks are non-null.
 *    This matches the SQL trigger `compute_grade_subject_average()` (the
 *    persistence-layer authority). The previous coerce-nulls-to-0 rule
 *    deflated partial assessments and diverged from the backend.
 * 2. Rounded to 2 decimals via integer-scaled math — bit-identical to
 *    PostgreSQL's ROUND(numeric, 2) and the Android engine at .xx5
 *    boundaries.
 */
export function computeSubjectAverage(
  devoir1: number | null,
  devoir2: number | null,
  examen: number | null,
): number | null {
  if (devoir1 == null || devoir2 == null || examen == null) return null;
  const d1c = Math.round(devoir1 * 100);
  const d2c = Math.round(devoir2 * 100);
  const exc = Math.round(examen * 100);
  const avgCents = Math.round((d1c + d2c + 2 * exc) / 4);
  return avgCents / 100;
}

/**
 * Canonical coefficient-weighted GPA.
 *
 * CANONICAL RULES (cross-platform equivalence):
 * 1. Extracurricular modules are EXCLUDED (matches SQL
 *    fn_calculate_student_term_gpa's `s.is_extracurricular = FALSE`).
 * 2. Assessments without a computable subject average are skipped.
 * 3. Integer-scaled math (centi-averages × centi-coefficients): products are
 *    exact integers, and the final division is exact whenever the true
 *    quotient is k + 0.5 — so Math.round gives decimal half-up,
 *    bit-identical to PostgreSQL ROUND(numeric, 2) and the Android engine.
 */
export function computeOverallGpa(
  assessments: ReadonlyArray<{
    subjectAverage: number | null;
    coefficient: number;
    isExtracurricular?: boolean;
  }>,
): number | null {
  let weightedSumCents = 0; // Σ(avg_cents × coef_cents)
  let totalCoefCents = 0;

  for (const a of assessments) {
    if (a.subjectAverage == null || a.isExtracurricular) continue;
    const avgCents = Math.round(a.subjectAverage * 100);
    const coefCents = Math.round(a.coefficient * 100);
    weightedSumCents += avgCents * coefCents;
    totalCoefCents += coefCents;
  }

  if (totalCoefCents === 0) return null;
  return Math.round(weightedSumCents / totalCoefCents) / 100;
}

export function isPassing(
  gpa: number,
  passingGrade = DEFAULT_PASSING_GRADE,
): boolean {
  return gpa >= passingGrade;
}

export function validateScore(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 20;
}

export function calculateAttendanceRate(
  records: readonly AttendanceRecord[],
): number {
  if (records.length === 0) return 1.0;
  const presentCount = records.filter(
    (r) => r.status === "present" || r.status === "late",
  ).length;
  return Number((presentCount / records.length).toFixed(2));
}
