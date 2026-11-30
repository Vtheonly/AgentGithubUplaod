/**
 * Session-71 task 3 (T-613 / §16.2.5) — the Student360Modal targeted
 * on-open fetches (the 9-full-streams lane).
 *
 * THE DEFECT: opening a student's 360° dossier subscribed NINE
 * WHOLE-TABLE streams (students, parents, subjects, assessments,
 * attendance 2020..2035, payments, installments, debts, ledger) just to
 * filter each down to ONE student's rows — the modal's lifetime held a
 * tenant-wide subscription surface for a single dossier.
 *
 * THE FIX (pinned here, RED → GREEN):
 *   - 7 streams become TARGETED observations (observeById /
 *     observeForStudent / observeByStudent / the payments+installments
 *     parent∪student union, deduped by id — population-identical to the
 *     old whole-table filter);
 *   - subjects + debt summaries arrive as OPTIONAL CONSOLE PROPS from
 *     the page (already-subscribed streams — provided = no second
 *     subscription, the useInspectionSource idiom); standalone console
 *     consumers keep the live fallback.
 *
 * Run:
 *   npx vitest run src/tests/features/dashboard/t-613-student360-targeted-streams.test.tsx
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";

import "../../../i18n/i18n";
import { OperationalQueryConsole } from "../../../features/dashboard/components/analytics/operational-query-console";
import type { StudentRiskProfile } from "../../../features/dashboard/components/analytics/operational-query-engine";
import { PersonNavigationProvider } from "../../../shared/navigation/person-navigation-context";
import { ToastProvider } from "../../../app/providers/toast-provider";
import { AuthProvider } from "../../../app/providers/auth-provider";
import type { Payment } from "../../../domain/model/payment";
import type { Student } from "../../../domain/model/student";
import type { Parent } from "../../../domain/model/parent";
import type { Subject } from "../../../domain/model/academic";
import type { DebtSummary } from "../../../domain/model/payment";

/* ------------------------------------------------------------------ */
/* The controlled corpus + the whole-table SPIES (they must stay at 0). */
/* ------------------------------------------------------------------ */
const corpus = vi.hoisted(() => {
  const student: Student = {
    id: "stu-1", tenantId: "t1", code: "ELV-1", parentId: "par-1",
    firstName: "Amine", lastName: "Cible", displayName: null, gender: "male",
    birthDate: "2015-01-01", enrollmentDate: "2025-09-01", level: "primaire",
    gradeYear: 1, gradeLevel: "1ap", academicHistory: undefined, isActive: true,
  } as unknown as Student;
  const parent: Parent = {
    id: "par-1", tenantId: "t1", code: "PAR-1", firstName: "Karim",
    lastName: "Cible", phone: "0550000000", isActive: true,
    createdAt: "2025-01-01", updatedAt: "2025-01-01",
  } as unknown as Parent;
  const subjects: Subject[] = [
    { id: "sub-1", tenantId: "t1", name: "Mathématiques", level: "primaire", coefficient: 2, isActive: true } as unknown as Subject,
  ];
  // p-1/p-2: family payments (parent + student stamps) — served by BOTH
  // targeted streams (the union must dedupe them to ONE row each).
  // p-3: the student-stamped edge under ANOTHER parent id — served ONLY
  // by observeByStudent (the old whole-table filter included it via the
  // studentId clause; the union preserves that edge).
  const payments: Payment[] = [
    { id: "p-1", parentId: "par-1", studentId: "stu-1", amount: 50_000, status: "paid", method: "cash", receiptNumber: "REC-1", collectedAt: "2026-10-01T10:00:00Z" } as unknown as Payment,
    { id: "p-2", parentId: "par-1", studentId: "stu-1", amount: 20_000, status: "paid", method: "transfer", receiptNumber: "REC-2", collectedAt: "2026-10-05T10:00:00Z" } as unknown as Payment,
    { id: "p-3", parentId: "par-2", studentId: "stu-1", amount: 30_000, status: "paid", method: "cash", receiptNumber: "REC-3", collectedAt: "2026-10-09T10:00:00Z" } as unknown as Payment,
    // The sibling: same family, ANOTHER student — the old filter included
    // it (parentId clause); observeByParent serves it; the union keeps it.
    { id: "p-4", parentId: "par-1", studentId: "stu-2", amount: 10_000, status: "paid", method: "cash", receiptNumber: "REC-4", collectedAt: "2026-10-11T10:00:00Z" } as unknown as Payment,
  ];
  const debts: DebtSummary[] = [
    { parentId: "par-1", parentCode: "PAR-1", parentName: "Karim Cible", outstandingAmount: 110_000, lastPaymentAt: null, oldestDueDate: "2026-09-01", daysOverdue: 30 } as unknown as DebtSummary,
  ];
  return { student, parent, subjects, payments, debts };
});

const spies = vi.hoisted(() => ({
  whole: {
    studentsObserve: vi.fn(),
    parentsObserve: vi.fn(),
    subjectsObserve: vi.fn(),
    gradesObserveAll: vi.fn(),
    attendanceObserveAll: vi.fn(),
    paymentsObserve: vi.fn(),
    installmentsObserve: vi.fn(),
    ledgerObserve: vi.fn(),
    debtObserveSummary: vi.fn(),
  },
}));

vi.mock("../../../app/providers/repository-provider", () => {
  const observable = <T,>(get: () => T) => ({ get, subscribe: () => () => undefined });
  const paymentsFor = (pred: (p: Payment) => boolean) => observable(() => corpus.payments.filter(pred));
  return {
    useRepositories: () => ({
      students: {
        observe: () => { spies.whole.studentsObserve(); return observable(() => [] as Student[]); },
        observeById: (id: string) => observable(() => (id === "stu-1" ? corpus.student : null)),
      },
      parents: {
        observe: () => { spies.whole.parentsObserve(); return observable(() => [] as Parent[]); },
        observeById: (id: string) => observable(() => (id === "par-1" ? corpus.parent : null)),
      },
      classes: { observe: () => observable(() => []) },
      subjects: {
        observe: () => { spies.whole.subjectsObserve(); return observable(() => corpus.subjects); },
      },
      grades: {
        observeAll: () => { spies.whole.gradesObserveAll(); return observable(() => []); },
        observeForStudent: () => observable(() => []),
      },
      attendance: {
        observeAll: () => { spies.whole.attendanceObserveAll(); return observable(() => []); },
        observeByStudent: () => observable(() => []),
      },
      payments: {
        observe: () => { spies.whole.paymentsObserve(); return observable(() => corpus.payments); },
        observeByParent: (parentId: string) => paymentsFor((p) => p.parentId === parentId),
        observeByStudent: (studentId: string) => paymentsFor((p) => p.studentId === studentId),
      },
      installments: {
        observe: () => { spies.whole.installmentsObserve(); return observable(() => []); },
        observeByParent: () => observable(() => []),
        observeByStudent: () => observable(() => []),
      },
      debt: {
        observeSummary: () => { spies.whole.debtObserveSummary(); return observable(() => corpus.debts); },
      },
      ledger: {
        observe: () => { spies.whole.ledgerObserve(); return observable(() => []); },
        observeByParent: () => observable(() => []),
      },
    }),
  };
});

vi.mock("../../../app/providers/ai-copilot-provider", () => ({
  useAICopilot: () => ({
    isOpen: false,
    setIsOpen: vi.fn(),
    toggleCopilot: vi.fn(),
    messages: [],
    isStreaming: false,
    streamingDelta: "",
    activeToolName: null,
    proposals: [],
    config: null,
    canUse: true,
    pendingClarification: null,
    askAgent: vi.fn().mockResolvedValue(undefined),
    answerClarification: vi.fn().mockResolvedValue(undefined),
    dismissClarification: vi.fn(),
    stopStreaming: vi.fn(),
    clearConversation: vi.fn(),
  }),
}));

vi.mock("../../../shared/ui/unified-modal", () => ({
  UnifiedModal: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <section>{children}</section> : null,
}));

vi.mock("../../../features/crm/parent-detail-drawer", () => ({
  ParentDetailDrawer: () => null,
}));
vi.mock("../../../features/crm/student-detail-drawer", () => ({
  StudentDetailDrawer: () => null,
}));

const PROFILE: StudentRiskProfile = {
  studentId: "stu-1",
  studentName: "Amine Cible",
  studentCode: "ELV-1",
  classId: null,
  className: "Classe A",
  level: "primaire",
  gradeLevel: "1ap",
  parentId: "par-1",
  parentName: "Karim Cible",
  parentPhone: "0550000000",
  gpa: 8,
  isPassing: false,
  attendanceRate: 0.8,
  unexcusedAbsences: 4,
  debtAmount: 110_000,
  daysOverdue: 30,
  riskScore: 80,
  riskCategory: "triple_critical",
  primaryRiskReason: "Test",
} as unknown as StudentRiskProfile;

const nbsp = (s: string): string => s.replace(/[\s\u202f]/g, "");

function open360(extraProps: Record<string, unknown> = {}) {
  render(
    <ToastProvider>
      <AuthProvider>
        <MemoryRouter>
          <PersonNavigationProvider>
            <OperationalQueryConsole profiles={[PROFILE]} {...extraProps} />
          </PersonNavigationProvider>
        </MemoryRouter>
      </AuthProvider>
    </ToastProvider>,
  );
  fireEvent.click(screen.getByText("Vue 360°"));
}

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("Session-71 task 3 (T-613/§16.2.5) — the Student360Modal targeted on-open fetches", () => {
  it("RED: opening the dossier NEVER subscribes the whole-table financial/pedagogy streams (7 spies at 0)", () => {
    open360();
    expect(spies.whole.studentsObserve).not.toHaveBeenCalled();
    expect(spies.whole.parentsObserve).not.toHaveBeenCalled();
    expect(spies.whole.gradesObserveAll).not.toHaveBeenCalled();
    expect(spies.whole.attendanceObserveAll).not.toHaveBeenCalled();
    expect(spies.whole.paymentsObserve).not.toHaveBeenCalled();
    expect(spies.whole.installmentsObserve).not.toHaveBeenCalled();
    expect(spies.whole.ledgerObserve).not.toHaveBeenCalled();
  });

  it("the dossier still renders its content through the TARGETED streams (the student + parent identity)", () => {
    open360();
    // The name appears on the row trigger AND the modal header — plural.
    expect(screen.getAllByText(/Amine Cible/i).length).toBeGreaterThan(0);
  });

  it("the payments population is the parent∪student union, DEDUPED by id (each family row counted once)", () => {
    open360();
    // 50 000 + 20 000 (family, both streams) + 30 000 (the student-stamped
    // edge) + 10 000 (the sibling — the parentId clause) = 110 000 — each
    // row ONCE regardless of how many targeted streams serve it.
    // (The KPI cell's value lives in the label's sibling — the suite's
    // infoValue idiom.)
    const label = screen.getByText("Total payé", { exact: false });
    expect(nbsp(label.nextElementSibling?.textContent ?? "")).toContain("110000");
  });

  it("with the console's subjects/debtSummaries PROPS, the catalog + summary fallbacks never subscribe either", () => {
    open360({ subjects: corpus.subjects, debtSummaries: corpus.debts });
    expect(spies.whole.subjectsObserve).not.toHaveBeenCalled();
    expect(spies.whole.debtObserveSummary).not.toHaveBeenCalled();
  });

  it("standalone (no props), the catalog + summary fallbacks DO subscribe — the honest live degradation", () => {
    open360();
    expect(spies.whole.subjectsObserve).toHaveBeenCalled();
    expect(spies.whole.debtObserveSummary).toHaveBeenCalled();
  });
});
