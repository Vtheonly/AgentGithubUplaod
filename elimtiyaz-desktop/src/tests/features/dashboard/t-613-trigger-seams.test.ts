// ============================================================================
// FILE: src/tests/features/dashboard/t-613-trigger-seams.test.ts
// ============================================================================
/**
 * BUG-074 (Session-68, the bounded T-613 trigger-seam increment) — the
 * three inspector trigger seams replay their sourceValue's EXACT basis
 * (the inspector's own contract: a difference must be data drift, never a
 * definitional disagreement).
 *
 * The pinned contract:
 *   A. AGING TOTAL — the debt family honors `overdueOnly` (the aging-card
 *      TOTAL basis, DATA-046): only PAST-DUE rows count; a not-yet-due
 *      tranche's remaining is EXCLUDED from the resolution — so the
 *      « Vieillissement des créances (total) » trigger's sourceValue
 *      (Σ strictly-past buckets) and the resolvedValue share ONE basis.
 *   B. THE SHIFTED WINDOW (preserved pin) — the revenue family resolves
 *      on the request's [from, to) window when passed (the seam the
 *      previous-year trigger now uses: the SAME calendar window one year
 *      back that `useAnalyticsData` fetched `prevRevenue` on).
 *   C. SOURCE-SCAN GUARDS (the three trigger requests in analytics-tab):
 *      (1) the debt_aging TOTAL request carries `overdueOnly: true`;
 *      (2) the previous_year_revenue request carries the SHIFTED window
 *          (`shiftIsoYearBack(range.from/to)`) and renders only when the
 *          window exists (`prevAcademicYear && range &&`);
 *      (3) the risk_profiles request passes the GPA<10-filtered count —
 *          the « Notes » trigger's predicate — never `riskProfiles.length`
 *          (the healthy roster was the permanent Écart).
 *
 * Run:
 *   npx vitest run src/tests/features/dashboard/t-613-trigger-seams.test.ts
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildResolution,
  type LineageInput,
} from "../../../features/dashboard/components/analytics/data-inspector-lineage";
import type { Installment, Payment } from "../../../domain/model/payment";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..", "..");

/* ── Fixtures (the t-389 live-shaped patterns) ────────────────────────── */

const ACADEMIC_YEAR = "2026-2027";
const RANGE = { from: "2026-09-01", to: "2027-09-01" };

function makeInstallment(overrides: Partial<Installment> = {}): Installment {
  return {
    id: "ins-1",
    parentId: "p-1",
    studentId: "stu-1",
    category: "tuition",
    label: "Tranche 1",
    trancheNumber: 1,
    amountDue: 100_000,
    amountPaid: 0,
    amountPending: 0,
    dueDate: "2025-09-15",
    paidDate: null,
    status: "unpaid",
    academicCycle: "primaire",
    paymentPlan: "tranches",
    isCustomSchedule: false,
    customSchedule: false,
    customScheduleNote: null,
    ...overrides,
  } as Installment;
}

function makePayment(overrides: Partial<Payment> = {}): Payment {
  return {
    id: "pay-1",
    tenantId: "tenant-1",
    receiptNumber: "REC-2026-000001",
    parentId: "p-1",
    studentId: "stu-1",
    amount: 10_000,
    method: "cash",
    status: "paid",
    category: "tuition",
    installmentId: null,
    proofUrl: null,
    notes: null,
    collectedBy: "usr-cashier",
    collectedAt: "2025-10-01T10:00:00.000Z",
    createdAt: "2025-10-01T10:00:00.000Z",
    updatedAt: "2025-10-01T10:00:00.000Z",
    ...overrides,
  } as Payment;
}

function makeInput(overrides: Partial<LineageInput> = {}): LineageInput {
  return {
    students: [],
    parents: [],
    classes: [],
    assessments: [],
    attendance: [],
    payments: [],
    installments: [],
    debts: [],
    ledger: [],
    academicYear: ACADEMIC_YEAR,
    range: RANGE,
    ...overrides,
  } as LineageInput;
}

/* ── A. the aging-total basis (overdueOnly) ───────────────────────────── */

describe("BUG-074 — A. the aging-total resolution honors overdueOnly (DATA-046)", () => {
  // now-relative fixtures (the t-389 daysAgo pattern) inside the CURRENT
  // academic-year window — so the year scoping never masks the seam.
  const now = Date.now();
  const daysAgo = (days: number) =>
    new Date(now - days * 86_400_000).toISOString().slice(0, 10);

  it("a not-yet-due tranche's remaining is EXCLUDED (the aging-card total basis)", () => {
    const pastDue = makeInstallment({ id: "ins-past", dueDate: "2026-10-15", amountDue: 100_000 });
    const notYetDue = makeInstallment({
      id: "ins-future",
      dueDate: "2027-06-30",
      amountDue: 50_000,
    });
    const resolved = buildResolution(
      {
        domain: "debt",
        title: "Vieillissement des créances (total)",
        metric: "debt_aging",
        sourceValue: 100_000,
        filters: { scope: "academic-year", overdueOnly: true },
      },
      makeInput({ installments: [pastDue, notYetDue] }),
    );
    expect(resolved.resolvedValue).toBe(100_000);
    expect(resolved.records).toHaveLength(1);
    expect(resolved.formulaSteps.some((s) => s.includes("ÉCHUES"))).toBe(true);
  });

  it("WITHOUT the flag the resolution keeps its legacy all-remaining basis (no silent behavior change)", () => {
    const pastDue = makeInstallment({ id: "ins-past", dueDate: "2026-10-15", amountDue: 100_000 });
    const notYetDue = makeInstallment({
      id: "ins-future",
      dueDate: "2027-06-30",
      amountDue: 50_000,
    });
    const resolved = buildResolution(
      {
        domain: "debt",
        title: "Créances 2026-2027",
        metric: "outstanding_debt",
        sourceValue: 150_000,
        filters: { scope: "academic-year" },
      },
      makeInput({ installments: [pastDue, notYetDue] }),
    );
    expect(resolved.resolvedValue).toBe(150_000);
  });

  it("the agingBucket branch keeps its exact T-498 semantics (strictly-past + bucket match)", () => {
    const pastDue = makeInstallment({ id: "ins-past", dueDate: daysAgo(5), amountDue: 100_000 });
    const notYetDue = makeInstallment({
      id: "ins-future",
      dueDate: "2027-06-30",
      amountDue: 50_000,
    });
    const resolved = buildResolution(
      {
        domain: "debt",
        title: "Créances 0–30 j",
        metric: "debt_aging_0_30",
        sourceValue: 100_000,
        filters: { agingBucket: "0_30", scope: "academic-year" },
      },
      makeInput({ installments: [pastDue, notYetDue] }),
    );
    expect(resolved.resolvedValue).toBe(100_000);
    expect(resolved.records).toHaveLength(1);
  });
});

/* ── B. the shifted-window seam (preserved pin) ───────────────────────── */

describe("BUG-074 — B. the revenue family resolves on the request's [from, to) window (the shifted-window seam)", () => {
  it("payments are selected by the PASSED window, not the provider's current one", () => {
    const currentYearPayment = makePayment({
      id: "pay-current",
      collectedAt: "2025-10-01T10:00:00.000Z",
      amount: 10_000,
    });
    const previousYearPayment = makePayment({
      id: "pay-prev",
      collectedAt: "2024-10-01T10:00:00.000Z",
      amount: 7_000,
    });
    const shifted = { from: "2024-09-01", to: "2025-09-01" };
    const resolved = buildResolution(
      {
        domain: "revenue",
        title: "Revenus 2024-2025",
        metric: "previous_year_revenue",
        sourceValue: 7_000,
        filters: { from: shifted.from, to: shifted.to },
      },
      makeInput({ payments: [currentYearPayment, previousYearPayment] }),
    );
    expect(resolved.resolvedValue).toBe(7_000);
    expect(resolved.records).toHaveLength(1);
  });
});

/* ── C. the source-scan guards (the three trigger requests) ───────────── */

describe("BUG-074 — C. the three trigger requests carry their sourceValue's basis", () => {
  const source = readFileSync(
    join(ROOT, "features/dashboard/tabs/analytics-tab.tsx"),
    "utf8",
  );

  /** The source window that follows a metric marker (the request's own
   * lines — not the whole file, so unrelated surfaces cannot satisfy the
   * guard). */
  function windowAfter(marker: string, length = 500): string {
    const index = source.indexOf(marker);
    expect(index, `marker not found: ${marker}`).toBeGreaterThan(-1);
    return source.slice(index, index + length);
  }

  it("C1. the debt_aging TOTAL request passes overdueOnly (the aging-card basis)", () => {
    const window = windowAfter('metric: "debt_aging"');
    expect(window).toContain("overdueOnly: true");
  });

  it("C2. the previous_year_revenue request passes the SHIFTED window and renders only when it exists", () => {
    const window = windowAfter('metric: "previous_year_revenue"', 700);
    expect(window).toContain("shiftIsoYearBack(range.from)");
    expect(window).toContain("shiftIsoYearBack(range.to)");
    // The render gate: no window → no prevRevenue fetch → no honest trigger.
    expect(source).toContain("prevAcademicYear && range &&");
  });

  it("C3. the risk_profiles request passes the GPA<10-filtered count, never the whole roster", () => {
    const window = windowAfter('metric: "risk_profiles"', 700);
    expect(window).toContain("riskProfiles.filter((profile) => profile.gpa !== null && profile.gpa < 10).length");
    expect(window).not.toContain("sourceValue: riskProfiles.length");
  });
});
