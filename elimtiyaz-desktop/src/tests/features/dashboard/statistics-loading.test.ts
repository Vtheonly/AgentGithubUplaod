import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useOverviewData } from "../../../features/dashboard/use-overview-data";
import type { AcademicYearRange } from "../../../features/dashboard/academic-year-selector";

const { dashboard, repos } = vi.hoisted(() => {
  const dashboard = {
    kpisForRange: vi.fn(),
    paymentsForRange: vi.fn(async () => ({ ok: true, value: [] })),
    revenueForRange: vi.fn(async () => ({ ok: true, value: [] })),
    installmentsForYear: vi.fn(async () => ({ ok: true, value: [] })),
    demographics: vi.fn(async () => ({ ok: true, value: { grade: [], gender: [], age: [] } })),
  };
  return {
    dashboard,
    repos: { dashboard, debt: { observeSummary: () => ({ subscribe: () => () => {} }) } },
  };
});

vi.mock("../../../app/providers/repository-provider", () => ({ useRepositories: () => repos }));

it("ignores late responses, reuses annual reads across presets and retries an incomplete snapshot", async () => {
  const initialProps: AcademicYearRange = {
    academicYear: "2025-2026", preset: "ytd", range: {from: "2025-09-01", to: "2026-09-01"},
  };
  let finish!: (value: unknown) => void;
  dashboard.kpisForRange
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ ok: true, value: { monthlyRevenue: 42 } })
    .mockResolvedValueOnce({ ok: false })
    .mockResolvedValueOnce({ ok: true, value: { monthlyRevenue: 80 } });
  const { result, rerender } = renderHook(useOverviewData, { initialProps });
  expect(result.current.loading).toBe(true);
  rerender({ ...initialProps, preset: "month", range: { from: "2025-10-01", to: "2025-11-01" } });
  await waitFor(() => expect(result.current.data.kpis?.monthlyRevenue).toBe(42));
  await act(async () => finish({ ok: true, value: { monthlyRevenue: 999 } }));
  expect(result.current.data.kpis?.monthlyRevenue).toBe(42);
  expect(dashboard.installmentsForYear).toHaveBeenCalledTimes(1);
  expect(dashboard.demographics).toHaveBeenCalledTimes(1);
  rerender(initialProps);
  await waitFor(() => expect(result.current.failed).toBe(true));
  expect(result.current.data.kpis).toBeNull();
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.data.kpis?.monthlyRevenue).toBe(80));
  expect(dashboard.installmentsForYear).toHaveBeenCalledTimes(2);
});
