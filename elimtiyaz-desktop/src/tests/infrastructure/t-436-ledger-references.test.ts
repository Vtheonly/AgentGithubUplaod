import { describe, expect, it } from "vitest";
import { resolveLedgerReferences, mapLedgerRow } from "../../infrastructure/supabase/repositories/supabase-shared-repositories";
import type { LedgerEntryRow } from "../../infrastructure/supabase/types";
import { computeDebtAgingAnalysis } from "../../domain/calc/ledger/debt-aging";
import { computeParentSummary } from "../../domain/calc/ledger/balance";
import { computeParentYearHistory } from "../../domain/calc/ledger/year-history";

const clock = new Date("2028-01-01T00:00:00Z");
const row = (patch: Partial<LedgerEntryRow>) => mapLedgerRow({
  id: "db-key", entry_number: "pay-2", tenant_id: "school", parent_id: "family", account_id: "tuition",
  at: "2027-10-01T00:00:00Z", entry_type: "payment", amount: -200, payment_status: "paid", ...patch,
} as LedgerEntryRow);

describe("T-436 · cross-year repayment evidence", () => {
  it.each([{ reverses_id: "pay-2" }, { reverses_id: "db-key" }, { reverses_entry_id: "db-key" }])(
    "resolves a correction even when the original arrived on an earlier page (%o)", reference => {
      const original = row({});
      const correction = row({ ...reference, id: "undo", entry_number: "undo-2", entry_type: "reversal", amount: 200 });
      const ledgerEntries = resolveLedgerReferences([correction, original]);
      expect(ledgerEntries[0].reversesId).toBe(original.id);
      const input = { parentId: "family", installments: [], payments: [], ledgerEntries, now: clock };
      expect(computeDebtAgingAnalysis(input).lastPaymentAt).toBeNull();
      expect(computeParentYearHistory(input).years.flatMap(y => y.paymentsMadeInYear)).toHaveLength(0);
      expect(computeParentSummary(ledgerEntries, "family", "", undefined, clock)).toMatchObject({
        totalOutstanding: 0, totalPaid: 0,
      });
    });
  it("leaves unrelated ledger numbers alone when resolving an incomplete page", () => {
    const correction = row({ reverses_id: "pay-2", id: "undo", entry_number: "undo-2", entry_type: "reversal", amount: 200 });
    expect(resolveLedgerReferences([correction, row({ parent_id: "different" }), row({ tenant_id: "other" })])[0])
      .toEqual(correction);
  });
});
