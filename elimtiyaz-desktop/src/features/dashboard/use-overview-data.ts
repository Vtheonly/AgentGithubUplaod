// Range changes reuse the year snapshot. Revenue and payments follow the
// date filter. Debt and aging always follow the billing year.
import { annualCoverage, type AnnualCoverage } from "./components/annual-coverage";
import { useEffect, useMemo, useState, useRef } from "react";
import { useRepositories } from "../../app/providers/repository-provider";
import type { DebtSummary, Payment, Installment } from "../../domain/model/payment";
import type { DashboardData } from "./tabs/overview-tab";
import type { AcademicYearRange } from "./academic-year-selector";
import {
  applyAnalyticsFilters,
  installmentsForAcademicYear,
  NO_ANALYTICS_FILTERS,
} from "./components/analytics/analytics-derivations";

const EMPTY_DEMOGRAPHICS = {
  grade: [],
  gender: [],
  age: [],
};

const EMPTY_DATA: DashboardData = {
  kpis: null,
  revenue: [],
  debtAging: [],
  demographics: EMPTY_DEMOGRAPHICS,
  topDebtors: [],
};

export interface OverviewViewModel {
  loading: boolean;
  failed: boolean;
  retry: () => void;
  coverage: AnnualCoverage;
  data: DashboardData;
  /** The bounded payment slice for the active range (the tabs' input). */
  payments: readonly Payment[];
  /** The analytics-filtered payment slice (the SeeDetails modal's input). */
  rangePayments: readonly Payment[];
  /** The bounded installment slice, re-scoped to the active academic year. */
  installments: readonly Installment[];
  /** The live debt-summary stream (positives, worst first). */
  debtSummaries: readonly DebtSummary[];
  /** The top-10 debtors (the Overview rail + the Analytics Pareto). */
  topDebtors: DebtSummary[];
}

export function useOverviewData(
  yearRange: AcademicYearRange,
): OverviewViewModel {
  const repos = useRepositories();

  const [attempt, retry] = useState(0);
  const [snapshot, setSnapshot] = useState<{
    selection: AcademicYearRange;
    attempt: number;
    failed: boolean;
    data: DashboardData;
    payments: readonly Payment[];
    installments: readonly Installment[];
  }>();
  const current = snapshot?.selection === yearRange && snapshot.attempt === attempt ? snapshot : undefined;
  const payments = current?.payments ?? [];
  const installments = current?.installments ?? [];
  const dashboard = repos.dashboard;
  const loadYear = (year: string) => Promise.all([
    repos.dashboard.demographics(),
    repos.dashboard.installmentsForYear(year),
  ]);
  const yearly = useRef<{ dashboard: typeof dashboard; year: string; attempt: number;
    result: ReturnType<typeof loadYear> } | null>(null);
  const [debtSummaries, setDebtSummaries] = useState<readonly DebtSummary[]>(
    [],
  );

  useEffect(() => {
    const selectedRange = yearRange.range;
    if (!yearRange.academicYear || !selectedRange) return;
    let cancelled = false;
    const year = yearRange.academicYear;
    const load = async () => {
      if (yearly.current?.year !== year || yearly.current.dashboard !== dashboard || yearly.current.attempt !== attempt) {
        yearly.current = { dashboard, year, attempt, result: loadYear(year) };
      }
      const [k, rev, pays, [demo, inst]] = await Promise.all([
        repos.dashboard.kpisForRange(year, selectedRange),
        repos.dashboard.revenueForRange(year, selectedRange),
        repos.dashboard.paymentsForRange(selectedRange),
        yearly.current.result,
      ]);
      if (cancelled) return;
      if (!k.ok || !rev.ok || !pays.ok || !demo.ok || !inst.ok) {
        throw new Error("Incomplete dashboard");
      }
      setSnapshot({ selection: yearRange, attempt, failed: false,
        data: { kpis: k.value, revenue: rev.value, debtAging: [],
          demographics: demo.value, topDebtors: [] },
        payments: pays.value, installments: inst.value });
    };
    void load().catch(() => {
      if (!cancelled) setSnapshot({ selection: yearRange, attempt, failed: true,
        data: EMPTY_DATA, payments: [], installments: [] });
    });
    return () => { cancelled = true; };
  }, [dashboard, yearRange, attempt]);

  useEffect(() => {
    const unsub = repos.debt.observeSummary().subscribe((stream) => {
      setDebtSummaries(
        stream
          .filter((d) => d.outstandingAmount > 0)
          .sort((a, b) => b.outstandingAmount - a.outstandingAmount),
      );
    });
    return unsub;
  }, [repos.debt]);

  const topDebtors = useMemo(
    () => debtSummaries.slice(0, 10) as DebtSummary[],
    [debtSummaries],
  );

  const scopedInstallments = useMemo(
    () => installmentsForAcademicYear(installments, yearRange.academicYear),
    [installments, yearRange.academicYear],
  );

  const coverage = useMemo(() => annualCoverage(scopedInstallments), [scopedInstallments]);
  const data = useMemo(() => {
    const base = current?.data ?? EMPTY_DATA;
    return {
      ...base, topDebtors, debtAging: coverage.debtAging,
      kpis: base.kpis && { ...base.kpis, outstandingDebt: coverage.outstanding, overdueAmount: coverage.overdueAmount },
    };
  }, [current, coverage, topDebtors]);

  const rangePayments = useMemo(
    () =>
      applyAnalyticsFilters(payments, yearRange.range, NO_ANALYTICS_FILTERS),
    [payments, yearRange.range],
  );

  return {
    coverage,
    loading: !current, failed: current?.failed ?? false, retry: () => retry((n) => n + 1),
    data,
    payments,
    rangePayments,
    installments: scopedInstallments,
    debtSummaries,
    topDebtors,
  };
}
