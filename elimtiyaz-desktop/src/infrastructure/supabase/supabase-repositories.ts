/**
 * supabase-repositories — factory that builds a complete `Repositories` object
 * backed by Supabase, while gracefully falling back to mock for repositories
 * that have not yet been ported.
 *
 * ARCHITECTURE:
 *   - Auth: SupabaseAuthRepository (wraps supabase.auth) — fully implemented
 *   - Approval workflow: SupabaseApprovalRepository (wraps Edge Function) — fully implemented
 *   - Parents / Students / Payments / Ledger / Installments / Debt: Supabase
 *     implementations that call the idempotent upsert RPCs declared in
 *     migration `0027_shared_unification.sql`. These are the canonical write
 *     paths shared with the Android app.
 *   - Dashboard: SupabaseDashboardRepository (KPIs straight from the tables)
 *   - Academics (DESKTOP-1): academic years, classes, subjects (+class-subject
 *     assignments), grades/assessments, attendance, homework and batch
 *     promotion — see `supabase-academic-repository.ts` (tables 0004 + 0029).
 *   - Audit (DESKTOP-1): SupabaseAuditLogRepository — `write_audit_log` RPC
 *     (migration 0014) + filtered queries on `audit_logs` (Settings → Journal
 *     d'audit reads real data).
 *   - Notifications (DESKTOP-1): SupabaseNotificationRepository — `notifications`
 *     table (migration 0013) with the observable-cache pattern.
 *   - Personnel + Departments (DESKTOP-1): entity CRUD on `personnel` (0009)
 *     and `departments` (0010). Workforce tasks
 *     (T-180), chat (T-099), leave requests (T-178), attendance (T-217),
 *     warehouse tasks (T-479), the Relevé ledger (T-481), the onboarding
 *     wizard state (T-483 — the tenant-singleton row) and the shifts/
 *     schedules pair (T-484 — the canonical 0010 model) are
 *     Supabase-backed.
 *   - All other repositories: FALLBACK to mock implementations with a console
 *     warning. This allows incremental migration — each repository can be
 *     ported to Supabase independently without blocking the release.
 *
 * PLAN §12.05: service_role key is NEVER used here. All client-side access uses
 * the anon key, gated by RLS.
 *
 * MIGRATION PATH:
 *   1. Start with mockRepositories (VITE_USE_SUPABASE=false)
 *   2. Set VITE_USE_SUPABASE=true to enable Supabase auth + approval workflow
 *   3. As each repository is ported, replace its mock with the Supabase impl
 *      in the `getSupabaseRepositories()` function below.
 */

import type { Repositories } from "../../app/providers/repository-provider";
// T-470 (TEST-502 class b) — the composite comes from the INFRASTRUCTURE
// module, never from the app-layer provider: value-importing the provider
// here created the runtime cycle
//     supabase-repositories → repository-provider → supabase-repositories
// and the provider's module-scope `selectDefaultRepositories()` then ran
// while this file's exports were still unbound in the vite-node SSR graph
// (the t-390 import-time `getSupabaseRepositories is not a function`).
import { mockClubRepository } from "../mock/repositories/club-repository";
import { mockPsychologyRepository, mockOrthophonieRepository } from "../mock/repositories/therapy-repository";
import { mockPerformanceReviewRepository } from "../mock/workforce";
import { getSupabaseClient } from "./supabase-client";
import { SupabaseAuthRepository } from "./repositories/supabase-auth-repository";
import { SupabaseApprovalRepository } from "./repositories/supabase-approval-repository";
import { SupabaseUserAccountRepository } from "./repositories/supabase-user-account-repository";
import {
  SupabaseParentRepository,
  SupabaseStudentRepository,
  SupabasePaymentRepository,
  SupabaseLedgerRepository,
  SupabaseInstallmentRepository,
  SupabaseDebtRepository,
} from "./repositories/supabase-shared-repositories";
import { SupabaseDashboardRepository } from "./repositories/supabase-dashboard-repository";
// T-448 (UI-326): the dedicated dashboard-layout store (migration 0134).
import { SupabaseDashboardLayoutRepository } from "./repositories/supabase-dashboard-layout-repository";
import { SupabaseOverdueAlertGenerator } from "./repositories/supabase-overdue-alert-generator";
import { SupabaseExpenseRepository } from "./repositories/supabase-expense-repository";
import { SupabaseChatRepository } from "./repositories/supabase-chat-repository";
import { SupabaseCalendarRepository } from "./repositories/supabase-calendar-repository";
import { SupabaseWorkflowRepository } from "./repositories/supabase-workflow-repository";
import { setWorkflowDispatcher } from "./repositories/workflow-dispatch";
import { SupabaseWorkflowRunRepository } from "./repositories/supabase-workflow-run-repository";
import { SupabaseLeaveRequestRepository } from "./repositories/supabase-leave-request-repository";
import { SupabaseSupplierRepository } from "./repositories/supabase-supplier-repository";
import { SupabaseTaskRepository } from "./repositories/supabase-task-repository";
import { SupabaseWorkforceAttendanceRepository } from "./repositories/supabase-workforce-attendance-repository";
import { SupabasePurchaseRequestRepository } from "./repositories/supabase-purchase-request-repository";
import { SupabaseDeliveryRepository } from "./repositories/supabase-delivery-repository";
import { SupabaseInventoryRepository } from "./repositories/supabase-inventory-repository";
import { SupabaseWarehouseTaskRepository } from "./repositories/supabase-warehouse-task-repository";
import { SupabaseReleveRepository } from "./repositories/supabase-releve-repository";
import { SupabaseOnboardingRepository } from "./repositories/supabase-onboarding-repository";
import {
  SupabaseShiftRepository,
  SupabaseScheduleRepository,
} from "./repositories/supabase-shift-schedule-repositories";
import {
  SupabaseAcademicYearRepository,
  SupabaseAcademicLevelRepository,
  SupabaseClassRepository,
  SupabaseClassPlacementRepository,
  SupabaseSubjectRepository,
  SupabaseGradeRepository,
  SupabaseAttendanceRepository,
  SupabaseHomeworkRepository,
  SupabasePromotionRepository,
  SupabasePromotionCycleRepository,
  SupabaseReEnrollmentRepository,
} from "./repositories/supabase-academic-repository";
import { SupabaseStudentNarrativeRepository } from "./repositories/supabase-student-narrative-repository";
import { SupabaseIdentityResolutionRepository } from "./repositories/supabase-identity-resolution-repository";
import { SupabaseAuditLogRepository } from "./repositories/supabase-audit-log-repository";
import { SupabaseNotificationRepository } from "./repositories/supabase-notification-repository";
import { SupabasePricingRepository } from "./repositories/supabase-pricing-repository";
import { SupabaseTimetableRepository } from "./repositories/supabase-timetable-repository";
import { SupabaseTeacherRepository } from "./repositories/supabase-teacher-repository";
import {
  SupabasePersonnelRepository,
  SupabaseDepartmentRepository,
  RoleLookup,
} from "./repositories/supabase-personnel-repository";
import { SupabaseBackupRepository } from "./repositories/supabase-backup-repository";
import { SupabaseRbacRepository } from "./repositories/supabase-rbac-repository";
// T-638 (FIN-115 / ADR-038): the conflict-findings review lifecycle —
// the migration-0009 table (RLS: staff read, finance write).
import { SupabasePaymentConflictReviewRepository } from "./repositories/supabase-payment-conflict-review-repository";
import { SupabasePlacementDraftRepository } from "./repositories/supabase-placement-draft-repository";
// T-627 (C-25): the tenant-level settings seam (migration 0007) + the
// aiConfig slot's Supabase twin (the ARCH-001 mock-slot retirement — the
// device store keeps the SECRETS, the tenant row mirrors the non-secret
// half through save_public_setting).
import { SupabaseTenantSettingsRepository } from "./repositories/supabase-tenant-settings-repository";
import { SupabaseAIConfigRepository } from "../../ai/config/supabase-repository";

/**
 * Build a Repositories object backed by Supabase for auth + approval workflow,
 * falling back to mock for repositories not yet ported.
 *
 * Cached — the same Repositories instance is returned across calls within
 * a single renderer process.
 */
let _supabaseRepositories: Repositories | null = null;

export function getSupabaseRepositories(): Repositories {
  if (_supabaseRepositories) {
    return _supabaseRepositories;
  }

  const client = getSupabaseClient();
  // T-588 (BUG-017): the RBAC matrix persistence — the 0006 RPCs over
  // tenant_role_overrides (replaces the localStorage placebo).
  const rbac = new SupabaseRbacRepository(client);
  // T-627 (C-25): the tenant-level settings seam — the 0007 RPCs over
  // system_settings (read_public_settings + save_public_setting).
  const tenantSettings = new SupabaseTenantSettingsRepository(client);
  // T-627: the aiConfig slot's Supabase twin — writes the device SECRETS
  // (AES-256-GCM store) AND mirrors the non-secret half to the tenant row
  // (fail-loud); observe() reads through loadConfig()'s tenant overlay.
  const aiConfig = new SupabaseAIConfigRepository(client, tenantSettings);
  const approvals = new SupabaseApprovalRepository(client);
  // T-079 — admin account provisioning goes through the create-user-account
  // EF (super_admin only). Explicitly overrides the mock spread below: in
  // Supabase mode, minting into the in-memory seedAccounts would create an
  // account nobody can actually sign in with.
  const userAccounts = new SupabaseUserAccountRepository(client);

  // Shared entities — backed by the migration 0027 RPCs.
  const parents = new SupabaseParentRepository(client);
  const students = new SupabaseStudentRepository(client);
  const payments = new SupabasePaymentRepository(client);
  const ledger = new SupabaseLedgerRepository(client);
  // CRITICAL FIX: Installments + Debt MUST also read from Supabase —
  // previously they fell back to the mock store, so when the Excel importer
  // wrote to Supabase (parents/students/payments/ledger) the student
  // payments tab kept showing "no installments" / "no payment history"
  // even though the data existed in Supabase. Now they read from the
  // same Supabase tables the importer writes to.
  const installments = new SupabaseInstallmentRepository(client);
  const debt = new SupabaseDebtRepository(client);
  // CRITICAL FIX: Dashboard MUST also read from Supabase — previously it
  // fell back to the mock store, so when the Excel importer wrote to
  // Supabase (parents/students/payments/ledger) the dashboard kept showing
  // the mock seed data (or zeros) instead of the real imported numbers.
  const dashboard = new SupabaseDashboardRepository(client);

  // DESKTOP-1 — Academics: previously every academic entity silently fell
  // back to the mock store in Supabase mode, so classes / subjects / grades /
  // attendance / homework created in the UI were never persisted and the
  // screens showed mock seed data instead of the (empty) live tables.
  const academicYears = new SupabaseAcademicYearRepository(client, false);
  // T-408 (ACAD-506) — the academic_levels catalog ladder: grade_code → the
  // REAL level uuid. BEFORE this the repository class existed but was never
  // wired (dead code), so the class-creation dialog faked academic_level_id
  // with a mock-era `al-<gradeCode>` string → live HTTP 400 (22P02).
  const academicLevels = new SupabaseAcademicLevelRepository(client, false);
  const classes = new SupabaseClassRepository(client, false);
  // Repository construction can precede a password login. Anonymous RLS
  // legitimately returned an empty catalogue. Refresh once with the user's
  // session, independently of token renewals and the finance polling loop.
  const auth = new SupabaseAuthRepository(client, session => {
    void Promise.allSettled([academicYears.refresh(), academicLevels.refresh(), classes.refresh(session.tenantId),
      subjects.refreshCatalog(), teachers.refreshAll(), timetable.refreshRooms()]);
  });
  const subjects = new SupabaseSubjectRepository(client, false);
  const grades = new SupabaseGradeRepository(client);
  const attendance = new SupabaseAttendanceRepository(client);
  const homework = new SupabaseHomeworkRepository(client);
  const promotion = new SupabasePromotionRepository(client);
  // GRADE-103 (T-502): the year-keyed report-card narrative store
  // (migration 0148) — the persistence target behind the narrative
  // generator's « Approuver » button.
  const studentNarratives = new SupabaseStudentNarrativeRepository(client);
  // T-370 (ACAD-500) — the Class Placement Studio finalize: ONE atomic RPC
  // (fn_finalize_class_placements, migration 0096) over the classes +
  // students repositories (refreshed after a successful batch).
  const classPlacement = new SupabaseClassPlacementRepository(
    client,
    classes,
    students,
  );

  // DESKTOP-1 — Audit: Settings → Journal d'audit now queries the real
  // `audit_logs` table (migration 0014) and every `log()` call appends via
  // the canonical `write_audit_log` RPC.
  const audit = new SupabaseAuditLogRepository(client);

  // DESKTOP-1 — Notifications: alerts feed reads/writes the `notifications`
  // table (migration 0013).
  const notifications = new SupabaseNotificationRepository(client);

  // DESKTOP-1 — Personnel + departments (entity CRUD only — the remaining
  // workforce repositories stay mock-backed). The RoleLookup is shared
  // between personnel writes (role code → uuid) and reads (uuid → code).
  const roleLookup = new RoleLookup(client);
  const personnel = new SupabasePersonnelRepository(client, roleLookup);
  const departments = new SupabaseDepartmentRepository(client);

  // T-415 (BKUP-501): wire the backup repository — the local vault keeps
  // the ciphertext (plan §13.03: backups NEVER live in Supabase), while
  // runBackup/restore/delete/purge mirror metadata rows into the
  // `backup_archives` table (migration 0013's designed-but-never-wired
  // server pipeline): backup discovery, indexing, timestamps, versions and
  // recovery information now exist server-side, and observe() reads the
  // real table so the 3 fake demo seed archives disappear from the
  // Supabase-mode Settings list. The mirror is best-effort — a Supabase
  // outage never blocks a local backup.
  const backups = new SupabaseBackupRepository(client);

  // T-080 (2026-08-30, ARCH-006 fix): wire the Supabase-backed overdue
  // alert generator. BEFORE this, the `overdueAlerts` slot stayed on
  // MockOverdueAlertGenerator even in Supabase mode — the dashboard's
  // "Scan retards" button scanned in-memory seed data and persisted
  // nothing server-side. The guarded `run-overdue-scan` EF (T-004)
  // had no live desktop caller as a result. Now the desktop path
  // scans real installments + writes real `notifications` rows.
  const overdueAlerts = new SupabaseOverdueAlertGenerator(client);

  // T-093 (2026-08-31, DRIFT-013 fix): wire the Supabase-backed expenses
  // repository onto the canonical `expense_tickets` table (migration 0008,
  // status/category translation layer inside the adapter). BEFORE this,
  // the `expenses` slot stayed on MockExpenseRepository even in Supabase
  // mode — submitted expense requests were never persisted server-side and
  // the tickets list showed seed data.
  const expenses = new SupabaseExpenseRepository(client);

  // T-099 (2026-08-31, CHAT-103/105 fix): wire the Supabase-backed chat
  // repository onto chat_channels/chat_messages (migration 0010 + 0051 +
  // 0061). BEFORE this, the `chat` slot stayed on mockRepositories —
  // staff-to-staff chat was in-memory only (wiped on every restart) and the
  // parent portal could never see any conversation (CHAT-103: no production
  // writer). The 0061 create_direct_channel RPC is the canonical,
  // idempotent DM-creation path used by this repository.
  const chat = new SupabaseChatRepository(client);

  // T-175 (2026-09-05, T-047 port #1): wire the Supabase-backed calendar
  // repository onto `calendar_events` (migration 0013 + 0070). BEFORE this,
  // the `calendar` slot stayed on mockRepositories even in Supabase mode —
  // staff-scheduled events (follow-up calls, reminders, meetings) were
  // in-memory only (wiped on restart, never persisted server-side) and the
  // derived payment/audit/expense events were computed from the mock SEED
  // data while real rows lived in Supabase. The T-160 scoping ranked this
  // the #1 port: the website already reads calendar_events (the only slot
  // with a verified live cross-platform read today).
  const calendar = new SupabaseCalendarRepository(client);

  // T-176/T-177 (2026-09-05, T-047 ports #2a/#2b): wire the Supabase-backed
  // workflow + workflow-run repositories onto workflows / workflow_runs
  // (migration 0012 + 0071). BEFORE this, both slots stayed on
  // mockRepositories even in Supabase mode — desktop-authored workflow
  // definitions and manual executions lived in memory only (wiped on
  // restart) while ANDROID pull-syncs workflow_runs (PullSyncRepository):
  // the two platforms showed different execution histories. execute() now
  // goes through the canonical workflow-execute EF (ADR-002 — cycle
  // detection, daily cap and the runs row all happen server-side).
  const workflows = new SupabaseWorkflowRepository(client);
  const workflowRuns = new SupabaseWorkflowRunRepository(client, workflows);

  // T-314 (event bridge): inject the workflow dispatcher so the academic /
  // payment / student repositories can fire DEPLOYED workflows on real app
  // events (3rd unexcused absence → absence_limit_exceeded, …) through the
  // canonical workflow-execute EF. Late-bound here because those
  // repositories are constructed before this one and must not import it.
  setWorkflowDispatcher((request) =>
    workflows.dispatchTrigger({
      triggerSubtype: request.triggerSubtype,
      context: request.context ?? {},
      actorId: request.actorId,
      actorName: request.actorName,
      targetParentId: request.parentId ?? null,
    }),
  );

  // T-178 (2026-09-05, T-047 port #3): wire the Supabase-backed leave-request
  // repository onto leave_requests (migration 0010 + 0072 — the 0072 widening
  // stores the domain RequestType union directly + reviewed_by_name). BEFORE
  // this, the slot stayed on mockRepositories even in Supabase mode — worker-
  // submitted leave/absence/overtime requests lived in memory only (wiped on
  // restart) while the canonical table sat empty. RLS matches the domain's
  // only UI call sites: INSERT for any tenant member (worker submit), UPDATE
  // for manager/super_admin (decide).
  const leaveRequests = new SupabaseLeaveRequestRepository(client);

  // T-179 (2026-09-05, T-047 port #4): wire the Supabase-backed supplier
  // repository onto suppliers (migration 0011 + 0073 — category column +
  // fractional rating). BEFORE this, the buyer dashboard's supplier list
  // (name lookups for purchase requests + the KPI count) came from the mock
  // SEED data while the canonical table sat empty.
  const suppliers = new SupabaseSupplierRepository(client);

  // T-180 (2026-09-05, T-047 port #5): wire the Supabase-backed task
  // repository onto tasks / task_comments / task_attachments (migration
  // 0010 + 0074 display-name columns). BEFORE this, the worker/manager/buyer
  // dashboards' task lists, the management screens and every status change
  // lived in mock memory only (wiped on restart) while the canonical tables
  // sat empty.
  const tasks = new SupabaseTaskRepository(client);

  // T-217 (2026-09-07, T-047 port #6): wire the Supabase-backed workforce
  // attendance repository onto workforce_attendance_events (migration 0010).
  // BEFORE this, the worker dashboard's clock punches, the manager
  // dashboard's daily attendance feed and the employee profile drawer's
  // attendance history lived in mock memory only (wiped on restart) while
  // the canonical table sat empty. RLS (0019): SELECT tenant + (staff OR
  // own-personnel), INSERT tenant — matching the domain's call sites.
  const workforceAttendance = new SupabaseWorkforceAttendanceRepository(client);

  // T-238 (2026-09-07, 35th session, T-047 port #7): wire the Supabase-backed
  // purchase-request repository onto purchase_requests (migration 0011 +
  // 0084 display names). BEFORE this, the buyer dashboard's procurement
  // pipeline (draft → submitted → approved → ordered → received) lived in
  // mock memory only (wiped on restart) while the canonical table sat empty.
  // RLS (0019): SELECT staff-trio OR own requests; INSERT any tenant member;
  // UPDATE admin/manager/buyer.
  const purchaseRequests = new SupabasePurchaseRequestRepository(client);

  // T-239 (2026-09-07, 35th session, T-047 port #8): wire the Supabase-backed
  // delivery repository onto deliveries (migration 0011 + 0084 driver_name /
  // new_eta). BEFORE this, the driver dashboard's delivery dispatching, stops
  // and delay reporting lived in mock memory only. RLS (0019): SELECT
  // staff-trio OR own driver assignments; writes super_admin/manager.
  const deliveries = new SupabaseDeliveryRepository(client);

  // T-240 (2026-09-07, 35th session, T-047 port #9): wire the Supabase-backed
  // inventory repository onto inventory_items + inventory_transactions
  // (migration 0011 + 0084 frozen before/after + actor names). BEFORE this,
  // the warehouse dashboard's stock, scanning and damage declarations lived
  // in mock memory only. RLS (0019): item writes
  // super_admin/warehouse_worker/manager; transaction inserts
  // super_admin/warehouse_worker/buyer/manager.
  const inventory = new SupabaseInventoryRepository(client);

  // T-479 (2026-10-04, WORKFORCE-507 — the T-477 audit's find): wire the
  // Supabase-backed warehouse-task repository onto pending_receipts +
  // pending_dispatches (migration 0011 + 0139's 'preparing' widening).
  // BEFORE this, the `warehouseTasks` slot stayed on mockRepositories even
  // in Supabase mode — the warehouse dashboard's receipts/dispatches cards
  // rendered the hard-coded SEED_RECEIPTS/SEED_DISPATCHES rows and every
  // Réceptionner/Expédier click mutated in-memory arrays only, wiped on
  // restart, while the canonical tables sat empty since 2026-08-31. RLS
  // (0019): receipt writes super_admin/warehouse_worker/buyer/manager;
  // dispatch writes super_admin/warehouse_worker/manager.
  const warehouseTasks = new SupabaseWarehouseTaskRepository(client);

  // T-481 (2026-10-04, WORKFORCE-508 — the T-477 audit's find): wire the
  // Supabase-backed Relevé repository onto releve_entries (migration 0009).
  // BEFORE this, the `releve` slot stayed on mockRepositories even in
  // Supabase mode — the "Relevé d'Activité" tab's entries were in-memory
  // only AND keyed by the ACCOUNT id where the canonical personnel_id is
  // an FK to personnel(id) (the T-374 class), while the Android app reads
  // the real table. The §09.05 contract (RLS: INSERT for the staff quartet
  // only; the prevent_self_releve_entry trigger) is the authority — the
  // tab now records FOR a selected staff member (admin) and is read-only
  // for teachers.
  const releve = new SupabaseReleveRepository(client);

  // T-483 (140th session, the T-477 audit's "onboarding mock slot —
  // persists nothing" fix): wire the Supabase-backed onboarding repository
  // onto the tenant-singleton row of onboarding_states (migration 0010 +
  // 0142's nullable personnel_id + the partial unique index). BEFORE this,
  // the `onboarding` slot stayed on mockRepositories even in Supabase mode —
  // the wizard (reachable via the admin "Réinitialiser Onboarding" button)
  // persisted NOTHING: every step, updateData and complete() died with the
  // in-memory mock store, wiped on restart. The domain's TENANT-singleton
  // model and 0010's per-personnel model are BOTH kept: the wizard writes
  // the personnel_id IS NULL row; the per-personnel semantics stay for the
  // future employee-level onboarding.
  const onboarding = new SupabaseOnboardingRepository(client);

  // T-484 (140th session, the T-477 audit's "shifts/schedules mock slots" —
  // the WORKFORCE-102 standing list's last two desktop slots): wire the
  // canonical 0010 adapters. BEFORE this, the two slots stayed on
  // mockRepositories even in Supabase mode — and the pre-T-484 DOMAIN model
  // (weekday/shiftType weekly templates + weekStart/shiftIds[] chunks) was a
  // parallel imagination the 0010 tables cannot store. The domain types are
  // aligned to the canonical schema in the same change; the drawer's
  // "Horaires & Shifts" tab renders the real per-day assignments.
  const shifts = new SupabaseShiftRepository(client);
  const schedules = new SupabaseScheduleRepository(client);

  // T-307 (48th session, T-047 Group-B port #1 — PRICING FIRST): wire the
  // Supabase-backed pricing repository onto the canonical 0006 tables
  // (pricing_configs + grade_level_tuition + transport_destinations +
  // complementary/additional services + discounts, monthly via the audited
  // system_settings RPC). BEFORE this, the `pricing` slot stayed on
  // mockRepositories even in Supabase mode — every price edit in the
  // Settings → Tarification tab was in-memory only: never persisted, never
  // audited (the owner's "I changed a name and a price, but nothing changed
  // in the audit" report), wiped on restart. Price edits now UPDATE the
  // canonical rows and the 0086 audit triggers (T-306) capture each mutation
  // server-side with actor attribution.
  const pricing = new SupabasePricingRepository(client);

  // T-404 (0109/0110) — the canonical Automatic Timetable repository:
  // configurations, rooms, constraints, versioned generation (the native
  // ts-greedy-v1 solver behind the TimetableSolver adapter), the review →
  // approve → publish workflow (fn_timetable_publish RPC) and live-validated
  // manual adjustments. BEFORE this the timetable slot stayed on the mock
  // layer — SCHED-100's façade.
  const timetable = new SupabaseTimetableRepository(client, false);

  // T-408 (SCHED-105) — the teachers slot: the legacy TeacherRepository
  // contract bridged onto the CANONICAL tables (SCHED-100/ADR-020: teacher
  // identity = personnel rows, assignments = class_subjects, timetable =
  // the canonical 0109 tables). BEFORE this the slot stayed on
  // mockRepositories even in Supabase mode — "Ajouter un enseignant"
  // validated against the MOCK personnel store (live uuids rejected) and
  // never persisted anything.
  const teachers = new SupabaseTeacherRepository(client, () => personnel.refresh(), false);

  // T-448 (UI-326) — the DEDICATED dashboard-layout store (migration
  // 0134): RLS-scoped SELECT/DELETE + the save_dashboard_layout RPC (the
  // explicit-save write path; identity resolved server-side). Before this
  // the layout lived ONLY in localStorage (UI-326) — a saved layout died
  // with the device profile.
  const dashboardLayouts = new SupabaseDashboardLayoutRepository(client);

  // Explicitly retain only the four slots without a live implementation.
  //
  // T-550 (ARCH-033): the 54-slot factory map carries `satisfies Repositories`
  // — every slot is now checked EXHAUSTIVELY on THIS LITERAL at compile time.
  // A slot added to `Repositories` but missing/typo'd here is a tsc error on
  // this object (not a silent structural pass through the annotated-alias
  // chain). Type-level only: the runtime value and its behavior are untouched.
  const repositories = {
    clubs: mockClubRepository,
    psychology: mockPsychologyRepository,
    orthophonie: mockOrthophonieRepository,
    performanceReviews: mockPerformanceReviewRepository,
    auth,
    rbac, // T-588 — the 0006 RPC path (not the mock spread)
    tenantSettings, // T-627 — the 0007 tenant-settings RPC path
    aiConfig, // T-627 — the ARCH-001 mock-slot retirement (device secrets + tenant mirror)
    userAccounts,
    parents,
    students,
    payments,
    ledger,
    installments,
    debt,
    dashboard,
    dashboardLayouts, // T-448 — the dedicated layout store (migration 0134)
    // DESKTOP-1 — newly Supabase-backed:
    academicYears,
    academicLevels, // T-408 — grade_code → level uuid (ACAD-506)
    classes,
    subjects,
    grades,
    attendance,
    homework,
    promotion,
    studentNarratives, // GRADE-103 (T-502) — the 0148 narrative store
    // T-498 (ARCH-001 residue): the promotion-CYCLE repository was fully
    // implemented (T-403, migration 0108 RPCs) and pinned by its suites —
    // but never registered in this override list, so the Academics
    // "Cycles de promotion" tab and the class-detail promotion entry kept
    // reading/writing the IN-MEMORY mock in live mode: cycles, class
    // confirmations, reopens and completions vanished on restart while
    // the 0108 tables sat empty. One wiring line; the mock base slot is
    // now overridden exactly like every other ported academic slot.
    promotionCycles: new SupabasePromotionCycleRepository(client),
    classPlacement, // T-370 — the atomic placement finalize RPC
    reEnrollment: new SupabaseReEnrollmentRepository(client), // T-437 — the 0128 re-enrollment RPCs
    identityResolution: new SupabaseIdentityResolutionRepository(client), // T-438 — the 0130 ER-PMAE tables/RPCs
    paymentConflictReviews: new SupabasePaymentConflictReviewRepository(client), // T-638 — the 0009 review lifecycle
    placementDrafts: new SupabasePlacementDraftRepository(client), // T-639 — the 0010 CAS draft store
    timetable, // T-404 — the canonical timetable (0109/0110)
    teachers, // T-408 — personnel/class_subjects-backed (SCHED-105)
    audit,
    notifications,
    personnel,
    departments,
    overdueAlerts, // T-080 — kill the mock leak
    expenses, // T-093 — expense tickets on the canonical expense_tickets table
    chat, // T-099 — chat on chat_channels/chat_messages (CHAT-105 dead)
    calendar, // T-175 — calendar on calendar_events (T-047 port #1)
    workflows, // T-176 — workflows on the workflows table (T-047 port #2a)
    workflowRuns, // T-177 — workflow_runs + canonical execute EF (T-047 port #2b)
    leaveRequests, // T-178 — leave_requests (T-047 port #3, migration 0072)
    suppliers, // T-179 — suppliers (T-047 port #4, migration 0073)
    tasks, // T-180 — tasks/task_comments/task_attachments (T-047 port #5, migration 0074)
    workforceAttendance, // T-217 — workforce_attendance_events (T-047 port #6)
    purchaseRequests, // T-238 — purchase_requests (T-047 port #7)
    deliveries, // T-239 — deliveries (T-047 port #8)
    inventory, // T-240 — inventory_items + transactions (T-047 port #9)
    warehouseTasks, // T-479 — pending_receipts + pending_dispatches (WORKFORCE-507)
    releve, // T-481 — releve_entries (WORKFORCE-508)
    onboarding, // T-483 — onboarding_states' tenant-singleton row (the 0142 model ruling)
    shifts, // T-484 — shifts (the canonical 0010 templates)
    schedules, // T-484 — schedules (the per-day assignments)
    pricing, // T-307 — the canonical 0006 pricing tables (T-047 port #10)
    backups, // T-415 (BKUP-501) — vault-local ciphertext + server metadata mirror
    // Other repositories remain on the mock layer for now. They will be
    // ported incrementally. Each port replaces the corresponding mock with
    // a Supabase-backed implementation.
  } satisfies Repositories;

  // Attach the approvals repository as a non-standard property. Components
  // that need approval functionality can access it via:
  //   const repos = useRepositories() as RepositoriesWithApprovals;
  //   repos.approvals.listPending()
  Object.assign(repositories, { approvals });

  _supabaseRepositories = repositories;
  return repositories;
}

/**
 * Extended Repositories interface that includes the approval workflow.
 * Components that need approval functionality can cast to this type.
 */
export interface RepositoriesWithApprovals extends Repositories {
  approvals: SupabaseApprovalRepository;
}

export {
  SupabaseAuthRepository,
  SupabaseBackupRepository, // T-415 — BKUP-501's metadata mirror
  SupabaseChatRepository,
  SupabaseApprovalRepository,
  SupabaseParentRepository,
  SupabaseStudentRepository,
  SupabasePaymentRepository,
  SupabaseLedgerRepository,
  SupabaseInstallmentRepository,
  SupabaseDebtRepository,
  SupabaseDashboardRepository,
  SupabaseAcademicYearRepository,
  SupabaseClassRepository,
  SupabaseClassPlacementRepository,
  SupabaseSubjectRepository,
  SupabaseGradeRepository,
  SupabaseAttendanceRepository,
  SupabaseHomeworkRepository,
  SupabasePromotionRepository,
  SupabaseAuditLogRepository,
  SupabaseNotificationRepository,
  SupabasePersonnelRepository,
  SupabaseDepartmentRepository,
  SupabaseOverdueAlertGenerator, // T-080 — Supabase-backed overdue scan
  SupabaseExpenseRepository, // T-093 — expense tickets on expense_tickets
};
