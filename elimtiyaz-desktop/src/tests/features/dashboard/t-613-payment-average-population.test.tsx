/**
 * Session-70 task 4 (the bounded T-613 increment) — the « Paiement moyen »
 * population fix (EXECUTION-PLAN §16.2 item 5).
 *
 * THE DEFECT (the §16.2.5 registered population mismatch): the 360°
 * payment-history card's `paidTotal` filters `status === "paid"` while
 * `averagePayment` divides by the count over ALL payments
 * (pending/refunded/cancelled included) — mismatched populations. The
 * clerk sees an average NO real population produces (2 paid × 50 000 +
 * 1 pending 30 000 → « 33 333 DA »), and the « X paiement(s) réel(s) »
 * description counts the mixed population while calling it "réel(s)".
 *
 * THE FIX (pinned here, RED → GREEN): the average rides the SAME paid
 * population as the total (paidTotal / paidCount); the description counts
 * the real (paid) population. Preserved: the payment-methods summary (ALL
 * payments), the 15-payment list (ALL payments), « Total payé »,
 * « Dernier paiement », every other KPI in the card.
 *
 * Run:
 *   npx vitest run src/tests/features/dashboard/t-613-payment-average-population.test.tsx
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";

// Initialize i18n FIRST — the surfaces are French-labeled.
import "../../../i18n/i18n";
import { OperationalQueryConsole } from "../../../features/dashboard/components/analytics/operational-query-console";
import type { StudentRiskProfile } from "../../../features/dashboard/components/analytics/operational-query-engine";
import { PersonNavigationProvider } from "../../../shared/navigation/person-navigation-context";
import { ToastProvider } from "../../../app/providers/toast-provider";
import { AuthProvider } from "../../../app/providers/auth-provider";
import type { Payment } from "../../../domain/model/payment";

/* ------------------------------------------------------------------ */
/* The harness: the 360° modal's repository streams, stubbed with the  */
/* controlled payment corpus (the t-632 mock conventions).             */
/* ------------------------------------------------------------------ */
const state = vi.hoisted(() => ({ payments: [] as Payment[] }));

vi.mock("../../../app/providers/repository-provider", () => {
  const observable = (get: () => unknown[]) => ({
    get,
    subscribe: () => () => undefined,
  });
  const empty = () => observable(() => []);
  return {
    useRepositories: () => ({
      students: { observe: empty, observeById: () => ({ get: () => null, subscribe: () => () => undefined }) },
      parents: { observe: empty, observeById: () => ({ get: () => null, subscribe: () => () => undefined }) },
      classes: { observe: empty },
      subjects: { observe: empty },
      grades: { observeAll: empty, observeForStudent: empty },
      attendance: { observeAll: empty, observeByStudent: empty },
      // Session-71 (T-613/§16.2.5): the modal's targeted on-open fetches —
      // the parent∪student union over the SAME controlled corpus (the
      // modal's own scoping predicate stays as defense in depth, so the
      // populations — and this suite's assertions — are unchanged).
      payments: {
        observe: () => observable(() => state.payments),
        observeByParent: (parentId: string) =>
          observable(() => state.payments.filter((p) => p.parentId === parentId)),
        observeByStudent: (studentId: string) =>
          observable(() => state.payments.filter((p) => p.studentId === studentId)),
      },
      installments: {
        observe: empty,
        observeByParent: empty,
        observeByStudent: empty,
      },
      debt: { observeSummary: empty },
      ledger: { observe: empty, observeByParent: empty },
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

// The PersonNavigationProvider eagerly mounts the two global master
// drawers (open=false — their hooks still run). They are NOT under test
// here; stubbed to keep the harness on the 360° card's own streams.
vi.mock("../../../features/crm/parent-detail-drawer", () => ({
  ParentDetailDrawer: () => null,
}));
vi.mock("../../../features/crm/student-detail-drawer", () => ({
  StudentDetailDrawer: () => null,
}));

/* The profile shown under the console's default preset. */
const PROFILE: StudentRiskProfile = {
  studentId: "stu-1",
  studentName: "Élève Mixte",
  studentCode: "ELV-MIX",
  classId: null,
  className: "Classe A",
  level: "primaire",
  gradeLevel: "ce1",
  parentId: "par-1",
  parentName: "Parent Mixte",
  parentPhone: "0550000000",
  gpa: 8,
  isPassing: false,
  attendanceRate: 0.8,
  unexcusedAbsences: 4,
  debtAmount: 90_000,
  daysOverdue: 30,
  riskScore: 80,
  riskCategory: "triple_critical",
  primaryRiskReason: "Test",
};

function pay(overrides: Partial<Payment>): Payment {
  return {
    id: "p-1",
    tenantId: "t1",
    parentId: "par-1",
    studentId: "stu-1",
    receiptNumber: "REC-2026-000001",
    amount: 50_000,
    category: "tuition",
    installmentId: null,
    proofUrl: null,
    notes: null,
    method: "cash",
    status: "paid",
    collectedBy: "staff-1",
    collectedAt: "2026-10-01T10:00:00Z",
    createdAt: "2026-10-01T10:00:00Z",
    updatedAt: "2026-10-01T10:00:00Z",
    ...overrides,
  } as Payment;
}

/** The contract's exact mixed corpus: 2 paid × 50 000 + 1 pending 30 000. */
const MIXED: Payment[] = [
  pay({ id: "p-1", amount: 50_000, status: "paid", method: "cash" }),
  pay({ id: "p-2", amount: 50_000, status: "paid", method: "transfer" }),
  pay({
    id: "p-3",
    amount: 30_000,
    status: "pending",
    method: "cash",
    collectedAt: "2026-11-05T10:00:00Z",
  }),
];

/** formatDzdPlain emits U+202F grouping — normalize for assertions. */
const nbsp = (s: string): string => s.replace(/[\s\u202f]/g, "");

function open360() {
  render(
    <ToastProvider>
      <AuthProvider>
        <MemoryRouter>
          <PersonNavigationProvider>
            <OperationalQueryConsole profiles={[PROFILE]} />
          </PersonNavigationProvider>
        </MemoryRouter>
      </AuthProvider>
    </ToastProvider>,
  );
  fireEvent.click(screen.getByText("Vue 360°"));
}

/** The KPI Info cell's value, addressed by its label. */
function infoValue(label: string): string {
  const labelEl = screen.getByText(label, { exact: false });
  return labelEl.nextElementSibling?.textContent ?? "";
}

beforeEach(() => {
  state.payments = MIXED;
});
afterEach(cleanup);

describe("Session-70 task 4 (T-613/§16.2.5) — the « Paiement moyen » population", () => {
  it("the average rides the SAME paid population as the total (2 paid × 50 000 + 1 pending → 50 000, not 33 333)", () => {
    open360();
    // Total payé — the paid population's sum (unchanged by the fix).
    expect(nbsp(infoValue("Total payé"))).toBe("100000DA");
    // THE FIX: 100 000 / 2 paid payments — not / 3 mixed payments.
    expect(nbsp(infoValue("Paiement moyen"))).toBe("50000DA");
  });

  it("the « X paiement(s) réel(s) » description counts the real (paid) population", () => {
    open360();
    expect(
      screen.getByText(/paiement\(s\) réel\(s\) liés/).textContent,
    ).toMatch(/^2 paiement\(s\) réel\(s\)/);
  });

  it("PRESERVED: the payment-methods summary and the payment list keep the ALL-payments population", () => {
    open360();
    // Methods summary over ALL 3 payments (cash ×2 + transfer ×1).
    expect(screen.getByText(/Espèces: 2/)).toBeInTheDocument();
    expect(screen.getByText(/Virement: 1/)).toBeInTheDocument();
    // The list still shows the pending row (with its honest status).
    expect(screen.getByText("En attente", { exact: false })).toBeInTheDocument();
    // The pending amount appears in the list.
    expect(
      screen.getByText((_, el) =>
        el?.textContent != null && nbsp(el.textContent) === "30000DA",
      ),
    ).toBeInTheDocument();
  });

  it("the all-pending edge: 0 paid → average 0 (never NaN), the description stays honest", () => {
    state.payments = [
      pay({ id: "p-1", amount: 30_000, status: "pending" }),
      pay({ id: "p-2", amount: 20_000, status: "pending" }),
    ];
    open360();
    expect(nbsp(infoValue("Paiement moyen"))).toBe("0DA");
    expect(nbsp(infoValue("Total payé"))).toBe("0DA");
    expect(
      screen.getByText(/paiement\(s\) réel\(s\) liés/).textContent,
    ).toMatch(/^0 paiement\(s\) réel\(s\)/);
  });

  it("the refunded and cancelled statuses are excluded from the paid population too", () => {
    state.payments = [
      pay({ id: "p-1", amount: 40_000, status: "paid" }),
      pay({ id: "p-2", amount: 10_000, status: "refunded" }),
      pay({ id: "p-3", amount: 10_000, status: "cancelled" }),
    ];
    open360();
    expect(nbsp(infoValue("Total payé"))).toBe("40000DA");
    expect(nbsp(infoValue("Paiement moyen"))).toBe("40000DA");
    expect(
      screen.getByText(/paiement\(s\) réel\(s\) liés/).textContent,
    ).toMatch(/^1 paiement\(s\) réel\(s\)/);
  });
});
