import type { LedgerEntryRow, InstallmentRow } from "./types";
import type { LedgerEntry } from "../../domain/model/ledger";
import type { Installment } from "../../domain/model/payment";

export function mapLedgerRow(r: LedgerEntryRow): LedgerEntry {
  return {
    id: r.id,
    entryNumber: r.entry_number,
    tenantId: r.tenant_id,
    accountId: r.account_id,
    parentId: r.parent_id,
    studentId: r.student_id,
    category: r.category as LedgerEntry["category"],
    amount: Number(r.amount),
    // T-056 / WEAK-003: the old fallback chain ended in `r.actor_id` — a
    // USER ID — which was then cast to the entry-type union and would
    // misclassify the entry in the reconciler/balance replay. `entry_type`
    // is NOT NULL in the schema (0027); the only fallback is the neutral
    // "charge" bucket, never another column.
    type: (r.entry_type ?? "charge") as LedgerEntry["type"],
    sourceType: (r.source_type ?? "manual_entry") as LedgerEntry["sourceType"],
    sourceId: r.source_id ?? r.id,
    method: (r.method ?? null) as LedgerEntry["method"],
    receiptNumber: r.receipt_number ?? null,
    paymentStatus: (r.payment_status ?? null) as LedgerEntry["paymentStatus"],
    reversesId: r.reverses_id ?? r.reverses_entry_id ?? null,
    description: r.description ?? "",
    actorId: r.actor_id ?? "system",
    actorName: r.actor_name ?? "System",
    at: r.at ?? r.entry_date ?? r.created_at,
    metadata: (r.metadata as Record<string, string | number | boolean | null>) ?? {},
  };
}

export function mapInstallmentRow(r: InstallmentRow): Installment {
  return {
    id: r.id,
    parentId: r.parent_id,
    studentId: r.student_id,
    category: (r.category ?? "tuition") as Installment["category"],
    label: r.label ?? `Tranche ${r.tranche_number}`,
    // T-338: carry the canonical wave number into the domain (the executive
    // statistics group by tranche_number, never by label parsing).
    // T-424 (DATA-042): a NULL tranche_number stays ABSENT — a non-wave row
    // ("Année complète" / custom lines), excluded from every wave on every
    // surface. The old `?? 1` coercion silently folded those rows into
    // wave 1 (live DB carries 0 NULL rows — no behavioral change there).
    // T-425 (DATA-044): 0 = the registration fee (FI — a non-wave row);
    // 1..3 = the official tranches. A legacy tranche 4 (the phantom BON
    // slot, pre-remediation rows) maps to ABSENT too — a non-wave row on
    // every surface until the T-425 re-import clears it, never a wave.
    trancheNumber: (() => {
      const n = r.tranche_number;
      if (n === 0 || n === 1 || n === 2 || n === 3) return n;
      return undefined;
    })(),
    amountDue: Number(r.amount_due ?? 0),
    amountPaid: Number(r.amount_paid ?? 0),
    amountPending: Number(r.amount_pending ?? 0),
    dueDate: r.due_date ?? new Date().toISOString(),
    paidDate: r.paid_date ?? null,
    status: (r.status ?? "unpaid") as Installment["status"],
    academicCycle: (r.academic_cycle ?? undefined) as Installment["academicCycle"],
    paymentPlan: (r.payment_plan ?? "tranches") as Installment["paymentPlan"],
    isCustomSchedule: Boolean(r.is_custom_schedule),
    customScheduleNote: r.custom_schedule_note,
    customSchedule: Boolean(r.is_custom_schedule),
    // T-436 / ADR-030 (migration 0127): the charge-belonging academic year
    // (persisted; INV-14 date fallback when NULL — one precedence).
    academicYearId: r.academic_year_id ?? null,
  };
}
