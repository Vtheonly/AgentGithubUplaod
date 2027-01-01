/**
 * Excel export engine — plan §14 / §15.
 *
 * Used by:
 *   - Audit log CSV/XLSX export (Settings → Audit tab)
 *   - Report export engine (Dashboard → Reports tab + Financials)
 *   - Excel import engine (import-engine/reporters/excel-reporter.ts)
 *     — shares the same brand-styled header + zebra striping.
 *
 * Per plan §14: ExcelJS is restricted to import/export service modules
 * only — no formula parsing in runtime code.
 *
 * Three public functions:
 *   1. exportToXlsx(sheets, filename) — multi-sheet XLSX
 *   2. exportToCsv(rows, filename)   — single-table CSV
 *   3. downloadBlob(bytes, filename, mime) — generic download helper
 */
import { background } from "../../shared/background";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

export interface SheetSpec {
  /** Sheet name (max 31 chars, no special chars). */
  name: string;
  /** Column definitions. */
  columns: Array<{
    header: string;
    key: string;
    width?: number;
  }>;
  /** Row data — each row is a record keyed by column.key. */
  rows: Array<Record<string, string | number | boolean | null>>;
  /** Optional accent color for the header row (hex like "349BD4"). */
  accentColor?: string;
}

/* ------------------------------------------------------------------ */
/*  XLSX export                                                        */
/* ------------------------------------------------------------------ */

export async function exportToXlsx(sheets: SheetSpec[], filename: string): Promise<void> {
  const bytes = await buildXlsxBuffer(sheets);
  downloadBlob(bytes, filename, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
}

/**
 * Build an XLSX workbook in memory and return the raw bytes.
 *
 * Use this when you want to decide LATER whether to download the file
 * (e.g. offering a "Download report" button on the done screen rather
 * than auto-downloading on every import). Pair with `downloadBlob()`
 * when the user actually clicks the button.
 *
 * Extracted from `exportToXlsx` so the brand-styled header + zebra
 * striping logic is shared between auto-download and manual-download
 * callers.
 */
export async function buildXlsxBuffer(sheets: SheetSpec[]): Promise<Uint8Array> {
  return background(
    () => new Worker(new URL("./xlsx-writer.worker.ts", import.meta.url), { type: "module" }),
    sheets,
    async () => (await import("./xlsx-writer")).writeWorkbook(sheets),
  );
}

/* ------------------------------------------------------------------ */
/*  CSV export                                                         */
/* ------------------------------------------------------------------ */

export function exportToCsv(
  columns: Array<{ header: string; key: string }>,
  rows: Array<Record<string, string | number | boolean | null>>,
  filename: string,
): void {
  const escapeCell = (v: string | number | boolean | null): string => {
    if (v == null) return "";
    const s = String(v);
    if (s.includes(",") || s.includes('"') || s.includes("\n")) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const header = columns.map((c) => escapeCell(c.header)).join(",");
  // Build bounded chunks instead of a second full CSV string and byte array.
  const chunks: BlobPart[] = ["\ufeff", header, "\n"];
  let lines: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    lines.push(columns.map(c => escapeCell(rows[i][c.key] ?? null)).join(","));
    if (lines.length === 512 || i === rows.length - 1) {
      chunks.push(lines.join("\n"));
      if (i !== rows.length - 1) chunks.push("\n");
      lines = [];
    }
  }
  download(new Blob(chunks, { type: "text/csv;charset=utf-8" }), filename);
}

export function downloadBlob(bytes: Uint8Array, filename: string, mime: string) {
  download(new Blob([bytes as BlobPart], { type: mime }), filename);
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
