import { etatKey } from "../../../domain/calc/payment/etat-key";
import { deriveImportCoverage } from "../../excel/import-engine/reconciliation/refresh-import-coverage";
/**
 * Mock financial repositories — Payment, Installment, Debt, Expense.
 *
 * Extracted from `mock-repositories.ts` in iteration 2 of the platform-wide
 * refactor. Behavior preserved verbatim — including:
 *   - Iteration 5: ledger entry append on every payment (canonical source).
 *   - Iteration 6: ledger reversal entry on refund.
 *   - Iteration 6: "no self-approval" rule for expenses.
 *   - Iteration 6: expense state machine (submitted → approved/rejected → disbursed → settled).
 *   - Iteration 9: flexible installment schedules (custom due dates, cycle regeneration).
 *
 * Task 6-b: the four classes are now thin shells that delegate their
 * mutation methods to plain-function op modules under `./financial/`.
 * The shared `FinancialOpsCtx` bundle (store + appendAudit + nowIso +
 * delay + tenantId) is constructed once at module load and passed to
 * every op call. Observer methods (observe / observeByParent / etc.)
 * stay inline on the classes since they are one-liner filters over
 * the shared `store` singleton. The public API is unchanged.
 */
import type {
  PaymentRepository,
  InstallmentRepository,
  DebtRepository,
  ExpenseRepository,
  Observable,
  ImportInstallmentInput,
  CreateManualDebtInput,
  AdjustInstallmentAmountInput,
  AdjustInstallmentAmountResult,
} from "../../../domain/repository/repository";
import type { Result } from "../../../core/result";
import { Ok, Err } from "../../../core/result";
import { Errors } from "../../../core/app-error";
import { derived, SubjectBehavior } from "../subject-behavior";
import type {
  Payment,
  Installment,
  AccountAdjustment,
  Receipt,
  CollectPaymentInput,
  ParentFinancialProfile,
  DebtSummary,
  AcademicCycle,
  UpdateInstallmentDueDateInput,
  PaymentCategory,
  PaymentAllocation,
} from "../../../domain/model/payment";
import type { AllocationResult } from "../../../domain/calc/payment/waterfall-allocator";
// T-405 (financial-rules §15) — the canonical debt-aging reference engine.
import {
  computeDebtAgingAnalysis,
  DEBT_AGING_EPSILON_DZD,
  DEFAULT_DEBT_AGING_THRESHOLDS,
  type DebtAgingAnalysis,
  type DebtAgingThresholds,
} from "../../../domain/calc/ledger/debt-aging";
import type {
  Expense,
  SubmitExpenseInput,
  UpdateExpenseInput,
  ExpenseAttachment,
  ExpenseAttachmentFile,
  ExpenseAttachmentSource,
  ExpenseStatus,
} from "../../../domain/model/expense";
import type { LedgerEntry } from "../../../domain/model/ledger";
// T-466 (DEBT-102): the canonical charge-entry factory — the manual debt's
// ledger twin is built through the SAME invariant-enforcing factory every
// other charge entry uses (never a hand-rolled object).
import { createChargeEntry, createAdjustmentEntry } from "../../../domain/calc/ledger/entries";
import {
  store, TENANT_ID, appendAudit, nowIso, delay,
} from "./mock-store";
import { type FinancialOpsCtx } from "./financial/types";
import {
  collectPayment, refundPayment, adjustAccount, generateReceiptForPayment,
  markPaymentCleared, markPaymentBounced,
} from "./financial/payment-ops";
import {
  appendManualCharge,
  type AppendManualChargeInput,
  type AdditionalServiceQualifier,
} from "./financial/charge-ops";
import {
  markInstallmentPaid, updateInstallmentDueDate,
  regenerateInstallmentsForCycle, findOverdueInstallments,
  allocatePaymentAcrossInstallments,
} from "./financial/installment-ops";
import {
  observeDebtSummary, observeParentFinancialProfile, sendDebtReminder,
  broadcastDebtReminders, lockDelinquentAccounts,
} from "./financial/debt-ops";
import {
  submitExpense, approveExpense, rejectExpense, disburseExpense,
  settleProofExpense, transitionExpense,
  // T-521 (issue #29): the unification additions.
  updateExpense, addExpenseAttachment, removeExpenseAttachment,
} from "./financial/expense-ops";

/** Shared ctx bundle — constructed once, passed to every op call. */
const ctx: FinancialOpsCtx = {
  store,
  appendAudit,
  nowIso,
  delay,
  tenantId: TENANT_ID,
};

// ============================================================================
// Payments
// ============================================================================

export class MockPaymentRepository implements PaymentRepository {
  observe(): Observable<Payment[]> {
    return store.payments$;
  }
  observeByParent(parentId: string): Observable<Payment[]> {
    // FIX (reactivity): derive from the store stream so payment history in
    // drawers refreshes after collect/refund/adjust/import operations.
    return derived([store.payments$], () => store.payments.filter((p) => p.parentId === parentId));
  }
  observeByStudent(studentId: string): Observable<Payment[]> {
    return derived([store.payments$], () => store.payments.filter((p) => p.studentId === studentId));
  }
  observeById(id: string): Observable<Payment | null> {
    return derived([store.payments$], () => store.payments.find((p) => p.id === id) ?? null);
  }
  /**
   * T-330 mock parity: the mock store has no payment_allocations table —
   * the mock derives the coverage lines from its OWN ledger stream with
   * the same receipt-number join the Supabase fallback uses (the mock
   * waterfall writes one payment ledger entry per allocation). Both modes
   * then agree: same payment → same coverage lines (DATA-013 lesson:
   * run BOTH modes against the same fixture when touching a repository
   * contract).
   */
  async allocationsForPayment(paymentId: string): Promise<Result<readonly PaymentAllocation[]>> {
    const payment = store.payments.find((p) => p.id === paymentId);
    if (!payment || !payment.receiptNumber) return Ok([]);
    const matching = store.ledger.filter(
      (e) => e.receiptNumber === payment.receiptNumber && e.type === "payment",
    );
    return Ok(
      matching.map((e) => ({
        id: `${paymentId}-${e.id}`,
        paymentId,
        chargeId: null,
        installmentId: null,
        category: e.category,
        allocatedAmount: Math.abs(e.amount),
        label: (e.metadata?.field as string | undefined) ?? null,
        createdAt: e.at,
      })),
    );
  }
  /**
   * T-411 (DATA-029) mock parity: the page-level allocations stream,
   * derived from the SAME ledger receipt-join as `allocationsForPayment`
   * (the mock waterfall writes one payment ledger entry per allocation —
   * a cross-category payment books a single entry, which is the mock's
   * honest equivalent of the allocation row). Reactive on ledger changes.
   */
  observeAllocations(): Observable<readonly PaymentAllocation[]> {
    return derived([store.ledger$, store.payments$], () => {
      const receiptByPaymentId = new Map(
        store.payments.filter((p) => p.receiptNumber).map((p) => [p.id, p.receiptNumber as string]),
      );
      return store.ledger
        .filter((e) => e.type === "payment" && e.receiptNumber)
        .map((e) => ({
          id: `alloc-${e.id}`,
          paymentId:
            // the ledger entry's sourceId IS the payment id for collects
            (e.sourceType === "payment" ? e.sourceId : null) ??
            [...receiptByPaymentId.entries()].find(([, r]) => r === e.receiptNumber)?.[0] ??
            "",
          chargeId: null,
          installmentId: null,
          category: e.category,
          allocatedAmount: Math.abs(e.amount),
          label: (e.metadata?.field as string | undefined) ?? null,
          createdAt: e.at,
        }));
    });
  }
  collect(input: CollectPaymentInput, collectedBy: string): Promise<Result<Payment>> {
    return collectPayment(ctx, input, collectedBy);
  }
  /**
   * IMPORT-108 (mock parity with SupabasePaymentRepository.bulkCollect):
   * the Excel importer's payment flush. Contract mirrors the Supabase
   * implementation — INSERT payments rows ONLY:
   *   - NO ledger entries (the importer writes the canonical bulk_import
   *     ledger entries separately via bulkAppend — the generic collect()
   *     writes its own ledger entry, so the previous per-row fallback
   *     double-booked every imported payment in the ledger);
   *   - NO waterfall allocation (the importer's installments already carry
   *     amountPaid from the workbook — collect()'s allocator would add the
   *     amount a SECOND time);
   *   - the DETERMINISTIC receiptNumber is honoured when present (IMP-…
   *     from the importer — the idempotency key; collect() ignores it and
   *     auto-generates REC-…, which made re-imports duplicate payments);
   *   - idempotent: rows whose receiptNumber already exists are returned
   *     as-is (the store's (tenant, payment_number) uniqueness analogue).
   */
  async bulkCollect(
    inputs: ReadonlyArray<{ input: CollectPaymentInput; collectedBy: string }>,
  ): Promise<Result<readonly Payment[]>> {
    const inserted: Payment[] = [];
    for (const { input, collectedBy } of inputs) {
      const receiptNumber = input.receiptNumber ?? `REC-${new Date().getFullYear()}-${String(store.payments.length + 1).padStart(6, "0")}`;
      const existing = store.payments.find((p) => p.receiptNumber === receiptNumber);
      if (existing) {
        inserted.push(existing);
        continue;
      }
      const seq = store.payments.length + 1;
      const status = input.method === "cash" ? "paid" : "pending";
      const now = nowIso();
      const payment: Payment = {
        // Globally-unique id (the plain `pay-003` sequence collides after
        // deletions — see collect()'s note): random suffix.
        id: `pay-${String(seq).padStart(3, "0")}-${Math.random().toString(36).slice(2, 8)}`,
        tenantId: TENANT_ID,
        receiptNumber,
        importAcademicYearId: input.importAcademicYearId ?? null,
        parentId: input.parentId,
        studentId: input.studentId,
        amount: input.amount,
        method: input.method,
        status,
        category: input.category,
        installmentId: input.installmentId,
        proofUrl: input.proofUrl ?? null,
        notes: input.notes ?? null,
        checkNumber: input.checkNumber?.trim() || null,
        checkBankName: input.checkBankName?.trim() || null,
        checkIssueDate: input.checkIssueDate || null,
        checkClearanceDate: input.checkClearanceDate || null,
        transferReference: input.transferReference?.trim() || null,
        transferSourceBank: input.transferSourceBank?.trim() || null,
        collectedBy,
        collectedAt: input.collectedAt ?? now,
        createdAt: now,
        updatedAt: now,
      };
      store.payments.unshift(payment);
      inserted.push(payment);
    }
    if (inserted.length > 0) {
      store.notifyPayments();
      appendAudit({
        action: "payment.bulk_import",
        entityType: "payment",
        entityId: inserted[0].id,
        actorId: inputs[0]?.collectedBy ?? "excel-import",
        actorName: "Excel Import",
        diff: { before: null, after: { count: inserted.length } },
        note: `Import Excel — ${inserted.length} paiement(s) en lot`,
      });
    }
    return Ok(inserted);
  }

  /**
   * T-421 (IMPORT-118): bulkCollect with the landed-row progress callback.
   * The mock is a single in-memory transaction, so the callback fires once
   * with the inserted count.
   */
  async bulkCollectWithProgress(
    inputs: ReadonlyArray<{ input: CollectPaymentInput; collectedBy: string }>,
    onProgress?: (landedRows: number) => void,
  ): Promise<Result<readonly Payment[]>> {
    const result = await this.bulkCollect(inputs);
    if (result.ok) onProgress?.(result.value.length);
    return result;
  }

  /**
   * T-421 (IMPORT-116 — re-import idempotency, mock parity with
   * SupabasePaymentRepository.listImportPaymentNumbers): the receipt
   * numbers of every imported payment in the store (`IMP-…` — the mock's
   * bulkCollect keys payment identity off receiptNumber, the same
   * canonical field the Supabase table's payment_number carries for
   * imported rows).
   */
  async listImportPaymentNumbers(): Promise<Set<string>> {
    const numbers = new Set<string>();
    for (const p of store.payments) {
      if (p.receiptNumber && p.receiptNumber.startsWith("IMP-")) {
        numbers.add(etatKey(p.receiptNumber, p.importAcademicYearId));
      }
    }
    return numbers;
  }

  /**
   * T-640 (the multi-version workbook reconciliation, mock parity with
   * SupabasePaymentRepository.listImportPaymentAmounts): receipt number →
   * amount for every imported payment in the store, so the import flush
   * can classify an already-present receipt as the idempotent no-op or as
   * a CONFLICT (the workbook's corrected/additional amount — surfaced in
   * French + recorded for review, never silently dropped).
   */
  async listImportPaymentAmounts(): Promise<Map<string, number>> {
    const amounts = new Map<string, number>();
    for (const p of store.payments) {
      if (p.receiptNumber && p.receiptNumber.startsWith("IMP-")) {
        amounts.set(etatKey(p.receiptNumber, p.importAcademicYearId), p.amount);
      }
    }
    return amounts;
  }
  refund(id: string, reason: string, actorId: string, actorName?: string): Promise<Result<Payment>> {
    return refundPayment(ctx, id, reason, actorId, actorName);
  }
  markCleared(id: string, actorId: string, actorName?: string): Promise<Result<Payment>> {
    return markPaymentCleared(ctx, id, actorId, actorName);
  }
  markBounced(id: string, reason: string, actorId: string, actorName?: string): Promise<Result<Payment>> {
    return markPaymentBounced(ctx, id, reason, actorId, actorName);
  }
  adjust(
    parentId: string,
    amount: number,
    reason: string,
    approvedBy: string,
    options?: {
      category?: PaymentCategory;
      studentId?: string | null;
    },
  ): Promise<Result<AccountAdjustment>> {
    return adjustAccount(ctx, parentId, amount, reason, approvedBy, options);
  }
  generateReceipt(paymentId: string, generatedBy: string): Promise<Result<Receipt>> {
    return generateReceiptForPayment(ctx, paymentId, generatedBy);
  }
  /**
   * Append an à-la-carte charge for an additional service (canteen, uniform,
   * books, 2nd apron). Used by the UnifiedPaymentModal `single_item` mode and
   * the parent drawer's "Sell service" action.
   */
  appendManualCharge(
    input: AppendManualChargeInput,
    actorId: string,
  ): Promise<Result<LedgerEntry>> {
    return appendManualCharge(ctx, input, actorId);
  }
}

// ============================================================================
// Installments (with iteration 9 flexible schedule support)
// ============================================================================

export class MockInstallmentRepository implements InstallmentRepository {
  observe(): Observable<Installment[]> {
    return store.installments$;
  }
  observeByParent(parentId: string): Observable<Installment[]> {
    // FIX (reactivity): derive from the store stream.
    return derived([store.installments$], () => store.installments.filter((i) => i.parentId === parentId));
  }
  observeByStudent(studentId: string): Observable<Installment[]> {
    return derived([store.installments$], () => store.installments.filter((i) => i.studentId === studentId));
  }
  observeById(id: string): Observable<Installment | null> {
    return derived([store.installments$], () => store.installments.find((i) => i.id === id) ?? null);
  }
  markPaid(id: string, paymentId: string): Promise<Result<Installment>> {
    return markInstallmentPaid(ctx, id, paymentId);
  }
  allocatePayment(
    parentId: string,
    paymentAmount: number,
    paymentId: string,
    categoryFilter?: PaymentCategory,
    actorId?: string,
    actorName?: string,
  ): Promise<Result<AllocationResult>> {
    return allocatePaymentAcrossInstallments(
      ctx,
      parentId,
      paymentAmount,
      paymentId,
      categoryFilter,
      actorId,
      actorName,
    );
  }
  updateDueDate(input: UpdateInstallmentDueDateInput): Promise<Result<Installment>> {
    return updateInstallmentDueDate(ctx, input);
  }
  regenerateForCycle(parentId: string, cycle: AcademicCycle, actorId: string, actorName: string): Promise<Result<readonly Installment[]>> {
    return regenerateInstallmentsForCycle(ctx, parentId, cycle, actorId, actorName);
  }
  findOverdue(now: Date = new Date()): Promise<Result<readonly Installment[]>> {
    return findOverdueInstallments(ctx, now);
  }
  /**
   * T-439 (DATA-055, mock parity): the INV-14 window resolver — the SAME
   * rule the Supabase twin's `resolveImportAcademicYearId`/
   * `resolveAcademicYearIdForDueDate` applies (and migration 0127's
   * backfill materialized live). Mock-side: the store's academic-year
   * windows; latest-start match wins (the 0127 resolver's ORDER BY).
   */
  async resolveImportAcademicYearId(dueDate: string): Promise<string | null> {
    const t = new Date(dueDate).getTime();
    if (!Number.isFinite(t)) return null;
    let match: { id: string; start: number } | null = null;
    for (const ay of store.academicYears) {
      const s = new Date(ay.startDate).getTime();
      const e = new Date(ay.endDate).getTime();
      if (Number.isFinite(s) && Number.isFinite(e) && t >= s && t <= e) {
        if (match == null || s > match.start) match = { id: ay.id, start: s };
      }
    }
    return match?.id ?? null;
  }

  /**
   * Bulk-import an installment row idempotently. Used by the Excel importer
   * to create one installment per tuition tranche (Sept 15 / Dec 15 / Mar 15)
   * and per transport tranche, marking them paid/partial/unpaid according
   * to the imported amounts. Re-imports update the same row in place.
   *
   * Identity: `(tenant, parentId, studentId, category, trancheNumber,
   * COALESCE(academicYearId, zero))` — T-439 (DATA-055): YEAR-SCOPED, the
   * 0129 index mirror. The mock store uses a deterministic id derived from
   * these fields (the year appended, "null" for un-attributed rows) so
   * re-imports hit the same record while a continuing student's NEXT-YEAR
   * tranches mint their own rows (the mock-side DATA-054).
   */
  async refreshImportCoverage(studentId: string, actorId?: string, actorName?: string): Promise<Result<number>> {
    try {
      const installments = store.installments.filter((i) => i.studentId === studentId && i.id.startsWith("imp-"));
      const payments = store.payments.filter((p) => p.studentId === studentId);
      const updates = await deriveImportCoverage({ installments, payments }, (date) => this.resolveImportAcademicYearId(date));
      for (const row of updates) {
        const index = store.installments.findIndex((i) => i.id === row.id);
        const original = store.installments[index];
        store.installments[index] = row;
        appendAudit({ action: "installment.import_coverage_refreshed", entityType: "installment", entityId: row.id,
          actorId: actorId ?? "excel-import", actorName: actorName ?? "Excel Import",
          diff: { before: { amountPaid: original.amountPaid }, after: { amountPaid: row.amountPaid } },
          note: "Répartition des paiements importés enregistrés ; montant dû conservé." });
      }
      if (updates.length) store.notifyInstallments();
      return Ok(updates.length);
    } catch (e) { return Err(Errors.unknown(e as Error)); }
  }

  async importInstallment(input: ImportInstallmentInput): Promise<Result<Installment>> {
    await delay(120);
    const yearId = await this.resolveImportAcademicYearId(input.dueDate);
    const id = `imp-${input.parentId}-${input.studentId}-${input.category}-${input.trancheNumber}-${yearId ?? "null"}`;
    const existingIdx = store.installments.findIndex((i) => i.id === id);
    const installment: Installment = {
      id,
      parentId: input.parentId,
      studentId: input.studentId,
      category: input.category,
      label: input.label,
      // T-439 (DATA-057): the canonical wave number — the Supabase twin
      // carries tranche_number on every row; the mock omitted it.
      trancheNumber: input.trancheNumber,
      amountDue: input.amountDue,
      amountPaid: input.amountPaid,
      amountPending: 0,
      dueDate: input.dueDate,
      paidDate: input.paidDate,
      status: input.status,
      academicCycle: input.academicCycle,
      paymentPlan: input.paymentPlan ?? "tranches",
      isCustomSchedule: false,
      customScheduleNote: null,
      // T-439 (DATA-055, mock parity): the charge-belonging year stamp —
      // the same INV-14 window rule the Supabase twin stamps with.
      academicYearId: yearId,
    };
    if (existingIdx >= 0) {
      store.installments[existingIdx] = installment;
    } else {
      store.installments.push(installment);
    }
    store.notifyInstallments();
    appendAudit({
      action: "installment.import_from_bulk",
      entityType: "installment",
      entityId: id,
      actorId: input.actorId ?? "excel-import",
      actorName: input.actorName ?? "Excel Import",
      diff: {
        before: existingIdx >= 0 ? "updated" : null,
        after: { category: input.category, trancheNumber: input.trancheNumber, amountDue: input.amountDue, amountPaid: input.amountPaid, status: input.status },
      },
      note: `Tranche ${input.trancheNumber} (${input.label}) — import Excel`,
    });
    return Ok(installment);
  }

  /**
   * T-466 (DEBT-102) — the manual-debt creation, MOCK twin. Mirrors the
   * `create_manual_debt` RPC (migration 0137) EXACTLY: the guards
   * (label >= 3 chars, amount > 0, dueDate present, the refs resolve),
   * the academic-year stamp (explicit code match first — the mock store's
   * academic_years — then the INV-14 window resolver on the due date, the
   * SAME `resolveImportAcademicYearId` rule), the NON-WAVE installment row
   * (trancheNumber ABSENT — the T-424/DATA-042 class), the matching LEDGER
   * charge entry (the `createChargeEntry` factory — the billing-wire
   * pattern), the audit row, and the reactive notifies. Deterministic id
   * `mdt-{parent}-{student}-{category}-{ts}` so tests pin the row.
   */
  async createManualDebt(input: CreateManualDebtInput): Promise<Result<Installment>> {
    await delay(120);
    const label = input.label.trim();
    if (label.length < 3) {
      return Err(Errors.validation("Le motif (libellé) est requis (≥ 3 caractères)."));
    }
    if (!(input.amountDue > 0)) {
      return Err(Errors.validation("Le montant doit être strictement positif."));
    }
    if (!input.dueDate) {
      return Err(Errors.validation("La date est requise."));
    }
    const parent = store.parents.find((p) => p.id === input.parentId);
    if (!parent) return Err(Errors.notFound("Parent", input.parentId));
    const student = store.students.find((s) => s.id === input.studentId);
    if (!student) return Err(Errors.notFound("Student", input.studentId));

    // The academic-year stamp — the SAME precedence the RPC applies:
    // explicit code/label match first, then the INV-14 window resolver.
    let yearId: string | null = null;
    const explicitYear = (input.academicYear ?? "").trim();
    if (explicitYear) {
      const ay = store.academicYears.find(
        (y) => y.code === explicitYear || y.label === explicitYear,
      );
      yearId = ay?.id ?? null;
    }
    if (yearId === null) {
      yearId = await this.resolveImportAcademicYearId(input.dueDate);
    }

    const at = nowIso();
    const id = `mdt-${input.parentId}-${input.studentId}-${input.category}-${at}`;
    const installment: Installment = {
      id,
      parentId: input.parentId,
      studentId: input.studentId,
      category: input.category,
      label,
      // T-424/DATA-042: NO trancheNumber — a NON-WAVE row, excluded from
      // every wave everywhere (the manual debt is not a tranche).
      amountDue: input.amountDue,
      amountPaid: 0,
      amountPending: 0,
      dueDate: input.dueDate,
      paidDate: null,
      status: "unpaid",
      paymentPlan: "tranches",
      isCustomSchedule: false,
      customScheduleNote: null,
      academicYearId: yearId,
    };
    store.installments.push(installment);
    store.notifyInstallments();

    // The matching LEDGER charge entry — the billing-wire pattern: every
    // new obligation is BOTH an installment row AND a charge entry, so the
    // account balance + the audit trail include the new debt.
    const note = (input.note ?? "").trim();
    const reference = (input.reference ?? "").trim();
    const description =
      `Dette manuelle — ${label}` +
      (note ? ` · ${note}` : "") +
      (reference ? ` · réf. ${reference}` : "");
    const charge = createChargeEntry({
      tenantId: TENANT_ID,
      parentId: input.parentId,
      studentId: input.studentId,
      category: input.category,
      amount: input.amountDue,
      sourceType: "manual_entry",
      sourceId: `manual-${id}`,
      description,
      actorId: input.actorId ?? "manual-debt",
      actorName: input.actorName ?? "Saisie manuelle",
      at,
      metadata: {
        manual: true,
        installmentId: id,
        note,
        reference,
        reason: label,
        source: "mock.createManualDebt",
      },
    });
    store.ledger.push(charge);
    store.notifyLedger();

    appendAudit({
      action: "installment.manual_debt_created",
      entityType: "installment",
      entityId: id,
      actorId: input.actorId ?? "manual-debt",
      actorName: input.actorName ?? "Saisie manuelle",
      diff: {
        before: null,
        after: {
          category: input.category,
          label,
          amountDue: input.amountDue,
          dueDate: input.dueDate,
          academicYearId: yearId,
          ledgerEntryId: charge.id,
        },
      },
      note: `Dette manuelle — ${description}`,
    });

    return Ok(installment);
  }

  /**
   * T-510 (DEBT-105, GitHub issue #31) — the per-tranche amount edit, the
   * MOCK twin. Mirrors the `adjust_installment_amount` RPC (migration
   * 0152) EXACTLY: the guards (new >= 0, reason >= 3 chars, the row
   * exists, the NO-OP-delta double-application rejection), the
   * installments row update (amountDue := the NEW TOTAL + the status
   * re-derivation per the 0115 waterfall predicates + ADR-033, paidDate
   * stamped only when becoming paid), the signed DELTA ledger adjustment
   * entry on the tranche's OWN account (the `createAdjustmentEntry`
   * factory — the §6 reuse rule, never a hand-rolled object; the T-103
   * invariant Σ installments due == Σ charges + Σ adjustments preserved
   * by construction), the audit row (before/after, reason, actor,
   * resulting balances), and the reactive notifies. Payments, payment
   * allocations, pending payments, credits, discounts, and the historical
   * ledger entries are NEVER touched.
   */
  async adjustAmountDue(
    input: AdjustInstallmentAmountInput,
  ): Promise<Result<AdjustInstallmentAmountResult>> {
    await delay(120);
    const reason = (input.reason ?? "").trim();
    const idx = store.installments.findIndex((i) => i.id === input.installmentId);
    if (idx < 0) {
      return Err(Errors.notFound("Installment", input.installmentId));
    }
    if (!(input.newAmountDue >= 0)) {
      return Err(Errors.validation("Le nouveau montant dû doit être supérieur ou égal à 0."));
    }
    if (reason.length < 3) {
      return Err(Errors.validation("Le motif est obligatoire (≥ 3 caractères)."));
    }
    const existing = store.installments[idx];
    const delta = input.newAmountDue - existing.amountDue;
    if (delta === 0) {
      // The NO-OP guard — the RPC's Gate 4: a repeated save of the SAME
      // value is rejected (no duplicate adjustments, no double application).
      return Err(Errors.validation(
        `Le nouveau montant dû est identique au montant actuel (${existing.amountDue}) — rien à ajuster.`,
      ));
    }

    // The OVER-COVERED classification (explicit, never silent) — the exact
    // RPC predicate: the new due sits below the funds already paid or
    // allocated on this tranche.
    const covered = existing.amountPaid + (existing.amountPending ?? 0);
    const overcovered = input.newAmountDue < covered;
    const excess = overcovered ? covered - input.newAmountDue : 0;

    // The STATUS re-derivation — the 0115 waterfall predicates + ADR-033.
    // Priority: paid (cleared funds cover the new due — INV-4) >
    // pending_clearance (uncleared funds in flight) > partial (cleared
    // funds present) > the ADR-033 date branch — the SQL twin's exact order.
    const dueDateMs = new Date(existing.dueDate).getTime();
    let newStatus: Installment["status"];
    if (existing.amountPaid >= input.newAmountDue) {
      newStatus = "paid"; // INV-4: cleared funds cover the (new) due
    } else if ((existing.amountPending ?? 0) > 0) {
      newStatus = "pending_clearance"; // uncleared funds keep their state
    } else if (existing.amountPaid > 0) {
      newStatus = "partial";
    } else if (Number.isFinite(dueDateMs) && dueDateMs < Date.now()) {
      newStatus = "overdue"; // ADR-033: past due + no payment activity
    } else {
      newStatus = "unpaid"; // ADR-033: the no-payment-activity state
    }

    const at = nowIso();
    const previousAmountDue = existing.amountDue;
    const previousStatus = existing.status;
    const updated: Installment = {
      ...existing,
      amountDue: input.newAmountDue,
      status: newStatus,
      // The 0115 convention: a newly-settled tranche stamps its settlement
      // date ONCE; a re-opened one keeps its historical date.
      paidDate: newStatus === "paid" ? (existing.paidDate ?? at) : existing.paidDate,
    };
    store.installments[idx] = updated;
    store.notifyInstallments();

    // The signed DELTA ledger adjustment — the tranche's OWN account (the
    // same account the charge lives on), through the SAME invariant-
    // enforcing factory every other adjustment entry uses.
    const adjustment = createAdjustmentEntry({
      tenantId: TENANT_ID,
      parentId: existing.parentId,
      studentId: existing.studentId,
      category: existing.category,
      amount: delta, // signed: + increase (majoration), − decrease (remise)
      reason: `Ajustement tranche — ${existing.label} · ${input.newAmountDue} DZD (ancien ${previousAmountDue}) · ${reason}`,
      sourceType: "manual_entry",
      sourceId: `adj-${existing.id}`,
      actorId: input.actorId ?? "tranche-adjust",
      actorName: input.actorName ?? "Ajustement de tranche",
      at,
      metadata: {
        installmentId: existing.id,
        previousAmountDue,
        newAmountDue: input.newAmountDue,
        delta,
        reason,
        overcovered,
        excess,
        source: "mock.adjustAmountDue",
      },
    });
    store.ledger.push(adjustment);
    store.notifyLedger();

    // The resulting family-level Σ (the account/tranche consistency
    // witness the UI displays — the SAME computation the RPC performs
    // post-write).
    const installmentsDueAfter = store.installments
      .filter((i) => i.parentId === existing.parentId)
      .reduce((sum, i) => sum + i.amountDue, 0);

    appendAudit({
      action: "installment.amount_adjusted",
      entityType: "installment",
      entityId: existing.id,
      actorId: input.actorId ?? "tranche-adjust",
      actorName: input.actorName ?? "Ajustement de tranche",
      diff: {
        before: {
          amountDue: previousAmountDue,
          status: previousStatus,
          amountPaid: existing.amountPaid,
          amountPending: existing.amountPending ?? 0,
        },
        after: {
          amountDue: input.newAmountDue,
          status: newStatus,
          amountPaid: existing.amountPaid,
          amountPending: existing.amountPending ?? 0,
          ledgerEntryId: adjustment.id,
          installmentsDueAfter,
          overcovered,
          excess,
        },
      },
      note: `Tranche ajustée — ${existing.label} · ${reason}`,
    });

    return Ok({
      installment: updated,
      previousAmountDue,
      delta,
      previousStatus,
      overcovered,
      excess,
      installmentsDueAfter,
    });
  }

  /**
   * PERF-503 (T-417) — the MOCK parity gap the Excel importer's flush was
   * silently falling through: `MockInstallmentRepository` had NO
   * `bulkImportInstallments`, so `RepositoryStorageAdapter`'s
   * `typeof === "function"` guard routed every imported installment
   * through the per-row `importInstallment` fallback — 1,962 rows ×
   * 120 ms of simulated latency = ~4 minutes of pure sleep per import
   * in mock mode (the exact IMPORT-108 defect class, previously fixed
   * for payments' `bulkCollect` but never applied here).
   *
   * Contract — mirrors `SupabaseInstallmentRepository.bulkImportInstallments`
   * and the per-row `importInstallment` identity semantics EXACTLY:
   *   - identity: the deterministic `imp-<parent>-<student>-<category>-
   *     <tranche>` id (re-imports UPDATE in place, never duplicate);
   *   - ONE simulated round trip for the whole batch (not one per row);
   *   - ONE audit entry for the batch (the `payment.bulk_import` pattern —
   *     the per-row audit flood served no consumer).
   */
  async bulkImportInstallments(
    inputs: readonly ImportInstallmentInput[],
  ): Promise<Result<readonly Installment[]>> {
    if (inputs.length === 0) return Ok([]);
    await delay(120);
    const upserted: Installment[] = [];
    for (const input of inputs) {
      // T-439 (DATA-055, mock parity): the YEAR-SCOPED deterministic id —
      // the 0129 COALESCE identity mirror ("null" = the zero-uuid group).
      const yearId = await this.resolveImportAcademicYearId(input.dueDate);
      const id = `imp-${input.parentId}-${input.studentId}-${input.category}-${input.trancheNumber}-${yearId ?? "null"}`;
      const existingIdx = store.installments.findIndex((i) => i.id === id);
      const installment: Installment = {
        id,
        parentId: input.parentId,
        studentId: input.studentId,
        category: input.category,
        label: input.label,
      // T-439 (DATA-057): the canonical wave number — the Supabase twin
      // carries tranche_number on every row; the mock omitted it.
      trancheNumber: input.trancheNumber,
        amountDue: input.amountDue,
        amountPaid: input.amountPaid,
        amountPending: 0,
        dueDate: input.dueDate,
        paidDate: input.paidDate,
        status: input.status,
        academicCycle: input.academicCycle,
        paymentPlan: input.paymentPlan ?? "tranches",
        isCustomSchedule: false,
        customScheduleNote: null,
        // T-439 (DATA-055, mock parity): the year stamp.
        academicYearId: yearId,
      };
      if (existingIdx >= 0) {
        store.installments[existingIdx] = installment;
      } else {
        store.installments.push(installment);
      }
      upserted.push(installment);
    }
    store.notifyInstallments();
    appendAudit({
      action: "installment.import_from_bulk",
      entityType: "installment",
      entityId: "batch",
      actorId: inputs[0]?.actorId ?? "excel-import",
      actorName: inputs[0]?.actorName ?? "Excel Import",
      diff: { before: null, after: { count: upserted.length } },
      note: `Import Excel — ${upserted.length} tranche(s) en lot`,
    });
    return Ok(upserted);
  }

  /**
   * T-421 (IMPORT-118): bulkImportInstallments with the landed-row progress
   * callback. The mock is a single in-memory transaction.
   */
  async bulkImportInstallmentsWithProgress(
    inputs: readonly ImportInstallmentInput[],
    onProgress?: (landedRows: number) => void,
  ): Promise<Result<readonly Installment[]>> {
    const result = await this.bulkImportInstallments(inputs);
    if (result.ok) onProgress?.(result.value.length);
    return result;
  }

  /**
   * T-421 (IMPORT-116 — re-import idempotency, mock parity with
   * SupabaseInstallmentRepository.listImportInstallmentIdentities): the
   * canonical tranche identities of every IMPORTED installment in the
   * store — `imp-…` ids are the import rows (the deterministic id the
   * mock's bulkImportInstallments mints), keyed by the same
   * (parent|student|category|trancheNumber|academicYearId) tuple the
   * 0129 year-scoped identity index enforces live (T-439/DATA-055 — the
   * year component, "" for NULL-year rows, mirrors the COALESCE key).
   */
  async listImportInstallmentIdentities(): Promise<Set<string>> {
    const keys = new Set<string>();
    for (const inst of store.installments) {
      if (inst.id.startsWith("imp-")) {
        keys.add(`${inst.parentId}|${inst.studentId}|${inst.category}|${inst.trancheNumber}|${inst.academicYearId ?? ""}`);
      }
    }
    return keys;
  }

  /**
   * T-640 (the multi-version workbook reconciliation, mock parity with
   * SupabaseInstallmentRepository.listImportInstallmentAmounts): the SAME
   * year-scoped identity keys → {amountDue, amountPaid}, so the import
   * flush can classify an already-present tranche as the idempotent no-op
   * or as a CONFLICT (the workbook's corrected/additionally-paid tranche —
   * surfaced in French + recorded for review, never silently dropped,
   * never overwritten).
   */
  async listImportInstallmentAmounts(): Promise<Map<string, { amountDue: number; amountPaid: number }>> {
    const amounts = new Map<string, { amountDue: number; amountPaid: number }>();
    for (const inst of store.installments) {
      if (inst.id.startsWith("imp-")) {
        amounts.set(
          `${inst.parentId}|${inst.studentId}|${inst.category}|${inst.trancheNumber}|${inst.academicYearId ?? ""}`,
          { amountDue: inst.amountDue, amountPaid: inst.amountPaid },
        );
      }
    }
    return amounts;
  }
}

// ============================================================================
// Debt (computed from ledger replay — iteration 5)
// ============================================================================

export class MockDebtRepository implements DebtRepository {
  observeSummary(): Observable<DebtSummary[]> {
    return observeDebtSummary(ctx);
  }
  observeParentProfile(parentId: string): Observable<ParentFinancialProfile | null> {
    return observeParentFinancialProfile(ctx, parentId);
  }
  /**
   * T-405 — the mock aging surface derives REACTIVELY from the mock store
   * through the canonical TS reference engine (`computeDebtAgingAnalysis`,
   * financial-rules §15): same installments, same ledger entries, same
   * academic-year windows the live RPC consumes. Debtor rows only
   * (outstanding > 0.001 DZD), sorted by outstanding desc — the live
   * contract's shape.
   */
  observeAging(): Observable<DebtAgingAnalysis[]> {
    return derived(
      [store.installments$, store.ledger$, store.academicYears$, store.parents$],
      () => {
        // T-436: the windows carry the academic_years ids so the
        // persisted-attribution precedence (INV-18a) engages in mock mode
        // exactly as the 0127-recreated SQL mirror does live; the payment
        // rows feed the payment-year attribution (INV-18).
        const years = store.academicYears.map((ay) => ({
          code: ay.code,
          startDate: ay.startDate,
          endDate: ay.endDate,
          id: ay.id,
        }));
        return store.parents
          .map((p) =>
            computeDebtAgingAnalysis({
              parentId: p.id,
              installments: store.installments,
              payments: store.payments,
              ledgerEntries: store.ledger,
              academicYears: years,
            }),
          )
          .filter((a) => a.outstandingAmount > DEBT_AGING_EPSILON_DZD)
          .sort((a, b) => b.outstandingAmount - a.outstandingAmount);
      },
    );
  }
  /** The mock derivation is reactive (derived over the store subjects) —
   *  nothing to force; kept for interface parity with the Supabase path. */
  async refreshAging(): Promise<void> {
    // Reactive by construction: the derived() recomputes on every store
    // mutation — nothing to force.
    return Promise.resolve();
  }
  /**
   * T-443 (DEBT-101, INV-16f): mock mode has NO settings backend by design
   * (the configuration's home is the server `system_settings` — migration
   * 0125), so the ACTIVE thresholds in mock mode are the documented
   * DEFAULTS, emitted as a constant stream. This is the documented mock
   * contract, not a second threshold implementation: the values ARE
   * `DEFAULT_DEBT_AGING_THRESHOLDS`, the same constant the engine defaults
   * to and migration 0125 seeds.
   */
  observeThresholds(): Observable<DebtAgingThresholds> {
    return new SubjectBehavior<DebtAgingThresholds>(DEFAULT_DEBT_AGING_THRESHOLDS);
  }
  sendReminder(parentId: string): Promise<Result<void>> {
    return sendDebtReminder(ctx, parentId);
  }
  broadcastReminders(minDaysOverdue?: number, actorId?: string): Promise<Result<number>> {
    return broadcastDebtReminders(ctx, minDaysOverdue ?? 0, actorId ?? "usr-current");
  }
  lockDelinquentAccounts(minDaysOverdue?: number, actorId?: string): Promise<Result<number>> {
    return lockDelinquentAccounts(ctx, minDaysOverdue ?? 90, actorId ?? "usr-current");
  }
}

// ============================================================================
// Expenses (with iteration 6 state machine + self-approval rule)
// ============================================================================

export class MockExpenseRepository implements ExpenseRepository {
  observe(): Observable<Expense[]> {
    return store.expenses$;
  }
  observeByStatus(status: string): Observable<Expense[]> {
    return derived([store.expenses$], () => store.expenses.filter((e) => e.status === status));
  }
  observeById(id: string): Observable<Expense | null> {
    return derived([store.expenses$], () => store.expenses.find((e) => e.id === id) ?? null);
  }
  submit(input: SubmitExpenseInput, submittedBy: string): Promise<Result<Expense>> {
    return submitExpense(ctx, input, submittedBy);
  }
  /** T-521 (issue #29): edit an existing expense (pre-approval window only). */
  update(id: string, input: UpdateExpenseInput, actorId: string): Promise<Result<Expense>> {
    return updateExpense(ctx, id, input, actorId);
  }
  approve(id: string, approver: string, note?: string): Promise<Result<Expense>> {
    return approveExpense(ctx, id, approver, note);
  }
  reject(id: string, approver: string, note: string): Promise<Result<Expense>> {
    return rejectExpense(ctx, id, approver, note);
  }
  disburse(id: string, disbursedBy: string): Promise<Result<Expense>> {
    return disburseExpense(ctx, id, disbursedBy);
  }
  settleProof(id: string, proofUrl: string, uploadedBy: string): Promise<Result<Expense>> {
    return settleProofExpense(ctx, id, proofUrl, uploadedBy);
  }
  /** T-521 (issue #29 / WORKFORCE-518): attach a supporting image. */
  addAttachment(
    expenseId: string,
    file: ExpenseAttachmentFile,
    uploadedBy: string,
    source?: ExpenseAttachmentSource,
  ): Promise<Result<ExpenseAttachment>> {
    return addExpenseAttachment(ctx, expenseId, file, uploadedBy, source ?? "desktop");
  }
  /** T-521: remove one attachment. */
  removeAttachment(attachmentId: string, actorId: string): Promise<Result<void>> {
    return Promise.resolve(removeExpenseAttachment(ctx, attachmentId, actorId));
  }
  /** T-521: the reactive attachment list for ONE expense. */
  observeAttachments(expenseId: string): Observable<ExpenseAttachment[]> {
    return derived([store.expenseAttachments$], () =>
      store.expenseAttachments
        .filter((a) => a.expenseId === expenseId)
        .sort((a, b) => (a.uploadedAt < b.uploadedAt ? 1 : -1)),
    );
  }
  /**
   * Iteration 6: shared state-machine transition. Kept as a private method
   * on the class for backwards-compat with any subclass that overrides it,
   * but the implementation delegates to `transitionExpense(ctx, ...)`.
   */
  private transition(id: string, status: ExpenseStatus, patches: Partial<Expense>, action: string, actorId: string): Promise<Result<Expense>> {
    return transitionExpense(ctx, id, status, patches, action, actorId);
  }
}

// ============================================================================
// Singletons — exported for the barrel re-export in `mock-repositories.ts`.
// ============================================================================

export const mockPaymentRepository: PaymentRepository = new MockPaymentRepository();
export const mockInstallmentRepository: InstallmentRepository = new MockInstallmentRepository();
export const mockDebtRepository: DebtRepository = new MockDebtRepository();
export const mockExpenseRepository: ExpenseRepository = new MockExpenseRepository();

// Re-export Observable so consumers of this file don't need a second import.
export type { Observable };
