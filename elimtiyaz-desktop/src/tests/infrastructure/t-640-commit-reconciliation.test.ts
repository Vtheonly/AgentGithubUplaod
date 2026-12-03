/**
 * T-640 — the commit-time import reconciliation (the T-625/T-626 follow-up
 * the owner mandated 2026-12-01).
 *
 * THE DEFECT (live class, closed here): `flushPendingBatches` preflighted
 * the pending financial rows against the DB identity sets and filtered
 * every already-present identity SILENTLY — a workbook version carrying a
 * CORRECTED amount (or an additional partial payment) for an
 * already-imported tranche was dropped with no warning, no report line,
 * no review record. The books kept the old amount while the workbook said
 * another, and the operator saw « import réussi ».
 *
 * Pinned here:
 *   RECONCILE-1 — the pure classifier: same amount → `existing_same`
 *     (the documented idempotent no-op, IMPORT-107); different amount →
 *     `existing_conflict`; UNKNOWN registered amount (the legacy
 *     identity-only contract) → `existing_same` (the legacy behavior,
 *     byte-identical — no fabricated conflicts).
 *   RECONCILE-2 — the plain-French finding: family + student NAMES, the
 *     tranche label, both amounts in DZD, the two possible readings
 *     (correction vs additional payment), the explicit « le registre a
 *     été conservé » sentence. No raw ids, no source keys in the message.
 *   RECONCILE-3 — the flush: a conflicting payment row is NOT written
 *     (the books are never auto-overwritten — ADR-038 contract #5), IS
 *     classified, and — when a review repository is provided — is
 *     recorded in the EXISTING review workflow (origin `import`,
 *     resolution `deferred`, the evidence fingerprint).
 *   RECONCILE-4 — the ledger charges + installment streams surface their
 *     own conflicts (DEVIS_ANNUEL correction, changed tranche schedule),
 *     with the payment stream as the primary reporter so one changed
 *     cell yields ONE message, not three.
 *   RECONCILE-5 — fail-closed: a FAILING amount-twin read aborts the
 *     flush before any write (the T-421 discipline extended).
 *   RECONCILE-6 — the legacy repositories (no amount twins) keep the
 *     exact pre-T-640 behavior (drop, no verdict, no findings).
 */
import { describe, it, expect } from "vitest";
import {
  classifyReconciliationAmount,
  buildReconciliationMessage,
  makeReconciliationFinding,
  reconciliationEvidenceHash,
  reconciliationFindingKey,
  RECONCILIATION_AMOUNT_TOLERANCE_DZD,
} from "../../infrastructure/excel/import-engine/reconciliation/commit-reconciliation";
import { RepositoryStorageAdapter } from "../../infrastructure/excel/import-engine/storage/repository-adapter";
import type {
  ParentRepository, StudentRepository, LedgerRepository, PaymentRepository,
  InstallmentRepository, Observable, ImportInstallmentInput,
} from "../../domain/repository/repository";
import type {
  PaymentConflictReviewRepository,
  SavePaymentConflictReviewInput,
  PaymentConflictReview,
} from "../../domain/repository/payment-conflict-review-repository";
import type { Result } from "../../core/result";
import { Ok, Err } from "../../core/result";
import { Errors } from "../../core/app-error";
import type { Parent, CreateParentInput, UpdateParentInput } from "../../domain/model/parent";
import type {
  Student, CreateStudentInput, UpdateStudentInput, BatchRegistrationInput,
  BatchRegistrationResult,
} from "../../domain/model/student";
import type { LedgerEntry } from "../../domain/model/ledger";
import type { Payment, Installment, CollectPaymentInput } from "../../domain/model/payment";
import { SubjectBehavior } from "../../infrastructure/mock/subject-behavior";
import { createChargeEntry, createPaymentEntry } from "../../domain/calc/ledger/entries";

const TENANT = "00000000-0000-0000-0000-000000000001";

// ── Fixtures ────────────────────────────────────────────────────────────────

function chargeEntry(sourceId: string, amount: number, studentId = "stu-1"): LedgerEntry {
  return createChargeEntry({
    tenantId: TENANT,
    parentId: "par-1",
    studentId,
    category: "tuition",
    amount,
    sourceType: "bulk_import",
    sourceId,
    description: `Devis annuel (${sourceId})`,
    actorId: "staff-1",
    actorName: "Staff One",
  });
}

function paymentLedgerEntry(sourceId: string, amount: number, studentId = "stu-1"): LedgerEntry {
  return createPaymentEntry({
    tenantId: TENANT,
    parentId: "par-1",
    studentId,
    category: "tuition",
    amount,
    method: "cash",
    receiptNumber: `IMP-${studentId}-V2`,
    paymentStatus: "paid",
    sourceType: "bulk_import",
    sourceId,
    description: "Tranche 1 — Scolarité (V1)",
    actorId: "staff-1",
    actorName: "Staff One",
  });
}

function paymentInput(receiptNumber: string, amount: number): CollectPaymentInput {
  return {
    parentId: "par-1",
    studentId: "stu-1",
    amount,
    method: "cash",
    category: "tuition",
    installmentId: null,
    receiptNumber,
    notes: "Tranche 1 — Scolarité (V1)",
  };
}

function installmentInput(trancheNumber: 0 | 1 | 2 | 3 = 1, amountDue = 30000, amountPaid = 30000): ImportInstallmentInput {
  return {
    parentId: "par-1",
    studentId: "stu-1",
    category: "tuition",
    trancheNumber,
    label: "Tranche 1 — Scolarité (V1)",
    amountDue,
    amountPaid,
    dueDate: "2026-12-15",
    paidDate: "2026-12-10",
    status: "paid",
    academicCycle: "primaire",
    paymentPlan: "tranches",
    sourceType: "bulk_import",
    sourceId: `imp-stu-1-tuition-T${trancheNumber}`,
    actorId: "staff-1",
    actorName: "Staff One",
  };
}

/** The pre-import DB state: rows a SUCCESSFUL first import landed. */
class DbLedgerStub implements LedgerRepository {
  readonly rows: LedgerEntry[];
  readonly appended: LedgerEntry[] = [];
  private readonly cache = new SubjectBehavior<LedgerEntry[]>([]);
  constructor(initial: LedgerEntry[]) {
    this.rows = [...initial];
    this.cache.set([...this.rows]);
  }
  observe(): Observable<LedgerEntry[]> { return this.cache; }
  observeByParent(): Observable<LedgerEntry[]> { return new SubjectBehavior<LedgerEntry[]>(this.rows); }
  observeByAccount(): Observable<LedgerEntry[]> { return new SubjectBehavior<LedgerEntry[]>(this.rows); }
  observeByStudent(): Observable<LedgerEntry[]> { return new SubjectBehavior<LedgerEntry[]>(this.rows); }
  async append(entry: LedgerEntry): Promise<Result<LedgerEntry>> {
    this.appended.push(entry);
    this.rows.push(entry);
    return Ok(entry);
  }
  async appendMany(entries: readonly LedgerEntry[]): Promise<Result<readonly LedgerEntry[]>> {
    this.appended.push(...entries);
    this.rows.push(...entries);
    return Ok([...entries]);
  }
  async bulkAppend(entries: readonly LedgerEntry[]): Promise<Result<readonly LedgerEntry[]>> {
    return this.appendMany(entries);
  }
  async listImportLedgerSourceKeys(): Promise<Set<string>> {
    const keys = new Set<string>();
    for (const e of this.rows) {
      if (e.sourceType != null && e.sourceId != null) keys.add(`${e.sourceType}|${e.sourceId}`);
    }
    return keys;
  }
  async listImportLedgerSourceAmounts(): Promise<Map<string, number>> {
    const amounts = new Map<string, number>();
    for (const e of this.rows) {
      if (e.sourceType != null && e.sourceId != null) {
        amounts.set(`${e.sourceType}|${e.sourceId}`, e.amount);
      }
    }
    return amounts;
  }
  async reverse(): Promise<Result<LedgerEntry>> { return Err(Errors.server("stub")); }
  async summary(): Promise<Result<import("../../domain/model/ledger").ParentLedgerSummary>> { return Err(Errors.server("stub")); }
  async reconcile(): Promise<Result<import("../../domain/calc/reconcile").ReconciliationReport>> { return Err(Errors.server("stub")); }
}

class DbPaymentStub implements PaymentRepository {
  readonly collected: Array<{ input: CollectPaymentInput; collectedBy: string }> = [];
  constructor(
    readonly existing: Map<string, number>, // receipt → registered amount
  ) {}
  observe(): Observable<Payment[]> { return new SubjectBehavior<Payment[]>([]); }
  observeByParent(): Observable<Payment[]> { return new SubjectBehavior<Payment[]>([]); }
  observeByStudent(): Observable<Payment[]> { return new SubjectBehavior<Payment[]>([]); }
  observeById(): Observable<Payment | null> { return new SubjectBehavior<Payment | null>(null); }
  async collect(input: CollectPaymentInput, collectedBy: string): Promise<Result<Payment>> {
    this.collected.push({ input, collectedBy });
    return Ok({} as Payment);
  }
  async bulkCollect(
    inputs: ReadonlyArray<{ input: CollectPaymentInput; collectedBy: string }>,
  ): Promise<Result<readonly Payment[]>> {
    this.collected.push(...inputs);
    return Ok(inputs.map(() => ({}) as Payment));
  }
  async listImportPaymentNumbers(): Promise<Set<string>> {
    return new Set(this.existing.keys());
  }
  async listImportPaymentAmounts(): Promise<Map<string, number>> {
    return new Map(this.existing);
  }
  async refund(): Promise<Result<Payment>> { return Err(Errors.server("stub")); }
  async markCleared(): Promise<Result<Payment>> { return Err(Errors.server("stub")); }
  async markBounced(): Promise<Result<Payment>> { return Err(Errors.server("stub")); }
  async adjust(): Promise<Result<import("../../domain/model/payment").AccountAdjustment>> { return Err(Errors.server("stub")); }
  async generateReceipt(): Promise<Result<import("../../domain/model/payment").Receipt>> { return Err(Errors.server("stub")); }
  async appendManualCharge(): Promise<Result<LedgerEntry>> { return Err(Errors.server("stub")); }
}

class DbInstallmentStub implements InstallmentRepository {
  readonly imported: ImportInstallmentInput[] = [];
  constructor(
    readonly existing: Map<string, { amountDue: number; amountPaid: number }>,
  ) {}
  observe(): Observable<Installment[]> { return new SubjectBehavior<Installment[]>([]); }
  observeByParent(): Observable<Installment[]> { return new SubjectBehavior<Installment[]>([]); }
  observeByStudent(): Observable<Installment[]> { return new SubjectBehavior<Installment[]>([]); }
  observeById(): Observable<Installment | null> { return new SubjectBehavior<Installment | null>(null); }
  async importInstallment(input: ImportInstallmentInput): Promise<Result<Installment>> {
    this.imported.push(input);
    return Ok({} as Installment);
  }
  async bulkImportInstallments(inputs: readonly ImportInstallmentInput[]): Promise<Result<readonly Installment[]>> {
    this.imported.push(...inputs);
    return Ok(inputs.map(() => ({}) as Installment));
  }
  async listImportInstallmentIdentities(): Promise<Set<string>> {
    return new Set(this.existing.keys());
  }
  async listImportInstallmentAmounts(): Promise<Map<string, { amountDue: number; amountPaid: number }>> {
    return new Map(this.existing);
  }
  async markPaid(): Promise<Result<Installment>> { return Err(Errors.server("stub")); }
  async allocatePayment(): Promise<Result<import("../../domain/calc/payment/waterfall-allocator").AllocationResult>> { return Err(Errors.server("stub")); }
  async updateDueDate(): Promise<Result<Installment>> { return Err(Errors.server("stub")); }
  async regenerateForCycle(): Promise<Result<readonly Installment[]>> { return Err(Errors.server("stub")); }
  async findOverdue(): Promise<Result<readonly Installment[]>> { return Ok([]); }
  async createManualDebt(): Promise<Result<Installment>> { return Err(Errors.server("stub")); }
}

class NoopParentRepo implements ParentRepository {
  async createParent(input: CreateParentInput): Promise<Result<Parent>> { return Ok({ id: "par-new", ...input } as Parent); }
  observe(): Observable<Parent[]> { return new SubjectBehavior<Parent[]>([]); }
  observeById(): Observable<Parent | null> { return new SubjectBehavior<Parent | null>(null); }
  async search(): Promise<Result<Parent[]>> { return Ok([]); }
  async updateParent(): Promise<Result<Parent>> { return Err(Errors.server("stub")); }
  async deleteParent(_id?: string): Promise<Result<void>> { return Err(Errors.server("stub")); }
}

class NoopStudentRepo implements StudentRepository {
  async createStudent(parentId: string, input: CreateStudentInput): Promise<Result<Student>> {
    return Ok({ id: "stu-new", parentId, ...input } as unknown as Student);
  }
  observe(): Observable<Student[]> { return new SubjectBehavior<Student[]>([]); }
  observeByParent(): Observable<Student[]> { return new SubjectBehavior<Student[]>([]); }
  observeByClass(): Observable<Student[]> { return new SubjectBehavior<Student[]>([]); }
  observeById(): Observable<Student | null> { return new SubjectBehavior<Student | null>(null); }
  async search(): Promise<Result<Student[]>> { return Ok([]); }
  async updateStudent(): Promise<Result<Student>> { return Err(Errors.server("stub")); }
  async deleteStudent(_id?: string): Promise<Result<void>> { return Err(Errors.server("stub")); }
  async batchRegister(): Promise<Result<BatchRegistrationResult>> { return Err(Errors.server("stub")); }
  async promote(): Promise<Result<Student[]>> { return Err(Errors.server("stub")); }
  async addStudentDocument(): Promise<Result<import("../../domain/model/student").StudentDocument>> { return Err(Errors.server("stub")); }
  async removeStudentDocument(): Promise<Result<void>> { return Err(Errors.server("stub")); }
}

/** The in-app review lane (the T-638 payment_conflict_reviews store). */
class ReviewRepoStub implements PaymentConflictReviewRepository {
  readonly saved: SavePaymentConflictReviewInput[] = [];
  private readonly cache = new SubjectBehavior<readonly PaymentConflictReview[]>([]);
  observe(): Observable<readonly PaymentConflictReview[]> { return this.cache; }
  async saveReview(input: SavePaymentConflictReviewInput): Promise<Result<PaymentConflictReview>> {
    this.saved.push(input);
    return Ok({ id: `rev-${this.saved.length}`, ...input, resolvedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z" } as PaymentConflictReview);
  }
}

/** Drive the commit path with a pending batch — the t-364/t-421 harness pattern,
 *  extended for T-640: the FULL commitTransaction (flush + review recording). */
async function flushWith(
  adapter: RepositoryStorageAdapter,
  pending: {
    ledger?: LedgerEntry[];
    payments?: Array<{ input: CollectPaymentInput; collectedBy: string }>;
    installments?: ImportInstallmentInput[];
  },
  labels?: Map<string, { parentLabel: string; studentLabel: string | null }>,
): Promise<void> {
  const priv = adapter as unknown as {
    pendingLedgerEntries: LedgerEntry[];
    pendingPayments: Array<{ input: CollectPaymentInput; collectedBy: string }>;
    pendingInstallments: ImportInstallmentInput[];
    reconciliationLabels: Map<string, { parentLabel: string; studentLabel: string | null }>;
  };
  await adapter.beginTransaction();
  priv.pendingLedgerEntries = pending.ledger ?? [];
  priv.pendingPayments = pending.payments ?? [];
  priv.pendingInstallments = pending.installments ?? [];
  if (labels) priv.reconciliationLabels = labels;
  await adapter.commitTransaction();
}

function labelsFor(names: { parent: string; student: string }, keys: string[]): Map<string, { parentLabel: string; studentLabel: string | null }> {
  const m = new Map<string, { parentLabel: string; studentLabel: string | null }>();
  for (const k of keys) m.set(k, { parentLabel: names.parent, studentLabel: names.student });
  return m;
}

function adapter(
  ledger: LedgerRepository,
  payments: PaymentRepository,
  installments: InstallmentRepository,
  conflictReviews?: PaymentConflictReviewRepository,
): RepositoryStorageAdapter {
  return new RepositoryStorageAdapter({
    parents: new NoopParentRepo(),
    students: new NoopStudentRepo(),
    ledger,
    payments,
    installments,
    tenantId: TENANT,
    actorId: "staff-1",
    actorName: "Staff One",
    ...(conflictReviews ? { conflictReviews } : {}),
  });
}

// ── RECONCILE-1: the pure classifier ────────────────────────────────────────

describe("T-640 / RECONCILE-1 — the pure amount classifier", () => {
  it("same amount (within the DZD tolerance) → existing_same", () => {
    expect(classifyReconciliationAmount(30000, 30000)).toBe("existing_same");
    expect(classifyReconciliationAmount(30000, 30000.5)).toBe("existing_same");
    expect(classifyReconciliationAmount(-30000, 30000)).toBe("existing_same"); // signed ledger vs absolute
    expect(RECONCILIATION_AMOUNT_TOLERANCE_DZD).toBe(1);
  });

  it("different amount → existing_conflict (both directions: correction and additional payment)", () => {
    expect(classifyReconciliationAmount(28000, 30000)).toBe("existing_conflict"); // downward correction
    expect(classifyReconciliationAmount(45000, 30000)).toBe("existing_conflict"); // additional payment
  });

  it("UNKNOWN registered amount (the legacy identity-only contract) → existing_same — the legacy behavior, no fabricated conflicts", () => {
    expect(classifyReconciliationAmount(28000, undefined)).toBe("existing_same");
  });
});

// ── RECONCILE-2: the plain-French finding ───────────────────────────────────

/** Normalize the fr-FR grouping (a narrow no-break space) for plain matching. */
const plain = (s: string): string => s.replace(/[\u00a0\u202f]/g, " ");

describe("T-640 / RECONCILE-2 — the plain-French finding (clerk language, no raw ids)", () => {
  const finding = makeReconciliationFinding({
    stream: "payment",
    identityKey: "IMP-stu-1-V2",
    label: "Tranche 1 — Scolarité (V1)",
    parentLabel: "Famille AMRANI — 0550112233",
    studentLabel: "AMRANI Karim",
    incomingAmount: 28000,
    registeredAmount: 30000,
  });

  it("names the family, the student, the tranche and BOTH amounts in DZD", () => {
    expect(finding.message).toContain("Famille AMRANI — 0550112233");
    expect(finding.message).toContain("AMRANI Karim");
    expect(finding.message).toContain("Tranche 1 — Scolarité (V1)");
    expect(plain(finding.message)).toContain("28 000 DZD");
    expect(plain(finding.message)).toContain("30 000 DZD");
  });

  it("says the registered amount was kept and asks for the correction-vs-additional review", () => {
    expect(finding.message).toContain("Le montant enregistré a été conservé");
    expect(finding.message).toContain("correction");
    expect(finding.message).toContain("paiement supplémentaire");
  });

  it("carries NO raw identity in the clerk-facing message (the support id stays separate)", () => {
    expect(finding.message).not.toContain("IMP-stu-1-V2");
    expect(finding.message).not.toContain("stu-1");
    expect(finding.message).not.toContain("bulk_import");
    // The internal identity rides its own field for support use.
    expect(finding.identityKey).toBe("IMP-stu-1-V2");
  });

  it("the upward reading names the exact difference as a complementary payment", () => {
    const up = makeReconciliationFinding({
      stream: "payment",
      identityKey: "IMP-stu-1-V2",
      label: "Tranche 1 — Scolarité (V1)",
      parentLabel: "Famille AMRANI",
      studentLabel: "AMRANI Karim",
      incomingAmount: 45000,
      registeredAmount: 30000,
    });
    expect(plain(up.message)).toContain("versement compl\u00e9mentaire de 15 000 DZD");
  });

  it("the evidence fingerprint changes exactly when a compared amount changes (the 0009 re-evaluation contract)", () => {
    const other = makeReconciliationFinding({ ...finding, incomingAmount: 28001 });
    expect(reconciliationEvidenceHash(finding)).not.toBe(reconciliationEvidenceHash(other));
    const sameAgain = makeReconciliationFinding({ ...finding });
    expect(reconciliationEvidenceHash(finding)).toBe(reconciliationEvidenceHash(sameAgain));
    expect(reconciliationFindingKey(finding)).toBe("import:reconcile:payment:IMP-stu-1-V2");
  });
});

// ── RECONCILE-3: the flush — never overwritten, never silent ────────────────

describe("T-640 / RECONCILE-3 — the flush: a conflicting payment is kept out of the books, surfaced, and recorded for review", () => {
  const NAMES = { parent: "Famille AMRANI — 0550112233", student: "AMRANI Karim" };

  it("a corrected amount (same receipt, different amount) is NOT written, IS classified, IS recorded for review", async () => {
    // The DB of the first import: receipt IMP-stu-1-V2 registered at 30 000.
    const ledger = new DbLedgerStub([paymentLedgerEntry("stu-1:V2", 30000)]);
    const payments = new DbPaymentStub(new Map([["IMP-stu-1-V2", 30000]]));
    const installments = new DbInstallmentStub(new Map());
    const reviews = new ReviewRepoStub();
    const a = adapter(ledger, payments, installments, reviews);

    await flushWith(
      a,
      {
        payments: [{ input: paymentInput("IMP-stu-1-V2", 28000), collectedBy: "excel-import" }], // the correction
      },
      labelsFor(NAMES, ["IMP-stu-1-V2"]),
    );

    // The books were NOT overwritten — the corrected row never landed.
    expect(payments.collected).toHaveLength(0);

    // The conflict WAS classified and surfaced.
    const findings = a.getReconciliationFindings();
    expect(findings).toHaveLength(1);
    expect(findings[0].stream).toBe("payment");
    expect(findings[0].incomingAmount).toBe(28000);
    expect(findings[0].registeredAmount).toBe(30000);
    expect(findings[0].studentLabel).toBe("AMRANI Karim");
    expect(plain(findings[0].message)).toContain("28 000 DZD");

    // And recorded in the EXISTING review workflow (origin import, deferred).
    expect(reviews.saved).toHaveLength(1);
    expect(reviews.saved[0].origin).toBe("import");
    expect(reviews.saved[0].resolution).toBe("deferred");
    expect(reviews.saved[0].conflictClass).toBe("conflicting_information");
    expect(reviews.saved[0].note).toContain("Famille AMRANI");
    expect(reviews.saved[0].evidenceHash).toMatch(/^r[0-9a-f]{8}$/);
  });

  it("the idempotent re-import (same receipt, SAME amount) stays silent — no finding, no review row", async () => {
    const ledger = new DbLedgerStub([paymentLedgerEntry("stu-1:V2", 30000)]);
    const payments = new DbPaymentStub(new Map([["IMP-stu-1-V2", 30000]]));
    const installments = new DbInstallmentStub(new Map());
    const reviews = new ReviewRepoStub();
    const a = adapter(ledger, payments, installments, reviews);

    await flushWith(
      a,
      { payments: [{ input: paymentInput("IMP-stu-1-V2", 30000), collectedBy: "excel-import" }] },
      labelsFor(NAMES, ["IMP-stu-1-V2"]),
    );

    expect(payments.collected).toHaveLength(0);
    expect(a.getReconciliationFindings()).toHaveLength(0);
    expect(reviews.saved).toHaveLength(0);
    expect(a.getReconciliationExistingSameCount()).toBe(1);
  });

  it("without a review repository the conflict is still surfaced (the report is the floor — never silence)", async () => {
    const ledger = new DbLedgerStub([]);
    const payments = new DbPaymentStub(new Map([["IMP-stu-1-V2", 30000]]));
    const installments = new DbInstallmentStub(new Map());
    const a = adapter(ledger, payments, installments);

    await flushWith(
      a,
      { payments: [{ input: paymentInput("IMP-stu-1-V2", 28000), collectedBy: "excel-import" }] },
      labelsFor(NAMES, ["IMP-stu-1-V2"]),
    );

    expect(a.getReconciliationFindings()).toHaveLength(1);
    expect(a.getReconciliationReviewFailures()).toHaveLength(0); // no repo → no failure to report
  });
});

// ── RECONCILE-4: the charge + tranche streams, one message per changed fact ─

describe("T-640 / RECONCILE-4 — the ledger-charge and installment streams", () => {
  const NAMES = { parent: "Famille BELKACIM — 0661445566", student: "BELKACIM Lina" };

  it("a corrected DEVIS ANNUEL (a charge entry) surfaces on the ledger stream", async () => {
    // The registered charge: 239 500. The newer workbook version: 220 000.
    const ledger = new DbLedgerStub([chargeEntry("stu-1:DEVIS_ANNUEL", 239500)]);
    const payments = new DbPaymentStub(new Map());
    const installments = new DbInstallmentStub(new Map());
    const a = adapter(ledger, payments, installments);

    await flushWith(
      a,
      { ledger: [chargeEntry("stu-1:DEVIS_ANNUEL", 220000)] },
      labelsFor(NAMES, ["bulk_import|stu-1:DEVIS_ANNUEL"]),
    );

    expect(ledger.appended).toHaveLength(0); // the books keep 239 500
    const findings = a.getReconciliationFindings();
    expect(findings).toHaveLength(1);
    expect(findings[0].stream).toBe("ledger");
    expect(findings[0].incomingAmount).toBe(220000);
    expect(findings[0].registeredAmount).toBe(239500);
    expect(findings[0].message).toContain("BELKACIM Lina");
  });

  it("a changed payment cell yields ONE message (the payment stream reports; the tranche copy is deduped)", async () => {
    const ledger = new DbLedgerStub([paymentLedgerEntry("stu-1:V2", 30000)]);
    const payments = new DbPaymentStub(new Map([["IMP-stu-1-V2", 30000]]));
    // The tranche registered at paid 30 000; the incoming workbook says 28 000.
    const installments = new DbInstallmentStub(
      new Map([["par-1|stu-1|tuition|1", { amountDue: 30000, amountPaid: 30000 }]]),
    );
    const a = adapter(ledger, payments, installments);

    await flushWith(
      a,
      {
        ledger: [paymentLedgerEntry("stu-1:V2", 28000)],
        payments: [{ input: paymentInput("IMP-stu-1-V2", 28000), collectedBy: "excel-import" }],
        installments: [installmentInput(1, 30000, 28000)],
      },
      labelsFor(NAMES, ["bulk_import|stu-1:V2", "IMP-stu-1-V2", "par-1|stu-1|tuition|1", "par-1|stu-1|tuition|1"]),
    );

    expect(payments.collected).toHaveLength(0);
    expect(installments.imported).toHaveLength(0);
    const findings = a.getReconciliationFindings();
    expect(findings).toHaveLength(1); // ONE message for one changed cell
    expect(findings[0].stream).toBe("payment");
  });

  it("a changed EXPECTED schedule (amountDue) with unchanged payments surfaces on the installment stream", async () => {
    const ledger = new DbLedgerStub([]);
    const payments = new DbPaymentStub(new Map());
    const installments = new DbInstallmentStub(
      new Map([["par-1|stu-1|tuition|1", { amountDue: 30000, amountPaid: 28000 }]]),
    );
    const a = adapter(ledger, payments, installments);

    await flushWith(
      a,
      { installments: [installmentInput(1, 35000, 28000)] }, // due raised, paid unchanged
      labelsFor(NAMES, ["par-1|stu-1|tuition|1", "par-1|stu-1|tuition|1"]),
    );

    expect(installments.imported).toHaveLength(0);
    const findings = a.getReconciliationFindings();
    expect(findings).toHaveLength(1);
    expect(findings[0].stream).toBe("installment");
    expect(findings[0].message).toContain("Tranche 1 — Scolarité (V1)");
  });
});

// ── RECONCILE-5: fail-closed on a failing amount-twin read ─────────────────

describe("T-640 / RECONCILE-5 — a failing amount-twin read aborts the flush before any write", () => {
  it("never writes blind against a database it could not read (the T-421 discipline, extended to the amounts)", async () => {
    const ledger = new DbLedgerStub([]);
    const payments = new DbPaymentStub(new Map());
    class TimingOutAmounts extends DbPaymentStub {
      constructor() { super(new Map()); }
      override async listImportPaymentAmounts(): Promise<Map<string, number>> {
        throw new Error("statement timeout mid-pagination");
      }
    }
    const timingOut = new TimingOutAmounts();
    const installments = new DbInstallmentStub(new Map());
    const a = adapter(ledger, timingOut, installments);

    await expect(
      flushWith(a, { payments: [{ input: paymentInput("IMP-stu-9-V2", 15000), collectedBy: "excel-import" }] }),
    ).rejects.toThrow(/preflight/i);

    expect(timingOut.collected).toHaveLength(0); // nothing written
  });
});

// ── RECONCILE-6: the legacy contract (no amount twins) is byte-identical ───

describe("T-640 / RECONCILE-6 — repositories without the amount twins keep the exact pre-T-640 behavior", () => {
  it("drops the conflicting row without a verdict (the documented legacy degradation), writes the new identities", async () => {
    const ledger = new DbLedgerStub([paymentLedgerEntry("stu-1:V2", 30000)]);
    (ledger as unknown as { listImportLedgerSourceAmounts?: unknown }).listImportLedgerSourceAmounts = undefined;
    const payments = new DbPaymentStub(new Map([["IMP-stu-1-V2", 30000]]));
    (payments as unknown as { listImportPaymentAmounts?: unknown }).listImportPaymentAmounts = undefined;
    const installments = new DbInstallmentStub(new Map());
    (installments as unknown as { listImportInstallmentAmounts?: unknown }).listImportInstallmentAmounts = undefined;
    const a = adapter(ledger, payments, installments);

    await flushWith(
      a,
      {
        payments: [
          { input: paymentInput("IMP-stu-1-V2", 28000), collectedBy: "excel-import" }, // legacy: silent drop
          { input: paymentInput("IMP-stu-2-V2", 15000), collectedBy: "excel-import" }, // new: lands
        ],
      },
    );

    expect(payments.collected.map((c) => c.input.receiptNumber)).toEqual(["IMP-stu-2-V2"]);
    expect(a.getReconciliationFindings()).toHaveLength(0); // no fabricated conflicts
    expect(a.getReconciliationExistingSameCount()).toBe(0);
  });
});

// T-641 extends the existing commit harness; all financial fixtures stay the
// same so these gates exercise the actual flush, not a second implementation.
describe("T-641 / IMPORT-122 commit coverage lifecycle", () => {
  const existing = () => new Map([["par-1|stu-1|tuition|1|year-26", { amountDue: 30000, amountPaid: 10000 }]]);
  it("refreshes an existing schedule once after successfully landed new payments", async () => {
    const calls: string[] = [];
    const installments = Object.assign(new DbInstallmentStub(existing()), {
      async resolveImportAcademicYearId() { return "year-26"; },
      async refreshImportCoverage(studentId: string) { calls.push(studentId); return Ok(1); },
    });
    await flushWith(adapter(new DbLedgerStub([]), new DbPaymentStub(new Map()), installments), {
      payments: [{ input: paymentInput("IMP-stu-1-V3", 5000), collectedBy: "staff-1" }],
      installments: [installmentInput(1, 30000, 15000), installmentInput(1, 30000, 15000)],
    });
    expect(calls).toEqual(["stu-1"]);
    expect(installments.imported).toEqual([]); // existing obligations never rewritten from the workbook
  });
  it("does not refresh when the payment bulk fails", async () => {
    let called = false;
    const installments = Object.assign(new DbInstallmentStub(existing()), {
      async resolveImportAcademicYearId() { return "year-26"; },
      async refreshImportCoverage() { called = true; return Ok(1); },
    });
    const payments = new DbPaymentStub(new Map());
    payments.bulkCollect = async () => Err(Errors.server("paiement refusé"));
    await expect(flushWith(adapter(new DbLedgerStub([]), payments, installments), {
      payments: [{ input: paymentInput("IMP-stu-1-V3", 5000), collectedBy: "staff-1" }],
      installments: [installmentInput(1, 30000, 15000)],
    })).rejects.toThrow(/paiement refusé/);
    expect(called).toBe(false);
  });
  it("retries a failed coverage refresh even when every receipt already exists", async () => {
    let calls = 0;
    const installments = Object.assign(new DbInstallmentStub(existing()), {
      async resolveImportAcademicYearId() { return "year-26"; },
      async refreshImportCoverage() { calls++; return calls === 1 ? Err(Errors.server("connexion perdue")) : Ok(1); },
    });
    const payments = new DbPaymentStub(new Map([["IMP-stu-1-V3", 5000]]));
    const run = () => flushWith(adapter(new DbLedgerStub([]), payments, installments), {
      payments: [{ input: paymentInput("IMP-stu-1-V3", 5000), collectedBy: "staff-1" }],
      installments: [installmentInput(1, 30000, 15000)],
    });
    await expect(run()).rejects.toThrow(/ÉTAT PARTIEL/);
    await run();
    expect(calls).toBe(2);
    expect(payments.collected).toEqual([]);
  });
  it("an identical schedule with no new receipt needs no refresh read", async () => {
    let called = false;
    const installments = Object.assign(new DbInstallmentStub(existing()), {
      async resolveImportAcademicYearId() { return "year-26"; },
      async refreshImportCoverage() { called = true; return Ok(0); },
    });
    await flushWith(adapter(new DbLedgerStub([]), new DbPaymentStub(new Map()), installments), {
      installments: [installmentInput(1, 30000, 10000)],
    });
    expect(called).toBe(false);
  });
  it("therapy-only additions do not trigger a tuition refresh", async () => {
    let called = false;
    const installments = Object.assign(new DbInstallmentStub(existing()), {
      async resolveImportAcademicYearId() { return "year-26"; },
      async refreshImportCoverage() { called = true; return Ok(0); },
    });
    await flushWith(adapter(new DbLedgerStub([]), new DbPaymentStub(new Map()), installments), {
      payments: [{ input: paymentInput("IMP-stu-1-PSY1", 5000), collectedBy: "staff-1" }],
      installments: [installmentInput(1, 30000, 10000)],
    });
    expect(called).toBe(false);
  });
  it("a failing single-row payment fallback prevents the refresh", async () => {
    let called = false;
    const installments = Object.assign(new DbInstallmentStub(existing()), {
      async resolveImportAcademicYearId() { return "year-26"; },
      async refreshImportCoverage() { called = true; return Ok(1); },
    });
    const payments = new DbPaymentStub(new Map());
    // The old repository contract without a bulk method.
    Object.defineProperty(payments, "bulkCollect", { value: undefined });
    payments.collect = async () => Err(Errors.server("paiement refusé"));
    await expect(flushWith(adapter(new DbLedgerStub([]), payments, installments), {
      payments: [{ input: paymentInput("IMP-stu-1-V3", 5000), collectedBy: "staff-1" }],
      installments: [installmentInput(1, 30000, 15000)],
    })).rejects.toThrow(/paiement refusé/);
    expect(called).toBe(false);
  });

});
