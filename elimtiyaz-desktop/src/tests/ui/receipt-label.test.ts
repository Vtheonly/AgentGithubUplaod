import { expect, it } from "vitest";
import { receiptLabel } from "../../features/financials/receipt-label";

it("keeps manual receipts intact and hides imported identifiers", () => {
  expect(receiptLabel("REC-2026-4")).toBe("REC-2026-4");
  expect(receiptLabel("IMP-student@year-T2")).toBe("Excel · Tranche 2");
  expect(receiptLabel("IMP-student-V2_ALT")).toBe("Excel · Versement 2 bis");
  expect(receiptLabel("IMP-student-UNKNOWN")).toBe("Reçu importé");
  expect(receiptLabel(null)).toBe("—");
});
