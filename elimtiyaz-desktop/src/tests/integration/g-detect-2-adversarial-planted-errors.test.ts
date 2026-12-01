/**
 * G-DETECT-2 (EXECUTION-PLAN §16.3) — the adversarial planted-error corpus,
 * 100 % detected with the correct rule attribution.
 *
 * The seven mandated plant classes (underpayment, overpayment, duplicate
 * payment, devis mismatch, orphaned allocation, wrong academic year,
 * tampered ledger amount) are planted ONE AT A TIME, in isolation, over the
 * REAL-workbook-clean baseline (the G-DETECT-1 bundle — `Suivis clients
 * 2026_2027.xlsx` imported alone through the canonical pipeline). Each
 * plant must:
 *   1. flip exactly its OWN finding class from absent to present (the
 *      correct rule attribution — the finding names the planted record);
 *   2. cause ZERO collateral drift in the other actionable classes (the
 *      plant's own footprint only — no manufactured neighbors).
 *
 * The engine is PURE — plants are input fixtures (in-memory copies of the
 * imported streams); NO engine modification makes a plant detectable, and a
 * plant the engine cannot detect is an engine defect (this suite is RED
 * until every plant is caught).
 */
import { describe, it, expect, beforeAll } from "vitest";
import { runWebhookDiagnostics } from "../../domain/calc/payment/webhook-diagnostics";
import type { WebhookDiagnosticsPricingConfig } from "../../domain/calc/payment/webhook-diagnostics";
import type { AcademicYearWindow } from "../../domain/calc/ledger/debt-aging";
import type { Payment, PaymentAllocation, Installment } from "../../domain/model/payment";
import type { LedgerEntry } from "../../domain/model/ledger";
import type { Parent } from "../../domain/model/parent";
import type { Student } from "../../domain/model/student";
import {
  importWorkbookAlone,
  type GdBundle,
  OLD_XLSX_PATH,
  TEST_TIMEOUT_MS,
} from "../_helpers/g-detect-bundle";

const AUDIT_NOW = new Date(Date.now() + 86_400_000).toISOString();

/** A mutable projection of a readonly model row — plants tamper in memory. */
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

interface Streams {
  payments: Mutable<Payment>[];
  installments: Mutable<Installment>[];
  ledgerEntries: Mutable<LedgerEntry>[];
  parents: Parent[];
  students: Student[];
}

type Report = ReturnType<typeof runWebhookDiagnostics>;

const ACTIONABLE_CLASSES = [
  "confirmed_mismatch",
  "duplicate_event",
  "unjustified_amount",
  "date_semantic_conflict",
  "outlier_review",
] as const;

function cloneStreams(bundle: GdBundle): Streams {
  return {
    payments: [...bundle.payments.rows.values()].map((p) => ({ ...p })),
    installments: [...bundle.installments.rows.values()].map((i) => ({ ...i })),
    ledgerEntries: bundle.ledger.rows.map((e) => ({ ...e })),
    parents: [...bundle.parents.rows.values()],
    students: [...bundle.students.rows.values()],
  };
}

function runOn(
  streams: Streams,
  extra?: { academicYears?: readonly AcademicYearWindow[]; yearPricingConfigs?: Readonly<Record<string, WebhookDiagnosticsPricingConfig>> },
): Report {
  return runWebhookDiagnostics({
    payments: streams.payments as unknown as Payment[],
    installments: streams.installments as unknown as Installment[],
    ledgerEntries: streams.ledgerEntries as unknown as LedgerEntry[],
    allocations: [],
    debtSummaries: [],
    parents: streams.parents,
    students: streams.students,
    now: AUDIT_NOW,
    academicYears: extra?.academicYears,
    yearPricingConfigs: extra?.yearPricingConfigs,
  });
}

describe.skipIf(!OLD_XLSX_PATH)("G-DETECT-2 — the adversarial planted-error corpus over the real-workbook-clean baseline", () => {
  let bundle: GdBundle;
  let baseline: Report;

  beforeAll(async () => {
    bundle = await importWorkbookAlone(OLD_XLSX_PATH!);
    baseline = runOn(cloneStreams(bundle));
    // The baseline itself is G-DETECT-1-clean: zero actionable findings
    // except the recorded true devis outlier.
    expect(baseline.counts.confirmed_mismatch).toBe(0);
    expect(baseline.counts.duplicate_event).toBe(0);
  }, TEST_TIMEOUT_MS);

  /**
   * The drift guard: the planted run's census differs from the baseline ONLY
   * through the plant's own class (+count); every other actionable class is
   * byte-stable — zero collateral false-positive drift.
   */
  function assertOnlyPlantDrift(
    planted: Report,
    allowedCategory: (typeof ACTIONABLE_CLASSES)[number],
    allowedCount: number,
    label: string,
  ): void {
    for (const cat of ACTIONABLE_CLASSES) {
      const d = (planted.counts[cat] ?? 0) - (baseline.counts[cat] ?? 0);
      if (cat === allowedCategory) {
        expect(d, `${label}: expected +${allowedCount} ${cat}, got ${d > 0 ? "+" : ""}${d}`).toBe(allowedCount);
      } else {
        expect(d, `${label}: collateral drift in ${cat} (${d > 0 ? "+" : ""}${d})`).toBe(0);
      }
    }
    // The honest-degradation classes stay honest (never new accusations).
    const dUnverified = (planted.counts.unverified ?? 0) - (baseline.counts.unverified ?? 0);
    expect(dUnverified, `${label}: unverified drift`).toBe(0);
  }

  it("PLANT 1 — underpayment (payment amount below its ledger twin) → confirmed_mismatch:pay-amt", () => {
    const streams = cloneStreams(bundle);
    const target = streams.payments[0]!;
    target.amount = target.amount - 4_321; // a unique value — no tuple collisions
    const planted = runOn(streams);
    const f = planted.findings.find((x) => x.id === `confirmed_mismatch:pay-amt:${target.id}`);
    expect(f, "the underpayment must be flagged with the correct rule attribution").toBeDefined();
    expect(f!.title).toContain("Montant du paiement ≠ montant de l'écriture");
    expect(f!.amount).toBe(4_321); // the quantified impact
    assertOnlyPlantDrift(planted, "confirmed_mismatch", 1, "underpayment");
  }, TEST_TIMEOUT_MS);

  it("PLANT 2 — overpayment (payment amount above its ledger twin) → confirmed_mismatch:pay-amt", () => {
    const streams = cloneStreams(bundle);
    const target = streams.payments[0]!;
    target.amount = target.amount + 5_321; // a unique value — no tuple collisions
    const planted = runOn(streams);
    const f = planted.findings.find((x) => x.id === `confirmed_mismatch:pay-amt:${target.id}`);
    expect(f, "the overpayment must be flagged (the LOW side was structurally invisible before T-587's symmetric tolerance)").toBeDefined();
    expect(f!.amount).toBe(5_321);
    assertOnlyPlantDrift(planted, "confirmed_mismatch", 1, "overpayment");
  }, TEST_TIMEOUT_MS);

  it("PLANT 3 — duplicate payment (the same receipt registered twice) → duplicate_event:dup-receipt", () => {
    const streams = cloneStreams(bundle);
    const target = streams.payments[0]!;
    const clone: Payment = { ...target, id: "pay-plant-duplicate" };
    streams.payments.push(clone);
    const planted = runOn(streams);
    const f = planted.findings.find((x) => x.id === `duplicate_event:dup-receipt:${target.receiptNumber}`);
    expect(f, "the shared receipt must be flagged critical — the replayed-event signature").toBeDefined();
    expect(f!.severity).toBe("critical");
    expect(f!.title).toContain("attribué à 2 paiements");
    assertOnlyPlantDrift(planted, "duplicate_event", 1, "duplicate payment");
  }, TEST_TIMEOUT_MS);

  it("PLANT 4 — devis mismatch (a tranche schedule diverging from the price schedule) → outlier_review:price-outlier", () => {
    const streams = cloneStreams(bundle);
    // The price lane judges each student's imported TRANCHE schedule
    // (installments) against the year's basis — the devis's expression.
    // Tamper ONE tranche of a student who is NOT the baseline's true
    // outlier (BENHASSEL / stu-0110): a mis-keyed amount far beyond the
    // 2× outlier multiple.
    const target = streams.installments.find(
      (i) => i.studentId !== null && i.studentId !== "stu-0110" && i.category === "tuition" && (i.trancheNumber ?? 0) === 1,
    )!;
    expect(target).toBeDefined();
    target.amountDue = 2_000_000; // a material divergence from the schedule
    const planted = runOn(streams);
    const newOutliers = planted.findings.filter(
      (x) => x.category === "outlier_review" && baseline.findings.every((b) => b.id !== x.id),
    );
    expect(newOutliers).toHaveLength(1);
    expect(newOutliers[0]!.id.startsWith("outlier_review:price-outlier:")).toBe(true);
    expect(newOutliers[0]!.id.endsWith(`:${target.studentId}`)).toBe(true);
    assertOnlyPlantDrift(planted, "outlier_review", 1, "devis mismatch");
  }, TEST_TIMEOUT_MS);

  it("PLANT 5 — orphaned allocation (an allocation referencing a nonexistent payment) → confirmed_mismatch:alloc-nopay", () => {
    const streams = cloneStreams(bundle);
    const orphan: PaymentAllocation = {
      id: "alloc-plant-orphan",
      paymentId: "pay-does-not-exist",
      chargeId: null,
      installmentId: streams.installments[0]?.id ?? null,
      category: "tuition",
      allocatedAmount: 5_000,
      label: "planted orphan allocation",
      createdAt: new Date().toISOString(),
    };
    const planted = runWebhookDiagnostics({
      payments: streams.payments,
      installments: streams.installments,
      ledgerEntries: streams.ledgerEntries,
      allocations: [orphan],
      debtSummaries: [],
      parents: streams.parents,
      students: streams.students,
      now: AUDIT_NOW,
    });
    const f = planted.findings.find((x) => x.id === "confirmed_mismatch:alloc-nopay:alloc-plant-orphan");
    expect(f, "the orphaned allocation must be flagged — money ventilated against nothing").toBeDefined();
    expect(f!.title).toContain("Ventilation sans paiement source");
    assertOnlyPlantDrift(planted, "confirmed_mismatch", 1, "orphaned allocation");
  }, TEST_TIMEOUT_MS);

  it("PLANT 6 — wrong academic year (an FI payment re-dated into a year whose catalog contradicts it) → the price-fi-pay lane", () => {
    const streams = cloneStreams(bundle);
    // Pick a real FI payment and derive TWO internally-consistent catalogs:
    // its OWN year prices it correctly (conforms); the OTHER year's flat fee
    // diverges by ~67 % (> the 30 % symmetric tolerance) — so the ONLY thing
    // that changes is the payment's attributed YEAR.
    const target = streams.payments.find((p) => p.receiptNumber?.endsWith("-FI"))!;
    expect(target).toBeDefined();
    const student = streams.students.find((s) => s.id === target.studentId);
    const grade = student?.gradeLevel ?? null;
    const x = target.amount;
    const y = Math.max(1, Math.round(x * 0.6)); // |x − y| / y ≈ 67 % > 30 %
    const ownYear: string = "2026-2027";
    const wrongYear: string = "2025-2026";
    const yearPricingConfigs = {
      [ownYear]: { registrationFee: x, registrationFeeByGrade: grade ? { [grade]: x } : {} },
      [wrongYear]: { registrationFee: y, registrationFeeByGrade: grade ? { [grade]: y } : {} },
    };
    const academicYears = [
      { code: ownYear, startDate: "2026-09-01", endDate: "2027-08-31" },
      { code: wrongYear, startDate: "2025-09-01", endDate: "2026-08-31" },
    ];

    // Baseline WITH the catalogs: the payment conforms to its own year
    // (only its GREEN ok row may mention it — never a violation/outlier).
    const base = runWebhookDiagnostics({
      payments: streams.payments as unknown as Payment[],
      installments: streams.installments,
      ledgerEntries: streams.ledgerEntries as unknown as LedgerEntry[],
      allocations: [],
      debtSummaries: [],
      parents: streams.parents,
      students: streams.students,
      now: AUDIT_NOW,
      academicYears,
      yearPricingConfigs,
    });
    expect(
      base.findings.some(
        (f) => f.id.includes("price-fi-pay") && !f.id.includes("-ok") && f.id.endsWith(`:${target.id}`),
      ),
    ).toBe(false);

    // PLANT: re-date the FI payment into the wrong year (INV-14's
    // collected-date rule attributes it there) — its amount now contradicts
    // THAT year's catalog.
    target.collectedAt = "2025-10-05T00:00:00.000Z";
    const planted = runWebhookDiagnostics({
      payments: streams.payments as unknown as Payment[],
      installments: streams.installments,
      ledgerEntries: streams.ledgerEntries as unknown as LedgerEntry[],
      allocations: [],
      debtSummaries: [],
      parents: streams.parents,
      students: streams.students,
      now: AUDIT_NOW,
      academicYears,
      yearPricingConfigs,
    });
    const yearFindings = planted.findings.filter(
      (f) => f.id.includes("price-fi-pay") && !f.id.includes("-ok") && f.id.endsWith(`:${target.id}`),
    );
    expect(yearFindings, "the wrong-year FI must be caught by the year-aware price lane").toHaveLength(1);
    // Correct rule attribution: the finding names the WRONG year's own
    // catalog as its basis (the « Base tarifaire » evidence line).
    expect(yearFindings[0]!.evidence.some((e) => e.value.includes(wrongYear) || e.label.includes(wrongYear))).toBe(true);
    // Zero collateral: only this payment's price-lane finding is new.
    const newActionable = planted.findings.filter(
      (f) =>
        (f.category === "outlier_review" || f.category === "confirmed_mismatch") &&
        base.findings.every((b) => b.id !== f.id),
    );
    expect(newActionable).toHaveLength(1);
    expect(newActionable[0]!.id.endsWith(`:${target.id}`)).toBe(true);
  }, TEST_TIMEOUT_MS);

  it("PLANT 7 — tampered ledger amount (the ledger twin's amount diverges from the payment) → confirmed_mismatch:pay-amt", () => {
    const streams = cloneStreams(bundle);
    const target = streams.payments[1]!;
    expect(target.receiptNumber).toMatch(/^IMP-/);
    // The import twin: the bulk_import payment entry whose stem is the
    // receipt's `{studentId}:{field}` (the G-DETECT-1 resolution).
    const rest = target.receiptNumber!.slice("IMP-".length);
    const stem = `${rest.slice(0, rest.lastIndexOf("-"))}:${rest.slice(rest.lastIndexOf("-") + 1)}`;
    const twin = streams.ledgerEntries.find(
      (e) => e.type === "payment" && e.sourceType === "bulk_import" && e.sourceId === stem,
    )!;
    expect(twin).toBeDefined();
    twin.amount = -Math.abs(twin.amount) + 3_211; // tampered toward zero
    const planted = runOn(streams);
    const f = planted.findings.find((x) => x.id === `confirmed_mismatch:pay-amt:${target.id}`);
    expect(f, "the tampered ledger twin must be flagged against its payment").toBeDefined();
    expect(f!.amount).toBe(3_211);
    assertOnlyPlantDrift(planted, "confirmed_mismatch", 1, "tampered ledger");
  }, TEST_TIMEOUT_MS);
});
