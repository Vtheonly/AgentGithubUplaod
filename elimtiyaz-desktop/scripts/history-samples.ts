import { writeFileSync, mkdirSync } from "node:fs";
import { generateHistoryPdf } from "../src/infrastructure/receipt-pdf/history";
import type {
  HistorySource,
  HistoryFilters,
} from "../src/domain/calc/payment/family-history";
import type {
  Payment,
  Installment,
  PaymentAllocation,
} from "../src/domain/model/payment";
import type { LedgerEntry } from "../src/domain/model/ledger";
import { computeParentSummary } from "../src/domain/calc/ledger/balance";
const dir = process.argv[2] || "samples";
mkdirSync(dir, { recursive: true });
const parentId = "demo";
const students = ["Inès", "Yanis"].map((firstName, j) => ({
  id: "s" + j,
  parentId,
  firstName,
  lastName: "Bensaïd",
  gradeLevel: "4am",
}));
const years = [
  { id: "a", code: "2025-2026" },
  { id: "b", code: "2026-2027", isCurrent: true },
];
const installment = (
  id: string,
  studentId: string,
  academicYearId: string,
  amountDue: number,
  amountPaid: number,
  amountPending = 0,
): Installment => ({
  id,
  studentId,
  academicYearId,
  parentId,
  amountDue,
  amountPaid,
  amountPending,
  category: "tuition",
  label: "Tranche 1",
  trancheNumber: 1,
  dueDate: academicYearId === "a" ? "2025-09-15" : "2026-09-15",
  paidDate: null,
  status: amountPaid === amountDue ? "paid" : "partial",
});
const first = installment("i", "s0", "a", 45000, 45000);
const payment = (
  j: number,
  amount: number,
  extra: Partial<Payment> = {},
): Payment => ({
  id: "p" + j,
  tenantId: "t",
  parentId,
  studentId: null,
  amount,
  method: "cash",
  status: "paid",
  category: null,
  receiptNumber: "REC-" + String(j + 1).padStart(5, "0"),
  collectedAt: new Date(Date.UTC(2025, 8, 2 + j, 9, 15)).toISOString(),
  installmentId: null,
  proofUrl: null,
  notes: null,
  collectedBy: "demo",
  createdAt: "",
  updatedAt: "",
  ...extra,
});
const part = (
  j: number,
  i: Installment,
  allocatedAmount: number,
): PaymentAllocation => ({
  paymentId: "p" + j,
  installmentId: i.id,
  category: i.category,
  id: "a" + j + i.id,
  chargeId: null,
  allocatedAmount,
  label: i.label,
  createdAt: "",
});
const base = {
  parentId,
  students,
  years,
  installments: [first],
  payments: [payment(0, 45000)],
  allocations: new Map([["p0", [part(0, first, 45000)]]]),
  ledger: [],
} as unknown as HistorySource;
async function save(name: string, data: HistorySource, f: HistoryFilters = {}) {
  const bytes = await generateHistoryPdf(
    data,
    f,
    "Famille Bensaïd   /   DEMO-024",
    true,
  );
  writeFileSync(dir + "/" + name + ".pdf", bytes);
}
async function run() {
  await save("Simple", base);
  const bus = {
    ...installment("bus", "s1", "b", 20000, 12000, 3000),
    category: "transport" as const,
    label: "Circuit centre-ville",
  };
  const tuition = installment("new", "s0", "b", 90000, 90000);
  const payments = [
    payment(0, 45000),
    payment(366, 62000, {
      method: "transfer",
      transferReference: "VIR-2026-753",
      transferSourceBank: "Banque exemple",
    }),
    payment(368, 3000, {
      status: "pending",
      method: "check",
      checkNumber: "CH-0042",
    }),
    payment(371, 45000, {
      expectedAmount: 40000,
      excessAmount: 5000,
      excessRemark: "Avance conservée",
    }),
    payment(372, 2500, {
      status: "refunded",
      studentId: "s1",
      category: "books",
      academicYearId: "b",
    }),
  ];
  const allocations = new Map([
    ["p0", [part(0, first, 45000)]],
    ["p366", [part(366, tuition, 50000), part(366, bus, 12000)]],
    ["p368", [part(368, bus, 3000)]],
    [
      "p371",
      [
        part(371, tuition, 40000),
        {
          ...part(371, tuition, 5000),
          id: "credit",
          installmentId: null,
          category: "parent_credit" as const,
          label: "Crédit familial",
          academicYearId: "b",
        },
      ],
    ],
  ]);
  const ledger: LedgerEntry[] = [];
  function entry(
    type: LedgerEntry["type"],
    amount: number,
    description: string,
    i: Installment,
    extra: Partial<LedgerEntry> = {},
  ) {
    ledger.push({
      id: "l" + ledger.length,
      tenantId: "t",
      parentId,
      studentId: i.studentId,
      accountId: "parent:demo:category:" + i.category,
      category: i.category,
      amount,
      type,
      sourceType: "manual_entry",
      sourceId: "",
      method: null,
      receiptNumber: null,
      paymentStatus: null,
      reversesId: null,
      description,
      actorName: "Caisse",
      actorId: "",
      at: i.dueDate,
      metadata: {
        academicYear: i.academicYearId === "a" ? "2025-2026" : "2026-2027",
      },
      ...extra,
    });
  }
  entry("charge", 45000, "Première tranche 2025-2026", first);
  entry("payment", -45000, "Scolarité", first, {
    receiptNumber: "REC-00001",
    paymentStatus: "paid",
  });
  entry("charge", 100000, "Première tranche 2026-2027", tuition);
  entry(
    "adjustment",
    -10000,
    "Réduction négociée sur la première tranche",
    tuition,
  );
  entry("charge", 20000, "Transport du premier trimestre", bus);
  entry("adjustment", -1000, "Avoir saisi en double", bus);
  entry("reversal", 1000, "Correction du doublon", bus, { reversesId: "l5" });
  for (const p of payments.slice(1)) {
    for (const a of allocations.get(p.id) ?? [
      { category: "books" as const, allocatedAmount: 2500 },
    ]) {
      const i =
        a.category === "tuition"
          ? tuition
          : a.category === "transport"
            ? bus
            : {
                ...bus,
                category: a.category!,
                studentId: a.category === "books" ? "s1" : null,
              };
      entry("payment", -a.allocatedAmount, "Versement", i, {
        receiptNumber: p.receiptNumber,
        paymentStatus: p.status,
        at: p.collectedAt,
      });
      if (p.status === "refunded")
        entry("refund", 2500, "Livres retournés", i, {
          at: p.collectedAt,
          receiptNumber: p.receiptNumber,
        });
    }
  }
  const summary = computeParentSummary(ledger, parentId, "Famille Bensaïd");
  const data = {
    ...base,
    installments: [first, tuition, bus],
    payments,
    allocations,
    ledger,
    profile: {
      ...summary,
      totalDue: summary.totalCharged + summary.totalAdjusted,
      totalPaid: summary.totalPaid,
    },
    pricing: {
      tuitionByGradeLevel: {
        "4am": { annualAmount: 250000, installments: [100000, 75000, 75000] },
      },
      transportByDestination: {},
      discounts: [
        {
          isActive: true,
          amount: 5000,
          label: "Fratrie",
          discountCode: "sibling_fixed",
        },
      ],
      additionalServices: [],
      complementaryServices: [],
    },
  } as unknown as HistorySource;
  await save("Famille", data, { detail: "audit" });
  await save("Selection", data, {
    children: ["s1"],
    years: ["b"],
    services: ["transport"],
    from: "2026-09-01",
    to: "2026-09-30",
  });
  await save("Synthese", data, {
    detail: "summary",
    payments: ["p366", "p371"],
  });
  const many = Array.from({ length: 240 }, (_, j) =>
    payment(j, 1000, {
      studentId: "s0",
      academicYearId: "a",
      category: "tuition",
      installmentId: "i",
      notes:
        j === 140 ? "Référence exceptionnelle " + "ABCD".repeat(480) : null,
    }),
  );
  await save(
    "Volume",
    {
      ...base,
      students: [
        {
          ...base.students[0],
          firstName: "Inès Marie-Louise Nour El Houda",
          lastName: "Bensaïd-El-Mansouri",
        },
      ],
      payments: many,
      allocations: new Map(many.map((p, j) => [p.id, [part(j, first, 1000)]])),
      installments: [{ ...first, amountDue: 240000, amountPaid: 240000 }],
    },
    { detail: "audit" },
  );
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
