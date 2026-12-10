import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ensureRadixJsdomCompat } from "../../_helpers/radix-mouse";
import type { Payment } from "../../../domain/model/payment";
import type { WebhookDiagnosticFinding } from "../../../domain/calc/payment/webhook-diagnostics";
import { WebhookDiagnosticsCard } from "../../../features/financials/webhook-diagnostics-card";
import { PaymentDetailDrawer } from "../../../features/financials/payment-detail-drawer";

const state = vi.hoisted(() => ({ findings: [] as WebhookDiagnosticFinding[], payments: [] as Payment[] }));
vi.mock("../../../domain/calc/payment/webhook-diagnostics", async (original) => {
  const actual = await original<typeof import("../../../domain/calc/payment/webhook-diagnostics")>();
  return { ...actual, runWebhookDiagnostics: () => ({
    ...actual.runWebhookDiagnostics({ payments: [], installments: [], ledgerEntries: [], allocations: [], debtSummaries: [], parents: [], students: [] }),
    findings: state.findings,
  }) };
});
function obs<T>(value: T) { return { get: () => value, subscribe: (fn: (v: T) => void) => { fn(value); return () => undefined; } }; }
const repos = {
  payments: { observeById: vi.fn((id: string) => obs(state.payments.find((p) => p.id === id) ?? null)), observeByParent: () => obs(state.payments), allocationsForPayment: vi.fn(async () => ({ ok: true, value: [] })) },
  ledger: { observeByParent: () => obs([]) }, parents: { observe: () => obs([]) }, students: { observe: () => obs([]) },
  installments: { observeByParent: () => obs([]) }, academicYears: { observeAll: () => obs([]) },
};
vi.mock("../../../app/providers/repository-provider", () => ({ useRepositories: () => repos }));
vi.mock("../../../app/providers/auth-provider", () => ({ useAuth: () => ({ session: null }) }));
vi.mock("../../../app/providers/toast-provider", () => ({ useToast: () => ({ showError: vi.fn(), showSuccess: vi.fn(), showWarning: vi.fn() }) }));
vi.mock("../../../shared/navigation/person-navigation-context", () => ({ usePersonNavigation: () => ({ openParent: vi.fn(), openStudent: vi.fn() }) }));

function finding(overrides: Partial<WebhookDiagnosticFinding> = {}): WebhookDiagnosticFinding {
  return { id: "duplicate_event:conflict:possible_duplicate:pay-a:pay-b", category: "duplicate_event", severity: "warning", parentId: null, parentName: null, amount: 100000, currency: "DZD", recordIds: { payment: "pay-a" }, sourceRefs: ["payments:pay-a", "payments:pay-b"], title: "Paiements à comparer", explanation: "Comparer les justificatifs.", evidence: [], calculation: null, suggestedSteps: [], ...overrides };
}
function props() { return { payments: state.payments, installments: [], ledgerEntries: [], paymentAllocations: [], debtSummaries: [], parents: [], students: [], onOpenParent: vi.fn() }; }
function openFinding() { fireEvent.click(screen.getByTestId(`webhook-finding-evidence-${state.findings[0].id}`)); }
function link(id: string) { return screen.getByTestId(`webhook-finding-open-${state.findings[0].id}-${id}`); }
beforeEach(() => {
  ensureRadixJsdomCompat(); repos.payments.observeById.mockClear();
  state.payments = ["a", "b", "c"].map((key, index) => ({ id: `pay-${key}`, parentId: "family", studentId: null, amount: 50000 + index * 10000, method: "cash", status: "paid", category: "tuition", receiptNumber: `REC-${key}`, collectedAt: "2026-09-15T10:00:00.000Z", collectedBy: "local-reviewer", proofUrl: null, notes: null }) as Payment);
  state.findings = [finding()];
});
afterEach(cleanup);

describe("T-646 — direct inspection of every compared payment", () => {
  it.each(["duplicate_event:conflict:possible_duplicate:pay-a:pay-b", "duplicate_event:dup-tuple:pay-a"])("opens both sides of %s by exact id", (id) => {
    state.findings = [finding({ id })];
    const open = vi.fn(); render(<WebhookDiagnosticsCard {...props()} onOpenPayment={open} />); openFinding();
    fireEvent.click(link("pay-a")); fireEvent.click(link("pay-b"));
    expect(open.mock.calls).toEqual([["pay-a"], ["pay-b"]]);
  });
  it("offers inline access to all payments sharing one receipt", () => {
    state.findings = [finding({ id: "duplicate_event:dup-receipt:IMP-shared", sourceRefs: state.payments.map((p) => `payments:${p.id}`) })];
    const open = vi.fn(); render(<WebhookDiagnosticsCard {...props()} onOpenPayment={open} />); openFinding();
    for (const p of state.payments) fireEvent.click(link(p.id));
    expect(open.mock.calls).toEqual(state.payments.map((p) => [p.id]));
    expect(screen.queryByTestId(`webhook-finding-payment-links-${state.findings[0].id}`)).not.toBeInTheDocument();
  });
  it("deduplicates explicit references and ignores ledger/receipt lookalikes", () => {
    state.findings = [finding({ sourceRefs: ["payments:pay-b", "payment:pay-b", "ledger:pay-c", "receipt:pay-c"], evidence: [{ label: "Versement", value: "Enregistré", sourceRef: "payments:pay-a" }, { label: "Date", value: "15/09/2026", sourceRef: "payments:pay-a" }] })];
    const open = vi.fn(); render(<WebhookDiagnosticsCard {...props()} onOpenPayment={open} />); openFinding();
    expect(screen.getAllByTestId(/^webhook-finding-open-/)).toHaveLength(2);
    expect(screen.queryByTestId(`webhook-finding-open-${state.findings[0].id}-pay-c`)).not.toBeInTheDocument();
    fireEvent.click(link("pay-b")); fireEvent.click(link("pay-a"));
    expect(open.mock.calls).toEqual([["pay-b"], ["pay-a"]]);
  });
  it("marks an unavailable matched record honestly instead of opening the wrong payment", () => {
    state.findings = [finding({ sourceRefs: ["payments:pay-a", "payments:missing-internal"] })];
    const open = vi.fn(); render(<WebhookDiagnosticsCard {...props()} onOpenPayment={open} />); openFinding();
    expect(link("missing-internal")).toBeDisabled();
    expect(screen.getByText("Paiement indisponible")).toBeInTheDocument();
    fireEvent.click(link("missing-internal")); expect(open).not.toHaveBeenCalled();
    expect(screen.getByTestId(`webhook-finding-payment-links-${state.findings[0].id}`)).not.toHaveTextContent("missing-internal");
  });
  it("does not open an unavailable primary payment from the row shortcut", () => {
    state.findings = [finding({ recordIds: { payment: "missing-internal" } })];
    const open = vi.fn();
    render(<WebhookDiagnosticsCard {...props()} onOpenPayment={open} />);
    const shortcut = screen.queryByRole("button", { name: "Ouvrir le paiement" });
    if (shortcut) fireEvent.click(shortcut);
    expect(open).not.toHaveBeenCalled();
    openFinding();
    expect(link("missing-internal")).toBeDisabled();
    fireEvent.click(link("pay-b"));
    expect(open.mock.calls).toEqual([["pay-b"]]);
  });
  it("does not offer broken navigation when no open handler is available", () => {
    render(<WebhookDiagnosticsCard {...props()} />); openFinding();
    expect(screen.queryAllByTestId(/^webhook-finding-open-/)).toHaveLength(0);
  });
  it("keeps the expanded finding and search in place without changing any financial input", () => {
    const before = JSON.stringify(state.payments); const open = vi.fn();
    render(<WebhookDiagnosticsCard {...props()} onOpenPayment={open} />);
    fireEvent.change(screen.getByTestId("webhook-diagnostics-search"), { target: { value: "Paiements à comparer" } }); openFinding();
    fireEvent.click(link("pay-b"));
    expect(screen.getByTestId("webhook-diagnostics-search")).toHaveValue("Paiements à comparer");
    expect(screen.getByTestId(`webhook-finding-detail-${state.findings[0].id}`)).toBeVisible();
    expect(JSON.stringify(state.payments)).toBe(before);
  });
  it("opens the actual payment drawer for each side and returns to the same comparison", async () => {
    function Harness() {
      const [id, setId] = useState<string | null>(null);
      return <><WebhookDiagnosticsCard {...props()} onOpenPayment={setId} /><PaymentDetailDrawer paymentId={id} open={id !== null} onOpenChange={(open) => { if (!open) setId(null); }} /></>;
    }
    render(<Harness />); openFinding();
    for (const id of ["pay-a", "pay-b"]) {
      fireEvent.click(link(id));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByRole("heading", { name: `Paiement REC-${id.slice(-1)}` })).toBeInTheDocument();
      expect(repos.payments.observeById).toHaveBeenCalledWith(id);
      fireEvent.click(within(dialog).getByRole("button", { name: /^Fermer$/ }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(screen.getByTestId(`webhook-finding-detail-${state.findings[0].id}`)).toBeVisible();
    }
  });
});
