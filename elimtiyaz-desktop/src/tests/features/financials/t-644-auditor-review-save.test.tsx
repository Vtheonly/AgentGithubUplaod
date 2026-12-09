import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebhookDiagnosticsCard } from "../../../features/financials/webhook-diagnostics-card";
import type { WebhookDiagnosticFinding } from "../../../domain/calc/payment/webhook-diagnostics";

const findings = vi.hoisted(() => ["a", "b"].map((key) => ({
  id: `duplicate_event:conflict:possible_duplicate:${key}`,
  category: "duplicate_event", severity: "warning", parentId: null, parentName: null,
  amount: 1000, currency: "DZD", recordIds: {}, sourceRefs: [],
  title: `Paiement à examiner ${key}`, explanation: "Comparer au reçu original.",
  evidence: [], calculation: null, suggestedSteps: [],
})));
vi.mock("../../../domain/calc/payment/webhook-diagnostics", async (original) => {
  const actual = await original<typeof import("../../../domain/calc/payment/webhook-diagnostics")>();
  return { ...actual, runWebhookDiagnostics: () => ({
    ...actual.runWebhookDiagnostics({ payments: [], installments: [], ledgerEntries: [], allocations: [], debtSummaries: [], parents: [], students: [] }),
    findings, counts: { confirmed_mismatch: 0, duplicate_event: 2, unjustified_amount: 0, outlier_review: 0, date_semantic_conflict: 0, unverified: 0, reconciled: 0 },
  }) };
});
afterEach(cleanup);
const id = findings[0].id;
function mount(save: (finding: WebhookDiagnosticFinding, resolution: string, note: string) => Promise<boolean>) {
  render(<WebhookDiagnosticsCard payments={[]} installments={[]} ledgerEntries={[]} paymentAllocations={[]} debtSummaries={[]} parents={[]} students={[]} onOpenParent={vi.fn()} onResolveConflictFinding={save} />);
  fireEvent.click(screen.getByTestId(`webhook-finding-evidence-${id}`));
  fireEvent.change(screen.getByLabelText("Décision d'examen"), { target: { value: "deferred" } });
  fireEvent.change(screen.getByLabelText("Note d'examen"), { target: { value: "Comparer au reçu original" } });
}
function assertDraft() {
  expect(screen.getByLabelText("Décision d'examen")).toHaveValue("deferred");
  expect(screen.getByLabelText("Note d'examen")).toHaveValue("Comparer au reçu original");
}
function saveButton() { return screen.getByTestId(`webhook-finding-save-${id}`); }

describe("AUDIT-514 — review drafts survive failed persistence", () => {
  it("preserves and freezes the submitted draft throughout a pending save", async () => {
    let finish!: (result: boolean) => void;
    mount(vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve; })));
    fireEvent.click(saveButton());
    assertDraft();
    expect(screen.getByLabelText("Décision d'examen")).toBeDisabled();
    expect(screen.getByLabelText("Note d'examen")).toBeDisabled();
    expect(saveButton()).toBeDisabled();
    await act(async () => finish(false));
  });

  it("retains a failed draft and retries the exact same decision/note", async () => {
    const save = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    mount(save);
    fireEvent.click(saveButton());
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Décision non enregistrée"));
    assertDraft();
    expect(saveButton()).toBeEnabled();
    fireEvent.click(saveButton());
    await waitFor(() => expect(screen.getByLabelText("Note d'examen")).toHaveValue(""));
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
    expect(screen.getByLabelText("Décision d'examen")).toHaveValue("");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("handles thrown failures without losing the draft or exposing technical errors", async () => {
    mount(vi.fn().mockRejectedValue(new Error("409 internal uuid")));
    fireEvent.click(saveButton());
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("réessayez"));
    assertDraft();
    expect(screen.queryByText(/409 internal uuid/)).not.toBeInTheDocument();
    expect(saveButton()).toBeEnabled();
  });

  it("clears the draft only after a successful save settles", async () => {
    let finish!: (result: boolean) => void;
    const save = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve; }));
    mount(save);
    fireEvent.click(saveButton());
    assertDraft();
    await act(async () => finish(true));
    expect(screen.getByLabelText("Décision d'examen")).toHaveValue("");
    expect(screen.getByLabelText("Note d'examen")).toHaveValue("");
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ id }), "deferred", "Comparer au reçu original");
  });

  it("cannot start a second finding save while the first is pending", async () => {
    let finish!: (result: boolean) => void;
    const save = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve; }));
    mount(save);
    fireEvent.click(saveButton());
    fireEvent.click(screen.getByTestId(`webhook-finding-evidence-${findings[1].id}`));
    expect(screen.getByLabelText("Décision d'examen")).toBeDisabled();
    expect(screen.getByLabelText("Note d'examen")).toBeDisabled();
    fireEvent.click(screen.getByTestId(`webhook-finding-save-${findings[1].id}`));
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => finish(false));
    fireEvent.click(screen.getByTestId(`webhook-finding-evidence-${id}`));
    assertDraft();
  });
});
