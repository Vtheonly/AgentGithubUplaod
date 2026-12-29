import type {
  Payment,
  PaymentAllocation,
  Installment,
  ParentFinancialProfile,
} from "../../model/payment";
import type { LedgerEntry } from "../../model/ledger";
import type { AcademicYear } from "../../model/academic";
import { studentDisplayName, type Student } from "../../model/student";
import type { PricingConfig } from "../../model/pricing";
import {
  attributeInstallmentAcademicYear,
  attributePaymentAcademicYear,
} from "../ledger/debt-aging";
import { formatDate } from "../../../core/format/date";
import { buildPaymentCoverage } from "./payment-coverage";
import { sumPaidPayments, sumPendingPayments } from "./sums";
import { sumOf, amountsApproximatelyEqual } from "../shared/money";

export interface HistorySource {
  parentId: string;
  payments: readonly Payment[];
  allocations: ReadonlyMap<string, readonly PaymentAllocation[]>;
  installments: readonly Installment[];
  students: readonly Student[];
  years: readonly AcademicYear[];
  ledger: readonly LedgerEntry[];
  pricing?: PricingConfig | null;
  profile?: ParentFinancialProfile | null;
}
export interface HistoryFilters {
  children?: string[];
  years?: string[];
  services?: string[];
  installments?: string[];
  payments?: string[];
  from?: string;
  to?: string;
  detail?: "summary" | "standard" | "audit";
}
// A date-only value has no timezone. Preserve its calendar fields even on UTC+1.
export function receiptDate(value: string, pattern = "dd/MM/yyyy") {
  return formatDate(
    /^\d{4}-\d{2}-\d{2}$/.test(value) ? value + "T12:00:00" : value,
    pattern,
  );
}
export const unknownKey = "__unknown__";
export const matches = (ids: string[] | undefined, id?: string | null) =>
  !ids?.length || ids.includes(id || unknownKey);

export function familyHistory(source: HistorySource, f: HistoryFilters = {}) {
  const { parentId, years, allocations } = source;
  const ledger = source.ledger.filter((e) => e.parentId === parentId);
  const entries = new Map(ledger.map((e) => [e.id, e]));
  const students = new Map(
    source.students
      .filter((s) => s.parentId === parentId)
      .map((s) => [s.id, studentDisplayName(s)]),
  );
  const child = (id?: string | null) =>
    id ? students.get(id) || "Élève non identifié" : "Famille / non attribué";
  const yearKey = (code: string) =>
    years.find((y) => y.code === code)?.id ??
    (/^\d{4}-\d{4}$/.test(code) ? code : null);
  const installmentYear = (i: Installment) =>
    yearKey(attributeInstallmentAcademicYear(i, years).code);
  const year = (id?: string | null) =>
    years.find((y) => y.id === id)?.code ||
    (id && /^\d{4}-\d{4}$/.test(id) ? id : "Année non précisée");
  const schedule = source.installments.filter((i) => i.parentId === parentId);
  const byId = new Map(schedule.map((i) => [i.id, i]));
  const scoped = !!(
    f.children?.length ||
    f.years?.length ||
    f.services?.length ||
    f.installments?.length
  );
  const filtered = scoped || !!(f.payments?.length || f.from || f.to);
  if (f.from && f.to && f.from > f.to)
    throw Error("La date de début dépasse la date de fin.");
  const transactions = source.payments
    .filter((p) => {
      const day = receiptDate(p.collectedAt, "yyyy-MM-dd");
      return (
        p.parentId === parentId &&
        matches(f.payments, p.id) &&
        (!(f.from || f.to) || day !== "—") &&
        (!f.from || day >= f.from) &&
        (!f.to || day <= f.to)
      );
    })
    .sort((a, b) => Date.parse(a.collectedAt) - Date.parse(b.collectedAt))
    .flatMap((p) => {
      const raw = (allocations.get(p.id) || []).filter(
        (a) => a.paymentId === p.id,
      );
      if (
        !Number.isFinite(p.amount) ||
        raw.some((a) => !Number.isFinite(a.allocatedAmount))
      )
        throw Error("Montant ou affectation invalide.");
      const linked = raw.length
        ? raw.flatMap((a) => byId.get(a.installmentId ?? "") ?? [])
        : [];
      const coverage = buildPaymentCoverage(p, raw, linked, {
        academicYears: years,
      });
      const all = coverage.lines.map((line, j) => {
        const a = raw[j];
        const entry =
          a &&
          (entries.get(a.chargeId ?? "") ??
            (a.id.startsWith(p.id + "-")
              ? entries.get(a.id.slice(p.id.length + 1))
              : undefined));
        const installmentId =
          a?.installmentId ?? (raw.length <= 1 ? p.installmentId : null);
        const i = byId.get(installmentId ?? "");
        const studentId = i
          ? i.studentId
          : entry
            ? entry.studentId
            : line.category === "parent_credit"
              ? null
              : p.studentId;
        const academicYearId =
          a?.academicYearId ??
          (i
            ? installmentYear(i)
            : yearKey(attributePaymentAcademicYear(p, years).code));
        return {
          ...line,
          category: line.category ?? i?.category ?? p.category,
          studentId,
          academicYearId,
          installmentId,
          installment: i,
          recorded: !!a,
        };
      });
      const lines = all.filter(
        (l) =>
          matches(f.children, l.studentId) &&
          matches(f.years, l.academicYearId) &&
          matches(f.services, l.category) &&
          matches(f.installments, l.installmentId),
      );
      if (!lines.length) return [];
      const mismatch = !amountsApproximatelyEqual(
        sumOf(all, (l) => l.allocatedAmount),
        p.amount,
      );
      const amount = scoped ? sumOf(lines, (l) => l.allocatedAmount) : p.amount;
      return [
        {
          payment: p,
          lines,
          amount,
          mismatch,
          excess: coverage.totals.excess,
          split: all.length !== lines.length,
        },
      ];
    });
  const used = new Set(
    transactions.flatMap((t) => t.lines.map((l) => l.installmentId)),
  );
  const installments = schedule.filter((i) =>
    filtered ? used.has(i.id) : true,
  );
  const amounts = transactions.map((t) => ({ ...t.payment, amount: t.amount }));
  const groups = new Map<string | null, Payment[]>();
  for (const t of transactions) {
    // Incomplete breakdowns cannot support an attribution of the whole receipt.
    const parts =
      t.mismatch && !scoped
        ? [{ studentId: null, allocatedAmount: t.amount }]
        : t.lines;
    for (const l of parts) {
      const id = l.studentId ?? null;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id)!.push({ ...t.payment, amount: l.allocatedAmount });
    }
  }
  const totals = (ps: Payment[]) => ({
    paid: sumPaidPayments(ps),
    pending: sumPendingPayments(ps),
    refunded: sumOf(
      ps.filter((p) => p.status === "refunded"),
      (p) => p.amount,
    ),
  });
  return {
    child,
    year,
    installmentYear,
    transactions,
    installments,
    filtered,
    scoped,
    ledger,
    totals: totals(amounts),
    students: [...groups].map(([id, ps]) => ({
      id,
      name: child(id),
      ...totals(ps),
    })),
  };
}
