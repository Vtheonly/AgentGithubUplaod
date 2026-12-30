import { EXPENSE_CATEGORY_LABELS_FR, type Expense } from "../model/expense";

export function disbursedAmount(e: Expense) {
  return e.status === "disbursed" || e.status === "settled" ? e.finalSpentAmount ?? e.amount : 0;
}

export function expenseSummary(expenses: readonly Expense[]) {
  const groups = new Map<string, { category: string; count: number; requested: number; paid: number }>();
  for (const e of expenses) {
    const entry = groups.get(e.category) ?? {
      category: EXPENSE_CATEGORY_LABELS_FR[e.category], count: 0, requested: 0, paid: 0,
    };
    entry.count++;
    entry.requested += e.amount;
    entry.paid += disbursedAmount(e);
    groups.set(e.category, entry);
  }
  return [...groups.values()].sort((a,b) => b.paid - a.paid);
}
