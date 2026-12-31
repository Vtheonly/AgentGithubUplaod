/**
 * T-529 (AUDIT-509 + AUDIT-510) — the diagnostics-purpose regression suite
 * for the Webhook & Ledger Traceability Diagnostics engine.
 *
 * The owner's 173rd-session mandate, pinned against regression:
 *
 *  A. THE CONFIGURED-PRICE COMPLIANCE (AUDIT-510): the owner's exact live
 *     example — an FI encaissement of 25,000 DZD vs the configured flat
 *     registration fee of 5,000 DZD — flags as outlier_review carrying BOTH
 *     configured references (flat + per-grade), the 20,000 delta, the
 *     provenance, the possible causes, and the resolution steps.
 *  B. THE CONFIG TENSION: the configuration's own flat-vs-per-grade
 *     divergence surfaces ONCE as the root-cause finding; an agreeing
 *     config produces none.
 *  C. THE VERDICT CLASSES: matches-both → reconciled; matches-neither →
 *     confirmed_mismatch; unknown student → unverified; the family-level
 *     registration charge vs the flat fee (the MERSEL « nouvelle famille »
 *     shape) → reconciled when conforming, outlier when divergent.
 *  D. THE HONEST DEGRADATION: no config → exactly ONE unverified coverage
 *     finding, never silent, never spam; the other classes unaffected.
 *  E. THE ALL-ORIGINS COVERAGE (AUDIT-509): the report's coverage carries
 *     the charge identity-form census; the T-528 resolution classes are
 *     UNCHANGED when a config is supplied.
 *  F. THE 7-POINT STRUCTURE: the possibleCauses dimension present on the
 *     new findings and the owner-reported classes (dangling, duplicates).
 *  G. READ-ONLY + deterministic (the charter): frozen inputs, identical
 *     re-runs.
 */
import { describe, it, expect } from "vitest";
import {
  runWebhookDiagnostics,
  type WebhookDiagnosticFinding,
  type WebhookDiagnosticsReport,
  type WebhookDiagnosticsPricingConfig,
} from "../../../domain/calc/payment/webhook-diagnostics";
import type { AcademicYearWindow } from "../../../domain/calc/ledger/debt-aging";
import type { AcademicHistoryEntry } from "../../../domain/model/academic";
import type {
  Installment,
  Payment,
} from "../../../domain/model/payment";
import type { LedgerEntry } from "../../../domain/model/ledger";
import type { Parent } from "../../../domain/model/parent";
import type { Student } from "../../../domain/model/student";

const NOW = Date.parse("2026-10-14T12:00:00.000Z");

describe("AUDIT-513 — carried debt is not this year's price", () => {
  const installments = [makeInstallment({ id: "carried", studentId: "s-1", trancheNumber: 3, amountDue: 664_000, dueDate: "2027-03-15" }), makeInstallment({ id: "fi-carried", studentId: "s-1", trancheNumber: 0, amountDue: 30_000, dueDate: "2026-09-15" })];
  const debt = makeLedgerEntry({ id: "prior-debt", studentId: "s-1", amount: 394_000, sourceType: "bulk_import", sourceId: "s-1:DETTES", metadata: { field: "DETTES", importRunId: "run-test" } });
  const quote = makeLedgerEntry({ id: "annual-quote", studentId: "s-1", amount: 300_000, sourceType: "bulk_import", sourceId: "s-1:DEVIS_ANNUEL", metadata: { field: "DEVIS_ANNUEL", importRunId: "run-test" } });
  const audit = (entries: LedgerEntry[], rows = installments) => runWebhookDiagnostics({ payments: [], installments: rows, ledgerEntries: entries, allocations: [], debtSummaries: [], parents: [makeParent()], students: [makeStudent({ gradeLevel: "5ap" })], now: NOW });
  it("TASLGHOUA: 664000 = 270000 annual tuition + 394000 documented prior debt", () => {
    const report = audit([quote, debt]);
    expect(report.findings.some((f) => f.id.includes("price-outlier"))).toBe(false);
    expect(report.findings.find((f) => f.id.includes("price-carried-debt"))).toMatchObject({ category: "reconciled", amount: 394_000 });
  });
  it("a reversed prior charge cannot justify tuition in either ledger order", () => {
    const reversal = { ...debt, id: "undo", reversesId: debt.id };
    for (const entries of [[quote, debt, reversal], [reversal, quote, debt]]) {
      const findings = audit(entries).findings;
      expect(findings.some(f => f.id.includes("price-outlier"))).toBe(true);
      expect(findings.some(f => f.id.includes("price-carried-debt"))).toBe(false);
    }
  });
  it("no prior-debt evidence keeps the suspicious amount visible", () => {
    expect(audit([quote]).findings.some((f) => f.id.includes("price-outlier"))).toBe(true);
  });
  it("foreign-family or ambiguous multi-year debt never explains away the outlier", () => {
    expect(audit([quote, { ...debt, parentId: "other-family" }]).findings.some((f) => f.id.includes("price-outlier"))).toBe(true);
    const rows = [...installments, makeInstallment({ id: "next", studentId: "s-1", trancheNumber: 3, amountDue: 664_000, dueDate: "2028-03-15" })];
    expect(audit([quote, debt], rows).findings.filter((f) => f.id.includes("price-outlier"))).toHaveLength(2);
  });
  it("an unexplained residual remains an outlier even when prior debt exists", () => {
    expect(audit([quote, debt], [{ ...installments[0], amountDue: 1_000_000 }, installments[1]]).findings.some((f) => f.id.includes("price-outlier"))).toBe(true);
  });
  it("an automatic Excel alignment note is not proof of a negotiated price", () => {
    const rows = [{ ...installments[0], amountDue: 1_000_000, customScheduleNote: "Alignement devis Excel (T-105): +730000 DZD absorbés par la dernière tranche" }, installments[1]];
    expect(audit([quote], rows).findings.some((f) => f.id.includes("price-outlier"))).toBe(true);
  });
});

/* ============================================================ */
/*  Fixtures (the T-528 conventions)                             */
/* ============================================================ */

function makeParent(overrides: Partial<Parent> = {}): Parent {
  return {
    id: overrides.id ?? "p-1",
    tenantId: "t-1",
    code: overrides.code ?? "PAR-1",
    firstName: overrides.firstName ?? "Alice",
    lastName: overrides.lastName ?? "Probe",
    phone: overrides.phone ?? "0550000000",
    isActive: true,
    createdAt: "2025-01-01",
    updatedAt: "2025-01-01",
  } as unknown as Parent;
}

function makeStudent(overrides: Partial<Student> = {}): Student {
  return {
    id: overrides.id ?? "s-1",
    tenantId: "t-1",
    code: overrides.code ?? "ELV-2026-000001",
    parentId: overrides.parentId ?? "p-1",
    firstName: overrides.firstName ?? "Kid",
    lastName: overrides.lastName ?? "Probe",
    displayName: null,
    gender: "male",
    birthDate: "2015-01-01",
    enrollmentDate: "2025-09-01",
    level: overrides.level ?? "primaire",
    gradeYear: 1,
    gradeLevel: overrides.gradeLevel ?? "1ap",
    // T-587: the grade-at-time-of-record input (the per-year price basis).
    academicHistory: overrides.academicHistory,
    isActive: true,
  } as unknown as Student;
}

function makeInstallment(overrides: Partial<Installment> = {}): Installment {
  return {
    id: overrides.id ?? "ins-1",
    parentId: overrides.parentId ?? "p-1",
    studentId: overrides.studentId ?? null,
    category: overrides.category ?? "tuition",
    label: overrides.label ?? "Tranche 1",
    amountDue: overrides.amountDue ?? 100_000,
    amountPaid: overrides.amountPaid ?? 0,
    amountPending: overrides.amountPending ?? 0,
    dueDate: overrides.dueDate ?? "2025-09-15",
    paidDate: overrides.paidDate ?? null,
    status: overrides.status ?? "pending",
    trancheNumber: overrides.trancheNumber,
    isCustomSchedule: overrides.isCustomSchedule,
    customScheduleNote: overrides.customScheduleNote,
  };
}

function makeLedgerEntry(overrides: Partial<LedgerEntry> = {}): LedgerEntry {
  return {
    id: overrides.id ?? "led-1",
    tenantId: "t-1",
    accountId: overrides.accountId ?? "parent:p-1:category:tuition",
    parentId: overrides.parentId ?? "p-1",
    studentId: overrides.studentId ?? null,
    category: overrides.category ?? "tuition",
    amount: overrides.amount ?? 100_000,
    type: overrides.type ?? "charge",
    sourceType: overrides.sourceType ?? "installment",
    sourceId: overrides.sourceId ?? "ins-1",
    method: overrides.method ?? null,
    receiptNumber: overrides.receiptNumber ?? null,
    paymentStatus: overrides.paymentStatus ?? null,
    reversesId: overrides.reversesId ?? null,
    description: overrides.description ?? "Scolarité 2026 — Tranche 1",
    actorId: "usr-1",
    actorName: "probe",
    at: overrides.at ?? "2025-09-01",
    metadata: overrides.metadata ?? {},
  };
}

function makePayment(overrides: Partial<Payment> = {}): Payment {
  return {
    id: overrides.id ?? "pay-1",
    tenantId: "t-1",
    receiptNumber: overrides.receiptNumber ?? "REC-2026-000001",
    parentId: overrides.parentId ?? "p-1",
    studentId: overrides.studentId ?? null,
    amount: overrides.amount ?? 50_000,
    method: overrides.method ?? "cash",
    status: overrides.status ?? "paid",
    category: overrides.category ?? "tuition",
    installmentId: overrides.installmentId ?? null,
    proofUrl: null,
    notes: overrides.notes ?? null,
    collectedBy: "usr-1",
    collectedAt: overrides.collectedAt ?? "2026-09-01",
    createdAt: "2026-09-01",
    updatedAt: "2026-09-01",
  } as unknown as Payment;
}

/** The LIVE config shape (the 2026-10-14 forensics): flat 5,000 + the per-grade grid. */
const LIVE_CONFIG: WebhookDiagnosticsPricingConfig = {
  registrationFee: 5_000,
  registrationFeeByGrade: {
    prescolaire_1: 18_000,
    prescolaire_2: 18_000,
    "1ap": 25_000,
    "2ap": 25_000,
    "3ap": 25_000,
    "4ap": 25_000,
    "5ap": 30_000,
    "1am": 25_000,
    "2am": 25_000,
    "3am": 25_000,
    "4am": 30_000,
    "1ere_annee": 25_000,
    "2eme_annee": 25_000,
    "3eme_annee": 30_000,
  },
  tuitionByGradeLevel: {
    "1ap": { annualAmount: 220_000, installments: [89_000, 65_500, 65_500] },
  },
};

function run(params: Partial<Parameters<typeof runWebhookDiagnostics>[0]>): WebhookDiagnosticsReport {
  return runWebhookDiagnostics({
    payments: params.payments ?? [],
    installments: params.installments ?? [],
    ledgerEntries: params.ledgerEntries ?? [],
    allocations: params.allocations ?? [],
    debtSummaries: params.debtSummaries ?? [],
    parents: params.parents ?? [],
    students: params.students ?? [],
    pricingConfig: params.pricingConfig,
    academicYears: params.academicYears,
    yearPricingConfigs: params.yearPricingConfigs,
    now: NOW,
    thresholds: params.thresholds,
  });
}

/** T-587: one academic-year window (the INV-18a attribution input). */
const YEARS: readonly AcademicYearWindow[] = [
  { code: "2024-2025", startDate: "2024-09-01", endDate: "2025-06-30", id: "ay-2425" },
  { code: "2025-2026", startDate: "2025-09-01", endDate: "2026-06-30", id: "ay-2526" },
  { code: "2026-2027", startDate: "2026-09-01", endDate: "2027-06-30", id: "ay-2627" },
];

/** T-587: one recorded academic-history entry (the grade at time of record). */
function historyEntry(
  year: string,
  gradeCode: Student["gradeLevel"],
  className: string | null,
): AcademicHistoryEntry {
  return {
    studentId: "s-1",
    academicYear: year,
    cycle: "primaire",
    level: "primaire",
    gradeCode,
    gradeYear: 1,
    classId: null,
    className,
    gpa: 10,
    rank: null,
    decision: "promoted",
    narrative: null,
  };
}

function norm(s: string | null): string {
  return (s ?? "").replace(/[\u202f\u00a0]/g, " ");
}

function findingsOf(
  report: WebhookDiagnosticsReport,
  category?: WebhookDiagnosticFinding["category"],
): WebhookDiagnosticFinding[] {
  return category ? report.findings.filter((f) => f.category === category) : [...report.findings];
}

function findingById(report: WebhookDiagnosticsReport, id: string): WebhookDiagnosticFinding {
  const f = report.findings.find((x) => x.id === id);
  expect(f, `finding ${id} must exist (ids: ${report.findings.map((x) => x.id).join(", ")})`).toBeDefined();
  return f!;
}

/** The owner's exact live example: the HAMIDI FI encaissement shape. */
function hamidiFiPayment(overrides: Partial<Payment> = {}): Payment {
  return makePayment({
    id: "pay-fi-25000",
    receiptNumber: "IMP-2a3c16a6-db7a-4fee-8232-260c23e1eaf5-FI",
    parentId: "p-hamidi",
    studentId: "stu-2a3c",
    amount: 25_000,
    category: "tuition",
    notes: "Frais d'inscription (FI) — import Excel run run_mukfqlcy_775",
    collectedAt: "2026-09-15",
    ...overrides,
  });
}

/* ============================================================ */
/*  A. THE OWNER'S EXAMPLE — 25,000 FI vs 5,000 configured      */
/* ============================================================ */

describe("T-529 / AUDIT-510 A — the owner's example: the FI encaissement vs the configured prices", () => {
  const fixtures = {
    parents: [
      makeParent({ id: "p-hamidi", code: "PAR-2026-000HAM", firstName: "HAMIDI", lastName: "Famille" }),
      makeParent({ id: "p-1" }),
    ],
    students: [
      makeStudent({ id: "stu-2a3c", code: "ELV-2026-000001", parentId: "p-hamidi", gradeLevel: "1ap" }),
    ],
    payments: [hamidiFiPayment()],
  };

  it("flags the 25,000 FI encaissement as outlier_review (not silence, not a generic warning)", () => {
    const report = run({ ...fixtures, pricingConfig: LIVE_CONFIG });
    const f = findingById(report, "outlier_review:price-fi-pay:pay-fi-25000");
    expect(f.severity).toBe("warning");
    expect(f.parentId).toBe("p-hamidi");
  });

  it("carries BOTH configured references and the exact 20,000 delta (the impact, quantified)", () => {
    const report = run({ ...fixtures, pricingConfig: LIVE_CONFIG });
    const f = findingById(report, "outlier_review:price-fi-pay:pay-fi-25000");
    expect(f.amount).toBe(20_000); // 25,000 − 5,000 (the violated flat reference)
    const flat = f.evidence.find((e) => e.label.includes("Tarif plat configuré"));
    const grade = f.evidence.find((e) => norm(e.label).includes("Tarif par niveau configuré (1ap)"));
    expect(norm(flat?.value ?? "")).toBe("5 000 DZD");
    expect(norm(grade?.value ?? "")).toBe("25 000 DZD");
    expect(norm(f.calculation ?? "")).toContain("25 000 DZD");
    expect(norm(f.calculation ?? "")).toContain("20 000 DZD");
  });

  it("explains WHAT/WHY: follows the per-grade convention, violates the flat configured fee — and names the config tension as the likely root cause", () => {
    const report = run({ ...fixtures, pricingConfig: LIVE_CONFIG });
    const f = findingById(report, "outlier_review:price-fi-pay:pay-fi-25000");
    expect(norm(f.explanation)).toContain("suit le tarif par niveau configuré");
    expect(norm(f.explanation)).toContain("VIOLE le tarif plat configuré");
    expect(norm(f.explanation)).toContain("deux conventions divergentes");
  });

  it("carries the PROVENANCE (the Excel import run — where the amount originated)", () => {
    const report = run({ ...fixtures, pricingConfig: LIVE_CONFIG });
    const f = findingById(report, "outlier_review:price-fi-pay:pay-fi-25000");
    const prov = f.evidence.find((e) => e.label === "Provenance");
    expect(norm(prov?.value ?? "")).toContain("import Excel");
    expect(norm(prov?.value ?? "")).toContain("run_mukfqlcy_775");
  });

  it("carries the POSSIBLE CAUSES dimension (the owner's point 6 — hypotheses, both sides of the ruling)", () => {
    const report = run({ ...fixtures, pricingConfig: LIVE_CONFIG });
    const f = findingById(report, "outlier_review:price-fi-pay:pay-fi-25000");
    expect((f.possibleCauses?.length ?? 0)).toBeGreaterThanOrEqual(3);
    const causes = norm(f.possibleCauses!.join(" | "));
    expect(causes).toContain("deux conventions divergentes");
    expect(causes).toContain("désynchronisation de configuration");
    expect(causes).toContain("sous-facture");
  });

  it("recommends the RESOLUTION without ever rewriting a record (both ruling branches)", () => {
    const report = run({ ...fixtures, pricingConfig: LIVE_CONFIG });
    const f = findingById(report, "outlier_review:price-fi-pay:pay-fi-25000");
    const steps = norm(f.suggestedSteps.join(" | "));
    expect(steps).toContain("Trancher la convention autoritaire");
    expect(steps).toContain("régulariser l'excédent de 20 000 DZD");
    expect(steps).toContain("jamais une écriture manuelle directe");
  });
});

/* ============================================================ */
/*  B. THE CONFIG TENSION — the root cause, surfaced ONCE       */
/* ============================================================ */

describe("T-529 / AUDIT-510 B — the configuration's own two-convention divergence", () => {
  it("surfaces the flat-vs-per-grade tension as ONE root-cause finding with its own causes", () => {
    const report = run({ pricingConfig: LIVE_CONFIG });
    const f = findingById(report, "outlier_review:price-config-tension:registration-fee");
    expect(f.severity).toBe("info");
    expect((f.possibleCauses?.length ?? 0)).toBeGreaterThanOrEqual(2);
    const causes = norm(f.possibleCauses!.join(" | "));
    expect(causes).toContain("CALC-001");
    expect(norm(f.explanation)).toContain("deux prix configurés divergents");
    expect(norm(f.explanation)).toContain("flux d'inscription");
    expect(norm(f.explanation)).toContain("import Excel");
  });

  it("stays silent when the config agrees with itself (flat === every per-grade value)", () => {
    const report = run({
      pricingConfig: {
        registrationFee: 5_000,
        registrationFeeByGrade: { "1ap": 5_000, "2ap": 5_000 },
      },
    });
    expect(report.findings.find((f) => f.id === "outlier_review:price-config-tension:registration-fee")).toBeUndefined();
  });
});

/* ============================================================ */
/*  C. THE VERDICT CLASSES                                       */
/* ============================================================ */

describe("T-529 / AUDIT-510 C — the verdict classes (both/neither/unknown/student-scoped)", () => {
  it("matches BOTH references (an agreeing config) → the reconciled green row with the stated basis", () => {
    const report = run({
      parents: [makeParent({ id: "p-hamidi" })],
      students: [makeStudent({ id: "stu-2a3c", parentId: "p-hamidi", gradeLevel: "1ap" })],
      payments: [hamidiFiPayment({ id: "pay-ok", amount: 5_000 })],
      pricingConfig: { registrationFee: 5_000, registrationFeeByGrade: { "1ap": 5_000 } },
    });
    const f = findingById(report, "reconciled:price-fi-pay-ok:pay-ok");
    expect(norm(f.explanation)).toContain("correspond au tarif d'inscription configuré");
    expect(norm(f.explanation)).toContain("5 000 DZD");
  });

  it("matches NEITHER reference → the confirmed_mismatch configured-price violation", () => {
    const report = run({
      parents: [makeParent({ id: "p-hamidi" })],
      students: [makeStudent({ id: "stu-2a3c", parentId: "p-hamidi", gradeLevel: "1ap" })],
      payments: [hamidiFiPayment({ id: "pay-bad", amount: 77_777 })],
      pricingConfig: LIVE_CONFIG,
    });
    const f = findingById(report, "confirmed_mismatch:price-fi-pay-violation:pay-bad");
    expect(f.severity).toBe("warning");
    expect(norm(f.explanation)).toContain("AUCUN tarif configuré");
    expect((f.possibleCauses?.length ?? 0)).toBeGreaterThanOrEqual(2);
  });

  it("unknown student (no grade reference possible) → the unverified posture, never a violation claim", () => {
    const report = run({
      parents: [makeParent({ id: "p-hamidi" })],
      payments: [hamidiFiPayment({ id: "pay-noref", studentId: null })],
      pricingConfig: LIVE_CONFIG,
    });
    const f = findingById(report, "unverified:price-fi-pay-noref:pay-noref");
    expect(norm(f.explanation)).toContain("non vérifiable");
  });

  it("the family-level « nouvelle famille » registration charge conforming to the flat fee → reconciled (the MERSEL shape)", () => {
    const report = run({
      parents: [makeParent({ id: "p-mersel", code: "PAR-2026-FC78AF", firstName: "MERSEL", lastName: "MERSELFARes" })],
      ledgerEntries: [
        makeLedgerEntry({
          id: "led-fee",
          parentId: "p-mersel",
          studentId: null,
          category: "other",
          amount: 5_000,
          sourceType: "manual_entry",
          sourceId: "reg-PAR-2026-FC78AF-fee",
          description: "Frais d'inscription 2026 (nouvelle famille)",
          metadata: { type: "registration_fee" },
        }),
      ],
      pricingConfig: LIVE_CONFIG,
    });
    const f = findingById(report, "reconciled:price-fi-charge-ok:led-fee");
    expect(norm(f.explanation)).toContain("plat familial");
    expect(norm(f.explanation)).toContain("5 000 DZD");
  });

  it("a registration charge diverging from the flat fee → the outlier finding with the delta", () => {
    const report = run({
      parents: [makeParent({ id: "p-mersel" })],
      ledgerEntries: [
        makeLedgerEntry({
          id: "led-fee2",
          parentId: "p-mersel",
          studentId: null,
          category: "other",
          amount: 7_000,
          sourceType: "manual_entry",
          sourceId: "reg-PAR-1-fee",
          description: "Frais d'inscription 2026 (nouvelle famille)",
          metadata: { type: "registration_fee" },
        }),
      ],
      pricingConfig: LIVE_CONFIG,
    });
    const f = findingById(report, "outlier_review:price-fi-charge:led-fee2");
    expect(f.amount).toBe(2_000);
  });
});

/* ============================================================ */
/*  D. THE HONEST DEGRADATION — no catalog supplied             */
/* ============================================================ */

describe("T-529 / AUDIT-510 D — the honest degradation when no price catalog is supplied", () => {
  it("emits exactly ONE unverified coverage finding — never silent, never spam", () => {
    const report = run({
      parents: [makeParent({ id: "p-hamidi" })],
      students: [makeStudent({ id: "stu-1", parentId: "p-hamidi", gradeLevel: "1ap" })],
      payments: [hamidiFiPayment(), makePayment({ id: "pay-2", amount: 10_000 })],
      // NO pricingConfig
    });
    expect(report.coverage.pricingConfig).toBe(false);
    const coverageFindings = report.findings.filter((f) => f.id === "unverified:price-noconfig:catalog");
    expect(coverageFindings).toHaveLength(1);
    // and NOT one finding per payment:
    expect(report.findings.filter((f) => f.id.startsWith("outlier_review:price-fi-pay:"))).toHaveLength(0);
    expect(report.findings.filter((f) => f.id.startsWith("unverified:price-fi-pay-noref:"))).toHaveLength(0);
    expect(report.findings.find((f) => f.id === "outlier_review:price-config-tension:registration-fee")).toBeUndefined();
  });

  it("the other classes still run without a catalog (the pay-no-ledger class untouched)", () => {
    const report = run({
      parents: [makeParent({ id: "p-hamidi" })],
      payments: [makePayment({ id: "pay-nol", parentId: "p-hamidi", amount: 10_000 })],
    });
    expect(report.findings.find((f) => f.id === "confirmed_mismatch:pay-no-ledger:pay-nol")).toBeDefined();
  });

  it("with a catalog supplied, the coverage flag flips and no degradation finding appears", () => {
    const report = run({ pricingConfig: LIVE_CONFIG });
    expect(report.coverage.pricingConfig).toBe(true);
    expect(report.findings.find((f) => f.id === "unverified:price-noconfig:catalog")).toBeUndefined();
  });
});

/* ============================================================ */
/*  E. THE ALL-ORIGINS COVERAGE (AUDIT-509)                      */
/* ============================================================ */

describe("T-529 / AUDIT-509 E — the all-origins coverage: the identity-form census + the unchanged T-528 classes", () => {
  it("the coverage censuses every charge identity form present on the books", () => {
    const report = run({
      ledgerEntries: [
        makeLedgerEntry({ id: "led-a", sourceType: "installment", sourceId: "51925330-98e3-4890-9c71-235052d4477d", amount: 1_000 }),
        makeLedgerEntry({ id: "led-b", sourceType: "installment", sourceId: "reg-ELV-2026-XXX-t1", amount: 2_000 }),
        makeLedgerEntry({ id: "led-c", sourceType: "bulk_import", sourceId: "stu-1:DEVIS_ANNUEL", amount: 3_000 }),
        makeLedgerEntry({ id: "led-d", sourceType: "manual_entry", sourceId: "reg-PAR-1-fee", amount: 4_000 }),
        makeLedgerEntry({ id: "led-e", sourceType: "adjustment", sourceId: "whatever", amount: 5_000 }),
      ],
    });
    expect(report.coverage.chargeForms).toEqual({
      "installment-pk": 1,
      "installment-reg-identity": 1,
      "bulk-import-stem": 1,
      "manual-entry": 1,
      other: 1,
    });
  });

  it("the T-528 reg-identity resolution is UNCHANGED when a config is supplied (the manually-created family keeps its green row)", () => {
    const report = run({
      parents: [makeParent({ id: "p-mersel", code: "PAR-2026-FC78AF" })],
      students: [
        makeStudent({ id: "stu-omar", code: "ELV-2026-0CF277", parentId: "p-mersel", firstName: "Omar", lastName: "Khelifi", gradeLevel: "3eme_annee" }),
      ],
      installments: [
        makeInstallment({
          id: "98ed91e2-eaf4-4cae-baec-79f5b737cf8c",
          parentId: "p-mersel",
          studentId: "stu-omar",
          category: "tuition",
          label: "Année complète",
          trancheNumber: 1,
          amountDue: 365_000,
          amountPaid: 5_000,
          status: "partial",
        }),
      ],
      ledgerEntries: [
        makeLedgerEntry({
          id: "e8afa61f-3f75-4a18-bde1-40900f219057",
          parentId: "p-mersel",
          studentId: "stu-omar",
          category: "tuition",
          amount: 365_000,
          sourceType: "installment",
          sourceId: "reg-ELV-2026-0CF277-t1",
          description: "Scolarité 2026 — Tranche 1 (3eme_annee)",
          at: "2026-10-13T12:40:43.792Z",
        }),
      ],
      pricingConfig: LIVE_CONFIG,
    });
    // NOT dangling…
    expect(report.findings.find((f) => f.id === "confirmed_mismatch:charge-dangling:e8afa61f-3f75-4a18-bde1-40900f219057")).toBeUndefined();
    // …positively reconciled through the reg-identity (the green row the owner must see after the rebuild):
    const ok = findingById(report, "reconciled:charge-reg-resolved:e8afa61f-3f75-4a18-bde1-40900f219057");
    expect(ok.amount).toBe(365_000);
  });
});

/* ============================================================ */
/*  F. THE 7-POINT STRUCTURE — the possibleCauses dimension      */
/* ============================================================ */

describe("T-529 F — the owner's 7-point structure: the possibleCauses dimension", () => {
  it("the genuine dangling-charge finding (the owner's reported class) carries the causes dimension", () => {
    const report = run({
      ledgerEntries: [
        makeLedgerEntry({ id: "led-dangling", sourceType: "installment", sourceId: "reg-ELV-2026-UNKNOWN-t9", amount: 50_000 }),
      ],
      installments: [makeInstallment({ id: "ins-real", studentId: null })],
    });
    const f = findingById(report, "confirmed_mismatch:charge-dangling:led-dangling");
    expect((f.possibleCauses?.length ?? 0)).toBeGreaterThanOrEqual(2);
  });

  it("the same-student duplicate finding carries the causes dimension", () => {
    const report = run({
      parents: [makeParent({ id: "p-1" })],
      students: [makeStudent({ id: "s-1", parentId: "p-1" })],
      payments: [
        makePayment({ id: "pay-d1", parentId: "p-1", studentId: "s-1", amount: 25_000, receiptNumber: "REC-1", collectedAt: "2026-09-15" }),
        makePayment({ id: "pay-d2", parentId: "p-1", studentId: "s-1", amount: 25_000, receiptNumber: "REC-2", collectedAt: "2026-09-15" }),
      ],
    });
    const f = findingById(report, "duplicate_event:dup-tuple:pay-d1");
    expect((f.possibleCauses?.length ?? 0)).toBeGreaterThanOrEqual(2);
  });

  it("the FI encaissement divergence carries all seven dimensions (what/where/why/impact/evidence/causes/resolution)", () => {
    const report = run({
      parents: [makeParent({ id: "p-hamidi" })],
      students: [makeStudent({ id: "stu-2a3c", parentId: "p-hamidi", gradeLevel: "1ap" })],
      payments: [hamidiFiPayment()],
      pricingConfig: LIVE_CONFIG,
    });
    const f = findingById(report, "outlier_review:price-fi-pay:pay-fi-25000");
    // 1 what / 2 where / 3 why / 4 impact / 5 evidence / 6 causes / 7 resolution:
    expect(f.title.length).toBeGreaterThan(0); // 1
    expect(f.parentId).toBe("p-hamidi"); // 2
    expect(f.recordIds.payment).toBe("pay-fi-25000"); // 2
    expect(norm(f.explanation)).toContain("VIOLE"); // 3
    expect(f.amount).toBe(20_000); // 4
    expect(f.calculation).toBeTruthy(); // 4
    expect(f.evidence.length).toBeGreaterThanOrEqual(4); // 5
    expect((f.possibleCauses ?? []).length).toBeGreaterThanOrEqual(3); // 6
    expect(f.suggestedSteps.length).toBeGreaterThanOrEqual(2); // 7
  });
});

/* ============================================================ */
/*  G. THE CHARTER — read-only + deterministic                   */
/* ============================================================ */

describe("T-529 G — the read-only charter + determinism", () => {
  it("never mutates any input record (the frozen-copy pin, extended to the config)", () => {
    const payments = [hamidiFiPayment()];
    const entries = [
      makeLedgerEntry({ id: "led-fee", sourceType: "manual_entry", sourceId: "reg-PAR-1-fee", amount: 5_000, description: "Frais d'inscription 2026 (nouvelle famille)", metadata: { type: "registration_fee" } }),
    ];
    const config = { ...LIVE_CONFIG, registrationFeeByGrade: { ...LIVE_CONFIG.registrationFeeByGrade } };
    const snapshot = JSON.stringify({ payments, entries, config });
    run({ payments, ledgerEntries: entries, pricingConfig: config });
    expect(JSON.stringify({ payments, entries, config })).toBe(snapshot);
  });

  it("the audit is deterministic (the same inputs → the same report)", () => {
    const params = {
      parents: [makeParent({ id: "p-hamidi" })],
      students: [makeStudent({ id: "stu-1", parentId: "p-hamidi", gradeLevel: "1ap" })],
      payments: [hamidiFiPayment()],
      pricingConfig: LIVE_CONFIG,
    } as const;
    const r1 = run({ ...params });
    const r2 = run({ ...params });
    expect(r2.counts).toEqual(r1.counts);
    expect(r2.findings.length).toBe(r1.findings.length);
    expect(JSON.stringify(r2.findings.map((f) => f.id))).toBe(JSON.stringify(r1.findings.map((f) => f.id)));
  });

  it("the config-first price basis: a config whose tuition grid diverges from the matrix drives the expected annual", () => {
    const report = run({
      parents: [makeParent({ id: "p-1" })],
      students: [makeStudent({ id: "s-1", parentId: "p-1", gradeLevel: "1ap" })],
      installments: [
        makeInstallment({ id: "ins-t1", studentId: "s-1", category: "tuition", label: "Tranche 1", trancheNumber: 1, amountDue: 89_000 }),
        makeInstallment({ id: "ins-t2", studentId: "s-1", category: "tuition", label: "Tranche 2", trancheNumber: 2, amountDue: 65_500 }),
        makeInstallment({ id: "ins-t3", studentId: "s-1", category: "tuition", label: "Tranche 3", trancheNumber: 3, amountDue: 65_500 }),
      ],
      // T-587: the config-first basis is now the YEAR'S OWN configuration
      // (the rows attribute to 2025-2026 through their due dates) — the
      // ACTIVE-config passthrough no longer drives historical price audits.
      yearPricingConfigs: {
        "2025-2026": {
          registrationFee: 5_000,
          registrationFeeByGrade: { "1ap": 25_000 },
          tuitionByGradeLevel: { "1ap": { annualAmount: 400_000, installments: [160_000, 120_000, 120_000] } },
        },
      },
    });
    // The CONFIG's 400,000 drives the outlier math (not the matrix's 220,000 —
    // the multiplier-2 threshold means 220,000 vs 400,000 stays inside the
    // band; the reconciled price-ok row states the CONFIG's expected total).
    const ok = report.findings.find((f) => f.id === "reconciled:price-ok:s-1");
    expect(ok).toBeDefined();
    expect(norm(ok!.explanation)).toContain("400 000 DZD");
    // The basis evidence names the year's own configuration.
    const basisLine = ok!.evidence.find((e) => e.label === "Base tarifaire");
    expect(basisLine).toBeDefined();
    expect(basisLine!.value).toContain("Tarifs configurés de l'année 2025-2026");
  });
});

/* ============================================================ */
/*  T-587 — the year-attributed price basis (§16.1.2, the        */
/*  Session-70 pricing-basis stage)                               */
/* ============================================================ */

describe("T-587 — the year-attributed price basis (the two-era extension)", () => {
  const CONFIG_2526: WebhookDiagnosticsPricingConfig = {
    registrationFee: 5_000,
    registrationFeeByGrade: { "1ap": 25_000 },
    tuitionByGradeLevel: { "1ap": { annualAmount: 200_000, installments: [80_000, 60_000, 60_000] } },
  };
  const CONFIG_2627: WebhookDiagnosticsPricingConfig = {
    registrationFee: 5_000,
    registrationFeeByGrade: { "1ap": 25_000 },
    tuitionByGradeLevel: { "1ap": { annualAmount: 220_000, installments: [89_000, 65_500, 65_500] } },
  };

  it("two eras each conforming to THEIR OWN config both reconcile — the pooled silent band dies", () => {
    const report = run({
      parents: [makeParent({ id: "p-1" })],
      students: [makeStudent({ id: "s-1", parentId: "p-1", gradeLevel: "1ap" })],
      installments: [
        // 2025-2026: 80 000 + 60 000 + 60 000 = 200 000 (that year's config).
        makeInstallment({ id: "ins-a1", studentId: "s-1", trancheNumber: 1, amountDue: 80_000, dueDate: "2025-09-15" }),
        makeInstallment({ id: "ins-a2", studentId: "s-1", trancheNumber: 2, amountDue: 60_000, dueDate: "2025-12-15" }),
        makeInstallment({ id: "ins-a3", studentId: "s-1", trancheNumber: 3, amountDue: 60_000, dueDate: "2026-03-15" }),
        // 2026-2027: 89 000 + 65 500 + 65 500 = 220 000 (that year's config).
        makeInstallment({ id: "ins-b1", studentId: "s-1", trancheNumber: 1, amountDue: 89_000, dueDate: "2026-09-15" }),
        makeInstallment({ id: "ins-b2", studentId: "s-1", trancheNumber: 2, amountDue: 65_500, dueDate: "2026-12-15" }),
        makeInstallment({ id: "ins-b3", studentId: "s-1", trancheNumber: 3, amountDue: 65_500, dueDate: "2027-03-15" }),
      ],
      academicYears: YEARS,
      yearPricingConfigs: { "2025-2026": CONFIG_2526, "2026-2027": CONFIG_2627 },
    });
    // The pooled engine compared 420 000 against ONE expected annual and
    // produced NO per-year verdict at all (the silent band). Now each year
    // carries its own conformance claim with its own expected total.
    const ok2526 = findingById(report, "reconciled:price-ok:s-1:2025-2026");
    const ok2627 = findingById(report, "reconciled:price-ok:s-1:2026-2027");
    expect(norm(ok2526.explanation)).toContain("200 000 DZD");
    expect(norm(ok2627.explanation)).toContain("220 000 DZD");
    expect(findingsOf(report).some((f) => f.id.startsWith("outlier_review:price-outlier"))).toBe(false);
    // The banner census: both years on their own configuration.
    expect(report.coverage.priceBasis).toEqual([
      { year: "2026-2027", basis: "config", autisteStudents: 0 },
      { year: "2025-2026", basis: "config", autisteStudents: 0 },
    ]);
  });

  it("three pooled years no longer manufacture a false outlier — each year reconciles on its own basis", () => {
    const report = run({
      parents: [makeParent({ id: "p-1" })],
      students: [makeStudent({ id: "s-1", parentId: "p-1", gradeLevel: "1ap" })],
      installments: [
        makeInstallment({ id: "ins-a1", studentId: "s-1", trancheNumber: 1, amountDue: 80_000, dueDate: "2025-09-15" }),
        makeInstallment({ id: "ins-a2", studentId: "s-1", trancheNumber: 2, amountDue: 60_000, dueDate: "2025-12-15" }),
        makeInstallment({ id: "ins-a3", studentId: "s-1", trancheNumber: 3, amountDue: 60_000, dueDate: "2026-03-15" }),
        makeInstallment({ id: "ins-b1", studentId: "s-1", trancheNumber: 1, amountDue: 89_000, dueDate: "2026-09-15" }),
        makeInstallment({ id: "ins-b2", studentId: "s-1", trancheNumber: 2, amountDue: 65_500, dueDate: "2026-12-15" }),
        makeInstallment({ id: "ins-b3", studentId: "s-1", trancheNumber: 3, amountDue: 65_500, dueDate: "2027-03-15" }),
        // 2024-2025: 75 000 + 45 000 + 40 000 = 160 000 (that year's config).
        makeInstallment({ id: "ins-c1", studentId: "s-1", trancheNumber: 1, amountDue: 75_000, dueDate: "2024-09-15" }),
        makeInstallment({ id: "ins-c2", studentId: "s-1", trancheNumber: 2, amountDue: 45_000, dueDate: "2024-12-15" }),
        makeInstallment({ id: "ins-c3", studentId: "s-1", trancheNumber: 3, amountDue: 40_000, dueDate: "2025-03-15" }),
      ],
      academicYears: YEARS,
      yearPricingConfigs: {
        "2024-2025": {
          registrationFee: 5_000,
          registrationFeeByGrade: { "1ap": 25_000 },
          tuitionByGradeLevel: { "1ap": { annualAmount: 160_000, installments: [75_000, 45_000, 40_000] } },
        },
        "2025-2026": CONFIG_2526,
        "2026-2027": CONFIG_2627,
      },
    });
    // The pooled sum (580 000 > 2× 220 000) used to fire ONE misleading
    // outlier blaming the whole corpus; now every year reconciles.
    expect(findingsOf(report).some((f) => f.id.startsWith("outlier_review:price-outlier"))).toBe(false);
    expect(report.coverage.priceBasis.map((y) => y.year)).toEqual(["2026-2027", "2025-2026", "2024-2025"]);
    expect(findingsOf(report).filter((f) => f.id.startsWith("reconciled:price-ok:s-1:")).length).toBe(3);
  });

  it("the AUTISTE branch is live: the integration program reconciles against REAL_TUITION_AUTISTE, never the grade matrix", () => {
    const report = run({
      parents: [makeParent({ id: "p-1" })],
      students: [
        makeStudent({
          id: "s-1",
          parentId: "p-1",
          gradeLevel: "prescolaire_2",
          academicHistory: [historyEntry("2026-2027", "prescolaire_2", "AUTISTE")],
        }),
      ],
      installments: [
        // The import engine's autiste schedule: 100 000 + 75 000 + 75 000 = 250 000
        // (etatRealScheduleFor parity) + FI 23 000.
        makeInstallment({ id: "ins-au1", studentId: "s-1", trancheNumber: 1, amountDue: 100_000, dueDate: "2026-09-15" }),
        makeInstallment({ id: "ins-au2", studentId: "s-1", trancheNumber: 2, amountDue: 75_000, dueDate: "2026-12-15" }),
        makeInstallment({ id: "ins-au3", studentId: "s-1", trancheNumber: 3, amountDue: 75_000, dueDate: "2027-03-15" }),
        makeInstallment({ id: "ins-fi", studentId: "s-1", trancheNumber: 0, amountDue: 23_000, dueDate: "2026-09-15", label: "Frais d'inscription (FI)" }),
      ],
      academicYears: YEARS,
    });
    const ok = findingById(report, "reconciled:price-ok:s-1");
    expect(norm(ok.explanation)).toContain("250 000 DZD");
    const basisLine = ok.evidence.find((e) => e.label === "Base tarifaire");
    expect(basisLine!.value).toContain("Programme d'intégration (autisme)");
    // The FI row reconciles against REAL_FI_AUTISTE (23 000), not the
    // prescolaire_2 matrix fee — no price-fi outlier.
    expect(findingsOf(report).some((f) => f.id.startsWith("outlier_review:price-fi"))).toBe(false);
    expect(report.coverage.priceBasis).toEqual([
      { year: "2026-2027", basis: "matrice", autisteStudents: 1 },
    ]);
  });

  it("the grade AT TIME OF RECORD prices the historical year (not the student's current grade)", () => {
    const report = run({
      parents: [makeParent({ id: "p-1" })],
      students: [
        makeStudent({
          id: "s-1",
          parentId: "p-1",
          gradeLevel: "3ap", // promoted since — the CURRENT grade
          academicHistory: [historyEntry("2025-2026", "2ap", "2AP")], // the recorded 2025-2026 grade
        }),
      ],
      installments: [
        // 2025-2026 rows at the 2ap matrix: 97 000 + 71 500 + 71 500 = 240 000.
        makeInstallment({ id: "ins-a1", studentId: "s-1", trancheNumber: 1, amountDue: 97_000, dueDate: "2025-09-15" }),
        makeInstallment({ id: "ins-a2", studentId: "s-1", trancheNumber: 2, amountDue: 71_500, dueDate: "2025-12-15" }),
        makeInstallment({ id: "ins-a3", studentId: "s-1", trancheNumber: 3, amountDue: 71_500, dueDate: "2026-03-15" }),
      ],
      academicYears: YEARS,
    });
    const ok = findingById(report, "reconciled:price-ok:s-1");
    // The 2025-2026 audit cites the 2ap expectation (240 000), never the
    // current 3ap grade's 255 000.
    expect(norm(ok.explanation)).toContain("240 000 DZD");
    expect(norm(ok.explanation)).not.toContain("255 000");
    const basisLine = ok.evidence.find((e) => e.label === "Base tarifaire");
    expect(basisLine!.value).toContain("niveau 2ap enregistré pour l'année");
  });

  it("a year without its own configuration falls back to the DOCUMENTED flat matrix — named in the evidence and the census", () => {
    const report = run({
      parents: [makeParent({ id: "p-1" })],
      students: [makeStudent({ id: "s-1", parentId: "p-1", gradeLevel: "1ap" })],
      installments: [
        makeInstallment({ id: "ins-b1", studentId: "s-1", trancheNumber: 1, amountDue: 89_000, dueDate: "2026-09-15" }),
        makeInstallment({ id: "ins-b2", studentId: "s-1", trancheNumber: 2, amountDue: 65_500, dueDate: "2026-12-15" }),
        makeInstallment({ id: "ins-b3", studentId: "s-1", trancheNumber: 3, amountDue: 65_500, dueDate: "2027-03-15" }),
      ],
      academicYears: YEARS,
      // No 2026-2027 entry: the documented flat-matrix last resort applies.
    });
    const ok = findingById(report, "reconciled:price-ok:s-1");
    expect(norm(ok.explanation)).toContain("220 000 DZD");
    const basisLine = ok.evidence.find((e) => e.label === "Base tarifaire");
    expect(basisLine!.value).toContain("Matrice officielle 2026/27 (repli)");
    expect(report.coverage.priceBasis).toEqual([
      { year: "2026-2027", basis: "matrice", autisteStudents: 0 },
    ]);
  });

  it("a single-year student keeps the unsuffixed historical finding ids (byte-stable)", () => {
    const report = run({
      parents: [makeParent({ id: "p-1" })],
      students: [makeStudent({ id: "s-1", parentId: "p-1", gradeLevel: "1ap" })],
      installments: [
        makeInstallment({ id: "ins-b1", studentId: "s-1", trancheNumber: 1, amountDue: 89_000, dueDate: "2026-09-15" }),
        makeInstallment({ id: "ins-b2", studentId: "s-1", trancheNumber: 2, amountDue: 65_500, dueDate: "2026-12-15" }),
        makeInstallment({ id: "ins-b3", studentId: "s-1", trancheNumber: 3, amountDue: 65_500, dueDate: "2027-03-15" }),
      ],
      academicYears: YEARS,
    });
    expect(report.findings.some((f) => f.id === "reconciled:price-ok:s-1")).toBe(true);
    expect(report.findings.some((f) => f.id.includes("price-ok:s-1:"))).toBe(false);
  });
});

/* ============================================================ */
/*  Session-70 task 2 — the symmetric FI deviation tolerance      */
/*  (§16.1.3's first gate repair)                                  */
/* ============================================================ */

describe("Session-70 task 2 — the symmetric FI deviation tolerance", () => {
  function fiCorpus(fiAmount: number, gradeLevel: Student["gradeLevel"] = "1ap") {
    return {
      parents: [makeParent({ id: "p-1" })],
      students: [makeStudent({ id: "s-1", parentId: "p-1", gradeLevel })],
      installments: [
        makeInstallment({
          id: "ins-fi", studentId: "s-1", trancheNumber: 0, amountDue: fiAmount,
          dueDate: "2026-09-15", label: "Frais d'inscription (FI)",
        }),
        makeInstallment({ id: "ins-t1", studentId: "s-1", trancheNumber: 1, amountDue: 89_000, dueDate: "2026-09-15" }),
        makeInstallment({ id: "ins-t2", studentId: "s-1", trancheNumber: 2, amountDue: 65_500, dueDate: "2026-12-15" }),
        makeInstallment({ id: "ins-t3", studentId: "s-1", trancheNumber: 3, amountDue: 65_500, dueDate: "2027-03-15" }),
      ],
      academicYears: YEARS,
    };
  }

  it("a moderate FI OVERCHARGE (80 % on a 25 000 grade) is flagged — the old ×2 blind band is gone", () => {
    // 45 000 vs 25 000: the old gate needed > 75 000 (2× the fee) to fire.
    const report = run(fiCorpus(45_000));
    const f = findingById(report, "outlier_review:price-fi:s-1");
    expect(norm(f.explanation)).toContain("80 % en trop");
    expect(f.amount).toBe(20_000);
  });

  it("an FI UNDERCHARGE (60 %) is flagged — the low side was structurally invisible before", () => {
    // 10 000 vs 25 000: the old |Δ| > 2×expected gate could never fire on
    // the undercharge side (amountDue >= 0 caps the deviation at 25 000).
    const report = run(fiCorpus(10_000));
    const f = findingById(report, "outlier_review:price-fi:s-1");
    expect(norm(f.explanation)).toContain("60 % en moins");
    expect(f.amount).toBe(-15_000);
  });

  it("the autiste fallback margin stays silent by default (23 000 vs 18 000 = 27,8 % < 30 %)", () => {
    // An autiste student WITHOUT a recorded history entry falls back to the
    // prescolaire_2 matrix fee (18 000); the real autiste fee is 23 000 —
    // the default ratio deliberately sits ABOVE that margin.
    const report = run(fiCorpus(23_000, "prescolaire_2"));
    expect(findingsOf(report).some((f) => f.id.startsWith("outlier_review:price-fi"))).toBe(false);
  });

  it("a conforming FI stays silent (25 000 on the 25 000 grade)", () => {
    const report = run(fiCorpus(25_000));
    expect(findingsOf(report).some((f) => f.id.startsWith("outlier_review:price-fi"))).toBe(false);
  });

  it("the tolerance is CONFIGURABLE — a tightened ratio (10 %) flags the autiste-fallback margin", () => {
    const report = run({ ...fiCorpus(23_000, "prescolaire_2"), thresholds: { fiDeviationRatio: 0.1 } });
    const f = findingById(report, "outlier_review:price-fi:s-1");
    expect(norm(f.explanation)).toContain("28 % en trop");
  });
});

/* ============================================================ */
/*  Session-71 task 1 — the check-7bis year threading            */
/*  (the ACTIVE-config FI-payment compliance lane onto the       */
/*  per-year basis — the lane T-587 left untouched)              */
/* ============================================================ */

describe("Session-71 task 1 — the check-7bis year threading (§16.1.1's remaining lane)", () => {
  /** A 2025-2026 FI encaissement in its year's OWN agreeing catalog. */
  function historicalFiPayment(overrides: Partial<Payment> = {}): Payment {
    return makePayment({
      id: "pay-fi-hist",
      receiptNumber: "IMP-11111111-2222-3333-4444-555555555555-FI",
      parentId: "p-1",
      studentId: "s-1",
      amount: 18_000,
      category: "tuition",
      notes: "Frais d'inscription (FI) — import Excel",
      collectedAt: "2025-10-15",
      ...overrides,
    });
  }

  it("RED: a 2025-2026 FI of 18 000 reconciles against ITS year's catalog — the ACTIVE 2026-2027 grid no longer manufactures a false violation", () => {
    const report = run({
      parents: [makeParent({ id: "p-1" })],
      students: [makeStudent({ id: "s-1", parentId: "p-1", gradeLevel: "1ap" })],
      payments: [historicalFiPayment()],
      academicYears: YEARS,
      // The year's OWN catalog: an agreeing flat + per-grade grid.
      yearPricingConfigs: {
        "2025-2026": { registrationFee: 18_000, registrationFeeByGrade: { "1ap": 18_000 } },
      },
      // The ACTIVE catalog is the 2026-2027 shape (flat 5 000 / 1ap 25 000).
      pricingConfig: LIVE_CONFIG,
    });
    // BEFORE the threading: 18 000 vs flat 5 000 AND 1ap 25 000 (the ACTIVE
    // grid) → matches NEITHER → the false configured-price violation.
    expect(
      report.findings.find((f) => f.id === "confirmed_mismatch:price-fi-pay-violation:pay-fi-hist"),
    ).toBeUndefined();
    // AFTER: judged against the 2025-2026 catalog → BOTH references match.
    const f = findingById(report, "reconciled:price-fi-pay-ok:pay-fi-hist");
    expect(norm(f.explanation)).toContain("18 000 DZD");
  });

  it("the reconciled historical FI names ITS year's catalog as the basis (the « Base tarifaire » evidence line)", () => {
    const report = run({
      parents: [makeParent({ id: "p-1" })],
      students: [makeStudent({ id: "s-1", parentId: "p-1", gradeLevel: "1ap" })],
      payments: [historicalFiPayment()],
      academicYears: YEARS,
      yearPricingConfigs: {
        "2025-2026": { registrationFee: 18_000, registrationFeeByGrade: { "1ap": 18_000 } },
      },
      pricingConfig: LIVE_CONFIG,
    });
    const f = findingById(report, "reconciled:price-fi-pay-ok:pay-fi-hist");
    const basis = f.evidence.find((e) => e.label === "Base tarifaire");
    expect(basis).toBeDefined();
    expect(norm(basis?.value ?? "")).toContain("2025-2026");
    expect(norm(basis?.value ?? "")).toContain("Tarifs configurés");
  });

  it("RED: the grade AT TIME OF RECORD prices the historical FI — not the student's CURRENT grade", () => {
    const report = run({
      parents: [makeParent({ id: "p-1" })],
      students: [
        makeStudent({
          id: "s-1",
          parentId: "p-1",
          gradeLevel: "5ap", // the CURRENT grade — 30 000 in the year grid
          academicHistory: [historyEntry("2026-2027", "1ap", null)], // the recorded grade: 1ap
        }),
      ],
      payments: [
        makePayment({
          id: "pay-fi-grade",
          receiptNumber: "REC-2026-000009",
          parentId: "p-1",
          studentId: "s-1",
          amount: 25_000,
          notes: "Frais d'inscription (FI)",
          collectedAt: "2026-10-01",
        }),
      ],
      academicYears: YEARS,
      yearPricingConfigs: {
        "2026-2027": { registrationFee: 5_000, registrationFeeByGrade: { "1ap": 25_000, "5ap": 30_000 } },
      },
      pricingConfig: LIVE_CONFIG,
    });
    // BEFORE: the CURRENT grade (5ap → 30 000) is the reference → 25 000
    // matches NEITHER the flat 5 000 nor 5ap 30 000 → the false violation.
    expect(
      report.findings.find((f) => f.id === "confirmed_mismatch:price-fi-pay-violation:pay-fi-grade"),
    ).toBeUndefined();
    // AFTER: the RECORDED 2026-2027 grade (1ap → 25 000) is the reference →
    // the divergence class (follows the grade, violates the flat) naming the
    // year's own catalog as the basis.
    const f = findingById(report, "outlier_review:price-fi-pay:pay-fi-grade");
    const grade = f.evidence.find((e) => norm(e.label).includes("Tarif par niveau configuré (1ap)"));
    expect(norm(grade?.value ?? "")).toBe("25 000 DZD");
    const basis = f.evidence.find((e) => e.label === "Base tarifaire");
    expect(norm(basis?.value ?? "")).toContain("2026-2027");
    expect(norm(basis?.value ?? "")).toContain("enregistré pour l'année");
  });

  it("a registration CHARGE reconciles against the year of its booking date — not the ACTIVE catalog", () => {
    const report = run({
      parents: [makeParent({ id: "p-mersel" })],
      ledgerEntries: [
        makeLedgerEntry({
          id: "led-fee-hist",
          parentId: "p-mersel",
          studentId: null,
          category: "other",
          amount: 18_000, // the 2025-2026 flat — NOT the ACTIVE 5 000
          sourceType: "manual_entry",
          sourceId: "reg-PAR-1-fee",
          description: "Frais d'inscription 2025 (nouvelle famille)",
          metadata: { type: "registration_fee" },
          at: "2025-10-01",
        }),
      ],
      academicYears: YEARS,
      yearPricingConfigs: {
        "2025-2026": { registrationFee: 18_000, registrationFeeByGrade: { "1ap": 18_000 } },
      },
      pricingConfig: LIVE_CONFIG,
    });
    // BEFORE: judged against the ACTIVE flat 5 000 → the outlier with a
    // 13 000 delta. AFTER: reconciled against the 2025-2026 flat.
    expect(
      report.findings.find((f) => f.id === "outlier_review:price-fi-charge:led-fee-hist"),
    ).toBeUndefined();
    const f = findingById(report, "reconciled:price-fi-charge-ok:led-fee-hist");
    expect(norm(f.explanation)).toContain("18 000 DZD");
  });

  it("a year WITHOUT its own catalog keeps the DOCUMENTED ACTIVE-config fallback — named in the evidence", () => {
    const report = run({
      parents: [makeParent({ id: "p-1" })],
      students: [makeStudent({ id: "s-1", parentId: "p-1", gradeLevel: "1ap" })],
      payments: [
        makePayment({
          id: "pay-fi-fallback",
          receiptNumber: "REC-2024-000001",
          parentId: "p-1",
          studentId: "s-1",
          amount: 25_000,
          notes: "Frais d'inscription (FI)",
          collectedAt: "2024-10-15", // → 2024-2025: no own catalog in yearPricingConfigs
        }),
      ],
      academicYears: YEARS,
      yearPricingConfigs: {
        "2025-2026": { registrationFee: 18_000, registrationFeeByGrade: { "1ap": 18_000 } },
      },
      pricingConfig: LIVE_CONFIG,
    });
    // The ACTIVE grid stays the reference for the un-configured year — the
    // 25 000/1ap payment follows the grade convention, violates the flat.
    const f = findingById(report, "outlier_review:price-fi-pay:pay-fi-fallback");
    const basis = f.evidence.find((e) => e.label === "Base tarifaire");
    expect(basis).toBeDefined();
    expect(norm(basis?.value ?? "")).toContain("2024-2025");
    expect(norm(basis?.value ?? "")).toContain("Configuration active");
    expect(norm(basis?.value ?? "")).toContain("repli");
  });

  it("a year config consulted by an FI row gains its OWN tension finding when it diverges internally", () => {
    const report = run({
      parents: [makeParent({ id: "p-1" })],
      students: [makeStudent({ id: "s-1", parentId: "p-1", gradeLevel: "1ap" })],
      payments: [historicalFiPayment()],
      academicYears: YEARS,
      yearPricingConfigs: {
        "2025-2026": { registrationFee: 5_000, registrationFeeByGrade: { "1ap": 25_000 } }, // diverging
      },
      pricingConfig: { registrationFee: 5_000, registrationFeeByGrade: { "1ap": 5_000 } }, // agreeing
    });
    const f = findingById(report, "outlier_review:price-config-tension:registration-fee:2025-2026");
    expect(f.severity).toBe("info");
    expect(norm(f.explanation)).toContain("2025-2026");
    expect(norm(f.explanation)).toContain("deux prix configurés divergents");
  });

  it("no year-suffixed tension finding when only the ACTIVE fallback is consulted", () => {
    const report = run({
      parents: [makeParent({ id: "p-1" })],
      students: [makeStudent({ id: "s-1", parentId: "p-1", gradeLevel: "1ap" })],
      payments: [historicalFiPayment()], // 2025-2026 — no own catalog
      academicYears: YEARS,
      pricingConfig: LIVE_CONFIG,
    });
    expect(
      report.findings.find((f) => /price-config-tension:registration-fee:/.test(f.id)),
    ).toBeUndefined();
  });

  it("an FI row in a year with NEITHER its own catalog NOR an ACTIVE catalog degrades to the honest per-row unverified posture", () => {
    const report = run({
      parents: [makeParent({ id: "p-1" })],
      students: [makeStudent({ id: "s-1", parentId: "p-1", gradeLevel: "1ap" })],
      payments: [historicalFiPayment()],
      academicYears: YEARS,
      yearPricingConfigs: {
        "2026-2027": { registrationFee: 5_000, registrationFeeByGrade: { "1ap": 25_000 } },
      },
      // NO pricingConfig: the 2025-2026 row has NO basis at all.
    });
    const f = findingById(report, "unverified:price-fi-pay-nobasis:pay-fi-hist");
    expect(norm(f.explanation)).toContain("non vérifiable");
    expect(norm(f.explanation)).toContain("2025-2026");
  });
});
