import { ensureRadixJsdomCompat } from "../../_helpers/radix-mouse";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PaymentSlider, visibleBoundaryLabels } from "../../../features/financials/payment-slider";

afterEach(cleanup);

describe("T-652 — readable Encaissement tranches", () => {
  it("keeps the full label and date even when the remaining balance is tiny or zero", () => {
    ensureRadixJsdomCompat();
    const tranches = [0, 1, 2].map(i => ({
      id: String(i), label: `Tranche ${i + 1} — scolarité`, dueWindowLabel: `Date ${i + 1}`,
      amountDue: 100000, amountPaid: [99400, 100000, 0][i], amountPending: i ? 0 : 100,
    }));
    render(<PaymentSlider tranches={tranches} value={600} onChange={vi.fn()} />);
    const labels = within(screen.getByRole("list", { name: "Couverture par tranche" }));
    for (const t of tranches) {
      expect(labels.getByText(t.label)).toBeVisible();
      expect(labels.getByText(t.dueWindowLabel)).toBeVisible();
    }
    const entries = labels.getAllByRole("listitem");
    expect(entries[0]).toHaveTextContent("500 DZD");
    expect(entries[1]).toHaveTextContent("0 DZD");
    expect(entries[2]).toHaveTextContent("100 DZD");
  });

  it("keeps zero clear and locates the balance at its actual position on a gross scale", () => {
    const ticks = visibleBoundaryLabels([500, 79500, 158500], 265000);
    expect(ticks.map(t => t.index)).toEqual([1, 2]);
    expect(ticks[1].clampRight).toBe(false);
  });
});
