import { distinctFamilyDebt } from "../../../features/dashboard/components/analytics/operational-query-engine";
import { describe, expect, it } from "vitest";
import { computeDateRange, inclusiveLastDay } from "../../../features/dashboard/academic-year-selector";
import { annualCoverage } from "../../../features/dashboard/components/annual-coverage";
import { medianAgeGroup } from "../../../features/dashboard/components/enrollment-breakdown";
import { deriveWeeklyRhythm } from "../../../features/dashboard/components/weekly-operating-rhythm";
import { derivePaymentStats } from "../../../features/dashboard/components/analytics/analytics-derivations";
import type { Payment, Installment } from "../../../domain/model/payment";

describe("Statistics scopes", () => {
  it("anchors historical presets and handles leap years and exclusive dates", () => {
    const now = new Date(2026, 1, 15);
    expect(computeDateRange("2023-2024", "ytd", now)).toEqual({ from: "2023-09-01", to: "2024-09-01" });
    expect(computeDateRange("2023-2024", "quarter", now)).toEqual({ from: "2023-12-01", to: "2024-03-01" });
    const month = computeDateRange("2023-2024", "month", now);
    expect(month.from).toBe("2024-02-01");
    expect(inclusiveLastDay(month.to)).toBe("2024-02-29");
  });
  it("caps excess paid per row, excludes pending and avoids empty ratios", () => {
    expect(annualCoverage([]).rate).toBeNull();
    expect(annualCoverage([
      { amountDue: 100, amountPaid: 150 },
      { amountDue: 100, amountPaid: 20, amountPending: 80 },
    ] as Installment[])).toMatchObject({ paid: 120, billed: 200, rate: 60 });
  });
  it("reconciles overdue balances without counting a family twice", () => {
    const rows = ["2025-09-15", "2025-10-20", "2026-01-20", "2026-02-20"].map(dueDate =>
      ({ parentId: "A", dueDate, amountDue: 100, amountPaid: 20, amountPending: 10 })) as Installment[];
    const result = annualCoverage(rows, Date.parse("2026-01-25"));
    expect(result).toMatchObject({ overdueFamilies: 1, over60Families: 1, overdueAmount: 210, outstanding: 280 });
    expect(result.debtAging.reduce((s,b) => s + b.amount, 0)).toBe(210);
  });
  it("counts siblings once when the assistant summarizes a cohort", () => {
    expect(distinctFamilyDebt([
      {parentId: "A", debtAmount: 400}, {parentId: "A", debtAmount: 400},
      {parentId: "B", debtAmount: 400},
    ])).toBe(800);
  });
  it("weights ages by pupil count and excludes unknown dates", () => {
    const groups = ["6–8 ans", "9–11 ans", "12–14 ans", "Non renseigné"].map((label, i) =>
      ({ label, count: [90, 1, 2, 900][i], percent: 0 }));
    expect(medianAgeGroup(groups)).toBe("6–8 ans");
    expect(medianAgeGroup(groups.slice(-1))).toBe("—");
  });
  it("counts only settled payments before the end boundary", () => {
    const cash = { amount: 400, collectedAt: "2026-12-27", status: "paid", method: "cash" };
    const rows = [cash, {...cash, status:"pending"}, {...cash, collectedAt:"2026-12-28"}] as Payment[];
    const week = deriveWeeklyRhythm(rows, {from:"2026-12-27", to:"2026-12-28"});
    expect(week.map(day => day.cash)).toEqual([400,0,0,0,0]);
  });
  it("does not round the sample mean before computing dispersion", () => {
    expect(derivePaymentStats([{amount:1},{amount:3},{amount:4}] as Payment[]).stdDev).toBe(2);
  });
});
