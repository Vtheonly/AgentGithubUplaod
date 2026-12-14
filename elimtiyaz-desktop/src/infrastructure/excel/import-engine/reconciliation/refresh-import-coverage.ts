import { legacyEtatKey } from "../../../../domain/calc/payment/etat-key";
/** T-641 / IMPORT-122. Import-only repair; never uses incoming workbook amounts. */
import type { Installment, Payment } from "../../../../domain/model/payment";
import { ETAT_SCHEDULE_PAYMENT_CELLS } from "../etat-identity";
import { allocatePaymentToInstallments } from "../../../../domain/calc/payment/waterfall-allocator";

export interface ImportCoverageSnapshot {
  readonly installments: readonly Installment[];
  readonly payments: readonly Payment[];
}

/**
 * Reconstruct the importer-owned coverage using its original stable tie order
 * (database UUIDs are random). Obligations, dates and year stamps stay intact.
 * Mixed clerk/import histories require their allocation trail, not a guess.
 */
export async function deriveImportCoverage(
  snapshot: ImportCoverageSnapshot,
  yearForDate: (date: string) => Promise<string | null>,
): Promise<Installment[]> {
  const { installments, payments } = snapshot;
  const owner = installments[0];
  if (owner && (installments.some((i) => i.parentId !== owner.parentId || i.studentId !== owner.studentId) ||
      payments.some((p) => p.parentId !== owner.parentId || p.studentId !== owner.studentId))) {
    throw new Error("Échéancier conservé : les paiements et les tranches doivent appartenir au même élève et à la même famille.");
  }
  if (payments.some((p) => !legacyEtatKey(p.receiptNumber ?? "").startsWith(`IMP-${p.studentId}-`)) ||
      installments.some((i) => i.amountPending > 0 || i.isCustomSchedule || i.trancheNumber == null)) {
    throw new Error("Échéancier conservé : des opérations manuelles ou en attente nécessitent un examen avant de répartir les paiements importés.");
  }
  const byYear = new Map<string | null, Installment[]>();
  for (const row of installments) {
    const year = row.academicYearId ?? await yearForDate(row.dueDate);
    const list = byYear.get(year) ?? [];
    list.push(row);
    byYear.set(year, list);
  }
  const pools = new Map<string | null, number>();
  for (const payment of payments) {
    if (payment.status !== "paid") continue;
    const field = legacyEtatKey(payment.receiptNumber!).slice(`IMP-${payment.studentId}-`.length);
    if (!ETAT_SCHEDULE_PAYMENT_CELLS.some(([name]) => name === field)) continue;
    const year = payment.importAcademicYearId ?? payment.academicYearId ?? await yearForDate(new Date(payment.collectedAt).toISOString().slice(0, 10));
    if (year == null) throw new Error("Échéancier conservé : l'année scolaire d'un paiement doit être précisée avant sa répartition.");
    pools.set(year, (pools.get(year) ?? 0) + payment.amount);
  }
  const updates: Installment[] = [];
  for (const [year, rows] of byYear) {
    // A NULL year cannot establish that historical money belongs to this
    // obligation. Fail closed instead of pooling unrelated school years.
    if (year == null) throw new Error("Échéancier conservé : l'année scolaire des paiements doit être précisée avant leur répartition.");
    const empty = rows.map((i) => ({
      ...i, id: `imp-${i.parentId}-${i.studentId}-${i.category}-T${i.trancheNumber}`,
      amountPaid: 0, amountPending: 0, status: "unpaid" as const,
    }));
    const allocation = allocatePaymentToInstallments(empty, Math.round(pools.get(year) ?? 0), null);
    const byId = new Map(allocation.allocations.map((a) => [a.installmentId, a]));
    for (let n = 0; n < rows.length; n++) {
      const row = rows[n];
      const a = byId.get(empty[n].id);
      const paid = Math.round(a?.newAmountPaid ?? 0);
      // Never undo existing settlement (including refunded/mixed histories).
      if (paid < row.amountPaid) throw new Error("Échéancier conservé : les paiements enregistrés ne justifient pas de réduire les montants déjà réglés. Un examen est nécessaire.");
      if (paid === row.amountPaid) continue;
      updates.push({ ...row, amountPaid: paid, status: a!.newStatus,
        paidDate: a!.fullySatisfied ? (row.paidDate ?? new Date().toISOString()) : row.paidDate });
    }
  }
  return updates;
}
