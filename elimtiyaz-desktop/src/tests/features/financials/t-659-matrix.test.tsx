import { expect, it, vi } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import { CrossServiceMatrix } from "../../../features/financials/cross-service-matrix";

it("offers one keyboard-accessible filter per service without doubling row clicks", () => {
  const filter = vi.fn();
  const services = [{ category: "tuition" as const, label: "Scolarité", totalBilled: 100,
    totalCleared: 40, totalPending: 0, outstandingDebt: 60, recoveryRate: 40,
    debtorFamilyCount: 1, totalFamiliesCount: 2 }];
  const { rerender } = render(<CrossServiceMatrix services={services} onFilterService={filter} />);
  const region = screen.getByRole("region", { name: "Recouvrement par prestation" });
  expect(region.tabIndex).toBe(0);
  const button = screen.getByRole("button", { name: /Filtrer les dossiers pour Scolarité/ });
  act(() => button.focus());
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
  expect(filter.mock.calls).toEqual([["tuition"]]);
  rerender(<CrossServiceMatrix services={services} />);
  expect(screen.queryByRole("button", { name: /Filtrer les dossiers/ })).toBeNull();
});
