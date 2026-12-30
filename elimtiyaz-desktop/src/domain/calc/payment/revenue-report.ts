import type { Payment } from "../../model/payment";

/** The PDF report's canonical population (T-580), shared with XLSX by
 * T-630. The period is inclusive and compares the stored calendar day;
 * pending, bounced and refunded money is not collected revenue. */
export function selectRevenuePayments(
  payments: readonly Payment[],
  period: { readonly from: string; readonly to: string },
): Payment[] {
  return payments.filter((payment) => {
    const day = payment.collectedAt.slice(0, 10);
    return payment.status === "paid" && day >= period.from && day <= period.to;
  });
}

export function monthlyRevenue(paid: readonly Payment[]) {
  const months = new Map<string, { month: string; count: number; total: number }>();
  for (const p of paid) {
    const month = p.collectedAt.slice(0, 7);
    const entry = months.get(month) ?? { month, count: 0, total: 0 };
    entry.count++;
    entry.total += p.amount;
    months.set(month, entry);
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}
