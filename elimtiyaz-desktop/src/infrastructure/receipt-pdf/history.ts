import {
  familyHistory,
  receiptDate,
  type HistorySource,
  type HistoryFilters,
} from "../../domain/calc/payment/family-history";
import { formatDate, formatDateTime } from "../../core/format/date";
import {
  PAYMENT_METHOD_LABELS_FR as methods,
  PAYMENT_STATUS_LABELS_FR as statuses,
  paymentCategoryLabelFr as service,
} from "../../domain/model/payment";
import {
  installmentRemaining,
  totalOutstanding,
} from "../../domain/calc/payment/queries";
import {
  sumInstallmentsDue,
  sumInstallmentsPaid,
  sumInstallmentsPending,
} from "../../domain/calc/payment/sums";
import { servicePricingProfiles } from "../../domain/calc/payment/service-pricing-profile";
import { displayParentCredit } from "../../domain/calc/ledger/balance";
import { flowDocument } from "./flow-table";

const amount = (v: number) => {
  if (!Number.isFinite(v)) throw Error("Montant non valide dans le dossier.");
  return v.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
};
const numberCol = (title: string) => ({ title, numeric: true });
const col = (title: string) => ({ title });
const join = (...v: (string | undefined | null | false)[]) =>
  v.filter(Boolean).join(" · ");
const types = {
  charge: "Facturation",
  adjustment: "Ajustement",
  reversal: "Contrepassation",
  refund: "Remboursement",
  transfer: "Transfert",
  payment: "Paiement",
};

export async function generateHistoryPdf(
  source: HistorySource,
  f: HistoryFilters,
  parent: string,
  sample = false,
) {
  const h = familyHistory(source, f);
  if (!h.transactions.length)
    throw Error("Aucun paiement ne correspond à cette sélection.");
  const audit = f.detail === "audit";
  const doc = await flowDocument(formatDate(new Date()), sample);
  doc.paragraph(
    h.filtered ? "Extrait des paiements" : "Historique des paiements",
    22,
    true,
  );
  doc.paragraph(parent, 13, true, doc.teal);
  doc.paragraph(
    join(
      h.transactions.length +
        (h.transactions.length === 1 ? " transaction" : " transactions"),
      f.from && "Du " + receiptDate(f.from),
      f.to && "Jusqu’au " + receiptDate(f.to),
      h.scoped
        ? "Parts sélectionnées uniquement"
        : h.filtered
          ? "Sélection de reçus"
          : "Toutes années confondues",
    ),
    10,
    false,
    doc.muted,
  );
  const summary = [
    ...h.students,
    { name: h.filtered ? "Total sélection" : "Total famille", ...h.totals },
  ];
  doc.table(
    "Encaissements en DZD",
    [
      col("Bénéficiaire"),
      ...["Encaissé", "En attente", "Remboursé"].map(numberCol),
    ],
    summary.map((s) => [
      s.name,
      amount(s.paid),
      amount(s.pending),
      amount(s.refunded),
    ]),
    true,
  );
  const profile = source.profile;
  if (!h.filtered && profile?.parentId === source.parentId) {
    doc.table(
      "Situation familiale actuelle",
      [
        ...[
          "Total dû (net)",
          "Versements bruts",
          "Solde signé",
          "Crédit disponible",
        ].map(numberCol),
      ],
      [
        [
          profile.totalDue,
          profile.totalPaid,
          profile.totalOutstanding,
          displayParentCredit(
            profile.totalOutstanding,
            profile.totalUnallocatedCredit,
          ),
        ].map(amount),
      ],
    );
  }
  if (!h.filtered && profile?.parentId === source.parentId) {
    doc.paragraph(
      "Les versements bruts incluent les fonds en attente et les paiements remboursés. Le solde tient compte des écritures de régularisation.",
      9,
      false,
      doc.muted,
    );
  }
  if (f.detail === "summary" && h.scoped) {
    const selected = h.transactions.flatMap((t) => t.lines);
    doc.paragraph(
      [
        ...new Set(
          selected.map((l) =>
            join(
              h.year(l.academicYearId),
              service(l.category),
              l.installment?.label,
            ),
          ),
        ),
      ].join(" / "),
      9,
      false,
      doc.muted,
    );
  }
  if (f.detail === "summary" && f.payments?.length)
    doc.paragraph(
      "Reçus sélectionnés : " +
        h.transactions
          .map((t) => t.payment.receiptNumber || "Sans référence")
          .join(", "),
      9,
      false,
      doc.muted,
    );
  if (f.detail !== "summary") {
    const data = h.transactions.flatMap(
      ({ payment: p, lines, amount: v, split, mismatch, excess }) => {
        const bank = join(
          p.checkBankName,
          p.checkNumber,
          p.checkIssueDate && "Émis le " + receiptDate(p.checkIssueDate),
          p.checkClearanceDate &&
            "Compensé le " + receiptDate(p.checkClearanceDate),
          p.transferSourceBank,
          p.transferReference,
        );
        const note = join(
          !h.scoped && excess > 0 && "Excédent de " + amount(excess),
          !h.scoped && p.excessRemark,
          audit && !h.scoped && p.notes,
          mismatch && "Écart de ventilation à vérifier",
        );
        return lines.map((l, j) => [
          [
            p.receiptNumber || "Sans référence",
            formatDateTime(p.collectedAt),
            j === 0 && (lines.length > 1 || mismatch) && "Total " + amount(v),
            audit &&
              p.importAcademicYearId &&
              "Import " + h.year(p.importAcademicYearId),
          ]
            .filter(Boolean)
            .join("\n"),
          [
            h.child(l.studentId),
            join(h.year(l.academicYearId), service(l.category)),
            join(
              l.recorded ? l.label : "Sans ventilation",
              l.installment?.label !== l.label && l.installment?.label,
              split && "Extrait",
            ),
            j === 0 && note,
          ]
            .filter(Boolean)
            .join("\n"),
          [methods[p.method], statuses[p.status], bank]
            .filter(Boolean)
            .join("\n"),
          amount(l.allocatedAmount),
        ]);
      },
    );
    doc.table(
      "Journal des paiements",
      [
        col("Reçu / date"),
        col("Élève et affectation"),
        col("Mode / état"),
        numberCol("Part"),
      ],
      data,
    );
    if (h.transactions.some((t) => t.mismatch))
      doc.paragraph(
        "Écart entre le reçu et ses affectations. Le total des reçus entiers utilise les montants enregistrés, celui des extraits ventilés utilise les parts.",
        9,
      );
    const items = h.installments;
    if (items.length)
      doc.table(
        h.filtered
          ? "Échéances liées • situation actuelle"
          : "Échéancier • situation actuelle",
        [
          col("Élève / service"),
          col("Échéance"),
          ...["Prévu", "Réglé", "En attente", "Reste"].map(numberCol),
        ],
        [
          ...items.map((i) => [
            h.child(i.studentId) +
              "\n" +
              join(service(i.category), h.year(h.installmentYear(i))),
            i.label + "\n" + receiptDate(i.dueDate),
            ...[
              i.amountDue,
              i.amountPaid,
              i.amountPending,
              installmentRemaining(i),
            ].map(amount),
          ]),
          [
            "Total des échéances",
            "",
            ...[
              sumInstallmentsDue(items),
              sumInstallmentsPaid(items),
              sumInstallmentsPending(items),
              totalOutstanding(items),
            ].map(amount),
          ],
        ],
        true,
      );
    else
      doc.paragraph(
        "Aucune échéance reliée aux données disponibles.",
        9,
        false,
        doc.muted,
      );
  }
  if (audit && !h.filtered) {
    const ledger = h.ledger;
    if (source.pricing && ledger.some((e) => e.type === "charge")) {
      const profiles = servicePricingProfiles({
        students: source.students,
        installments: h.installments,
        ledgerEntries: ledger,
        pricingConfig: source.pricing,
        academicYearContext: source.years.find(
          (y) => y.isCurrent && !y.isArchived,
        )?.code,
        fallbackAcademicYear: "Année non précisée",
      });
      doc.table(
        "Construction des prix • toutes années",
        [
          col("Service"),
          ...["Brut", "Réductions", "Majorations", "Net facturé"].map(
            numberCol,
          ),
        ],
        profiles.map(({ label, construction: c }) => [
          label,
          ...[
            c.billedGross,
            c.discountsTotal,
            c.adjustmentsDebit,
            c.billedNet,
          ].map(amount),
        ]),
      );
      doc.table(
        "Catalogue actuel • conditions indicatives",
        [
          col("Service"),
          col("Tarif de référence"),
          col("Règles possibles, hors calcul"),
        ],
        profiles.map((p) => [
          p.label,
          p.catalog
            .map((c) =>
              join(
                c.scopeLabel,
                amountOrDash(
                  c.annualAmount ?? c.unitAmount ?? c.semesterAmount,
                ),
              ),
            )
            .join("\n") || "—",
          p.conditions
            .filter((c) => c.isActive)
            .map((c) =>
              join(
                c.label,
                amount(c.value) +
                  (c.valueType === "percentage" ? " %" : " DZD"),
                c.deadline && receiptDate(c.deadline),
              ),
            )
            .join("\n") || "—",
        ]),
      );
    } else doc.paragraph("Catalogue tarifaire indisponible.", 9);
    const refs = new Map(
      ledger.map((e, j) => [e.id, e.entryNumber || "L" + (j + 1)]),
    );
    if (ledger.length)
      doc.table(
        "Grand livre • débit (+) et crédit (–)",
        [
          col("Pièce / date"),
          col("Opération"),
          col("Justificatif"),
          numberCol("Mouvement"),
        ],
        ledger.map((e) => [
          refs.get(e.id) + "\n" + receiptDate(e.at),
          join(types[e.type], service(e.category)) +
            "\n" +
            h.child(e.studentId),
          join(
            e.receiptNumber,
            e.description,
            e.reversesId &&
              "Annule " + (refs.get(e.reversesId) || "une écriture antérieure"),
            e.actorName,
          ),
          amount(e.amount),
        ]),
      );
    else doc.paragraph("Grand livre indisponible.", 9);
  }
  doc.table(
    "Lecture du relevé",
    [col("Portée"), col("Interprétation")],
    [
      [
        h.filtered ? "Extrait" : "Dossier familial",
        join(
          "Seuls les paiements validés sont comptés comme encaissés.",
          f.detail !== "summary" &&
            "Le reste des échéances tient compte des fonds en attente.",
          audit &&
            h.filtered &&
            "Le grand livre et le catalogue sont réservés au dossier complet.",
        ),
      ],
    ],
    false,
    62,
  );
  return doc.finish();
}
function amountOrDash(v: number | null) {
  return v == null ? "—" : amount(v);
}
