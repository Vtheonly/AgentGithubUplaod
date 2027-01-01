import ExcelJS from "exceljs";
import type { SheetSpec } from "./export-engine";

/* ------------------------------------------------------------------ */
/*  Brand constants                                                    */
/* ------------------------------------------------------------------ */

const BRAND_BLUE_HEX = "349BD4";
const BRAND_BLUE_DEEP_HEX = "2B7FB0";

export async function writeWorkbook(sheets: SheetSpec[]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "El-Imtiyaz Desktop";
  wb.created = new Date();
  wb.modified = new Date();

  for (const spec of sheets) {
    const sheet = wb.addWorksheet(safeSheetName(spec.name), {
      views: [{ state: "frozen", ySplit: 1 }],
    });

    sheet.columns = spec.columns.map((c) => ({
      header: c.header,
      key: c.key,
      width: c.width ?? 22,
    }));

    // Style header row (brand color + white text)
    const headerRow = sheet.getRow(1);
    headerRow.height = 24;
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: `FF${spec.accentColor ?? BRAND_BLUE_HEX}` },
    };
    headerRow.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
    headerRow.border = {
      bottom: { style: "thin", color: { argb: `FF${BRAND_BLUE_DEEP_HEX}` } },
    };

    // Add data rows
    for (const row of spec.rows) {
      const r = sheet.addRow(row);
      r.alignment = { vertical: "middle", horizontal: "left" };
    }

    // Auto-filter on the header
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: spec.columns.length },
    };

    // Zebra striping
    for (let i = 2; i <= sheet.rowCount; i++) {
      if (i % 2 === 0) {
        const r = sheet.getRow(i);
        r.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF7F9FB" },
        };
      }
    }
  }

  const buffer = await wb.xlsx.writeBuffer();
  return buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
}

function safeSheetName(name: string): string {
  // Excel sheet names: max 31 chars, no : \ / ? * [ ]
  const cleaned = name.replace(/[:\\/?*[\]]/g, "").trim();
  return cleaned.slice(0, 31) || "Sheet";
}
