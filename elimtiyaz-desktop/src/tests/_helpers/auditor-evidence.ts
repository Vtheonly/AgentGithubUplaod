/** Complete offline evidence census, opt-in via AUDITOR_EVIDENCE_DIR.
 * Classifications describe what the available evidence can establish;
 * a suspicious quote is not treated as a proven financial loss.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import ExcelJS from "exceljs";
import type { WebhookDiagnosticsReport } from "../../domain/calc/payment/webhook-diagnostics";
import type { GdBundle } from "./g-detect-bundle";

export async function writeAuditorEvidence(workbookPath: string, bundle: GdBundle, report: WebhookDiagnosticsReport): Promise<void> {
  const dir = process.env.AUDITOR_EVIDENCE_DIR;
  if (!dir) return;
  const bytes = new Uint8Array(readFileSync(workbookPath));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const sourceRows: { sheet: string; row: number; cells: Record<string, unknown>; search: string }[] = [];
  wb.eachSheet((sheet) => sheet.eachRow((row) => {
    const cells: Record<string, unknown> = {};
    row.eachCell((cell) => {
      const value = cell.value;
      cells[cell.address] = typeof value === "object" && value !== null && "formula" in value
        ? { formula: value.formula, result: value.result }
        : value;
    });
    sourceRows.push({ sheet: sheet.name, row: row.number, cells, search: JSON.stringify(cells).toUpperCase() });
  }));
  const parents = [...bundle.parents.rows.values()];
  const investigated = report.findings.filter((f) => f.category !== "reconciled").map((f) => {
    const parent = parents.find((p) => p.id === f.parentId);
    const surname = parent?.lastName.trim().toUpperCase();
    const matches = surname && surname.length > 2 ? sourceRows.filter((r) => r.search.includes(surname)) : [];
    return {
      ...f,
      classification: "ambiguous",
      reason: f.category === "unverified"
        ? "Missing server summary or configured pricing evidence in this isolated-workbook audit. This is a coverage limit, not proof of a financial error."
        : "The workbook supports the recorded amount, but a high quote does not prove an erroneous debt. Original agreed terms or correction history are required.",
      originalRows: matches.map((r) => ({ sheet: r.sheet, row: r.row, cells: r.cells })),
      evidenceGap: !f.parentId ? "No family-specific source row: audit-wide coverage finding." : matches.length === 0 ? "No unique original row matched; do not infer source identity." : null,
      quantifiedLossDzd: null,
    };
  });
  const warnings = bundle.importWarnings.filter((w) => w.rule.startsWith("finance:")).map((w) => {
    const rowNumbers = (w.message.match(/lignes? ([0-9, ]+)/)?.[1].match(/[0-9]+/g) ?? []).map(Number);
    const originalRows = sourceRows.filter((r) => r.sheet === "ETAT 20262027" && rowNumbers.includes(r.row));
    const numberAt = (r: typeof sourceRows[number], col: string): number | null => {
      const v = r.cells[`${col}${r.row}`];
      if (typeof v === "number") return v;
      if (v && typeof v === "object" && "result" in v && typeof v.result === "number") return v.result;
      return null;
    };
    const r = originalRows[0];
    const quote = r ? numberAt(r, "L") : null;
    const paid = r ? numberAt(r, "P") : null;
    const receivable = r ? numberAt(r, "Q") : null;
    const arithmeticError = w.rule === "finance:creance_invariant" && quote !== null && paid !== null && receivable !== null && Math.abs(receivable - (quote - paid)) > 0.01;
    const sameQuote = w.rule === "finance:devis_outlier" ? investigated.find((f) =>
      f.category === "outlier_review" && f.originalRows.some((row) => row.sheet === "ETAT 20262027" && rowNumbers.includes(row.row)),
    ) : undefined;
    return {
      ...w,
      classification: arithmeticError ? "true_positive" : sameQuote ? "duplicate_finding" : "ambiguous",
      reason: arithmeticError
        ? "Independent original-cell comparison confirms Q differs from L minus P. This proves a source spreadsheet inconsistency, not a persisted financial loss."
        : sameQuote ? "This import warning describes the same annual quote already present in the detector report; retained for traceability, not counted as a separate financial incident."
        : "The inspector's own label is not independent proof. Original supporting documents are needed before adjudicating a financial correction.",
      duplicateOf: sameQuote?.id ?? null,
      sourceArithmetic: arithmeticError ? { quote, paid, receivable, expected: quote! - paid!, discrepancyDzd: receivable! - (quote! - paid!) } : null,
      quantifiedLossDzd: null,
      originalRows: originalRows.map(({ sheet, row, cells }) => ({ sheet, row, cells })),
    };
  });
  const classifications: Record<string, number> = { true_positive: 0, false_positive: 0, ambiguous: investigated.length, legitimate_irregularity: 0, duplicate_finding: 0, historical_or_resolved: 0, detection_engine_defect: 0 };
  for (const warning of warnings) classifications[warning.classification]++;
  const byRule: Record<string, number> = {};
  for (const f of report.findings) {
    const rule = f.id.split(":")[1];
    byRule[rule] = (byRule[rule] ?? 0) + 1;
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${basename(workbookPath, ".xlsx").replace(/[^a-zA-Z0-9_-]/g, "_")}-findings.json`), JSON.stringify({
    workbook: basename(workbookPath), sha256: createHash("sha256").update(bytes).digest("hex"), asOf: report.asOf,
    scope: "Each real workbook imported separately. Full detector plus every import finance warning; no remote production data read.",
    totalGenerated: report.findings.length, reconciled: report.counts.reconciled, requiringVerification: investigated.length,
    engineCounts: report.counts, byRule,
    classifications,
    classificationLimit: "Overlapping warnings are retained with source rows, not asserted independent incidents. Zero confirmed false positives is limited to these fixtures and cannot certify all production data. Suspicious quote totals are never summed as losses.",
    investigated, importWarnings: warnings,
  }, null, 2) + "\n");
}
