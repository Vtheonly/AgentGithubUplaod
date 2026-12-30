import { afterAll, afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { Permission } from "../../../core/rbac/permissions";
import { SubjectBehavior } from "../../../infrastructure/mock/subject-behavior";
import { ReportsTab } from "../../../features/dashboard/tabs/reports-tab";

const audit = vi.fn();
const error = vi.fn();
const success = vi.fn();
const permissions = new Set(Object.values(Permission));
const date = "2022-11-10";
const person = { id: "1", code: "P1", firstName: "Samir", lastName: "Exemple", phone: "0555000000" };
const ticket = { category: "supplies", amount: 1000, title: "Papier", submittedAt: date, payee: "Librairie" };
const source = (rows: unknown) => {
  const stream = new SubjectBehavior(rows);
  return { observe: () => stream, observeAll: () => stream, observeSummary: () => stream };
};
const repos = {
  students: source([{ ...person, parentId: "1", enrollmentDate: date, classId: "c", status: "active", level: "primaire", gradeYear: 1 }]),
  parents: source([person]), personnel: source([{ ...person, staffCategory: "teacher", status: "active", salary: 55555 }]),
  classes: source([{ id: "c", name: "Primaire A" }]),
  expenses: source([
    { ...ticket, requestCode: "A", status: "settled", finalSpentAmount: 850 },
    { ...ticket, requestCode: "B", status: "rejected" },
  ]),
  payments: source([{ status: "paid", amount: 2500, receiptNumber: "REC-001", collectedAt: date, category: null, method: "cash" }]),
  installments: source([{ parentId: "1", studentId: "1", amountDue: 1000, amountPaid: 350, amountPending: 0, dueDate: date, label: "Tranche 1" }]),
  attendance: source([{ date, classId: "c", studentId: "1", session: "morning", status: "present" }]),
  debt: source([{ parentId: "1", parentName: "Exemple", outstandingAmount: 650, bucket: "0_30", daysOverdue: 5 }]),
  pricing: source(null), ledger: source([]), subjects: source([]), grades: source([]), audit: { log: audit },
};
vi.mock("../../../app/providers/repository-provider", () => ({ useRepositories: () => repos }));
vi.mock("../../../app/providers/auth-provider", () => ({ useAuth: () => ({ session: { permissions } }) }));
vi.mock("../../../app/providers/toast-provider", () => ({ useToast: () => ({ showError: error, showSuccess: success }) }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  permissions.add(Permission.ViewSalary);
});

afterAll(async () => {
  // Allow the download helpers to release their temporary URLs.
  await new Promise(resolve => setTimeout(resolve, 1050));
  vi.unstubAllGlobals();
});

function mount() {
  const files: Blob[] = [];
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL(file: Blob) { files.push(file); return "blob:report"; }
    static revokeObjectURL() {}
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  render(<MemoryRouter><ReportsTab /></MemoryRouter>);
  return async (name: string) => {
    fireEvent.click(screen.getByRole("button", { name }));
    await waitFor(() => expect(files.length + error.mock.calls.length).toBeGreaterThan(0), { timeout: 20000 });
    expect(error.mock.calls).toEqual([]);
    const file = files.shift()!;
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = reject;
      reader.readAsArrayBuffer(file);
    });
  };
}

it("generates all 15 downloads through the tab, including historical records", async () => {
  const download = mount();
  for (const title of ["Encaissements", "Échéancier des familles", "Dépenses", "Présences et absences",
    "Reste à payer", "Registre des élèves", "Annuaire du personnel"]) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await download(title + " — XLSX"));
    expect(wb.worksheets[0].rowCount).toBeGreaterThan(1);
    if (title === "Dépenses") expect(wb.worksheets[0].getRow(2).values).toEqual(expect.arrayContaining([2000, 850]));
    if (title === "Encaissements") expect(wb.getWorksheet("Par mois")?.getCell("C2").value).toBe(2500);
    if (title === "Présences et absences") expect(wb.worksheets[0].getCell("C2").value).toBe("Primaire A");
    const pdf = await PDFDocument.load(await download(title + " — PDF"));
    expect(pdf.getPageCount()).toBeGreaterThan(0);
  }
  const full = new ExcelJS.Workbook();
  await full.xlsx.load(await download("Exporter le classeur"));
  expect(full.worksheets).toHaveLength(13);
  expect(success).toHaveBeenCalledTimes(15);
  expect(audit).toHaveBeenCalledTimes(15);
}, 45000);

it("blocks empty and reversed periods, preserves current registers and hides salaries", async () => {
  permissions.delete(Permission.ViewSalary);
  const download = mount();
  fireEvent.change(screen.getByLabelText("Du"), { target: { value: "2026-01-01" } });
  expect(screen.getByRole("button", { name: "Encaissements — PDF" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Au"), { target: { value: "2025-01-01" } });
  expect(screen.getByRole("alert")).toBeInTheDocument();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await download("Annuaire du personnel — XLSX"));
  expect(wb.worksheets[0].getRow(2).values).not.toContain(55555);
  fireEvent.click(screen.getByText("Tout l’historique"));
  expect(screen.getByRole("button", { name: "Encaissements — PDF" })).toBeEnabled();
});

it("never advertises an incomplete workbook as a successful download", async () => {
  mount();
  const refresh = vi.fn().mockRejectedValue(new Error("offline"));
  Object.assign(repos.students, { refresh });
  try {
    fireEvent.click(screen.getByRole("button", { name: "Exporter le classeur" }));
    await waitFor(() => expect(error).toHaveBeenCalled());
    expect(success).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  } finally {
    Reflect.deleteProperty(repos.students, "refresh");
  }
});

it("uses the desktop save picker and never logs a canceled file", async () => {
  const saveFile = vi.fn()
    .mockResolvedValueOnce({ saved: false, canceled: true })
    .mockResolvedValueOnce({ saved: true, path: "/reports/eleves.pdf" });
  vi.stubGlobal("elImtiyazDesktop", { saveFile });
  mount();
  const button = screen.getByRole("button", { name: "Registre des élèves — PDF" });
  fireEvent.click(button);
  await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1));
  expect(success).not.toHaveBeenCalled();
  expect(audit).not.toHaveBeenCalled();
  fireEvent.click(button);
  await waitFor(() => expect(success).toHaveBeenCalledWith("Fichier enregistré", "/reports/eleves.pdf"));
  expect(audit).toHaveBeenCalledTimes(1);
});
