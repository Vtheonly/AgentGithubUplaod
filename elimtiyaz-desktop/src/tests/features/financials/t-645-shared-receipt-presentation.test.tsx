import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { WebhookDiagnosticsCard } from "../../../features/financials/webhook-diagnostics-card";
import { runWebhookDiagnostics } from "../../../domain/calc/payment/webhook-diagnostics";
import { paymentConflictEvidenceHash, type PaymentConflictReview } from "../../../domain/repository/payment-conflict-review-repository";
import type { Payment } from "../../../domain/model/payment";
import type { Student } from "../../../domain/model/student";
import type { Parent } from "../../../domain/model/parent";

const rawIds = ["payment-internal-a", "payment-internal-b", "student-internal", "family-internal"];
const parents = [{ id: rawIds[3], firstName: "Amina", lastName: "Benali", displayName: "Famille Benali" }] as Parent[];
const students = [{ id: rawIds[2], parentId: rawIds[3], firstName: "Lina", lastName: "Benali", displayName: "Lina Benali" }] as Student[];
function fixture(receiptNumber = "IMP-source-internal") {
  const payments: Payment[] = [0, 1].map((i) => ({
    id: rawIds[i], tenantId: "local-test", parentId: rawIds[3], studentId: rawIds[2], receiptNumber,
    amount: 50000, method: i === 0 ? "cash" : "transfer", status: i === 0 ? "paid" : "pending_clearance",
    category: "tuition", installmentId: null, proofUrl: null, notes: null, collectedBy: "reviewer-internal",
    collectedAt: "2020-06-15T10:30:00.000Z", createdAt: "2020-06-15", updatedAt: "2020-06-15",
  }));
  return { payments, installments: [], ledgerEntries: [], paymentAllocations: [], debtSummaries: [], parents, students, onOpenParent: vi.fn() };
}
function original(props: ReturnType<typeof fixture>) {
  return runWebhookDiagnostics({ ...props, allocations: [], now: "2026-12-09T12:00:00.000Z" }).findings.find((f) => f.id.startsWith("duplicate_event:dup-receipt:"))!;
}
function open(id: string) { fireEvent.click(screen.getByTestId(`webhook-finding-evidence-${id}`)); }
function clerkText(id: string) {
  const body = screen.getByTestId(`webhook-finding-${id}`).closest("tbody")!.cloneNode(true) as HTMLElement;
  body.querySelectorAll("details").forEach((details) => details.remove());
  return (body.textContent ?? "").replace(/\s/g, " ");
}
afterEach(cleanup);

describe("T-645 / AUDIT-515 — shared receipt clerk presentation", () => {
  it.each(["IMP-source-internal", "REC-2026-000317"])("keeps %s and internal identifiers out of primary and expanded clerk text", (receipt) => {
    const props = fixture(receipt); const f = original(props);
    render(<WebhookDiagnosticsCard {...props} />); open(f.id);
    const text = clerkText(f.id);
    for (const raw of [...rawIds, receipt, "cash", "pending_clearance", "createdAt"]) expect(text).not.toContain(raw);
    expect(text).toContain("Référence de reçu partagée par 2 paiements");
    expect(text).toContain("Lina Benali");
    expect(text).toContain("Famille Benali");
    expect(text).toContain("Espèces"); expect(text).toContain("Virement");
    expect(text).toContain("Payé"); expect(text).toContain("En cours d'encaissement");
    expect(text).toContain("15/06/2020"); expect(text).toContain("50 000"); expect(text).toContain("100 000");
  });

  it("retains original technical evidence in the closed support section", () => {
    const props = fixture(); const f = original(props);
    render(<WebhookDiagnosticsCard {...props} />); open(f.id);
    const support = screen.getByTestId(`webhook-finding-support-${f.id}`);
    expect(support).not.toHaveAttribute("open");
    expect(support.textContent).toContain(f.explanation);
    expect(support).toHaveTextContent("IMP-source-internal");
    for (const id of rawIds.slice(0, 2)) expect(support).toHaveTextContent(id);
    expect(support).toHaveTextContent("cash");
    expect(support).toHaveTextContent("pending_clearance");
  });

  it("saves the original finding and evidence fingerprint, never the display projection", async () => {
    const props = fixture(); const f = original(props); const before = JSON.stringify(props);
    const save = vi.fn().mockResolvedValue(true);
    render(<WebhookDiagnosticsCard {...props} onResolveConflictFinding={save} />); open(f.id);
    fireEvent.change(screen.getByLabelText("Décision d'examen"), { target: { value: "deferred" } });
    fireEvent.click(screen.getByTestId(`webhook-finding-save-${f.id}`));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][0]).toEqual(f);
    expect(paymentConflictEvidenceHash(save.mock.calls[0][0])).toBe(paymentConflictEvidenceHash(f));
    expect(JSON.stringify(props)).toBe(before);
  });

  it("honors a review saved before the new presentation", () => {
    const props = fixture(); const f = original(props);
    const review: PaymentConflictReview = { id: "review-local", tenantId: "local-test", findingKey: f.id, origin: "auditor", conflictClass: f.category, resolution: "deferred", evidenceHash: paymentConflictEvidenceHash(f), paymentIds: rawIds.slice(0, 2), note: null, resolvedBy: null, resolvedByName: null, resolvedAt: "2026-12-09", updatedAt: "2026-12-09" };
    render(<WebhookDiagnosticsCard {...props} conflictReviews={[review]} />);
    expect(screen.queryByTestId(`webhook-finding-${f.id}`)).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("webhook-diagnostics-show-reviewed"));
    expect(screen.getByTestId(`webhook-finding-${f.id}`)).toHaveTextContent("Référence de reçu partagée par 2 paiements");
  });

  it("searches the visible title and pupil name while retaining receipt lookup", () => {
    const props = fixture(); const f = original(props);
    render(<WebhookDiagnosticsCard {...props} />);
    for (const query of ["Référence de reçu partagée", "Lina Benali", "IMP-source-internal"]) {
      fireEvent.change(screen.getByTestId("webhook-diagnostics-search"), { target: { value: query } });
      expect(screen.getByTestId(`webhook-finding-${f.id}`)).toBeInTheDocument();
    }
  });

  it("labels each payment with its own pupil and family, including cross-family references", () => {
    const props = fixture();
    props.payments[1] = { ...props.payments[1], parentId: "other-family-internal", studentId: "other-student-internal" };
    props.parents = [...parents, { ...parents[0], id: "other-family-internal", displayName: "Famille Amrani" }];
    props.students = [...students, { ...students[0], id: "other-student-internal", parentId: "other-family-internal", displayName: "Yanis Amrani" }];
    const f = original(props);
    render(<WebhookDiagnosticsCard {...props} />); open(f.id);
    const text = clerkText(f.id);
    expect(text).toContain("Versement 1 — Lina Benali · Famille Benali");
    expect(text).toContain("Versement 2 — Yanis Amrani · Famille Amrani");
    expect(text).not.toContain("other-family-internal"); expect(text).not.toContain("other-student-internal");
  });

  it("labels a missing payment category honestly", () => {
    const props = fixture(); props.payments[0] = { ...props.payments[0], category: null };
    const f = original(props);
    render(<WebhookDiagnosticsCard {...props} />); open(f.id);
    expect(clerkText(f.id)).toContain("Service non renseigné");
    expect(clerkText(f.id)).not.toContain("null");
  });

  it("uses honest missing-name labels without substituting internal identifiers", () => {
    const props = { ...fixture(), students: [], parents: [] }; const f = original(props);
    render(<WebhookDiagnosticsCard {...props} />); open(f.id);
    const text = clerkText(f.id);
    expect(text).toContain("Élève non renseigné"); expect(text).toContain("Famille non renseignée");
    for (const id of rawIds) expect(text).not.toContain(id);
  });
});
