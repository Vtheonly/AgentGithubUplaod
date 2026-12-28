/**
 * Cross-Platform Equivalence Test Runner — Desktop (TypeScript).
 *
 * Reads canonical JSON scenarios from `scenarios/` (and optionally
 * `generated/`), runs each through the desktop's canonical financial
 * engine, captures the complete domain result, and writes a normalized
 * JSON result file to `results/desktop/<scenario_id>.json`.
 *
 * The Android runner (`elimtiyaz-android/app/src/test/java/com/example/equivalence/AndroidEquivalenceRunner.kt`) reads the
 * SAME scenarios and writes results to `results/android/<scenario_id>.json`.
 * The comparator (`comparison/comparator.ts`) then compares the two sets.
 *
 * All monetary values are normalized to CENTIMES (Long) in the output.
 * The desktop's internal `number` (DZD) representation is converted via
 * `Math.round(amount * 100)` to preserve centime precision without
 * floating-point drift.
 *
 * Usage:
 *   npx tsx desktop/desktop_runner.ts                       # run all scenarios
 *   npx tsx desktop/desktop_runner.ts scenarios/001_*.json   # run specific
 *   npx tsx desktop/desktop_runner.ts --generated           # also run generated
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

import {
  computeAccountBalance,
  computeParentSummary,
} from "../../../domain/calc/ledger/balance";
import {
  allocatePaymentToInstallments,
} from "../../../domain/calc/payment/waterfall-allocator";
import {
  revertPaymentAllocation,
} from "../../../domain/calc/payment/lifo-reversal";
import {
  evaluateAllSystemDiscounts,
  sumDiscounts,
} from "../../../domain/calc/pricing/discount-engine";
import { reconcileLedger } from "../../../domain/calc/reconcile";
import {
  computeSubjectAverage,
  computeOverallGpa,
} from "../../../domain/model/academic";
import {
  resolveSubjectConfiguration,
  computeSubjectAverageFromRecipe,
} from "../../../domain/calc/academics/subject-config";
import { getNextGradeProgression } from "../../../domain/calc/academics/promotion";
import {
  stableHash,
  deterministicParentCode,
} from "../../equivalence/android_mirror/kotlin_mirror_engine";
import {
  derivePaymentStats,
  deriveCategoryMix,
  deriveMethodMix,
  derivePareto,
  deriveAgingComposition,
  deriveRecoveryFunnel,
  collectionRateFromTotals,
  daysBetweenFloorFor,
  agingBucketFor,
  toAnalyticsPayment,
  // PARITY-003 / T-292 — the visual-parity derivations
  deriveWeeklyRhythmFor,
  deriveTrancheWavesFor,
  deriveTrancheStripTotalsFor,
  deriveDemographicsFor,
  deriveYearOverYear as deriveYearOverYearBridge,
  // T-453 (T-447 mirror): the canonical pooled derivations + the slot
  // factory (the T-455 ui_surfaces op consumes them).
  derivePooledTrancheWaves,
  deriveNonWaveSummary,
  emptyPooledWave,
  // T-341 (STATS-400) — the executive-statistics derivations
  deriveTrancheWaves as deriveExecutiveTrancheWaves,
  deriveDiscountErosion,
  deriveDebtTriage,
  deriveFamilyConcentration,
  deriveTransportYield,
  deriveServiceYield,
  deriveEnrollmentDynamics,
  deriveTripleRiskSummary,
  // (T-453 re-export moved up with the T-455 import block — one canonical
  // import site for the pooled/non-wave/strip adapter derivations.)
} from "./analytics_bridge";
import {
  crossCheckBalanceSum,
  crossCheckPayments,
  crossCheckInstallments,
  crossCheckInstallmentPayments,
  crossCheckClearedBalance,
  crossCheckParentCredit,
} from "../../../domain/calc/reconcile/cross-checks";
import type { LedgerEntry } from "../../../domain/model/ledger";

// ───────────────────────────────────────────────────────────────────────────
// Types — mirror the canonical JSON scenario schema. Single source of truth
// for what the desktop runner expects as input.
// ───────────────────────────────────────────────────────────────────────────

interface CanonicalLedgerEntry {
  id: string;
  parentId: string;
  studentId: string | null;
  category: string;
  amount: number;     // centimes
  type: string;
  sourceType: string;
  sourceId: string;
  method: string | null;
  receiptNumber: string | null;
  paymentStatus: string | null;
  reversesId: string | null;
  description: string;
  actorId: string;
  actorName: string;
  at: string;
  metadata?: Record<string, unknown>;
}

interface CanonicalInstallment {
  id: string;
  parentId: string;
  studentId: string | null;
  category: string;
  label: string;
  amountDue: number;
  amountPaid: number;
  amountPending: number;
  dueDate: string;
  paidDate: string | null;
  status: string;
}

interface CanonicalPayment {
  id: string;
  parentId: string;
  studentId: string | null;
  amount: number;
  method: string;
  status: string;
  category: string;
  receiptNumber: string;
  installmentId: string | null;
  collectedBy: string;
  collectedAt: string;
}

interface CanonicalScenario {
  id: string;
  description: string;
  category: string;
  tags?: string[];
  given: {
    tenantId: string;
    parent?: { id: string; name: string };
    students?: Array<{ id: string; parentId: string; gradeLevel: string; paymentPlan?: string }>;
    ledgerEntries: CanonicalLedgerEntry[];
    installments?: CanonicalInstallment[];
    payments?: CanonicalPayment[];
    academicYearStartYear?: number;
    // Academic / CRM extension fields.
    assessment?: {
      devoir1: number | null; devoir2: number | null; examen: number | null;
      subjectAverage?: number | null; coefficient?: number; isExtracurricular?: boolean;
    };
    assessments?: Array<{
      devoir1?: number | null; devoir2?: number | null; examen?: number | null;
      subjectAverage?: number | null; coefficient?: number; isExtracurricular?: boolean;
    }>;
  };
  when: {
    type: string;
    [key: string]: unknown;
  };
  then?: Record<string, unknown>;
}

// ───────────────────────────────────────────────────────────────────────────
// Conversions — canonical JSON (centimes) ↔ desktop internal (DZD).
//
// The desktop's canonical engine uses JS `number` for amounts in DZD.
// The canonical JSON scenario format uses centimes (Long) to avoid
// cross-language floating-point drift. We convert on input and output.
// ───────────────────────────────────────────────────────────────────────────

const CENTIMES_PER_DZD = 100;

/** Convert centimes (Long) → DZD (number). The desktop engine's internal unit. */
function centimesToDzd(centimes: number): number {
  return centimes / CENTIMES_PER_DZD;
}

/** Convert DZD (number) → centimes (Long) for output normalization. */
function dzdToCentimes(dzd: number): number {
  return Math.round(dzd * CENTIMES_PER_DZD);
}

/** Convert a canonical ledger entry (centimes) → desktop LedgerEntry (DZD). */
function toDesktopLedgerEntry(e: CanonicalLedgerEntry): LedgerEntry {
  return {
    id: e.id,
    tenantId: "t1",   // canonical scenarios always use t1
    accountId: deriveAccountIdDesktop(e.parentId, e.category, e.studentId),
    parentId: e.parentId,
    studentId: e.studentId,
    category: e.category as LedgerEntry["category"],
    amount: centimesToDzd(e.amount),
    type: e.type as LedgerEntry["type"],
    sourceType: e.sourceType as LedgerEntry["sourceType"],
    sourceId: e.sourceId,
    method: (e.method ?? undefined) as LedgerEntry["method"],
    receiptNumber: e.receiptNumber ?? undefined,
    paymentStatus: (e.paymentStatus ?? undefined) as LedgerEntry["paymentStatus"],
    reversesId: e.reversesId ?? undefined,
    description: e.description,
    actorId: e.actorId,
    actorName: e.actorName,
    at: e.at,
    metadata: e.metadata ?? {},
  };
}

/** Mirror of `deriveAccountId` — pure string concat, no I/O. */
function deriveAccountIdDesktop(parentId: string, category: string, studentId: string | null): string {
  const parts = ["parent", parentId, "category", category];
  if (studentId) { parts.push("student", studentId); }
  return parts.join(":");
}

/** Convert a canonical installment (centimes) → desktop WaterfallInstallment (DZD). */
interface WaterfallInstallment {
  id: string;
  parentId: string;
  studentId: string | null;
  category: string;
  amountDue: number;
  amountPaid: number;
  amountPending: number;
  dueDate: string;
  status: string;
  label: string;
}

function toDesktopInstallment(i: CanonicalInstallment): WaterfallInstallment {
  return {
    id: i.id,
    parentId: i.parentId,
    studentId: i.studentId,
    category: i.category,
    amountDue: centimesToDzd(i.amountDue),
    amountPaid: centimesToDzd(i.amountPaid),
    amountPending: centimesToDzd(i.amountPending),
    dueDate: i.dueDate,
    status: i.status,
    label: i.label,
  };
}

// ───────────────────────────────────────────────────────────────────────────
// Operation dispatch — runs the scenario's `when` operation through the
// canonical desktop engine and returns the result.
// ───────────────────────────────────────────────────────────────────────────

/**
 * Tier 4: convert any embedded DZD-formatted numbers in a violation message
 * string to centimes (×100). The desktop engine works internally in DZD,
 * so cross-check messages embed amounts in DZD form. The canonical scenario
 * format is centimes Long — so we multiply on output to make the result
 * directly comparable to the Android mirror.
 *
 * Examples:
 *   "balance -50000.00" → "balance -5000000"
 *   "amountPaid=250.50" → "amountPaid=25050"
 *   "Fratrie — enfant #2 (-5 000 DA)" → "Fratrie — enfant #2 (-500000 DA)"
 */
function normalizeViolationMessageToCentimes(message: string): string {
  return message
    // Strip non-breaking spaces (French thousands separators)
    .replace(/[\u00A0\u202F]/g, "")
    // Convert any "-NNN.NN" or "NNN.NN" decimal to integer centimes
    .replace(/(-?\d+)\.(\d{1,2})\b/g, (_m, intPart, decPart) => {
      const padded = decPart.length === 1 ? decPart + "0" : decPart;
      const total = parseInt(intPart, 10) * 100 + (intPart.startsWith("-") ? -parseInt(padded, 10) : parseInt(padded, 10));
      return String(total);
    });
}

/**
 * Tier 4: walk the violation `details` object and convert any DZD amount
 * fields (numbers) to centimes by multiplying by 100.
 *
 * The desktop engine's cross-check functions store amounts in DZD inside
 * `details` (e.g. `{ clearedBacking: 5000, diff: -5000 }` are DZD values).
 * The mirror stores them in centimes. We normalize on the desktop side
 * by multiplying every numeric value by 100.
 *
 * Non-monetary numbers (counts like `installmentCount`) become inflated
 * but they are still equal on both sides (the mirror also has the count
 * at the same value before scaling — wait, no — the mirror emits centimes
 * for amounts and integer counts for counts). We need a smarter approach:
 * only multiply fields whose names look monetary.
 */
function normalizeViolationDetailsToCentimes(details: Record<string, unknown>): Record<string, unknown> {
  const MONETARY_KEYS = new Set([
    "amount", "amountPaid", "amountPending", "amountDue", "balance",
    "clearedBacking", "backing", "diff", "outstanding", "totalAmountPaid",
    "totalCharged", "totalPaid", "totalPending", "totalCleared", "totalAdjusted",
    "totalRefunded", "totalUnallocatedCredit", "unallocatedCredit",
  ]);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(details)) {
    if (typeof v === "number" && MONETARY_KEYS.has(k)) {
      out[k] = Math.round(v * 100);
    } else if (Array.isArray(v)) {
      out[k] = v.map((item) =>
        item && typeof item === "object"
          ? normalizeViolationDetailsToCentimes(item as Record<string, unknown>)
          : (typeof item === "number" && MONETARY_KEYS.has(k) ? Math.round(item * 100) : item),
      );
    } else if (v && typeof v === "object") {
      out[k] = normalizeViolationDetailsToCentimes(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

interface OperationResult {
  // The complete post-operation state, normalized to centimes.
  totalOutstanding?: number;
  totalPaid?: number;
  totalCharged?: number;
  totalOverdue?: number;
  totalCleared?: number;
  totalPending?: number;
  totalUnallocatedCredit?: number;
  balance?: number;
  totalAdjusted?: number;
  accounts?: Array<{
    accountId: string;
    category: string;
    studentId: string | null;
    balance: number;
    unallocatedCredit: number;
    totalCharged: number;
    totalPaid: number;
    totalAdjusted: number;
    isOverdue: boolean;
  }>;
  installments?: Array<{
    id: string;
    amountPaid: number;
    amountPending: number;
    status: string;
  }>;
  violations?: Array<{ severity: string; code: string; message: string }>;
  pass?: boolean;
  errorCount?: number;
  warningCount?: number;
  discountsApplied?: string[];
  totalDiscount?: number;
  allocations?: Array<{
    installmentId: string;
    amountAllocated: number;
    bucket: string;   // "paid" | "pending"
  }>;
  unallocatedAmount?: number;
  allocatedAmount?: number;
  errorExpected?: boolean;
  error?: string;
}

function runOperation(scenario: CanonicalScenario): OperationResult {
  const given = scenario.given;
  const when = scenario.when;
  const entries = given.ledgerEntries.map(toDesktopLedgerEntry);

  switch (when.type) {
    case "computeAccountBalance": {
      const accountId = when.accountId as string;
      const bal = computeAccountBalance(entries, accountId);
      return {
        balance: dzdToCentimes(bal.balance),
        totalCharged: dzdToCentimes(bal.totalCharged),
        totalPaid: dzdToCentimes(bal.totalPaid),
        totalAdjusted: dzdToCentimes(bal.totalAdjusted),
        unallocatedCredit: dzdToCentimes(bal.unallocatedCredit ?? 0),
        totalRefunded: dzdToCentimes(bal.totalRefunded ?? 0),
        totalCleared: dzdToCentimes(bal.totalCleared ?? 0),
        totalPending: dzdToCentimes(bal.totalPending ?? 0),
      };
    }

    case "computeParentSummary": {
      const parentId = when.parentId as string;
      const parentName = given.parent?.name ?? "Test Parent";
      const summary = computeParentSummary(entries, parentId, parentName);
      return {
        totalOutstanding: dzdToCentimes(summary.totalOutstanding),
        totalPaid: dzdToCentimes(summary.totalPaid),
        totalCharged: dzdToCentimes(summary.totalCharged),
        totalOverdue: dzdToCentimes(summary.totalOverdue),
        totalCleared: dzdToCentimes(summary.totalCleared),
        totalPending: dzdToCentimes(summary.totalPending),
        totalUnallocatedCredit: dzdToCentimes(summary.totalUnallocatedCredit),
        accounts: summary.accounts.map((acc) => ({
          accountId: acc.accountId,
          category: String(acc.category),
          studentId: acc.studentId,
          balance: dzdToCentimes(acc.balance),
          unallocatedCredit: dzdToCentimes(acc.unallocatedCredit ?? 0),
          totalCharged: dzdToCentimes(acc.totalCharged),
          totalPaid: dzdToCentimes(acc.totalPaid),
          totalAdjusted: dzdToCentimes(acc.totalAdjusted),
        })),
      };
    }

    case "allocatePayment": {
      // CANONICAL RULE — zero/negative payment amounts are invalid operations
      // (SQL collect_and_allocate_payment raises; Android collect() validates;
      // desktop mock now validates too).
      if (typeof when.paymentAmount === "number" && when.paymentAmount <= 0) {
        return { error: `Payment amount must be > 0 (got ${when.paymentAmount})` };
      }
      const installments = (given.installments ?? []).map(toDesktopInstallment);
      const paymentAmount = centimesToDzd(when.paymentAmount as number);
      const category = when.category as string;
      const paymentStatus = when.paymentStatus as "paid" | "pending";
      const paymentId = (when.paymentId as string) ?? "pay-test";
      void paymentId;

      const result = allocatePaymentToInstallments(
        installments,
        paymentAmount,
        category as never,
        paymentStatus,
      );

      // Apply the allocation to a working copy of installments so we can
      // report the post-allocation state.
      const installmentsAfter = installments.map((i) => {
        const alloc = result.allocations.find((a) => a.installmentId === i.id);
        if (!alloc) return i;
        return {
          ...i,
          amountPaid: alloc.newAmountPaid,
          amountPending: alloc.newAmountPending,
          status: alloc.newStatus,
        };
      });

      return {
        allocations: result.allocations.map((a) => ({
          installmentId: a.installmentId,
          allocatedAmount: dzdToCentimes(a.allocatedAmount),
          newAmountPaid: dzdToCentimes(a.newAmountPaid),
          newAmountPending: dzdToCentimes(a.newAmountPending),
          newStatus: a.newStatus,
          fullySatisfied: a.fullySatisfied,
          cleared: a.cleared,
        })),
        unallocatedAmount: dzdToCentimes(result.unallocatedAmount),
        totalAllocated: dzdToCentimes(result.totalAllocated),
        paymentAmount: dzdToCentimes(result.paymentAmount),
        installments: installmentsAfter.map((i) => ({
          id: i.id,
          amountPaid: dzdToCentimes(i.amountPaid),
          amountPending: dzdToCentimes(i.amountPending),
          status: i.status,
        })),
        totalPaid: dzdToCentimes(installmentsAfter.reduce((s, i) => s + i.amountPaid, 0)),
        totalPending: dzdToCentimes(installmentsAfter.reduce((s, i) => s + i.amountPending, 0)),
        totalOutstanding: dzdToCentimes(
          installmentsAfter.reduce((s, i) => s + Math.max(0, i.amountDue - i.amountPaid - i.amountPending), 0),
        ),
        totalUnallocatedCredit: result.unallocatedAmount > 0
          ? -dzdToCentimes(result.unallocatedAmount)
          : 0,
      };
    }

    case "revertPaymentAllocation": {
      const installments = (given.installments ?? []).map(toDesktopInstallment);
      const reversalAmount = centimesToDzd(when.reversalAmount as number);
      const category = when.category as string;
      const originalWasPending = when.originalWasPending as boolean;

      const result = revertPaymentAllocation(
        installments,
        reversalAmount,
        category as never,
        originalWasPending,
      );

      // `revertPaymentAllocation` returns `reverts: RevertAllocation[]`,
      // where each entry carries `installmentId`, `revertedAmount`,
      // `newAmountPaid`, `newAmountPending`, `newStatus`, `reopened`.
      const installmentsAfter = installments.map((i) => {
        const rev = result.reverts.find((r) => r.installmentId === i.id);
        if (!rev) return i;
        return {
          ...i,
          amountPaid: rev.newAmountPaid,
          amountPending: rev.newAmountPending,
          status: rev.newStatus,
        };
      });

      return {
        reverts: result.reverts.map((r) => ({
          installmentId: r.installmentId,
          revertedAmount: dzdToCentimes(r.revertedAmount),
          newAmountPaid: dzdToCentimes(r.newAmountPaid),
          newAmountPending: dzdToCentimes(r.newAmountPending),
          newStatus: r.newStatus,
          reopened: r.reopened,
        })),
        totalReverted: dzdToCentimes(result.totalReverted),
        unrevertedAmount: dzdToCentimes(result.unrevertedAmount),
        reversalAmount: dzdToCentimes(result.reversalAmount),
        installments: installmentsAfter.map((i) => ({
          id: i.id,
          amountPaid: dzdToCentimes(i.amountPaid),
          amountPending: dzdToCentimes(i.amountPending),
          status: i.status,
        })),
        totalPaid: dzdToCentimes(installmentsAfter.reduce((s, i) => s + i.amountPaid, 0)),
        totalPending: dzdToCentimes(installmentsAfter.reduce((s, i) => s + i.amountPending, 0)),
        totalOutstanding: dzdToCentimes(
          installmentsAfter.reduce((s, i) => s + Math.max(0, i.amountDue - i.amountPaid - i.amountPending), 0),
        ),
      };
    }

    case "evaluateAllSystemDiscounts": {
      const p = when.discountParams as {
        grossTuition: number;
        previousGradeLevel: string | null;
        currentGradeLevel: string;
        childIndex: number;
        paymentPlan: "full_annual" | "tranches";
        paymentDate: string;
        academicYearStartYear: number;
        academicYearStart: string;
        enrollmentDate: string;
        previousRank: number | null;
        siblingPerChildAmount?: number;
      };

      const evals = evaluateAllSystemDiscounts({
        grossTuition: centimesToDzd(p.grossTuition),
        previousGradeLevel: p.previousGradeLevel as never,
        currentGradeLevel: p.currentGradeLevel as never,
        childIndex: p.childIndex,
        paymentPlan: p.paymentPlan,
        paymentDate: p.paymentDate,
        academicYearStartYear: p.academicYearStartYear,
        academicYearStart: p.academicYearStart,
        enrollmentDate: p.enrollmentDate,
        previousRank: p.previousRank,
        siblingPerChildAmount: p.siblingPerChildAmount !== undefined
          ? centimesToDzd(p.siblingPerChildAmount)
          : undefined,
      });

      return {
        discountsApplied: evals.filter((e) => e.applied).map((e) => e.code),
        totalDiscount: dzdToCentimes(sumDiscounts(evals)),
        evaluations: evals.map((e) => ({
          code: e.code,
          label: e.label,
          amount: dzdToCentimes(e.amount),
          applied: e.applied,
          reason: e.reason,
        })),
      };
    }

    case "reconcileLedger": {
      const includePayments = (when.includePayments as boolean) ?? false;
      const includeInstallments = (when.includeInstallments as boolean) ?? false;
      const includeParentSummaries = (when.includeParentSummaries as boolean) ?? false;

      const report = reconcileLedger(entries);

      // Run the additional cross-checks if requested.
      const extraViolations: Array<{ severity: string; code: string; message: string; details?: unknown }> = [];

      // Always run crossCheckBalanceSum (it only needs entries).
      const accountIds = new Set(entries.map((e) => e.accountId));
      const balances = Array.from(accountIds).map((accId) => computeAccountBalance(entries, accId));
      extraViolations.push(...crossCheckBalanceSum(entries, balances).map((v) => ({
        severity: v.severity, code: v.code, message: v.message, details: v.details as unknown,
      })));

      if (includePayments) {
        const payments = (given.payments ?? []).map((p) => ({
          id: p.id, amount: centimesToDzd(p.amount), status: p.status,
          receiptNumber: p.receiptNumber,
        }));
        extraViolations.push(...crossCheckPayments(payments, entries).map((v) => ({
          severity: v.severity, code: v.code, message: v.message, details: v.details as unknown,
        })));
        extraViolations.push(...crossCheckClearedBalance(payments, entries).map((v) => ({
          severity: v.severity, code: v.code, message: v.message, details: v.details as unknown,
        })));
      }

      if (includeInstallments) {
        const installments = (given.installments ?? []).map((i) => ({
          id: i.id, parentId: i.parentId, studentId: i.studentId,
          category: i.category, amountDue: centimesToDzd(i.amountDue),
          amountPaid: centimesToDzd(i.amountPaid),
          label: i.label, status: i.status,
        }));
        const paymentToInstallmentId = new Map<string, string>();
        for (const p of (given.payments ?? [])) {
          if (p.installmentId) paymentToInstallmentId.set(p.id, p.installmentId);
        }
        extraViolations.push(...crossCheckInstallments(installments, entries).map((v) => ({
          severity: v.severity, code: v.code, message: v.message, details: v.details as unknown,
        })));
        extraViolations.push(...crossCheckInstallmentPayments(installments, entries, paymentToInstallmentId).map((v) => ({
          severity: v.severity, code: v.code, message: v.message, details: v.details as unknown,
        })));
      }

      if (includeParentSummaries && given.parent) {
        const parentSummaries = [{
          parentId: given.parent.id,
          parentName: given.parent.name,
          totalOutstanding: computeParentSummary(entries, given.parent.id, given.parent.name).totalOutstanding,
          accounts: computeParentSummary(entries, given.parent.id, given.parent.name).accounts.map((acc) => ({
            accountId: acc.accountId, category: acc.category, studentId: acc.studentId,
            balance: acc.balance, unallocatedCredit: acc.unallocatedCredit ?? 0,
          })),
        }];
        extraViolations.push(...crossCheckParentCredit(parentSummaries, entries).map((v) => ({
          severity: v.severity, code: v.code, message: v.message, details: v.details as unknown,
        })));
      }

      const allViolations = [
        ...report.violations.map((v) => ({
          severity: String(v.severity), code: v.code, message: v.message,
          details: (v as { details?: unknown }).details,
        })),
        ...extraViolations,
      ].map((v) => ({
        ...v,
        // Tier 4: normalize violation message + details to canonical centime unit.
        // The desktop engine works in DZD internally, so cross-check messages embed
        // DZD-formatted amounts. The canonical scenario format is centimes — so we
        // convert on output to make the result directly comparable to the Android
        // mirror (whose native unit is centimes Long).
        message: normalizeViolationMessageToCentimes(v.message),
        details: v.details ? normalizeViolationDetailsToCentimes(v.details as Record<string, unknown>) : undefined,
      }));

      return {
        violations: allViolations,
        pass: !allViolations.some((v) => v.severity === "error"),
        errorCount: allViolations.filter((v) => v.severity === "error").length,
        warningCount: allViolations.filter((v) => v.severity === "warning").length,
        violationCodes: allViolations.map((v) => v.code),
      };
    }

    case "syncRoundTrip": {
      // Complex operation sequence — apply each operation in order.
      const operations = (when.operations as Array<{
        type: string;
        paymentAmount?: number;
        category?: string;
        paymentStatus?: string;
        paymentId?: string;
        reversalAmount?: number;
        originalWasPending?: boolean;
      }>) ?? [];

      let installments = (given.installments ?? []).map(toDesktopInstallment);
      const entriesAfter = [...entries];

      for (const op of operations) {
        if (op.type === "allocatePayment") {
          const result = allocatePaymentToInstallments(
            installments,
            centimesToDzd(op.paymentAmount!),
            op.category as never,
            op.paymentStatus as "paid" | "pending",
          );
          // Apply allocations back to installments.
          installments = installments.map((i) => {
            const alloc = result.allocations.find((a) => a.installmentId === i.id);
            if (!alloc) return i;
            return {
              ...i,
              amountPaid: alloc.newAmountPaid,
              amountPending: alloc.newAmountPending,
              status: alloc.newStatus,
            };
          });
        } else if (op.type === "revertPaymentAllocation") {
          const result = revertPaymentAllocation(
            installments,
            centimesToDzd(op.reversalAmount!),
            op.category as never,
            op.originalWasPending ?? false,
          );
          installments = installments.map((i) => {
            const rev = result.reverts.find((r) => r.installmentId === i.id);
            if (!rev) return i;
            return {
              ...i,
              amountPaid: rev.newAmountPaid,
              amountPending: rev.newAmountPending,
              status: rev.newStatus,
            };
          });
        }
      }

      // Compute final summary via canonical engine.
      const parentId = given.parent?.id ?? "par-001";
      const parentName = given.parent?.name ?? "Test Parent";
      const summary = computeParentSummary(entriesAfter, parentId, parentName);

      return {
        installments: installments.map((i) => ({
          id: i.id,
          amountPaid: dzdToCentimes(i.amountPaid),
          amountPending: dzdToCentimes(i.amountPending),
          status: i.status,
        })),
        totalPaid: dzdToCentimes(installments.reduce((s, i) => s + i.amountPaid, 0)),
        totalPending: dzdToCentimes(installments.reduce((s, i) => s + i.amountPending, 0)),
        totalOutstanding: dzdToCentimes(
          installments.reduce((s, i) => s + Math.max(0, i.amountDue - i.amountPaid - i.amountPending), 0),
        ),
        totalCharged: dzdToCentimes(summary.totalCharged),
        totalUnallocatedCredit: dzdToCentimes(summary.totalUnallocatedCredit),
      };
    }

    // ── Academic / CRM canonical operations (cross-platform spec) ──

    case "computeSubjectAverage": {
      const a = (when.assessment ?? given.assessment) as { devoir1: number | null; devoir2: number | null; examen: number | null };
      const avg = computeSubjectAverage(a.devoir1, a.devoir2, a.examen);
      return {
        subjectAverage: avg,
        averageIsNotNull: avg != null,
      };
    }

    // T-345 (MATIERE-500/ADR-018): the subject_configuration category — the
    // recipe-aware canonical engine + the ONE resolution rule, pinned
    // equivalent across desktop / website / Android / SQL (migration 0094).
    case "computeSubjectAverageFromRecipe": {
      const a = (when.assessment ?? given.assessment) as {
        devoir1: number | null; devoir2: number | null;
        examen: number | null; cc?: number | null;
      };
      const r = ((when.recipe ?? given.recipe) ?? {}) as {
        devoir1?: number; devoir2?: number; examen?: number; cc?: number;
      };
      const recipe = {
        devoir1: r.devoir1 ?? 1,
        devoir2: r.devoir2 ?? 1,
        examen: r.examen ?? 2,
        cc: r.cc ?? 0,
      };
      const avg = computeSubjectAverageFromRecipe(
        a.devoir1, a.devoir2, a.examen, a.cc ?? null, recipe);
      return {
        subjectAverage: avg,
        averageIsNotNull: avg != null,
      };
    }

    case "resolveSubjectConfiguration": {
      const subject = ((when.subject ?? given.subject)) as {
        id: string; code?: string; coefficient?: number; passingGrade?: number;
        isExtracurricular?: boolean;
      };
      const configurations = ((when.configurations ?? given.configurations) ?? []) as Array<{
        subjectId: string; academicLevelId: string; academicYearId: string;
        direction?: string; coefficient: number; subjectCode?: string | null;
        passingGrade?: number; isExtracurricular?: boolean; isActive?: boolean;
        gradingRecipe?: { devoir1: number; devoir2: number; examen: number; cc: number };
      }>;
      const ctx = ((when.context ?? given.context) ?? {}) as {
        academicLevelId?: string | null; academicYearId?: string | null;
        direction?: string;
        snapshot?: {
          coefficient?: number | null; coefficientDevoir1?: number | null;
          coefficientDevoir2?: number | null; coefficientExamen?: number | null;
          coefficientCc?: number | null;
        };
      };
      const resolved = resolveSubjectConfiguration({
        subject: subject as never,
        configurations: configurations as never,
        academicLevelId: ctx.academicLevelId ?? null,
        academicYearId: ctx.academicYearId ?? null,
        direction: ctx.direction,
        snapshot: ctx.snapshot ?? null,
      });
      return {
        coefficient: resolved.coefficient,
        subjectCode: resolved.subjectCode,
        passingGrade: resolved.passingGrade,
        isExtracurricular: resolved.isExtracurricular,
        recipe: resolved.gradingRecipe,
        source: resolved.source,
      };
    }

    case "computeOverallGpa": {
      const list = ((when.assessments ?? given.assessments) ?? []) as Array<{
        devoir1: number | null; devoir2: number | null; examen: number | null;
        subjectAverage: number | null; coefficient: number; isExtracurricular?: boolean;
      }>;
      const gpa = computeOverallGpa(list);
      return {
        gpa,
        gpaIsNotNull: gpa != null,
      };
    }

    case "getNextGradeProgression": {
      const grade = when.gradeLevel as string;
      const prog = getNextGradeProgression(grade as never);
      return {
        nextGradeCode: prog.nextGradeCode ?? "",
        nextLevel: prog.nextLevel ?? "",
        nextGradeYear: prog.nextGradeYear ?? -1,
        nextCycle: prog.nextCycle ?? "",
        isGraduation: prog.isGraduation,
      };
    }

    case "deterministicParentCode": {
      const identity = when.identity as {
        phone?: string | null; displayName?: string | null;
        firstName?: string | null; lastName?: string | null;
      };
      const year = (when.year as number) ?? 2026;
      const code = deterministicParentCode(year, identity);
      return { parentCode: code };
    }

    case "stableHash": {
      const input = when.hashInput as string;
      return { hash: stableHash(input) };
    }

    // ── PARITY-002 / T-285: the analytics-statistics derivation op. Runs
    // the SAME canonical desktop derivations the Analytics tab renders
    // (derivePaymentStats / histogram / mixes / Pareto / aging composition /
    // funnel / collection rate) over the scenario's payments + installments
    // with a PINNED `now` so the aging/funnel are deterministic. The Android
    // runner mirrors this op through core/StatisticsEngine — the comparator
    // then proves the two platforms produce IDENTICAL numbers.
    case "deriveAnalyticsStats": {
      const now = (when.now as string) ?? "2026-09-10T00:00:00Z";
      const slice = (given.payments ?? [])
        .filter((p) => p.status === "paid")
        .map((p) => toAnalyticsPayment(p));

      const stats = derivePaymentStats(slice);
      // T-341 (STATS-400): the amount HISTOGRAM output was REMOVED with the
      // vanity statistics (owner kill list) — the corpus op no longer emits it.
      const categoryMix = deriveCategoryMix(slice);
      const methodMix = deriveMethodMix(slice);

      // Top debtors from the installments (desktop seedSummary semantics):
      // per-parent Σ INV-4 remaining over unpaid installments.
      const remainingByParent = new Map<string, number>();
      for (const i of given.installments ?? []) {
        if (i.status === "paid") continue;
        const remaining = Math.max(0, centimesToDzd(i.amountDue) - centimesToDzd(i.amountPaid) - centimesToDzd(i.amountPending));
        if (remaining <= 0) continue;
        remainingByParent.set(i.parentId, (remainingByParent.get(i.parentId) ?? 0) + remaining);
      }
      const parentName = given.parent?.name ?? "Test Parent";
      const topDebtors = Array.from(remainingByParent.entries())
        .map(([pid, amount]) => ({ parentName: `${parentName} ${pid}`, outstandingAmount: amount }))
        .sort((a, b) => b.outstandingAmount - a.outstandingAmount);
      const pareto = derivePareto(topDebtors);

      // The aging census — the desktop Supabase debtByAgingForRange path:
      // per-installment remaining, days from the REAL dueDate, distinct
      // parents per bucket.
      // T-452 (T-426 / DATA-046, PARITY-006): the corpus-runner aging leg is
      // aligned with the PRODUCTION repository path — only PAST-DUE rows age
      // (isStrictlyPast: a future T2/T3 tranche is "à échoir", never aging;
      // it never lands in the 0_30 bucket). The corpus harness had drifted
      // from production at T-426 (the guard was added to
      // debtByAgingForRange but never to this op) — this is the test-contract
      // alignment, NOT a production change (the issue-#1 §2 sanctioned class).
      const AGING_ORDER = ["0_30", "31_60", "61_90", "91_180", "180_plus"] as const;
      const amountByBucket = new Map<string, number>();
      const parentsByBucket = new Map<string, Set<string>>();
      for (const i of given.installments ?? []) {
        if (i.status === "paid") continue;
        const remaining = Math.max(0, centimesToDzd(i.amountDue) - centimesToDzd(i.amountPaid) - centimesToDzd(i.amountPending));
        if (remaining <= 0) continue;
        // DATA-046: only strictly-past rows age (invalid/unparseable dates are
        // never strictly past — excluded, matching isStrictlyPast's NaN path).
        const dueMs = Date.parse(i.dueDate.length === 10 ? `${i.dueDate}T00:00:00Z` : i.dueDate);
        if (!Number.isFinite(dueMs) || !(dueMs < Date.parse(now))) continue;
        const days = daysBetweenFloorFor(i.dueDate, now);
        const bucket = agingBucketFor(days);
        amountByBucket.set(bucket, (amountByBucket.get(bucket) ?? 0) + remaining);
        if (!parentsByBucket.has(bucket)) parentsByBucket.set(bucket, new Set());
        parentsByBucket.get(bucket)!.add(i.parentId);
      }
      const debtAging = AGING_ORDER
        .filter((b) => amountByBucket.has(b))
        .map((bucket) => ({
          bucket,
          amount: amountByBucket.get(bucket) ?? 0,
          debtorCount: parentsByBucket.get(bucket)?.size ?? 0,
        }));

      const funnel = deriveRecoveryFunnel(debtAging);
      const agingComposition = deriveAgingComposition(debtAging);
      const totalRevenueDzd = stats.total;
      const totalOutstandingDzd = Array.from(remainingByParent.values()).reduce((s, v) => s + v, 0);
      const collectionRate = collectionRateFromTotals(totalRevenueDzd, totalOutstandingDzd);

      return {
        stats: {
          count: stats.count,
          total: dzdToCentimes(stats.total),
          mean: dzdToCentimes(stats.mean),
          median: dzdToCentimes(stats.median),
          stdDev: dzdToCentimes(stats.stdDev),
          min: dzdToCentimes(stats.min),
          max: dzdToCentimes(stats.max),
          bestMonth: stats.bestMonth
            ? { label: stats.bestMonth.label, amount: dzdToCentimes(stats.bestMonth.amount) }
            : null,
        },
        categoryMix: categoryMix.map((m) => ({
          key: m.key, label: m.label, amount: dzdToCentimes(m.amount), count: m.count, percent: m.percent,
        })),
        methodMix: methodMix.map((m) => ({
          key: m.key, label: m.label, amount: dzdToCentimes(m.amount), count: m.count, percent: m.percent,
        })),
        pareto: pareto.map((d) => ({
          name: d.name, amount: dzdToCentimes(d.amount), cumPercent: d.cumPercent,
        })),
        agingCensus: debtAging.map((b) => ({
          bucket: b.bucket, amount: dzdToCentimes(b.amount), debtorCount: b.debtorCount,
        })),
        agingComposition: agingComposition.map((s) => ({
          bucket: s.bucket, amount: dzdToCentimes(s.amount), debtorCount: s.debtorCount, share: s.share,
        })),
        funnel: funnel.map((st) => ({ name: st.name, count: st.count, sharePct: st.rateFromPrevious })),
        collectionRatePct: collectionRate,
      };
    }

    // ── PARITY-003 / T-292: the visual-parity derivation op — the 5 new
    // families the 13-chart inventory requires (weekly rhythm, collection
    // heatmap, YoY, tranche waves, demographics). Runs the SAME canonical
    // desktop derivations the cards render; the Android runner mirrors
    // this op through core/StatisticsEngine — the comparator then proves
    // desktop ≡ android centime-exact on every value.
    case "deriveAnalyticsVisuals": {
      const range = (when.range as { from: string; to: string } | undefined) ?? undefined;
      // T-455: the wave derivations' ONE clock — the pinned scenario `now`
      // (the corpus is deterministic; Date.now() inside an op is not).
      const nowEpochMs = Date.parse((when.now as string) ?? "2026-09-10T00:00:00Z");

      // (a) Weekly rhythm — over the FULL payments stream (the
      // counter-activity convention: only "refunded" excluded).
      const allPayments = (given.payments ?? []).map((p) => toAnalyticsPayment(p));
      const weeklyRhythm = deriveWeeklyRhythmFor(allPayments, range);

      // T-341 (STATS-400): the collection HEATMAP output was REMOVED with
      // the vanity statistics (owner kill list) — school parents pay when
      // the tranche is DUE, not on a lucky weekday.

      // (c) YoY — the scenario's current/previous monthly series (DZD).
      const current = ((when.currentRevenue as { label: string; amountDzd: number }[] | undefined) ?? [])
        .map((r) => ({ label: r.label, amount: r.amountDzd }));
      const previous = ((when.previousRevenue as { label: string; amountDzd: number }[] | undefined) ?? [])
        .map((r) => ({ label: r.label, amount: r.amountDzd }));
      const yoy = deriveYearOverYearBridge(current, previous);

      // (d) Tranche waves — over the installments (DZD conversion).
      // T-455 (PARITY-007 item 3): the CURRENT production adapter (the
      // canonical POOLED rows — the same object the Statistics wave hero
      // consumes), never the retired label-regex extraction. The extended
      // fields (dueDate/dueDateMax/isOverdue/remaining/tuitionPct) are the
      // Finance strip's REAL view model — the corpus pins what the screens
      // render.
      const trancheRows = (given.installments ?? []).map((i) => ({
        parentId: i.parentId,
        label: i.label ?? "",
        category: (i as { category?: string }).category ?? "tuition",
        trancheNumber: (i as { trancheNumber?: number }).trancheNumber ?? 1,
        amountDue: centimesToDzd(i.amountDue),
        amountPaid: centimesToDzd(i.amountPaid ?? 0),
        amountPending: centimesToDzd(i.amountPending ?? 0),
        dueDate: i.dueDate,
        status: i.status,
      }));
      const trancheWaves = deriveTrancheWavesFor(trancheRows, nowEpochMs);

      // (e) Demographics — students + classes, pinned currentYear.
      const currentYear = new Date((when.now as string) ?? "2026-09-10T00:00:00Z").getUTCFullYear();
      const demographics = deriveDemographicsFor(
        (given.students ?? []).map((s) => ({
          gender: (s as { gender?: string }).gender ?? "",
          birthDate: (s as { birthDate?: string | null }).birthDate ?? null,
          classId: (s as { classId?: string | null }).classId ?? null,
        })),
        (given.classes ?? []).map((c) => ({
          id: c.id,
          name: c.name,
          gradeCode: (c as { grade_code?: string | null }).grade_code ?? null,
        })),
        currentYear,
      );

      return {
        weeklyRhythm: weeklyRhythm.map((r) => ({
          day: r.day,
          cash: dzdToCentimes(r.cash),
          check: dzdToCentimes(r.check),
          transfer: dzdToCentimes(r.transfer),
        })),
        yoy: {
          points: yoy.points.map((p) => ({
            label: p.label,
            current: dzdToCentimes(p.current),
            previous: dzdToCentimes(p.previous),
            deltaPercent: p.deltaPercent,
          })),
          totalCurrent: dzdToCentimes(yoy.totalCurrent),
          totalPrevious: dzdToCentimes(yoy.totalPrevious),
          deltaPercent: yoy.deltaPercent,
        },
        trancheWaves: trancheWaves.map((w) => ({
          index: w.index,
          label: w.label,
          hint: w.hint,
          // T-455: the Finance strip's CURRENT view model — the pooled
          // basis, the canonical rate, the derived due-date range, the
          // overdue flag, the INV-4 remaining, the tuition-isolated rate.
          dueDate: w.dueDate,
          dueDateMax: w.dueDateMax,
          isOverdue: w.isOverdue,
          due: dzdToCentimes(w.due),
          paid: dzdToCentimes(w.paid),
          pending: dzdToCentimes(w.pending),
          remaining: dzdToCentimes(w.remaining),
          pct: w.pct,
          tuitionPct: w.tuitionPct,
          isNextTarget: w.isNextTarget,
        })),
        demographics: {
          grade: demographics.grade,
          gender: demographics.gender,
          age: demographics.age,
        },
      };
    }


    // ── T-341 (61st session, STATS-400): the executive-statistics derivation
    // op. Runs the SAME canonical desktop derivations the Executive Command
    // Center renders (tranche-wave velocity / discount erosion / debt triage /
    // family concentration / transport yield / service yield / enrollment
    // dynamics + section imbalance / triple-risk summary) over the
    // scenario's installments + ledger + students + parents + classes +
    // payments with a PINNED `now`. The Android runner mirrors this op
    // through core/StatisticsEngine — the comparator then proves the two
    // platforms produce IDENTICAL numbers (the owner's unified-calculation
    // mandate).
    case "deriveExecutiveStats": {
      const now = (when.now as string) ?? "2026-09-10T00:00:00Z";
      const nowEpochMs = Date.parse(now);
      const topN = (when.topN as number | undefined) ?? 10;

      // Installments (centimes → DZD domain Installment).
      const installments = (given.installments ?? []).map((i) => ({
        id: i.id,
        parentId: i.parentId,
        studentId: (i as { studentId?: string | null }).studentId ?? null,
        category: (i as { category?: string }).category ?? "tuition",
        label: i.label ?? "",
        trancheNumber: ((i as { trancheNumber?: number }).trancheNumber ?? 1) as 1 | 2 | 3,
        amountDue: centimesToDzd(i.amountDue),
        amountPaid: centimesToDzd(i.amountPaid ?? 0),
        amountPending: centimesToDzd(i.amountPending ?? 0),
        dueDate: i.dueDate,
        paidDate: null,
        status: i.status,
        academicCycle: undefined,
        paymentPlan: "tranches" as const,
        isCustomSchedule: false,
        customSchedule: false,
        customScheduleNote: null,
      }));

      // Ledger entries (centimes → DZD domain LedgerEntry).
      const ledger = (given.ledgerEntries ?? []).map((e, idx) => ({
        id: (e as { id?: string }).id ?? `led-${idx}`,
        tenantId: "t1",
        accountId: `parent:${e.parentId}:category:${e.category ?? "tuition"}`,
        parentId: e.parentId,
        studentId: null,
        category: (e as { category?: string }).category ?? "tuition",
        amount: centimesToDzd(e.amount),
        type: (e as { type?: string }).type ?? "adjustment",
        sourceType: "bulk_import" as const,
        sourceId: "run-1",
        method: null,
        receiptNumber: null,
        paymentStatus: null,
        reversesId: null,
        description: (e as { description?: string }).description ?? "",
        actorId: "system",
        actorName: "System",
        at: now,
        metadata: ((e as { metadata?: Record<string, unknown> }).metadata ?? {}) as Record<string, unknown>,
      }));

      // Students (scenario shape → domain Student).
      const students = (given.students ?? []).map((s) => ({
        id: s.id,
        tenantId: "t1",
        code: `ELV-${s.id}`,
        parentId: s.parentId,
        firstName: s.id,
        lastName: "Test",
        displayName: null,
        gender: (s as { gender?: string }).gender ?? "unspecified",
        birthDate: (s as { birthDate?: string }).birthDate ?? "2015-01-01",
        enrollmentDate: "2025-09-01",
        level: "primaire" as const,
        gradeYear: 1,
        gradeLevel: (s as { gradeLevel?: string }).gradeLevel ?? "1ap",
        classId: (s as { classId?: string | null }).classId ?? null,
        photoUrl: null,
        medicalNotes: null,
        transportTier: (s as { transportTier?: string | null }).transportTier ?? null,
        status: (s as { status?: string }).status ?? "active",
        paymentPlan: "tranches" as const,
        createdAt: now,
        updatedAt: now,
      }));

      // Parents.
      const parents = (given.parents ?? [{ id: "par-001", name: "Famille Demo" }]).map((p) => ({
        id: p.id,
        tenantId: "t1",
        code: `PAR-${p.id}`,
        firstName: "",
        lastName: p.name,
        displayName: p.name,
        phone: "0",
        email: null,
        address: null,
        cityTier: null,
        authUserId: null,
        activationCode: null,
        status: "active" as const,
        notes: null,
        createdAt: now,
        updatedAt: now,
      }));

      // Classes (scenario shape → domain AcademicClass).
      const classes = (given.classes ?? []).map((c) => ({
        id: c.id,
        tenantId: "t1",
        academicYearId: "ay-1",
        academicLevelId: "lvl-1",
        code: c.id,
        name: c.name,
        gradeCode: ((c as { grade_code?: string | null }).grade_code ?? "1ap"),
        level: ((c as { level?: string }).level ?? "primaire"),
        gradeYear: 1,
        section: (c as { section?: string }).section ?? "A",
        room: null,
        capacity: null,
        enrolledCount: (c as { enrolledCount?: number }).enrolledCount ?? 0,
        homeroomTeacherId: null,
        homeroomTeacherName: null,
        notes: null,
        academicYear: "2026-2027",
        isActive: (c as { isActive?: boolean }).isActive ?? true,
      }));

      // Payments (centimes → DZD domain Payment).
      const payments = (given.payments ?? []).map((p) => toAnalyticsPayment(p));

      // (1) Tranche waves.
      const waves = deriveExecutiveTrancheWaves(installments, nowEpochMs);
      // (2) Discount erosion.
      const erosion = deriveDiscountErosion(ledger);
      // (3) Debt triage.
      const triage = deriveDebtTriage(installments, nowEpochMs);
      // (4) Family concentration.
      const concentration = deriveFamilyConcentration({ installments, parents, students, topN, nowEpochMs });
      // (5) Transport yield.
      const transport = deriveTransportYield({ students, installments });
      // (6) Service yield.
      const services = deriveServiceYield(payments, {
        therapy_psychology: "Psychologie",
        therapy_speech: "Orthophonie",
        extracurricular: "Activité parascolaire",
        canteen: "Cantine",
        uniform: "Uniforme",
        books: "Livres",
        second_apron: "2ème Tablier",
        other: "Autre",
      });
      // (7) Enrollment dynamics.
      const dynamics = deriveEnrollmentDynamics({ students, parents, classes });
      // (8) Triple-risk summary (a minimal risk-profile projection: the
      // corpus carries the raw risk vectors; the op reduces them with the
      // SAME categorization thresholds the engine uses).
      const riskProfiles = ((when.riskProfiles as { gpa: number | null; unexcusedAbsences: number; attendanceRate: number; debtAmount: number }[] | undefined) ?? []).map((r, idx) => {
        const gpa = r.gpa;
        const hasAcademicAlert = gpa !== null && gpa < 10;
        const hasAttendanceAlert = r.unexcusedAbsences >= 3 || r.attendanceRate < 0.85;
        const hasFinancialTension = r.debtAmount >= 25_000;
        const riskCategory =
          hasAcademicAlert && hasAttendanceAlert && hasFinancialTension ? "triple_critical"
          : hasAcademicAlert ? "academic_alert"
          : hasAttendanceAlert ? "attendance_alert"
          : hasFinancialTension ? "financial_tension"
          : "healthy";
        return { studentId: `st-${idx}`, riskCategory } as { studentId: string; riskCategory: string };
      });
      const riskSummary = deriveTripleRiskSummary(riskProfiles as never);
      // T-453 (T-447 mirror, PARITY-006 item 7): the POOLED all-categories
      // waves + the non-wave summary — the corpus op emits the same two
      // families the generator pins (the corpus key-set contract).
      const pooledWaves = derivePooledTrancheWaves(installments, nowEpochMs);
      const nonWave = deriveNonWaveSummary(installments, nowEpochMs);

      return {
        waves: waves.map((w) => ({
          key: `${w.category}#${w.wave}`,
          category: w.category,
          wave: w.wave,
          installmentCount: w.installmentCount,
          paidCount: w.paidCount,
          familyCount: w.familyCount,
          debtorFamilyCount: w.debtorFamilyCount,
          // T-449/T-451 (PARITY-006): mirror the corpus generator's extended
          // wave serialization (T-427 overdueDebtorFamilyCount + T-435
          // dueDateMax) so the runner output key-set matches the then-blocks.
          overdueDebtorFamilyCount: w.overdueDebtorFamilyCount,
          dueTotal: dzdToCentimes(w.dueTotal),
          paidTotal: dzdToCentimes(w.paidTotal),
          remainingTotal: dzdToCentimes(w.remainingTotal),
          collectedPct: w.collectedPct,
          clearedPct: w.clearedPct,
          dueDate: w.dueDate,
          dueDateMax: w.dueDateMax,
          phase: w.phase,
        })),
        erosion: {
          remiseCount: erosion.remiseCount,
          remiseTotal: dzdToCentimes(erosion.remiseTotal),
          cancelCount: erosion.cancelCount,
          cancelTotal: dzdToCentimes(erosion.cancelTotal),
          netRemiseTotal: dzdToCentimes(erosion.netRemiseTotal),
          grossCharges: dzdToCentimes(erosion.grossCharges),
          stickerTotal: dzdToCentimes(erosion.stickerTotal),
          erosionPct: erosion.erosionPct,
          averageRemise: dzdToCentimes(erosion.averageRemise),
          maxRemise: dzdToCentimes(erosion.maxRemise),
          minRemise: dzdToCentimes(erosion.minRemise),
          remiseFamilyCount: erosion.remiseFamilyCount,
        },
        triage: {
          buckets: triage.buckets.map((b) => ({
            bucket: b.bucket,
            amount: dzdToCentimes(b.amount),
            installmentCount: b.installmentCount,
            familyCount: b.familyCount,
            share: b.share,
          })),
          totalOutstanding: dzdToCentimes(triage.totalOutstanding),
          callList: triage.callList.map((c) => ({
            parentId: c.parentId,
            outstanding: dzdToCentimes(c.outstanding),
            worstDaysOverdue: c.worstDaysOverdue,
          })),
        },
        concentration: {
          totalOutstanding: dzdToCentimes(concentration.totalOutstanding),
          debtorFamilyCount: concentration.debtorFamilyCount,
          topFamilies: concentration.topFamilies.map((f) => ({
            parentId: f.parentId,
            parentName: f.parentName,
            outstanding: dzdToCentimes(f.outstanding),
            childCount: f.childCount,
            shareOfTotalDebt: f.shareOfTotalDebt,
            worstDaysOverdue: f.worstDaysOverdue,
          })),
          topTotal: dzdToCentimes(concentration.topTotal),
          topConcentrationPct: concentration.topConcentrationPct,
        },
        transport: {
          riders: transport.riders,
          nonRiders: transport.nonRiders,
          unresolvedRawValues: transport.unresolvedRawValues,
          routes: transport.routes.map((r) => ({
            destination: r.destination,
            riders: r.riders,
            dueTotal: dzdToCentimes(r.dueTotal),
            paidTotal: dzdToCentimes(r.paidTotal),
            remainingTotal: dzdToCentimes(r.remainingTotal),
            collectedPct: r.collectedPct,
          })),
          dueTotal: dzdToCentimes(transport.dueTotal),
          paidTotal: dzdToCentimes(transport.paidTotal),
          remainingTotal: dzdToCentimes(transport.remainingTotal),
          collectedPct: transport.collectedPct,
        },
        services: services.map((s) => ({
          category: s.category,
          label: s.label,
          paymentCount: s.paymentCount,
          revenue: dzdToCentimes(s.revenue),
          studentCount: s.studentCount,
        })),
        dynamics: {
          totalStudents: dynamics.totalStudents,
          totalFamilies: dynamics.totalFamilies,
          siblingIndex: dynamics.siblingIndex,
          multiChildFamilyCount: dynamics.multiChildFamilyCount,
          multiChildFamilyPct: dynamics.multiChildFamilyPct,
          familySizes: dynamics.familySizes,
          imbalances: dynamics.imbalances.map((i) => ({
            gradeLabel: i.gradeLabel,
            sectionCount: i.sectionCount,
            sections: i.sections,
            minEnrolled: i.minEnrolled,
            maxEnrolled: i.maxEnrolled,
            averageEnrolled: i.averageEnrolled,
            spread: i.spread,
            imbalanced: i.imbalanced,
          })),
        },
        riskSummary,
        // T-453: the pooled + non-wave derivations (money in centimes; the
        // date bounds are epoch-ms numbers — mirroring the generator).
        pooledWaves: pooledWaves.map((p) => ({
          wave: p.wave,
          installmentCount: p.installmentCount,
          settledCount: p.settledCount,
          familyCount: p.familyCount,
          debtorFamilyCount: p.debtorFamilyCount,
          overdueDebtorFamilyCount: p.overdueDebtorFamilyCount,
          dueTotal: dzdToCentimes(p.dueTotal),
          paidTotal: dzdToCentimes(p.paidTotal),
          pendingTotal: dzdToCentimes(p.pendingTotal),
          remainingTotal: dzdToCentimes(p.remainingTotal),
          overCoverageTotal: dzdToCentimes(p.overCoverageTotal),
          collectedPct: p.collectedPct,
          dueDateMin: p.dueDateMin,
          dueDateMax: p.dueDateMax,
          anyUnsettledOverdue: p.anyUnsettledOverdue,
          anyUnsettledFuture: p.anyUnsettledFuture,
          perCategory: p.perCategory.map((c) => ({
            category: c.category,
            wave: c.wave,
            installmentCount: c.installmentCount,
            settledCount: c.settledCount,
            familyCount: c.familyCount,
            debtorFamilyCount: c.debtorFamilyCount,
            overdueDebtorFamilyCount: c.overdueDebtorFamilyCount,
            dueTotal: dzdToCentimes(c.dueTotal),
            paidTotal: dzdToCentimes(c.paidTotal),
            pendingTotal: dzdToCentimes(c.pendingTotal),
            remainingTotal: dzdToCentimes(c.remainingTotal),
            dueDateMin: c.dueDateMin,
            dueDateMax: c.dueDateMax,
            anyUnsettledOverdue: c.anyUnsettledOverdue,
            anyUnsettledFuture: c.anyUnsettledFuture,
          })),
        })),
        nonWaveSummary: nonWave.map((n) => ({
          kind: n.kind,
          category: n.category,
          installmentCount: n.installmentCount,
          settledCount: n.settledCount,
          familyCount: n.familyCount,
          debtorFamilyCount: n.debtorFamilyCount,
          overdueDebtorFamilyCount: n.overdueDebtorFamilyCount,
          dueTotal: dzdToCentimes(n.dueTotal),
          paidTotal: dzdToCentimes(n.paidTotal),
          pendingTotal: dzdToCentimes(n.pendingTotal),
          remainingTotal: dzdToCentimes(n.remainingTotal),
          overCoverageTotal: dzdToCentimes(n.overCoverageTotal),
          dueDateMin: n.dueDateMin,
          dueDateMax: n.dueDateMax,
          anyUnsettledOverdue: n.anyUnsettledOverdue,
        })),
      };
    }

    // ── T-455 (PARITY-007, 127th session): the UI-SURFACE derivation op —
    // the display-layer view models the wave cards and the Finance strip
    // actually render. The issue's §6/§11 mandate: the underlying values
    // must actually match, not merely be formatted similarly — so the corpus
    // pins the RENDERED model: the strip view model (the pooled adapter
    // output), the strip totals (the 4-cell totals row), the wave-velocity
    // card rows (the pooled slots + the T-427 status flags + the T-434
    // days-late + the T-447 badges/identity), and the non-wave groups. The
    // Android runner mirrors this op through the SAME canonical Kotlin
    // derivations (deriveExecTrancheWaveStrip / deriveExecTrancheStripTotals
    // / deriveExecPooledTrancheWaves / deriveExecNonWaveSummary).
    case "deriveUiSurfaces": {
      const nowEpochMs = Date.parse((when.now as string) ?? "2026-09-10T00:00:00Z");
      const installments = (given.installments ?? []).map((i) => ({
        id: i.id,
        parentId: i.parentId,
        studentId: (i as { studentId?: string | null }).studentId ?? null,
        category: (i as { category?: string }).category ?? "tuition",
        label: i.label ?? "",
        trancheNumber: ((i as { trancheNumber?: number }).trancheNumber ?? 1) as 1 | 2 | 3,
        amountDue: centimesToDzd(i.amountDue),
        amountPaid: centimesToDzd(i.amountPaid ?? 0),
        amountPending: centimesToDzd(i.amountPending ?? 0),
        dueDate: i.dueDate,
        paidDate: null,
        status: i.status,
        academicCycle: undefined,
        paymentPlan: "tranches" as const,
        isCustomSchedule: false,
        customSchedule: false,
        customScheduleNote: null,
      }));
      const bridgeRows = installments.map((i) => ({
        parentId: i.parentId,
        label: i.label,
        category: i.category,
        trancheNumber: i.trancheNumber,
        amountDue: i.amountDue,
        amountPaid: i.amountPaid,
        amountPending: i.amountPending,
        dueDate: i.dueDate,
        status: i.status,
      }));
      const stripWaves = deriveTrancheWavesFor(bridgeRows, nowEpochMs);
      const stripTotals = deriveTrancheStripTotalsFor(bridgeRows, nowEpochMs);
      const pooled = derivePooledTrancheWaves(installments, nowEpochMs);
      const nonWave = deriveNonWaveSummary(installments, nowEpochMs);

      // The fixed T1..T3 slots — the presentation the WaveVelocityCard
      // renders (the desktop's slots construction + the T-427 status
      // derivation + the T-434 days-late, one clock).
      const slots = ([1, 2, 3] as const).map(
        (wave) => pooled.find((p) => p.wave === wave) ?? emptyPooledWave(wave),
      );
      const daysBetweenFloorOf = (iso: string | null): number =>
        iso === null ? 0 : Math.floor((nowEpochMs - Date.parse(iso)) / 86_400_000);

      const totalDue = pooled.reduce((s, w) => s + w.dueTotal, 0);
      const totalPaid = pooled.reduce((s, w) => s + w.paidTotal, 0);
      const totalPending = pooled.reduce((s, w) => s + w.pendingTotal, 0);
      const totalRemaining = pooled.reduce((s, w) => s + w.remainingTotal, 0);
      const globalPct = totalDue > 0 ? Math.round((totalPaid / totalDue) * 100) : 0;

      return {
        financeStripWaves: stripWaves.map((w) => ({
          index: w.index,
          label: w.label,
          hint: w.hint,
          dueDate: w.dueDate,
          dueDateMax: w.dueDateMax,
          isOverdue: w.isOverdue,
          due: dzdToCentimes(w.due),
          paid: dzdToCentimes(w.paid),
          pending: dzdToCentimes(w.pending),
          remaining: dzdToCentimes(w.remaining),
          pct: w.pct,
          tuitionPct: w.tuitionPct,
          isNextTarget: w.isNextTarget,
        })),
        financeStripTotals: {
          totalDue: dzdToCentimes(stripTotals.totalDue),
          totalPaid: dzdToCentimes(stripTotals.totalPaid),
          totalRemaining: dzdToCentimes(stripTotals.totalRemaining),
          overdueCount: stripTotals.overdueCount,
        },
        waveVelocityCards: {
          globalBadges: {
            globalPct,
            totalPending: dzdToCentimes(totalPending),
            totalRemaining: dzdToCentimes(totalRemaining),
          },
          slots: slots.map((w) => {
            const isComplete = w.remainingTotal === 0 && w.installmentCount > 0;
            const isOverdue = w.anyUnsettledOverdue;
            const daysLate = daysBetweenFloorOf(w.dueDateMin !== null ? new Date(w.dueDateMin).toISOString() : null);
            return {
              wave: w.wave,
              installmentCount: w.installmentCount,
              settledCount: w.settledCount,
              familyCount: w.familyCount,
              debtorFamilyCount: w.debtorFamilyCount,
              overdueDebtorFamilyCount: w.overdueDebtorFamilyCount,
              dueTotal: dzdToCentimes(w.dueTotal),
              paidTotal: dzdToCentimes(w.paidTotal),
              pendingTotal: dzdToCentimes(w.pendingTotal),
              remainingTotal: dzdToCentimes(w.remainingTotal),
              overCoverageTotal: dzdToCentimes(w.overCoverageTotal),
              collectedPct: w.collectedPct,
              dueDateMin: w.dueDateMin,
              dueDateMax: w.dueDateMax,
              anyUnsettledOverdue: w.anyUnsettledOverdue,
              anyUnsettledFuture: w.anyUnsettledFuture,
              // The rendered status (T-427): Clôturée only when NOTHING
              // remains; En retard when an unsettled row is past due.
              isComplete,
              isOverdue,
              statusText: isComplete ? "Clôturée" : isOverdue ? "En retard" : "En cours",
              // The rendered échéance suffix (T-434): one clock.
              daysLate,
              perCategoryCount: w.perCategory.length,
              // NOTE: the T-447 reconciliation identity (dueTotal +
              // overCoverageTotal = paidTotal + pendingTotal + remainingTotal)
              // is pinned NUMERICALLY by these very fields — the corpus test
              // asserts the invariant directly (a formatted string would
              // couple the pin to locale formatting, the §11 anti-pattern).
            };
          }),
        },
        nonWaveSummary: nonWave.map((n) => ({
          kind: n.kind,
          category: n.category,
          installmentCount: n.installmentCount,
          settledCount: n.settledCount,
          familyCount: n.familyCount,
          debtorFamilyCount: n.debtorFamilyCount,
          overdueDebtorFamilyCount: n.overdueDebtorFamilyCount,
          dueTotal: dzdToCentimes(n.dueTotal),
          paidTotal: dzdToCentimes(n.paidTotal),
          pendingTotal: dzdToCentimes(n.pendingTotal),
          remainingTotal: dzdToCentimes(n.remainingTotal),
          overCoverageTotal: dzdToCentimes(n.overCoverageTotal),
          dueDateMin: n.dueDateMin,
          dueDateMax: n.dueDateMax,
          anyUnsettledOverdue: n.anyUnsettledOverdue,
        })),
      };
    }

    default:
      return { error: `Unknown operation type: ${when.type}` };
  }
}

// ───────────────────────────────────────────────────────────────────────────
// Main — read scenarios, run each, write results.
// ───────────────────────────────────────────────────────────────────────────

function loadScenarios(dirs: string[]): CanonicalScenario[] {
  const scenarios: CanonicalScenario[] = [];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith(".json")) continue;
      const fullPath = path.join(dir, file);
      try {
        const content = fs.readFileSync(fullPath, "utf-8");
        const scenario = JSON.parse(content) as CanonicalScenario;
        scenarios.push(scenario);
      } catch (e) {
        console.error(`Failed to load ${fullPath}: ${(e as Error).message}`);
      }
    }
  }
  return scenarios;
}

function runAll(scenarios: CanonicalScenario[], outputDir: string): void {
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  let passed = 0;
  let failed = 0;
  let errored = 0;
  const results: Array<{ id: string; status: "pass" | "fail" | "error"; durationMs: number }> = [];

  for (const scenario of scenarios) {
    const start = Date.now();
    try {
      const result = runOperation(scenario);
      const durationMs = Date.now() - start;

      const outputFile = path.join(outputDir, `${scenario.id}.json`);
      const output = {
        scenarioId: scenario.id,
        engine: "desktop",
        engineVersion: "1.0.0",
        category: scenario.category,
        tags: scenario.tags ?? [],
        description: scenario.description,
        operationType: scenario.when.type,
        result,
        expected: scenario.then ?? {},
        durationMs,
        timestamp: new Date().toISOString(),
      };
      fs.writeFileSync(outputFile, JSON.stringify(output, null, 2));

      if (result.error) {
        errored++;
        results.push({ id: scenario.id, status: "error", durationMs });
        console.error(`  ✗ ${scenario.id} — error: ${result.error}`);
      } else {
        passed++;
        results.push({ id: scenario.id, status: "pass", durationMs });
        console.log(`  ✓ ${scenario.id} (${durationMs}ms)`);
      }
    } catch (e) {
      const durationMs = Date.now() - start;
      errored++;
      results.push({ id: scenario.id, status: "error", durationMs });
      console.error(`  ✗ ${scenario.id} — exception: ${(e as Error).message}`);

      // Still write the error result so the comparator can see it.
      const outputFile = path.join(outputDir, `${scenario.id}.json`);
      fs.writeFileSync(outputFile, JSON.stringify({
        scenarioId: scenario.id,
        engine: "desktop",
        engineVersion: "1.0.0",
        category: scenario.category,
        operationType: scenario.when.type,
        result: { error: (e as Error).message },
        expected: scenario.then ?? {},
        durationMs,
        timestamp: new Date().toISOString(),
      }, null, 2));
    }
  }

  console.log("");
  console.log(`Desktop runner: ${passed} passed, ${failed} failed, ${errored} errored (of ${scenarios.length} total)`);
  console.log(`Results written to: ${outputDir}`);

  // Write a summary file.
  const summaryFile = path.join(outputDir, "_summary.json");
  fs.writeFileSync(summaryFile, JSON.stringify({
    engine: "desktop",
    engineVersion: "1.0.0",
    ranAt: new Date().toISOString(),
    scenarioCount: scenarios.length,
    passed, failed, errored,
    results,
  }, null, 2));
}

// ───────────────────────────────────────────────────────────────────────────
// CLI entry point.
// ───────────────────────────────────────────────────────────────────────────

const scriptDir = __dirname;
const rootDir = path.resolve(scriptDir, "..");
const scenariosDir = path.join(rootDir, "scenarios");
const generatedDir = path.join(rootDir, "generated");
const resultsDir = path.join(rootDir, "results", "desktop");

const args = process.argv.slice(2);
const includeGenerated = args.includes("--generated");
const specificFiles = args.filter((a) => !a.startsWith("--"));

let scenarios: CanonicalScenario[] = [];

if (specificFiles.length > 0) {
  // Run only the specified files.
  for (const f of specificFiles) {
    const fullPath = path.isAbsolute(f) ? f : path.resolve(process.cwd(), f);
    try {
      const content = fs.readFileSync(fullPath, "utf-8");
      scenarios.push(JSON.parse(content) as CanonicalScenario);
    } catch (e) {
      console.error(`Failed to load ${fullPath}: ${(e as Error).message}`);
    }
  }
} else {
  // Run all scenarios in scenarios/ (+ generated/ if --generated).
  const dirs = [scenariosDir];
  if (includeGenerated) dirs.push(generatedDir);
  scenarios = loadScenarios(dirs);
}

console.log(`Desktop Equivalence Runner — ${scenarios.length} scenarios`);
console.log("=".repeat(60));
runAll(scenarios, resultsDir);
