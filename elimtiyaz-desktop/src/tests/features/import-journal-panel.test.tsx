import "fake-indexeddb/auto";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import type { Session } from "../../core/rbac/session";
import { Permission } from "../../core/rbac/permissions";
import { MockPaymentConflictReviewRepository } from "../../infrastructure/mock/repositories/payment-conflict-review-repository";
import { analyzeImportPaymentConflicts } from "../../infrastructure/excel/import-engine/payment-conflict-preview";
import { startJournal, recordJournal, decisionHistory } from "../../infrastructure/excel/import-engine/import-journal";
import { ImportJournalPanel } from "../../features/crm/import-journal-panel";

const repos = {
  paymentConflictReviews: new MockPaymentConflictReviewRepository(),
  audit: { log: vi.fn(async () => ({ok: true})) },
};
vi.mock("../../app/providers/repository-provider", () => ({useRepositories: () => repos}));

const session = { tenantId: "school", userId: "worker", displayName: "Test", permissions: new Set([Permission.CollectPayment]) } as unknown as Session;
async function fixture() {
  const run = await startJournal(crypto.randomUUID(), "etat.xlsx", new Uint8Array([1]));
  const report = analyzeImportPaymentConflicts({
    records: [20000,30000].map((v2,i) => ({ sheet:"ETAT", rowIndex:i+2,
      record: { nom:"BENALI AMINE", classe:"1AP", niveau:"PRIM", nem:"0550000000", v2 } })),
    parents: [], students: [], existingPayments: [], installments: [], sourceFile: run.file,
  });
  await recordJournal({ ...run, status:"Suspendu" }, {report, issues:[]});
  return run;
}

it("retains revisions through restart without changing either source amount", async () => {
  const run = await fixture();
  const view = () => render(<ImportJournalPanel session={session} scope={run.scope} current={run.id} />);
  const ui = view();
  fireEvent.click(await screen.findByText(/Journal des imports/));
  const decision = await screen.findByLabelText("Décision");
  const save = screen.getByRole("button", {name:"Enregistrer la décision"});
  for (const value of ["À vérifier", "Fausse alerte"]) {
    fireEvent.change(decision, {target:{value}});
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Justification"), {target:{value:"preuve papier"}});
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Décision enregistrée."));
    await waitFor(() => expect(decision).toHaveValue(""));
  }
  const revisions = await decisionHistory(run);
  expect(revisions.map(r => r.resolution)).toEqual(["deferred","reviewed"]);
  expect(revisions[0].evidenceHash).toBe(revisions[1].evidenceHash);
  expect(repos.audit.log).toHaveBeenCalledTimes(2);
  ui.unmount();
  repos.paymentConflictReviews = new MockPaymentConflictReviewRepository();
  const next = view();
  fireEvent.click(await screen.findByText(/Journal des imports/));
  expect(await screen.findByText(/Fausse alerte — preuve papier · Test/)).toBeInTheDocument();
  expect(screen.getByText(/ligne 3/)).toHaveTextContent(/30.*20|20.*30/);
  next.unmount();
});

it("keeps review read-only for staff without payment permission", async () => {
  const run = await fixture();
  const ui = render(<ImportJournalPanel session={{...session, permissions:new Set()}} scope={run.scope} current={run.id} />);
  fireEvent.click(await screen.findByText(/Journal des imports/));
  await screen.findByLabelText("Filtrer les alertes");
  expect(screen.queryByLabelText("Décision")).toBeNull();
  ui.unmount();
});
