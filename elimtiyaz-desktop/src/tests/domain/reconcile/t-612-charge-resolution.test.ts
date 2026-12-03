/**
 * Session-71 task 2 — the §16.1.6 dual-reconciler unification (T-612).
 *
 * TWO reconcilers resolved a charge→installment link through DIFFERENT
 * identity spaces: the diagnostics engine walked BOTH canonical forms
 * (A: the installments PK; B: the registration `reg-<code>-t<n>` business
 * identity), while `crossCheckInstallments` (the repository-level
 * reconciliation — mock AND Supabase) resolved ONLY through the PK space
 * → every legitimate form-B charge on a newly registered account produced
 * a FALSE `INSTALLMENT_WITHOUT_LEDGER_ENTRY` warning (the exact AUDIT-507
 * class the diagnostics engine already fixed for its own lane).
 *
 * The unification: ONE shared resolution module
 * (`domain/calc/reconcile/charge-resolution.ts`) consumed by BOTH:
 *   - the diagnostics engine (delegation — its t-528/t-529 suites pin the
 *     behavior byte-stable);
 *   - `crossCheckInstallments` (gaining the form-B space via the optional
 *     `students` input + `trancheNumber` — absent inputs degrade to the
 *     documented PK-only behavior).
 *
 * Pinned here:
 *   A. the shared resolver's two-form semantics (form A, form B, the
 *      guarded same-category fallback, the ambiguous-code guard, the
 *      unstamped-studentId degradation);
 *   B. crossCheckInstallments: the form-B charge satisfies the installment
 *      coverage (the false warning dies); the amount mismatch fires
 *      through EITHER form; a doubled form-B charge is flagged; the
 *      PK-only degradation stays honest when the inputs are absent.
 */
import { describe, it, expect } from "vitest";
import {
  crossCheckInstallments,
} from "../../../domain/calc/reconcile/cross-checks";
import {
  parseRegIdentity,
  buildStudentIdByCode,
  buildChargeResolutionIndex,
  resolveChargeInstallment,
} from "../../../domain/calc/reconcile/charge-resolution";
import type { LedgerEntry } from "../../../domain/model/ledger";
import type { Installment } from "../../../domain/model/payment";
import { runWebhookDiagnostics } from "../../../domain/calc/payment/webhook-diagnostics";

function makeLedgerEntry(overrides: Partial<LedgerEntry> = {}): LedgerEntry {
  // NOTE: overrides spread LAST — an explicit `studentId: null` must survive
  // (a `??` default would swallow it and silently stamp the subject).
  return {
    id: "led-1",
    tenantId: "tenant-1",
    accountId: "parent:p-1:category:tuition",
    parentId: "p-1",
    studentId: "s-1",
    category: "tuition",
    amount: 89_000,
    type: "charge",
    sourceType: "installment",
    sourceId: "ins-1",
    method: null,
    receiptNumber: null,
    paymentStatus: null,
    reversesId: null,
    description: "test",
    actorId: "usr-1",
    actorName: "Test",
    at: "2026-09-15T00:00:00.000Z",
    metadata: Object.freeze({}),
    ...overrides,
  } as LedgerEntry;
}

/** The registration-flow corpus: form-B charges + their installments. */
function registrationCorpus() {
  const installments = [
    {
      id: "ins-fi", parentId: "p-1", studentId: "s-1", category: "tuition",
      amountDue: 25_000, label: "Frais d'inscription (FI)", trancheNumber: 0,
    },
    {
      id: "ins-t1", parentId: "p-1", studentId: "s-1", category: "tuition",
      amountDue: 89_000, label: "Tranche 1", trancheNumber: 1,
    },
    {
      id: "ins-tr", parentId: "p-1", studentId: "s-1", category: "transport",
      amountDue: 40_000, label: "Transport Tranche 1", trancheNumber: 1,
    },
  ];
  const ledger = [
    makeLedgerEntry({
      id: "led-fi", sourceId: "reg-ELV-1-fi", amount: 25_000, category: "tuition",
    }),
    makeLedgerEntry({
      id: "led-t1", sourceId: "reg-ELV-1-t1", amount: 89_000, category: "tuition",
    }),
    makeLedgerEntry({
      id: "led-tr", sourceId: "reg-ELV-1-transport-t1", amount: 40_000, category: "transport",
    }),
  ];
  const students = [{ id: "s-1", code: "ELV-1" }];
  return { installments, ledger, students };
}

describe("A — the shared two-form resolver (charge-resolution.ts)", () => {
  it("parses the registration identity token (fi / wave / transport marker)", () => {
    expect(parseRegIdentity("reg-ELV-1-fi")).toMatchObject({ token: "ELV-1", trancheNumber: 0, transport: false });
    expect(parseRegIdentity("reg-ELV-1-t2")).toMatchObject({ token: "ELV-1", trancheNumber: 2, transport: false });
    expect(parseRegIdentity("reg-ELV-1-transport-t1")).toMatchObject({ token: "ELV-1", trancheNumber: 1, transport: true });
    expect(parseRegIdentity("reg-uuid-3f2b-t3")).toMatchObject({ token: "uuid-3f2b", trancheNumber: 3, transport: false });
    expect(parseRegIdentity("ins-1")).toBeNull();
    expect(parseRegIdentity("reg-ELV-1-t9")).toBeNull(); // the wave guard 0..3
    expect(parseRegIdentity("reg-ELV-1")).toBeNull();
  });

  it("form A: the direct PK resolves", () => {
    const { installments, students } = registrationCorpus();
    const index = buildChargeResolutionIndex(installments, students);
    const r = resolveChargeInstallment(index, {
      sourceId: "ins-t1", studentId: null, category: "tuition", parentId: "p-1",
    });
    expect(r?.form).toBe("installment-pk");
    expect(r?.installment.id).toBe("ins-t1");
  });

  it("form B: the reg identity resolves through the stamped studentId + exact wave", () => {
    const { installments, students } = registrationCorpus();
    const index = buildChargeResolutionIndex(installments, students);
    const r = resolveChargeInstallment(index, {
      sourceId: "reg-ELV-1-t1", studentId: "s-1", category: "tuition", parentId: "p-1",
    });
    expect(r?.form).toBe("reg-identity");
    expect(r?.installment.id).toBe("ins-t1");
  });

  it("form B: the transport marker resolves the transport category when the charge predates category stamping", () => {
    const { installments, students } = registrationCorpus();
    const index = buildChargeResolutionIndex(installments, students);
    const r = resolveChargeInstallment(index, {
      sourceId: "reg-ELV-1-transport-t1", studentId: "s-1", category: null, parentId: "p-1",
    });
    expect(r?.form).toBe("reg-identity");
    expect(r?.installment.id).toBe("ins-tr");
  });

  it("form B: an unstamped studentId resolves through the identity code (the students input)", () => {
    const { installments, students } = registrationCorpus();
    const index = buildChargeResolutionIndex(installments, students);
    const r = resolveChargeInstallment(index, {
      sourceId: "reg-ELV-1-fi", studentId: null, category: "tuition", parentId: "p-1",
    });
    expect(r?.form).toBe("reg-identity");
    expect(r?.installment.id).toBe("ins-fi");
  });

  it("an AMBIGUOUS identity code resolves NOBODY (the duplicate guard — never a silent pick)", () => {
    const { installments } = registrationCorpus();
    const students = [
      { id: "s-1", code: "ELV-1" },
      { id: "s-9", code: "ELV-1" }, // the duplicated code
    ];
    const index = buildChargeResolutionIndex(installments, students);
    const r = resolveChargeInstallment(index, {
      sourceId: "reg-ELV-1-fi", studentId: null, category: "tuition", parentId: "p-1",
    });
    expect(r).toBeNull();
  });

  it("a dangling reg identity (unknown student / no installment) resolves NOTHING", () => {
    const { installments, students } = registrationCorpus();
    const index = buildChargeResolutionIndex(installments, students);
    expect(
      resolveChargeInstallment(index, { sourceId: "reg-GHOST-fi", studentId: null, category: "tuition", parentId: "p-1" }),
    ).toBeNull();
    expect(
      resolveChargeInstallment(index, { sourceId: "reg-ELV-1-t3", studentId: "s-1", category: "tuition", parentId: "p-1" }),
    ).toBeNull();
  });

  it("buildStudentIdByCode drops duplicated codes from the resolvable space", () => {
    const map = buildStudentIdByCode([
      { id: "a", code: "X" },
      { id: "b", code: "X" },
      { id: "c", code: "Y" },
    ]);
    expect(map.get("X")).toBeUndefined();
    expect(map.get("Y")).toBe("c");
  });
});

describe("B — crossCheckInstallments gains the form-B space (the false warning dies)", () => {
  it("RED: a registration-flow family (form-B charges) reconciles — no INSTALLMENT_WITHOUT_LEDGER_ENTRY", () => {
    const { installments, ledger, students } = registrationCorpus();
    const violations = crossCheckInstallments(installments, ledger, students);
    const missing = violations.filter((v) => v.code === "INSTALLMENT_WITHOUT_LEDGER_ENTRY");
    expect(missing, JSON.stringify(violations)).toEqual([]);
  });

  it("the amount mismatch fires through the form-B link too", () => {
    const { installments, students } = registrationCorpus();
    const ledger = [
      makeLedgerEntry({ id: "led-fi", sourceId: "reg-ELV-1-fi", amount: 20_000, category: "tuition" }),
    ];
    const violations = crossCheckInstallments([installments[0]], ledger, students);
    const mismatch = violations.find((v) => v.code === "INSTALLMENT_AMOUNT_MISMATCH");
    expect(mismatch).toBeDefined();
    expect(mismatch?.details).toMatchObject({ installmentAmount: 25_000, ledgerAmount: 20_000 });
  });

  it("a DOUBLED form-B charge on one installment is flagged (Map<…, LedgerEntry[]> length > 1)", () => {
    const { installments, students } = registrationCorpus();
    const ledger = [
      makeLedgerEntry({ id: "led-fi", sourceId: "reg-ELV-1-fi", amount: 25_000, category: "tuition" }),
      makeLedgerEntry({ id: "led-fi-dup", sourceId: "reg-ELV-1-fi", amount: 25_000, category: "tuition" }),
    ];
    const violations = crossCheckInstallments([installments[0]], ledger, students);
    const dup = violations.find((v) => v.code === "DUPLICATE_LEDGER_INSTALLMENT_ENTRY");
    expect(dup).toBeDefined();
    expect(JSON.stringify(dup?.details)).toContain("reg-ELV-1-fi");
  });

  it("the honest degradation: without the students input, an UNSTAMPED form-B charge stays the documented warning", () => {
    const { installments } = registrationCorpus();
    const ledger = [
      // studentId NOT stamped → the code resolution needs the students input.
      makeLedgerEntry({ id: "led-fi", sourceId: "reg-ELV-1-fi", amount: 25_000, category: "tuition", studentId: null }),
    ];
    const violations = crossCheckInstallments([installments[0]], ledger);
    expect(violations.some((v) => v.code === "INSTALLMENT_WITHOUT_LEDGER_ENTRY")).toBe(true);
  });

  it("a STAMPED form-B charge resolves even without the students input (the registration always stamps the subject)", () => {
    const { installments } = registrationCorpus();
    const ledger = [
      makeLedgerEntry({ id: "led-fi", sourceId: "reg-ELV-1-fi", amount: 25_000, category: "tuition", studentId: "s-1" }),
    ];
    const violations = crossCheckInstallments([installments[0]], ledger);
    expect(violations.filter((v) => v.code === "INSTALLMENT_WITHOUT_LEDGER_ENTRY")).toEqual([]);
  });

  it("the PK lane stays byte-stable: a PK charge reconciles exactly as before", () => {
    const { installments, students } = registrationCorpus();
    const ledger = [
      makeLedgerEntry({ id: "led-pk", sourceId: "ins-t1", amount: 89_000 }),
    ];
    const violations = crossCheckInstallments([installments[1]], ledger, students);
    expect(violations).toEqual([]);
  });

  it("a form-B charge that resolves to ANOTHER family's installment never matches (same-family fence)", () => {
    const { installments, students } = registrationCorpus();
    // The charge belongs to p-2; the installment rows belong to p-1.
    const ledger = [
      makeLedgerEntry({ id: "led-x", sourceId: "reg-ELV-1-t1", amount: 89_000, parentId: "p-2", studentId: "s-1" }),
    ];
    const violations = crossCheckInstallments([installments[1]], ledger, students);
    expect(violations.some((v) => v.code === "INSTALLMENT_WITHOUT_LEDGER_ENTRY")).toBe(true);
  });
});

describe("AUDIT-512 — identity compatibility and ambiguity", () => {
  it("a repeated unresolved source remains detectable without a guessed obligation", () => {
    const ledger = [makeLedgerEntry({ id: "a", sourceId: "missing" }), makeLedgerEntry({ id: "b", sourceId: "missing" })];
    expect(crossCheckInstallments([], ledger).filter((v) => v.code === "DUPLICATE_LEDGER_INSTALLMENT_ENTRY")).toHaveLength(1);
  });
  it.each([
    { parentId: "another-family" },
    { studentId: "another-child" },
    { category: "transport" as const },
  ])("a PK is not proof of a compatible obligation: %j", (override) => {
    const { installments, students } = registrationCorpus();
    const charge = { sourceId: "ins-t1", parentId: "p-1", studentId: "s-1", category: "tuition" as const, ...override };
    expect(resolveChargeInstallment(buildChargeResolutionIndex(installments, students), charge)).toBeNull();
    const ledger = [makeLedgerEntry({ ...charge, amount: 89_000 })];
    expect(crossCheckInstallments([installments[1]], ledger, students).some(
      (v) => v.code === "INSTALLMENT_WITHOUT_LEDGER_ENTRY",
    )).toBe(true);
  });

  it("duplicate wave candidates (including multiple years) never select by array order", () => {
    const { installments, students } = registrationCorpus();
    const first = { ...installments[1], academicYearId: "year-a" };
    const second = { ...first, id: "ins-next-year", academicYearId: "year-b" };
    for (const rows of [[first, second], [second, first]]) {
      const index = buildChargeResolutionIndex(rows, students);
      expect(resolveChargeInstallment(index, {
        sourceId: "reg-ELV-1-t1", parentId: "p-1", studentId: "s-1", category: "tuition",
      })).toBeNull();
    }
  });

  it("the Auditor explains ambiguous waves as unverified rather than accusing a missing charge", () => {
    const { installments } = registrationCorpus();
    const first: Installment = { ...installments[1], category: "tuition", trancheNumber: 1, amountPaid: 0, amountPending: 0, dueDate: "2025-09-15", paidDate: null, status: "unpaid" };
    const rows = [first, { ...first, id: "ins-other-year", dueDate: "2026-09-15" }];
    const report = runWebhookDiagnostics({ installments: rows, payments: [], ledgerEntries: [makeLedgerEntry({ sourceId: "reg-ELV-1-t1" })], allocations: [], debtSummaries: [], parents: [], students: [] });
    expect(report.findings.some((f) => f.id.includes("charge-dangling"))).toBe(false);
    expect(report.findings.find((f) => f.id.includes("charge-ambiguous-installment"))).toMatchObject({ category: "unverified", severity: "warning" });
  });

  it("PK and registration aliases pointing to one obligation are a duplicate too", () => {
    const { installments, students } = registrationCorpus();
    const ledger = [
      makeLedgerEntry({ id: "pk", sourceId: "ins-t1" }),
      makeLedgerEntry({ id: "reg", sourceId: "reg-ELV-1-t1" }),
    ];
    expect(crossCheckInstallments([installments[1]], ledger, students).filter(
      (v) => v.code === "DUPLICATE_LEDGER_INSTALLMENT_ENTRY",
    )).toHaveLength(1);
    const inst: Installment = { ...installments[1], category: "tuition", trancheNumber: 1, amountPaid: 0, amountPending: 0, dueDate: "2026-09-15", paidDate: null, status: "unpaid" };
    const audit = (entries: LedgerEntry[]) => runWebhookDiagnostics({ payments: [], installments: [inst], ledgerEntries: entries, allocations: [], debtSummaries: [], parents: [], students: [] });
    expect(audit(ledger).findings.some((f) => f.id === "duplicate_event:charge-multiple:ins-t1")).toBe(true);
    const reversed = [...ledger, makeLedgerEntry({ id: "reversal", type: "reversal", amount: -89_000, reversesId: "pk" })];
    expect(audit(reversed).findings.some((f) => f.id.includes("charge-multiple"))).toBe(false);
    expect(crossCheckInstallments([inst], reversed, students)).toEqual([]);
  });
});
