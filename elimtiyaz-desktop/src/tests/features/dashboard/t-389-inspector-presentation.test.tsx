import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import "../../../i18n/i18n";
import { DataInspectorProvider, InspectTrigger, useDataInspector } from "../../../features/dashboard/components/analytics/data-inspector-core";
import type { InspectorSourceData } from "../../../features/dashboard/components/analytics/data-inspector-core";
import type { Payment } from "../../../domain/model/payment";

// Every source is provided. A repository read is a regression: the inspector
// must use the SAME snapshot as its caller, including supplied empty arrays.
vi.mock("../../../app/providers/repository-provider", () => ({ useRepositories: () => ({}) }));
vi.mock("../../../app/providers/toast-provider", () => ({ useToast: () => ({ showError: vi.fn() }) }));
vi.mock("../../../shared/ui/person-link", () => ({ PersonLink: ({ name }: { name: string }) => <span>{name}</span> }));

const payments: Payment[] = Array.from({ length: 125 }, (_, i) => ({
  id: `p-${i}`, tenantId: "test", parentId: "family", studentId: null,
  receiptNumber: `REC-${String(i).padStart(4, "0")}`, amount: 1000, method: "cash", status: "paid", category: "tuition",
  installmentId: null, proofUrl: null, notes: null, collectedBy: "Agent test",
  collectedAt: "2025-10-01T10:00:00Z", createdAt: "2025-10-01T10:00:00Z", updatedAt: "2025-10-01T10:00:00Z",
}));
const sourceData: InspectorSourceData = {
  students: [], parents: [], classes: [], subjects: [], subjectConfigurations: [], assessments: [],
  attendance: [], payments, installments: [], debts: [], ledger: [],
};
let contextRenders = 0;
function OpenInspection() {
  useDataInspector();
  contextRenders += 1;
  return <InspectTrigger request={{ domain: "revenue", title: "Paiements sélectionnés", sourceValue: 125000 }} />;
}
function mount() {
  render(<DataInspectorProvider academicYear="2025-2026" sourceData={sourceData} riskProfiles={[]}>
    <OpenInspection />
  </DataInspectorProvider>);
  fireEvent.click(screen.getByRole("button", { name: /Inspecter/ }));
}
beforeEach(() => { contextRenders = 0; });

describe("T-389/T-613 — fast complete inspection", () => {
  it("uses a supplied snapshot and pages every record without mounting the full population", () => {
    mount();
    expect(screen.getByTestId("inspector-compact").textContent).toContain("125");
    fireEvent.click(screen.getByRole("button", { name: "Voir le détail" }));
    const table = screen.getByTestId("inspector-records-table");
    expect(table.querySelectorAll("tbody tr")).toHaveLength(40);
    expect(screen.getByTestId("inspector-records-pagination").textContent).toContain("1–40 sur 125");
    fireEvent.click(screen.getByRole("button", { name: "Opérations suivantes" }));
    expect(screen.getByTestId("inspector-records-pagination").textContent).toContain("41–80 sur 125");
    fireEvent.click(screen.getByRole("button", { name: "Opérations suivantes" }));
    fireEvent.click(screen.getByRole("button", { name: "Opérations suivantes" }));
    expect(table.querySelectorAll("tbody tr")).toHaveLength(5);
    expect(screen.getByRole("button", { name: "Opérations suivantes" })).toBeDisabled();
  });

  it("searches all pages, returns to the first result and does not rerender inspector consumers", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Voir le détail" }));
    fireEvent.click(screen.getByRole("button", { name: "Opérations suivantes" }));
    const rendersBeforeSearch = contextRenders;
    const input = screen.getByRole("dialog").querySelector("input")!;
    fireEvent.change(input, { target: { value: "REC-0124" } });
    expect(within(screen.getByTestId("inspector-records-table")).getByText("REC-0124")).toBeTruthy();
    expect(screen.getByTestId("inspector-records-table").querySelectorAll("tbody tr")).toHaveLength(1);
    expect(screen.getByTestId("inspector-records-pagination").textContent).toContain("1–1 sur 1");
    expect(contextRenders).toBe(rendersBeforeSearch);
  });
});
