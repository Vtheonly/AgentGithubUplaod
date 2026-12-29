import { it, vi, expect } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { HistoryExport } from "../../../features/financials/history-export";
import type { Parent } from "../../../domain/model/parent";
import { extractText } from "../../_helpers/pdf-text";

const { download, repos } = vi.hoisted(() => {
  const observable = (value: unknown) => () => ({
    get: () => value,
    subscribe: () => () => {},
  });
  const kids = ["Inès", "Yanis"].map((firstName, j) => ({
    parentId: "f",
    id: "s" + j,
    firstName,
  }));
  const payments = kids.map((k, j) => ({
    id: "p" + j,
    parentId: "f",
    studentId: k.id,
    amount: j ? 4000 : 9000,
    method: "cash",
    status: "paid",
    collectedAt: "2026-09-15T10:00:00Z",
    receiptNumber: "REC-00" + j,
    category: "tuition",
  }));
  return {
    download: vi.fn(),
    repos: {
      payments: { observeByParent: observable(payments) },
      students: { observeByParent: observable(kids) },
      installments: { observeByParent: observable([]) },
      ledger: { observeByParent: observable([]) },
      pricing: { observe: observable(null) },
      debt: { observeParentProfile: observable(null) },
      academicYears: { observeAll: observable([]) },
    },
  };
});
vi.mock("../../../app/providers/repository-provider", () => ({
  useRepositories: () => repos,
}));
vi.mock("../../../app/providers/toast-provider", () => ({
  useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }),
}));
vi.mock("../../../infrastructure/receipt-pdf", () => ({
  downloadPdf: download,
}));
it("exports a child selection from the actual form and supports reset", async () => {
  render(
    <HistoryExport
      parent={{ id: "f", firstName: "Nadia", code: "TEST" } as Parent}
    />,
  );
  const button = await screen.findByText("Télécharger l’historique PDF");
  fireEvent.click(screen.getByLabelText("Yanis"));
  fireEvent.click(button);
  await waitFor(() => expect(download).toHaveBeenCalledTimes(1), {
    timeout: 5000,
  });
  const text = await extractText(download.mock.calls[0][0]);
  expect(text).toContain("Yanis");
  expect(text).not.toContain("Inès");
  expect(text).toContain("4 000");
  fireEvent.click(screen.getByText("Réinitialiser"));
  expect((screen.getByLabelText("Yanis") as HTMLInputElement).checked).toBe(
    false,
  );
  cleanup();
});
