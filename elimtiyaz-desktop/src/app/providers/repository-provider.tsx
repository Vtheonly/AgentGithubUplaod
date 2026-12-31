// ============================================================================
// FILE: src/app/providers/repository-provider.tsx
// ============================================================================
import { createContext, lazy, Suspense, useContext, type ReactNode } from "react";
import { getSupabaseRepositories } from "../../infrastructure/supabase/supabase-repositories";
import {
  isSupabaseConfigured,
  useSupabase,
} from "../../infrastructure/supabase/supabase-client";
import type { AIConfigRepository } from "../../ai/contracts";
import type {
  AuthRepository,
  UserAccountRepository,
  ParentRepository,
  StudentRepository,
  ClassRepository,
  SubjectRepository,
  GradeRepository,
  AttendanceRepository,
  HomeworkRepository,
  PaymentRepository,
  InstallmentRepository,
  DebtRepository,
  ExpenseRepository,
  PersonnelRepository,
  ReleveRepository,
  AuditRepository,
  NotificationRepository,
  DashboardRepository,
  PricingRepository,
  LedgerRepository,
  WorkflowRepository,
  WorkflowRunRepository,
  BackupRepository,
  CalendarRepository,
  OverdueAlertGenerator,
} from "../../domain/repository/repository";
import type {
  PromotionRepository,
  StudentNarrativeRepository,
  AcademicYearRepository,
  AcademicLevelRepository,
  ClassPlacementRepository,
  PromotionCycleRepository,
  ReEnrollmentRepository,
} from "../../domain/repository/academic-repository";
import type { ClubRepository } from "../../domain/repository/club-repository";
// T-448 (UI-326): the dedicated dashboard-layout store (load/save/clear —
// one clear responsibility, deliberately separate from DashboardRepository).
import type { DashboardLayoutRepository } from "../../domain/repository/dashboard-layout-repository";
import type {
  PsychologyRepository,
  OrthophonieRepository,
} from "../../domain/repository/therapy-repository";
import type { TeacherRepository } from "../../domain/repository/teacher-repository";
import type {
  DepartmentRepository,
  ShiftRepository,
  ScheduleRepository,
  TaskRepository,
  LeaveRequestRepository,
  PerformanceReviewRepository,
  ChatRepository,
  OnboardingRepository,
  // T-217: aliased — THREE interfaces named AttendanceRepository exist in the
  // domain (workforce: observeByPersonnel/observeByDate/recordEvent; the
  // academic + core ones cover STUDENT attendance: observeByClass/
  // recordRollCall). The workforceAttendance slot takes the workforce one.
  AttendanceRepository as WorkforceAttendanceRepository,
} from "../../domain/repository/workforce-repository";
import type {
  SupplierRepository,
  PurchaseRequestRepository,
  DeliveryRepository,
  InventoryRepository,
  WarehouseTaskRepository,
} from "../../domain/repository/operations-repository";

// Resolve the runtime backend before loading the demo graph. Tests also
// inject the demo repositories directly even when exercising a live adapter.
export const mockRepositories: Repositories = import.meta.env.MODE === "test"
  ? (await import("../../infrastructure/mock/mock-composite")).mockRepositories
  : new Proxy({} as Repositories, { get() { throw Error("Demo repositories are disabled."); } });
import type { TimetableRepository } from "../../domain/repository/timetable-repository";
import type { RbacRepository } from "../../domain/repository/rbac-repository";
// T-627 (C-25): the tenant-level settings seam (migration 0007 — the
// ai-config non-secret half + the backup scheduler flag + the custom
// themes onto system_settings rows).
import type { TenantSettingsRepository } from "../../domain/repository/tenant-settings-repository";
import type { IdentityResolutionRepository } from "../../domain/identity/repository";
import type { PaymentConflictReviewRepository } from "../../domain/repository/payment-conflict-review-repository";
// T-639 (ADR-039): the placement-draft server store (migration 0010 —
// staff-shared, revision-fenced, compare-and-swap writes).
import type { PlacementDraftRepository } from "../../domain/repository/placement-draft-repository";

export interface Repositories {
  readonly auth: AuthRepository;
  /** T-588 (BUG-017): the RBAC matrix persistence (tenant_role_overrides
   * via the 0006 RPCs in Supabase mode; the device-local store in mock). */
  readonly rbac: RbacRepository;
  /** T-627 (C-25 follow-up register): the tenant-level home of the three
   * former device-only settings (ai-config non-secret half · backup
   * scheduler flag · custom themes) — `system_settings` rows via the
   * 0007 RPCs in Supabase mode; the existing device-local stores in mock
   * mode (the mock mode IS the offline mode). */
  readonly tenantSettings: TenantSettingsRepository;
  readonly userAccounts: UserAccountRepository;
  readonly parents: ParentRepository;
  readonly students: StudentRepository;
  readonly classes: ClassRepository;
  readonly subjects: SubjectRepository;
  readonly grades: GradeRepository;
  readonly attendance: AttendanceRepository;
  readonly homework: HomeworkRepository;
  readonly promotion: PromotionRepository;
  /** GRADE-103 (T-502): the year-keyed report-card narrative store
   * (migration 0148) — the persistence target behind the narrative
   * generator's « Approuver » button. */
  readonly studentNarratives: StudentNarrativeRepository;
  /** T-370 (ACAD-500): the atomic Class Formation & Placement finalize. */
  readonly classPlacement: ClassPlacementRepository;
  /** T-403 (0108): the human-in-the-loop promotion-cycle workflow. */
  readonly promotionCycles: PromotionCycleRepository;
  /** T-437 (ADR-031): the re-enrollment year-transition workflow (migration 0128). */
  readonly reEnrollment: ReEnrollmentRepository;
  /** T-438 (ADR-032): the EXPERIMENTAL identity-resolution store (migration 0130).
   * Inert until the per-desktop experimental flag is enabled (INV-40). */
  readonly identityResolution: IdentityResolutionRepository;
  /** T-638 (FIN-115 / ADR-038): the persisted review lifecycle for
   * payment-conflict findings (migration 0009) — the worker's
   * examined/deferred/confirmed decisions with their evidence
   * fingerprints, suppressing resolved findings until the underlying
   * financial data changes. */
  readonly paymentConflictReviews: PaymentConflictReviewRepository;
  /** T-639 (ADR-039): the Class Placement Studio's staff-shared working
   * state — the 0010 CAS RPC trio in Supabase mode; the in-memory CAS
   * mirror in mock mode (the mock mode IS the offline mode — the
   * device-local cache stays the feature layer's offline cache). */
  readonly placementDrafts: PlacementDraftRepository;
  /** T-404 (0109/0110): the canonical Automatic Timetable repository. */
  readonly timetable: TimetableRepository;
  readonly academicYears: AcademicYearRepository;
  /** T-407 (ACAD-506): the academic_levels catalog ladder — resolves
   * grade_code → the REAL level uuid (classes.academic_level_id) that the
   * class-creation dialog previously faked with a mock-era `al-<code>` id. */
  readonly academicLevels: AcademicLevelRepository;
  readonly clubs: ClubRepository;
  readonly psychology: PsychologyRepository;
  readonly orthophonie: OrthophonieRepository;
  readonly teachers: TeacherRepository;
  readonly payments: PaymentRepository;
  readonly installments: InstallmentRepository;
  readonly debt: DebtRepository;
  readonly expenses: ExpenseRepository;
  readonly personnel: PersonnelRepository;
  readonly releve: ReleveRepository;
  readonly audit: AuditRepository;
  readonly notifications: NotificationRepository;
  readonly dashboard: DashboardRepository;
  /** T-448 (UI-326): the dedicated dashboard-layout-configuration store —
   * persists and restores the user's saved layout (migration 0134 behind
   * the Supabase twin; localStorage behind the mock twin). */
  readonly dashboardLayouts: DashboardLayoutRepository;
  readonly pricing: PricingRepository;
  readonly ledger: LedgerRepository;
  readonly workflows: WorkflowRepository;
  readonly workflowRuns: WorkflowRunRepository;
  readonly aiConfig: AIConfigRepository;
  readonly backups: BackupRepository;

  readonly departments: DepartmentRepository;
  readonly shifts: ShiftRepository;
  readonly schedules: ScheduleRepository;
  readonly tasks: TaskRepository;
  // T-217: the interface type replaces `typeof mockWorkforceAttendanceRepository`
  // (the mock structurally satisfies the workforce AttendanceRepository incl.
  // latestFor). NOTE: NOT the academic AttendanceRepository (student
  // attendance — the `attendance` slot's type).
  readonly workforceAttendance: WorkforceAttendanceRepository;
  readonly leaveRequests: LeaveRequestRepository;
  readonly performanceReviews: PerformanceReviewRepository;
  readonly chat: ChatRepository;
  readonly onboarding: OnboardingRepository;

  readonly suppliers: SupplierRepository;
  readonly purchaseRequests: PurchaseRequestRepository;
  readonly deliveries: DeliveryRepository;
  readonly inventory: InventoryRepository;
  readonly warehouseTasks: WarehouseTaskRepository;

  readonly calendar: CalendarRepository;
  readonly overdueAlerts: OverdueAlertGenerator;
}



function selectDefaultRepositories(): Repositories | undefined {
  if (!useSupabase) return import.meta.env.MODE === "test" ? mockRepositories : undefined;

  if (!isSupabaseConfigured()) {
    throw new Error(
      "Supabase is enabled but the production connection is not configured. " +
        "Refusing to fall back to mock repositories."
    );
  }

  try {
    return getSupabaseRepositories();
  } catch (err) {
    console.error(
      "[RepositoryProvider] Failed to initialize Supabase repositories; mock fallback is disabled:",
      err,
    );
    throw err instanceof Error
      ? err
      : new Error(String(err));
  }
}

const defaultRepositories = selectDefaultRepositories();
const RepositoryContext = createContext(defaultRepositories);
const DemoProvider = lazy(async () => {
  const demo = await import("../../infrastructure/mock/mock-composite");
  return { default: ({ children }: { children: ReactNode }) => (
    <RepositoryContext.Provider value={demo.mockRepositories}>{children}</RepositoryContext.Provider>
  ) };
});

export function RepositoryProvider({
  repositories = defaultRepositories,
  children,
}: {
  repositories?: Repositories;
  children: ReactNode;
}) {
  if (!repositories) {
    return <Suspense fallback={null}><DemoProvider>{children}</DemoProvider></Suspense>;
  }
  // T-313 (REG-006): the repositories object is passed through UNWRAPPED.
  // The 9e70078 patch wrapped `subjects.assignSubjectToClass` in a
  // fake-success decorator that (a) fabricated a `cs-<timestamp>` row on
  // the server's ERR_FORBIDDEN (the RLS rejection whose root cause is
  // ACAD-104 — hiding it instead of fixing it) and (b) stripped every
  // prototype method off the class instance via `{...base.subjects}`
  // (spread copies own properties only — `repos.subjects.observe` and
  // every other method became `undefined` app-wide). Server rejections
  // MUST surface to the caller: the Result contract is the only honest
  // channel.
  return (
    <RepositoryContext.Provider value={repositories}>
      {children}
    </RepositoryContext.Provider>
  );
}

export function useRepositories(): Repositories {
  const repos = useContext(RepositoryContext);
  if (!repos) throw Error("Missing RepositoryProvider");
  return repos;
}
