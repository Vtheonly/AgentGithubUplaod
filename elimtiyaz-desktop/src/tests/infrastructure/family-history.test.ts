import { it, expect } from "vitest";
import {
  familyHistory,
  receiptDate,
  type HistorySource,
} from "../../domain/calc/payment/family-history";
import { generateHistoryPdf } from "../../infrastructure/receipt-pdf/history";
import { extractText } from "../_helpers/pdf-text";
import { flowDocument } from "../../infrastructure/receipt-pdf/flow-table";
const p = {
  id: "p",
  parentId: "f",
  amount: 50000,
  collectedAt: "2026-09-01T10:00:00Z",
  status: "paid",
  method: "cash",
  receiptNumber: "REC-008",
  academicYearId: "new",
};
const i = {
  parentId: "f",
  id: "i",
  studentId: "a",
  category: "tuition",
  label: "Tranche 1",
  academicYearId: "new",
  amountDue: 40000,
  amountPaid: 30000,
  amountPending: 5000,
  dueDate: "2026-09-15",
};
const parts = [
  {
    id: "x",
    paymentId: "p",
    installmentId: "i",
    allocatedAmount: 30000,
    academicYearId: "old",
  },
  { id: "y", paymentId: "p", installmentId: "j", allocatedAmount: 20000 },
];
const source = {
  parentId: "f",
  students: [
    { id: "a", parentId: "f", firstName: "Amel" },
    { id: "b", parentId: "f", firstName: "Samir" },
  ],
  years: [
    { id: "new", code: "2026-2027" },
    { id: "old", code: "2025-2026" },
  ],
  payments: [p, { ...p, id: "foreign", parentId: "other" }],
  ledger: [],
  installments: [i, { ...i, id: "j", studentId: "b", category: "transport" }],
  allocations: new Map([["p", parts]]),
} as unknown as HistorySource;
it("intersects filters on one allocation, including frozen settlement year", () => {
  const h = familyHistory(source, {
    children: ["a"],
    years: ["old"],
    from: "2026-09-01",
    to: "2026-09-01",
    services: ["tuition"],
    installments: ["i"],
    payments: ["p"],
  });
  expect(h.totals.paid).toBe(30000);
  expect(h.installments.map((x) => x.id)).toEqual(["i"]);
  expect(
    familyHistory(source, { children: ["a"], services: ["transport"] })
      .transactions,
  ).toHaveLength(0);
  expect(familyHistory(source).totals.paid).toBe(50000);
  expect(receiptDate("2026-09-15")).toBe("15/09/2026");
  expect(() =>
    familyHistory(source, { from: "2026-10-01", to: "2025-01-02" }),
  ).toThrow();
});
it("keeps unmatched money out of child totals and never counts cancelled receipts", () => {
  const data = {
    ...source,
    allocations: new Map([["p", source.allocations.get("p")!.slice(0, 1)]]),
    payments: ["paid", "cancelled", "pending", "refunded"].map((s, j) => ({
      ...source.payments[0],
      status: s,
      id: j ? "p" + j : "p",
    })),
  } as HistorySource;
  const h = familyHistory(data);
  expect(h.totals).toEqual({ paid: 50000, pending: 50000, refunded: 50000 });
  expect(h.transactions[0].mismatch).toBe(true);
  expect(h.students[0].id).toBeNull();
});
it("prints only selected child details and the pending-aware current remainder", async () => {
  const text = await extractText(
    await generateHistoryPdf(
      source,
      { children: ["a"], detail: "audit" },
      "Test",
    ),
  );
  expect(text).toContain("Amel");
  expect(text).not.toContain("Samir");
  expect(text).toContain("5 000");
  expect(text).toContain("2025-2026");
  expect(text).not.toContain("50 000");
  await expect(
    generateHistoryPdf(source, { payments: ["unknown"] }, "Test"),
  ).rejects.toThrow();
});
it("paginates inside oversized cells without losing the end of the token", async () => {
  const pdf = await flowDocument("01/09/2026");
  pdf.table(
    "Journal",
    [{ title: "Libellé" }, { title: "Montant", numeric: true }],
    [["W".repeat(4200) + "FIN", "220 000"]],
  );
  const text = await extractText(await pdf.finish());
  expect(text.match(/W/g)).toHaveLength(4200);
  expect(text).toContain("FIN");
  expect(text.match(/Libellé/g)!.length).toBeGreaterThan(1);
});
