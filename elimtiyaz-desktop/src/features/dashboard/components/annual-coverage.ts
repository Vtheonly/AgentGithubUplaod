import { agingBucketFromDays, installmentRemaining } from "../../../domain/calc/payment/queries";
import { AGING_BUCKET_LABELS_FR, type AgingBucket, type Installment } from "../../../domain/model/payment";
import { daysBetweenFloor } from "./analytics/executive-statistics";

// The year-bounded billing rows support both coverage and aging. One family
// can appear in several age bands but counts only once in the footer.
export function annualCoverage(rows: readonly Installment[], now = Date.now()) {
  const keys = Object.keys(AGING_BUCKET_LABELS_FR) as AgingBucket[];
  const bands = new Map(keys.map(key => [key, { amount: 0, parents: new Set<string>() }]));
  const overdue = new Set<string>();
  const beyond60 = new Set<string>();
  let paid = 0;
  let billed = 0;
  let overdueAmount = 0;
  let outstanding = 0;
  for (const row of rows) {
    const due = Math.max(0, row.amountDue);
    billed += due;
    paid += Math.min(due, Math.max(0, row.amountPaid));
    const remaining = installmentRemaining(row);
    if (row.status === "paid" || remaining <= 0) continue;
    outstanding += remaining;
    const days = daysBetweenFloor(row.dueDate, now);
    if (days <= 0) continue;
    overdue.add(row.parentId);
    if (days > 60) beyond60.add(row.parentId);
    overdueAmount += remaining;
    const band = bands.get(agingBucketFromDays(days))!;
    band.amount += remaining;
    band.parents.add(row.parentId);
  }
  return {
    billed, paid, outstanding, overdueAmount,
    rate: billed ? Math.round(100 * paid / billed) : null,
    overdueFamilies: overdue.size,
    over60Families: beyond60.size,
    debtAging: Array.from(bands, ([bucket, band]) => ({
      bucket, amount: band.amount, debtorCount: band.parents.size,
    })),
  };
}

export type AnnualCoverage = ReturnType<typeof annualCoverage>;
