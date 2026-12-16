import { computeFamilyDevis } from "../../domain/calc/pricing/devis";
import type { PricingConfig } from "../../domain/model/pricing";
import { afterAll, describe, expect, it, vi } from "vitest";
import { etatAcademicPeriodAnchors } from "../../infrastructure/excel/import-engine/etat-identity";
import { MockInstallmentRepository } from "../../infrastructure/mock/repositories/financial-repository";
import { store } from "../../infrastructure/mock/repositories/mock-store";

// Pin the demo startup date so this regression works on any CI calendar.
vi.hoisted(() => vi.setSystemTime(new Date(2026, 11, 12)));
afterAll(() => vi.useRealTimers());

describe("T-648 — fresh demo store covers ETAT rollover", () => {
  it("resolves all three due dates across September without changing the selected fixture", async () => {
    const repo = new MockInstallmentRepository();
    for (const year of [2026, 2027]) {
      for (const due of etatAcademicPeriodAnchors(new Date(year, 8, 1))) {
        expect(await repo.resolveImportAcademicYearId(due)).toBe(`ay-${year}-${year + 1}`);
      }
    }
    expect(store.academicYears.filter(y => y.isCurrent).map(y => y.id)).toEqual(["ay-2025-2026"]);
    expect(await repo.resolveImportAcademicYearId("1900-01-01")).toBeNull();
  });
});


it("keeps the global classic price override out of the next school year", () => {
  const pricingConfig = {
    registrationFeeByGrade: {},
    tuitionByGradeLevel: { "1ap": { annualAmount: 100_000, installments: [40_000, 30_000, 30_000] } },
  } as unknown as PricingConfig;
  const preview = (academicYearStartYear: number) => computeFamilyDevis({
    academicYearStartYear, pricingConfig, includeRegistration: false, includeTransport: false,
    students: [{ gradeLevel: "1ap", paymentPlan: "tranches", remise: 0 }],
  }).perStudent[0].plan;
  expect(preview(2026).configOverrideApplied).toBe(true);
  expect(preview(2027).configOverrideApplied).toBe(false);
});
