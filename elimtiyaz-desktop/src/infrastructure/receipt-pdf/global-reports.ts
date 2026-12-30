import { disbursedAmount, expenseSummary } from "../../domain/calc/expense-summary";
import { monthlyRevenue, selectRevenuePayments } from "../../domain/calc/payment/revenue-report";
import type { ReportSpec } from "./report-document";
import { flowDocument } from "./flow-table";
import { dzdPdf } from "./shared";
import type { Payment } from "../../domain/model/payment";
import type { Student } from "../../domain/model/student";
import type { Personnel } from "../../domain/model/personnel";
import type { Expense } from "../../domain/model/expense";
import {
  PAYMENT_METHOD_LABELS_FR,
  paymentCategoryLabelFr,
  AGING_BUCKET_LABELS_FR,
} from "../../domain/model/payment";
import { STUDENT_STATUS_LABELS_FR, LEVEL_LABELS_FR } from "../../domain/model/student";
import { STAFF_CATEGORY_LABELS_FR, PERSONNEL_STATUS_LABELS_FR } from "../../domain/model/personnel";
import { EXPENSE_STATUS_LABELS_FR } from "../../domain/model/expense";

// Use the receipt layout engine for measured columns, repeated headings
// and native Arabic shaping in the desktop renderer.
export async function generateRegisterPdf(spec: ReportSpec) {
  const doc = await flowDocument(new Date().toLocaleDateString("fr-FR"), false, "report");
  doc.paragraph(spec.title, 15, true);
  for (const [label, value] of spec.meta) doc.paragraph(label + " : " + value, 10);
  for (const section of spec.sections) {
    const table = section.table;
    if (table) {
      doc.table(section.heading, table.columns.map((title, i) => ({
        title, weight: table.widths?.[i],
        minWidth: /^(Date|Inscrit le|Échéance)$/.test(title) ? 60
          : /^(Code|Reçu|Code élève)$/.test(title) ? 90 : undefined,
        numeric: /DZD|^Demandé$|^Décaissé$/.test(title),
      })), table.rows.map(row => row.map(value => String(value ?? ""))));
    }
    if (section.note) doc.paragraph(section.note, 9, false, doc.muted);
  }
  if (spec.footnote) doc.paragraph(spec.footnote, 9, false, doc.muted);
  return doc.finish();
}

const dzd = (n: number) => dzdPdf(n);
const lbl = (map: Record<string, string>, key: string | null | undefined): string =>
  (key != null && map[key]) || "—";
const isoDate = (v: string | null | undefined): string => (v ? v.slice(0, 10) : "");

/* ------------------------------------------------------------------ */
/*  1. Revenue report (PDF twin of exportRevenueReport)                */
/* ------------------------------------------------------------------ */

export async function generateRevenueReportPdf(
  payments: readonly Payment[],
  options: { from: string; to: string },
): Promise<Uint8Array> {
  // T-580: the labeled period IS the filter (the v2.3 report contract —
  // "complete, detailed tables matching the applied UI filters; the filter
  // set is printed on the report header"). The old generator printed a
  // "Période: from → to" label over the WHOLE unfiltered corpus — the
  // label lied about every number under it. Rows shown = payments
  // collected INSIDE [from, to], inclusive, date-part compared (the
  // collectedAt ISO timestamp's calendar day).
  const paid = selectRevenuePayments(payments, options);
  const total = paid.reduce((s, p) => s + p.amount, 0);

  const byMethod = new Map<string, { count: number; total: number }>();
  const byCategory = new Map<Payment["category"], { count: number; total: number }>();
  for (const p of paid) {
    const m = byMethod.get(p.method) ?? { count: 0, total: 0 };
    m.count += 1;
    m.total += p.amount;
    byMethod.set(p.method, m);
    // ADR-023: null = multi-service — its own bucket.
    const catKey = p.category;
    const c = byCategory.get(catKey) ?? { count: 0, total: 0 };
    c.count += 1;
    c.total += p.amount;
    byCategory.set(catKey, c);
  }

  const sorted = [...paid].sort(
    (a, b) => new Date(b.collectedAt).getTime() - new Date(a.collectedAt).getTime(),
  );

  const spec: ReportSpec = {
    title: "RAPPORT DE REVENUS",
    meta: [
      ["Période", `${options.from} au ${options.to}`],
      ["Paiements encaissés", `${paid.length}`],
      ["Total encaissé", `${dzd(total)} DZD`],
    ],
    sections: [
      {
        heading: "Encaissements mensuels",
        table: {
          columns: ["Mois", "Nombre", "Total (DZD)"],
          rows: monthlyRevenue(paid).map(m => [m.month, String(m.count), dzd(m.total)]),
        },
      },
      {
        heading: "Répartition par méthode",
        table:
          byMethod.size > 0
            ? {
                columns: ["Méthode", "Nombre", "Total (DZD)"],
                widths: [2.6, 1, 1.6],
                rows: Array.from(byMethod.entries()).map(([k, v]) => [
                  lbl(PAYMENT_METHOD_LABELS_FR, k),
                  String(v.count),
                  dzd(v.total),
                ]),
              }
            : undefined,
      },
      {
        heading: "Répartition par catégorie",
        table:
          byCategory.size > 0
            ? {
                columns: ["Catégorie", "Nombre", "Total (DZD)"],
                widths: [2.6, 1, 1.6],
                rows: Array.from(byCategory.entries()).map(([k, v]) => [
                  paymentCategoryLabelFr(k),
                  String(v.count),
                  dzd(v.total),
                ]),
              }
            : undefined,
      },
      {
        heading: "Transactions",
        table: {
          columns: ["Date", "Reçu", "Méthode", "Catégorie", "Montant (DZD)"],
          widths: [1.1, 1.8, 1.2, 1.4, 1.2],
          rows: sorted.map((p) => [
            isoDate(p.collectedAt),
            p.receiptNumber,
            lbl(PAYMENT_METHOD_LABELS_FR, p.method),
            paymentCategoryLabelFr(p.category),
            dzd(p.amount),
          ]),
        },
        note: "Statut 'Payé' uniquement — les chèques en attente et les remboursements sont exclus des revenus.",
      },
    ],

  };
  return generateRegisterPdf(spec);
}

/* ------------------------------------------------------------------ */
/*  2. Outstanding debt report (PDF twin of exportOutstandingDebtReport) */
/* ------------------------------------------------------------------ */

export interface GlobalDebtRow {
  readonly parentCode: string;
  readonly parentName: string;
  readonly parentPhone: string;
  readonly bucket: string;
  readonly daysOverdue: number;
  readonly outstandingAmount: number;
}

export async function generateOutstandingDebtReportPdf(rows: readonly GlobalDebtRow[]): Promise<Uint8Array> {
  const total = rows.reduce((s, r) => s + r.outstandingAmount, 0);
  const byBucket = new Map<string, { amount: number; count: number }>();
  for (const r of rows) {
    const b = byBucket.get(r.bucket) ?? { amount: 0, count: 0 };
    b.amount += r.outstandingAmount;
    b.count += 1;
    byBucket.set(r.bucket, b);
  }
  const sorted = [...rows].sort((a, b) => b.outstandingAmount - a.outstandingAmount);

  const spec: ReportSpec = {
    title: "RESTE A PAYER PAR ANCIENNETE",
    meta: [
      ["Date", new Date().toLocaleDateString("fr-FR")],
      ["Familles", `${rows.length}`],
      ["Reste à payer", `${dzd(total)} DZD`],
    ],
    sections: [
      {
        heading: "Répartition par ancienneté",
        table:
          byBucket.size > 0
            ? {
                columns: ["Ancienneté", "Montant (DZD)", "Familles"],
                widths: [3, 2, 1.4],
                rows: Array.from(byBucket.entries()).map(([k, v]) => [
                  lbl(AGING_BUCKET_LABELS_FR, k),
                  dzd(v.amount),
                  String(v.count),
                ]),
              }
            : undefined,
      },
      {
        heading: "Familles par montant décroissant",
        table: {
          columns: ["Code", "Famille", "Téléphone", "Jours", "Ancienneté", "Montant dû (DZD)"],
          widths: [1.4, 2.4, 1.7, 0.8, 1.3, 1.4],
          rows: sorted.map((d) => [
            d.parentCode,
            d.parentName,
            d.parentPhone || "—",
            String(d.daysOverdue),
            lbl(AGING_BUCKET_LABELS_FR, d.bucket),
            dzd(d.outstandingAmount),
          ]),
        },
      },
    ],
    footnote:
      "Les montants reflètent l'état du système au moment de la génération.",
  };
  return generateRegisterPdf(spec);
}

/* ------------------------------------------------------------------ */
/*  3. Student roster (PDF twin of exportStudentRoster)                */
/* ------------------------------------------------------------------ */

export async function generateStudentRosterPdf(students: readonly Student[], classes = new Map<string, string>()): Promise<Uint8Array> {
  const byLevel = new Map<string, number>();
  for (const s of students) {
    byLevel.set(s.level, (byLevel.get(s.level) ?? 0) + 1);
  }
  const sorted = [...students].sort((a, b) =>
    a.level === b.level ? a.code.localeCompare(b.code) : a.level.localeCompare(b.level),
  );

  const spec: ReportSpec = {
    title: "EFFECTIFS PAR NIVEAU",
    meta: [
      ["Date", new Date().toLocaleDateString("fr-FR")],
      ["Dossiers élèves", `${students.length}`],
      ["Niveaux", `${byLevel.size}`],
    ],
    sections: [
      {
        heading: "Répartition par niveau",
        table: {
          columns: ["Niveau", "Effectif"],
          widths: [3, 1.4],
          rows: Array.from(byLevel.entries()).map(([k, v]) => [
            lbl(LEVEL_LABELS_FR, k),
            String(v),
          ]),
        },
      },
      {
        heading: "Registre complet",
        table: {
          columns: ["Code", "Prénom", "Nom", "Niveau", "Année", "Classe", "Inscrit le", "Statut"],
          widths: [2.2, 1.3, 1.5, 1.2, 0.9, 1.3, 1.4, 1.1],
          rows: sorted.map((s) => [
            s.code,
            s.firstName,
            s.lastName,
            lbl(LEVEL_LABELS_FR, s.level),
            String(s.gradeYear),
            classes.get(s.classId ?? "") ?? "Non affecté",
            isoDate(s.enrollmentDate),
            STUDENT_STATUS_LABELS_FR[s.status] ?? s.status,
          ]),
        },
      },
    ],

  };
  return generateRegisterPdf(spec);
}

/* ------------------------------------------------------------------ */
/*  4. Personnel directory (PDF twin of the tab's annuaire XLSX)       */
/* ------------------------------------------------------------------ */

export async function generatePersonnelDirectoryPdf(personnel: readonly Personnel[]): Promise<Uint8Array> {
  const sorted = [...personnel].sort((a, b) => a.lastName.localeCompare(b.lastName));
  const spec: ReportSpec = {
    title: "ANNUAIRE DU PERSONNEL",
    meta: [
      ["Date", new Date().toLocaleDateString("fr-FR")],
      ["Effectif", `${personnel.length}`],
    ],
    sections: [
      {
        heading: "Registre du personnel",
        table: {
          columns: ["Nom", "Catégorie", "Poste", "Téléphone", "Statut"],
          widths: [2.2, 1.4, 2.2, 1.6, 1.1],
          rows: sorted.map((p) => [
            `${p.firstName} ${p.lastName}`,
            lbl(STAFF_CATEGORY_LABELS_FR, p.staffCategory),
            p.position ?? "—",
            p.phone,
            lbl(PERSONNEL_STATUS_LABELS_FR, p.status),
          ]),
        },
      },
    ],
    footnote: "Annuaire interne — données de contact du personnel.",
  };
  return generateRegisterPdf(spec);
}

/* ------------------------------------------------------------------ */
/*  5. Expenses by category (PDF twin of the tab's dépenses XLSX)      */
/* ------------------------------------------------------------------ */

export async function generateExpensesByCategoryPdf(
  expenses: readonly Expense[], period = "Tout l’historique",
): Promise<Uint8Array> {
  const groups = expenseSummary(expenses);
  return generateRegisterPdf({
    title: "DEPENSES PAR CATEGORIE",
    meta: [
      ["Soumission", period],
      ["Demandes", String(expenses.length)],
      ["Total décaissé", dzd(groups.reduce((sum, g) => sum + g.paid, 0)) + " DZD"],
    ],
    sections: [
      {
        heading: "Par catégorie",
        table: {
          columns: ["Catégorie", "Demandes", "Demandé (DZD)", "Décaissé (DZD)"],
          rows: groups.map(g => [g.category, String(g.count), dzd(g.requested), dzd(g.paid)]),
        },
      },
      {
        heading: "Demandes par date de soumission",
        table: {
          columns: ["Date", "Code", "Titre", "Bénéficiaire", "Statut", "Demandé", "Décaissé"],
          widths: [1.4, 1.4, 2, 1.7, 1.4, 1.4, 1.4],
          rows: [...expenses].sort((a,b) => b.submittedAt.localeCompare(a.submittedAt)).map(e => [
            isoDate(e.submittedAt), e.requestCode, e.title, e.payee,
            lbl(EXPENSE_STATUS_LABELS_FR, e.status), dzd(e.amount), dzd(disbursedAmount(e)),
          ]),
        },
        note: "Montants en DZD. Seules les demandes décaissées ou soldées sont comptées au montant final, ou au montant demandé si le montant final est inconnu.",
      },
    ],
  });
}
