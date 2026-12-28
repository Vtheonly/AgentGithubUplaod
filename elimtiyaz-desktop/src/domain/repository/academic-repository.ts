import type { Result } from "../../core/result";
import type { Observable } from "./repository";
import type {
  AcademicClass,
  Subject,
  SubjectConfiguration,
  ClassSubject,
  Assessment,
  AttendanceRecord,
  AttendanceSession,
  AttendanceStatus,
  Homework,
  AcademicYear,
  AcademicLevelModel,
} from "../model/academic";
import type { Student, AcademicLevel, GradeLevel } from "../model/student";
import type { PromotionCandidate } from "../calc/academics/promotion";
import type {
  CreateSchoolYearInput,
  UpdateSchoolYearInput,
} from "../calc/academics/school-year";
import type {
  PromotionCycle,
  PromotionCycleClass,
  PromotionClassConfirmResult,
} from "../model/promotion-cycle";
import type {
  GenerateCandidatesResult,
  ReEnrollmentDecisionInput,
  ReEnrollmentList,
  ReEnrollStudentInput,
  ReEnrollStudentResult,
} from "../model/re-enrollment";

/**
 * Academic Year repository — full lifecycle management (plan §05.05).
 *
 * Operations:
 *   - create / update / archive / restore / delete
 *   - set current year (only one current at a time)
 *
 * CRITICAL FINANCE ISOLATION:
 *   School year operations MUST NOT recalculate, modify, or otherwise touch
 *   financial records. The only finance-visible side effect of changing the
 *   current year is via the enrollment repository (tuition pricing reads the
 *   current year for default installment template) — and that is the
 *   enrollment repository's responsibility, not the school year repository's.
 */
export interface AcademicYearRepository {
  observeAll(): Observable<AcademicYear[]>;
  observeById(id: string): Observable<AcademicYear | null>;
  getCurrentYear(): Promise<Result<AcademicYear>>;
  getYearByCode(code: string): Promise<Result<AcademicYear | null>>;
  setCurrentYear(id: string, actorId: string, actorName: string): Promise<Result<AcademicYear>>;
  createAcademicYear(input: CreateSchoolYearInput, actorId: string, actorName: string): Promise<Result<AcademicYear>>;
  updateAcademicYear(id: string, input: UpdateSchoolYearInput, actorId: string, actorName: string): Promise<Result<AcademicYear>>;
  archiveAcademicYear(id: string, actorId: string, actorName: string): Promise<Result<AcademicYear>>;
  restoreAcademicYear(id: string, actorId: string, actorName: string): Promise<Result<AcademicYear>>;
  /**
   * Hard-delete a school year. Only allowed when:
   *   - It is not the current year
   *   - It has no classes (active or archived)
   *   - It has no students enrolled
   */
  deleteAcademicYear(id: string, actorId: string, actorName: string): Promise<Result<void>>;
}

export interface AcademicLevelRepository {
  observeAll(): Observable<AcademicLevelModel[]>;
  getByGradeCode(gradeCode: GradeLevel): Promise<Result<AcademicLevelModel | null>>;
}

export interface ClassRepository {
  observe(): Observable<AcademicClass[]>;
  observeByLevel(level: AcademicLevel): Observable<AcademicClass[]>;
  observeById(id: string): Observable<AcademicClass | null>;
  createClass(input: Omit<AcademicClass, "id" | "tenantId" | "enrolledCount" | "isActive">): Promise<Result<AcademicClass>>;
  updateClass(id: string, updates: Partial<AcademicClass>): Promise<Result<AcademicClass>>;
  deleteClass(id: string): Promise<Result<void>>;
}

export interface SubjectRepository {
  observe(): Observable<Subject[]>;
  observeByLevel(level: AcademicLevel): Observable<Subject[]>;
  observeByClass(classId: string): Observable<ClassSubject[]>;
  /**
   * SCHED-117: the tenant-wide class-subject assignments stream — the SAME
   * store `observeByClass` filters per class. The preparation KPIs (the
   * year-drawer readiness tiles, the timetable empty state) read the whole
   * year's curriculum through it and `timetablePreparationSummary`, never a
   * parallel read path.
   */
  observeAllClassSubjects(): Observable<ClassSubject[]>;
  assignSubjectToClass(input: Omit<ClassSubject, "id">): Promise<Result<ClassSubject>>;
  updateAssignmentResources(
    previous: ClassSubject,
    resources: Pick<ClassSubject, "teacherId" | "teacherName" | "requiredRoomType">,
  ): Promise<Result<ClassSubject>>;
  removeSubjectFromClass(id: string): Promise<Result<void>>;
  createSubject(input: Omit<Subject, "id" | "tenantId">): Promise<Result<Subject>>;
  updateSubject(id: string, updates: Partial<Omit<Subject, "id" | "tenantId">>): Promise<Result<Subject>>;
  archiveSubject(id: string): Promise<Result<void>>;
  /**
   * T-345 (MATIERE-500 / ADR-018): the context-specific subject
   * configurations (subject × year × level × direction). The single
   * source every surface resolves coefficients/recipes through —
   * `resolveSubjectConfiguration` (domain/calc/academics/subject-config).
   */
  observeConfigurations(): Observable<SubjectConfiguration[]>;
  /**
   * Create or update ONE configuration row. Coefficient changes are
   * NON-RETROACTIVE: assessment rows keep their entry-time snapshots
   * (ADR-018 §3).
   */
  upsertSubjectConfiguration(
    input: Omit<SubjectConfiguration, "id" | "tenantId"> & { id?: string },
  ): Promise<Result<SubjectConfiguration>>;
}

/**
 * T-345 (ADR-018): the grade-entry write input. The cc mark and the
 * component-weight snapshots are OPTIONAL so every pre-0094 caller keeps
 * compiling byte-identically (defaults: cc null, weights 1/1/2/0 — the
 * historical recipe). The UI resolves them through
 * `resolveSubjectConfiguration` before writing, so new rows snapshot the
 * configuration in force at entry.
 */
export type GradeEntryInput = Omit<
  Assessment,
  "id" | "subjectAverage" | "enteredAt" |
  "cc" | "coefficientDevoir1" | "coefficientDevoir2" |
  "coefficientExamen" | "coefficientCc"
> & {
  cc?: number | null;
  coefficientDevoir1?: number;
  coefficientDevoir2?: number;
  coefficientExamen?: number;
  coefficientCc?: number;
};

export interface GradeRepository {
  observeForStudent(studentId: string): Observable<Assessment[]>;
  observeForClass(classId: string, academicYear?: string, term?: string): Observable<Assessment[]>;
  /**
   * T-352 (DASH-402): school-wide assessment stream (tenant-scoped) —
   * mirrors repository.ts's GradeRepository.observeAll (the contract is
   * declared in both modules; keep them in lockstep).
   */
  observeAll(academicYear?: string, term?: string): Observable<Assessment[]>;
  enterGrade(input: GradeEntryInput): Promise<Result<Assessment>>;
  enterGradesBatch(inputs: ReadonlyArray<GradeEntryInput>): Promise<Result<Assessment[]>>;
}

export interface AttendanceRepository {
  observeByClass(classId: string, date: string): Observable<AttendanceRecord[]>;
  /**
   * Observe attendance for a class over a date range [from, to] (inclusive).
   * FIX: the class attendance tab claimed "7 derniers jours" but only ever
   * queried a single day.
   */
  observeByClassRange(classId: string, from: string, to: string): Observable<AttendanceRecord[]>;
  observeByStudent(studentId: string, fromDate: string, toDate: string): Observable<AttendanceRecord[]>;
  /**
   * T-352 (DASH-402): school-wide attendance stream over [from, to]
   * (tenant-scoped) — mirrors repository.ts's AttendanceRepository.observeAll.
   */
  observeAll(from: string, to: string): Observable<AttendanceRecord[]>;
  recordRollCall(input: {
    classId: string;
    date: string; // YYYY-MM-DD
    session: AttendanceSession;
    statuses: ReadonlyMap<string, AttendanceStatus>;
    recordedBy: string;
  }): Promise<Result<AttendanceRecord[]>>;
  alertAbsences(studentIds: string[]): Promise<Result<void>>;
  /**
   * T-040 (ATT-101): observe records whose justification is in the given
   * workflow state (default: 'submitted' — the staff review queue). The
   * closed feedback loop: parent submits (portal) → staff reviews here →
   * parent sees the outcome.
   */
  observeJustifications(status?: "submitted" | "accepted" | "rejected"): Observable<AttendanceRecord[]>;
  /**
   * T-040 (ATT-101): staff decision on a submitted justification — writes
   * justification_status + justification_reviewed_by/at. Records with NO
   * justification ('none') cannot be reviewed (Err). A previous decision may
   * be overturned (correction path — reviewed_by/at are updated).
   */
  reviewJustification(input: {
    recordId: string;
    decision: "accepted" | "rejected";
    reviewedBy: string;
  }): Promise<Result<AttendanceRecord>>;
}

export interface HomeworkRepository {
  observeForClass(classId: string): Observable<Homework[]>;
  observeByTeacher(teacherId: string): Observable<Homework[]>;
  push(input: {
    classId: string;
    subjectId: string;
    teacherId: string;
    teacherName: string;
    title: string;
    description: string;
    dueDate: string;
    attachments: readonly string[];
  }): Promise<Result<Homework>>;
}

export interface PromotionRepository {
  executeBatchPromotion(input: {
    candidates: readonly { candidate: PromotionCandidate; finalDecision: import("../model/academic").PromotionDecision }[];
    targetAcademicYear: string;
    performedBy: string;
    performedByName: string;
  }): Promise<Result<{ promotedStudents: Student[]; updatedCount: number }>>;
}

/**
 * GRADE-103 (T-502, 2026-10-11): the report-card narrative store.
 *
 * BEFORE: the narrative generator's « Approuver » flow was
 * persistence-HOLLOW — the ONLY write was an audit_logs row
 * (AiNarrativeApproved, 200-char preview), so an approved narrative was
 * unrecoverable the moment the modal closed while the toast promised
 * « Narratif enregistré sur la fiche élève ».
 *
 * The persistence target (the registered decision): a DEDICATED year-keyed
 * table (`student_narratives`, migration 0148) — one narrative per
 * (tenant, student, academic year), upserted in place on re-approval.
 * NOT `student_academic_histories`: that table is the append-only year-end
 * promotion record whose NOT NULL decision fields (cycle / grade_code /
 * grade_year / gpa / decision) would force a fabricated mid-year promotion
 * decision. The promotion flow's own narrative field keeps its year-end
 * semantics untouched.
 */
export interface StudentNarrativeRepository {
  /**
   * Upsert the approved narrative for (student, academicYear). The year is
   * the academic-year CODE (e.g. "2025-2026") — the same key space as
   * `student_academic_histories.academic_year`.
   */
  saveNarrative(input: {
    studentId: string;
    academicYear: string;
    narrative: string;
    approvedBy: string;
    approvedByName: string;
  }): Promise<Result<void>>;

  /** The saved narrative for (student, academicYear), or null when none. */
  getNarrative(studentId: string, academicYear: string): Promise<Result<string | null>>;
}

// ============================================================================
// Class Formation & Student Placement (T-370 / ACAD-500 — the 9ddde68
// "Constitution des Classes & Répartition des Élèves" workflow)
//
// The contract mirrors the canonical server RPC `fn_finalize_class_placements`
// (migration 0096): ONE atomic call that (A) creates the newly drafted
// sections, (B) applies patches to existing sections of the target year,
// (C) assigns students to their target sections, and (D) writes ONE
// `class.placement_finalize` audit entry. The client NEVER creates classes
// or moves students one-by-one on this path — the sequential loop the
// 08f7f13 follow-up shipped was the ACAD-500 defect (draft-ID pointer
// corruption, silent Result swallowing, dropped class patches).
// ============================================================================

/** A new class section drafted in the studio, to be created by the finalize. */
export interface ClassPlacementNewClass {
  /**
   * The studio's temporary draft id (e.g. "draft-cls-…"). The RPC maps it to
   * the real UUID it creates, so student assignments may reference the draft
   * id as their target — the mapping is resolved server-side INSIDE the same
   * transaction (INV-1 of the 9ddde68 spec §7: no orphaned pointers).
   */
  readonly clientDraftId: string;
  /** Deterministic class code, unique within (tenant, academic_year). */
  readonly code: string;
  /** Display name, e.g. "3ème AP - Section B". */
  readonly name: string;
  /** Grade level code, e.g. "3ap" — resolves the academic_level FK. */
  readonly gradeCode: GradeLevel;
  /** Section label, e.g. "Section B" (fallback "A"). */
  readonly section: string;
  /** T-401: the drafted section's academic stream (filières.code; null = untagged/general). */
  readonly filiereCode: string | null;
  /** T-401: the drafted section's spécialité (null = none). */
  readonly specialiteCode: string | null;
  readonly room: string | null;
  readonly capacity: number | null;
  readonly homeroomTeacherId: string | null;
  readonly homeroomTeacherName: string | null;
}

/** A patch to an EXISTING class of the target academic year. */
export interface ClassPlacementClassPatch {
  /** The existing class id (repository id — never a draft id). */
  readonly id: string;
  readonly room?: string | null;
  readonly capacity?: number | null;
  readonly homeroomTeacherId?: string | null;
  readonly homeroomTeacherName?: string | null;
}

/** One student → target-section assignment. */
export interface ClassPlacementStudentAssignment {
  readonly studentId: string;
  /** Target class id — a real id OR a `clientDraftId` of a new class above. */
  readonly targetClassId: string;
  /** The grade the student is placed into (integrity-checked vs the class). */
  readonly gradeLevel: GradeLevel;
  readonly level: AcademicLevel;
  readonly gradeYear: number;
}

export interface FinalizeClassPlacementsInput {
  /** Target year id when known (the RPC also resolves by code). */
  readonly targetAcademicYearId: string | null;
  /** Target year code, e.g. "2026-2027". */
  readonly targetAcademicYearCode: string;
  readonly newClasses: readonly ClassPlacementNewClass[];
  readonly classesToUpdate: readonly ClassPlacementClassPatch[];
  readonly studentAssignments: readonly ClassPlacementStudentAssignment[];
  readonly performedBy: string;
  readonly performedByName: string;
}

export interface FinalizeClassPlacementsResult {
  readonly targetYearId: string;
  readonly createdClassesCount: number;
  readonly updatedClassesCount: number;
  readonly assignedStudentsCount: number;
}

export interface ClassPlacementRepository {
  /**
   * Atomically finalize a placement session: create the new sections, apply
   * the existing-section patches, assign the students, and write ONE audit
   * entry — the whole batch commits or rolls back together. Historical
   * records (academic histories, assessments, attendance) are never touched
   * (INV-1 of the 9ddde68 spec).
   */
  finalizePlacements(
    input: FinalizeClassPlacementsInput,
  ): Promise<Result<FinalizeClassPlacementsResult>>;
}
// ============================================================================
// Promotion Cycles (T-403 / migration 0108 — the human-in-the-loop
// academic-year promotion workflow)
//
// ONE cycle per source academic year; each class is reviewed and confirmed
// ONE AT A TIME through fn_confirm_promotion_cycle_class, which executes the
// decisions through the SAME canonical execute_batch_promotion RPC the batch
// flow uses (ONE business-logic path). The repository contract mirrors the
// 0108 RPCs 1:1 — no client-side promotion business logic lives here.
// ============================================================================

export interface CreatePromotionCycleInput {
  /** The year being completed (e.g. "2026-2027") — must exist in the tenant. */
  readonly sourceAcademicYear: string;
  /** The year being promoted into — defaults to source + 1. */
  readonly targetAcademicYear?: string | null;
  readonly performedBy: string;
  readonly performedByName: string;
}

export interface ConfirmPromotionCycleClassInput {
  readonly cycleId: string;
  readonly classId: string;
  /**
   * The FINAL per-student decisions — the SAME shape execute_batch_promotion
   * receives (built by the canonical buildPromotionReviewQueue + the
   * reviewer's overrides; never a second algorithm).
   */
  readonly decisions: readonly Record<string, unknown>[];
  /** The second-phase ack of the incomplete-notes warning. */
  readonly acknowledgeIncompleteNotes?: boolean;
  readonly performedBy: string;
  readonly performedByName: string;
}

export interface PromotionCycleRepository {
  /** List the tenant's cycles with their aggregated counts. */
  listCycles(): Promise<Result<readonly PromotionCycle[]>>;

  /** The class rows of a cycle (the review worklist). */
  getCycleClasses(cycleId: string): Promise<Result<readonly PromotionCycleClass[]>>;

  /**
   * Create (or return the existing active) cycle for a source year — the
   * contextual "Ouvrir le cycle de promotion" entry points call this with the
   * class's year so every surface converges on ONE cycle per year.
   */
  openOrCreateCycle(input: CreatePromotionCycleInput): Promise<Result<PromotionCycle>>;

  /**
   * Confirm ONE class's decisions (the human-in-the-loop unit). Throws/Errs
   * with the [NOTES_INCOMPLETES] marker when notes are missing and the ack
   * was not given — the caller re-submits with acknowledgeIncompleteNotes
   * after the user confirms the warning.
   */
  confirmClass(input: ConfirmPromotionCycleClassInput): Promise<Result<PromotionClassConfirmResult>>;

  /** Reopen a processed class while the cycle is not completed. */
  reopenClass(
    cycleId: string,
    classId: string,
    reason: string | null,
    performedBy: string,
    performedByName: string,
  ): Promise<Result<void>>;

  /** Complete the whole cycle (refused while classes remain unprocessed). */
  completeCycle(cycleId: string, performedBy: string, performedByName: string): Promise<Result<void>>;

  /** Cancel the cycle (refused once completed). */
  cancelCycle(cycleId: string, reason: string | null, performedBy: string, performedByName: string): Promise<Result<void>>;
}

// ============================================================================
// Re-enrollment (T-437 / migration 0128 / ADR-031 — GitHub issue #18)
//
// The contract mirrors the 0128 RPCs 1:1 — NO client-side re-enrollment
// business logic lives here (INV-22a: the candidates come from the FINALIZED
// pedagogical results server-side; INV-25: the composite is one transaction
// with the client-derived billing legs stamped academic_year_id = target).
// ============================================================================

export interface ReEnrollmentRepository {
  /**
   * Materialize the candidate list for a year pair (INV-22): the active
   * roster enriched from the finalized source-year histories. Idempotent —
   * re-running refreshes the snapshot of rows still `waiting`; decided rows
   * are frozen facts. Refuses a frozen target-year list.
   */
  generateCandidates(input: {
    sourceAcademicYearId: string;
    targetAcademicYearId: string;
    performedBy: string;
    performedByName: string;
  }): Promise<Result<GenerateCandidatesResult>>;

  /**
   * The review worklist for a target year (live-joined student/parent/class
   * data) + the aggregate counts (the red badge counts `waiting`).
   */
  listCandidates(targetAcademicYearId: string): Promise<Result<ReEnrollmentList>>;

  /**
   * Record a decision (INV-23a): waiting → started → not_continuing, with
   * reversibility to `waiting` pre-freeze. `re_enrolled` is terminal and
   * only reachable through `reEnroll`.
   */
  setDecision(input: {
    reEnrollmentId: string;
    decision: ReEnrollmentDecisionInput;
    notes: string | null;
    performedBy: string;
    performedByName: string;
  }): Promise<Result<void>>;

  /**
   * The ONE composite (INV-25): the student's target-year placement + the
   * client-derived billing legs (the register_family_batch wire shapes,
   * built by the SHARED billing-wire builder) stamped
   * `academic_year_id` = target + the status flip + ONE audit — one
   * transaction. Previous-year records are never touched (INV-26a).
   */
  reEnroll(input: ReEnrollStudentInput): Promise<Result<ReEnrollStudentResult>>;

  /**
   * Freeze the target-year list (INV-23b): refuses while any candidate is
   * still `waiting`; after the freeze every decision/re-enrollment is
   * refused. The re-enrollment-side counterpart of the promotion cycle's
   * completion.
   */
  freeze(targetAcademicYearId: string, performedBy: string, performedByName: string): Promise<Result<{ frozenCount: number }>>;
}
