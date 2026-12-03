import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { WebhookDiagnosticsCard } from "../../../features/financials/webhook-diagnostics-card";
import type { WebhookDiagnosticFinding } from "../../../domain/calc/payment/webhook-diagnostics";
import { paymentConflictEvidenceHash, type PaymentConflictReview } from "../../../domain/repository/payment-conflict-review-repository";

const state = vi.hoisted(() => ({ findings: [] as WebhookDiagnosticFinding[] }));
vi.mock("../../../domain/calc/payment/webhook-diagnostics", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../domain/calc/payment/webhook-diagnostics")>();
  return {
    ...actual,
    runWebhookDiagnostics: () => {
      const report = actual.runWebhookDiagnostics({ payments: [], installments: [], ledgerEntries: [], allocations: [], debtSummaries: [], parents: [], students: [] });
      const counts = { ...report.counts };
      for (const key of Object.keys(counts) as (keyof typeof counts)[]) counts[key] = 0;
      for (const finding of state.findings) counts[finding.category]++;
      return { ...report, findings: state.findings, counts };
    },
  };
});

function finding(category: WebhookDiagnosticFinding["category"], id: string): WebhookDiagnosticFinding {
  return { id, category, severity: "warning", parentId: null, parentName: null, amount: 1000, currency: "DZD", recordIds: {}, sourceRefs: [], title: "Paiement à examiner", explanation: "Le montant ne correspond pas au reçu.", evidence: [], calculation: null, suggestedSteps: ["Comparer le reçu au relevé de caisse."] };
}
const props = { payments: [], installments: [], ledgerEntries: [], paymentAllocations: [], debtSummaries: [], parents: [], students: [], onOpenParent: vi.fn() };
afterEach(cleanup);

describe("T-613 — truthful Auditor summary", () => {
  it("reviewing an unverified finding must not erase a different actionable mismatch", () => {
    const uncertain = finding("unverified", "unverified:conflict:uncertain");
    state.findings = [uncertain, finding("confirmed_mismatch", "confirmed_mismatch:amount")];
    const review: PaymentConflictReview = { id: "review", tenantId: "tenant", findingKey: uncertain.id, origin: "auditor", conflictClass: "insufficient_information", resolution: "deferred", evidenceHash: paymentConflictEvidenceHash(uncertain), paymentIds: [], note: null, resolvedBy: null, resolvedByName: null, resolvedAt: "2026-12-03", updatedAt: "2026-12-03" };
    render(<WebhookDiagnosticsCard {...props} conflictReviews={[review]} />);
    expect(screen.getByTestId("webhook-diagnostics-actionable-count")).toHaveTextContent("1 constat(s) à examiner");
  });

  it("missing evidence is shown as a verification limit, not a clean bill of health", () => {
    state.findings = [finding("unverified", "unverified:unknown")];
    render(<WebhookDiagnosticsCard {...props} />);
    expect(screen.getByTestId("webhook-diagnostics-actionable-count")).toHaveTextContent("1 constat(s) non vérifiable(s)");
  });

  it("generated import receipt identifiers stay in support details", () => {
    const f = finding("confirmed_mismatch", "confirmed_mismatch:receipt");
    state.findings = [{ ...f, recordIds: { receiptNumber: "IMP-9d8e7f6a-student-V1" } }];
    render(<WebhookDiagnosticsCard {...props} />);
    expect(screen.queryByText(/reçu IMP-/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId(`webhook-finding-evidence-${f.id}`));
    expect(screen.getByTestId(`webhook-finding-support-${f.id}`)).toHaveTextContent("IMP-9d8e7f6a-student-V1");
  });
});
