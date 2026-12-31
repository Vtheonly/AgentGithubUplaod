import type { ReportSpec } from "./report-document";
import { flowDocument } from "./flow-table";

// Use the receipt layout engine for measured columns, repeated headings
// and native Arabic shaping in the desktop renderer.
export async function renderRegister(spec: ReportSpec) {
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
