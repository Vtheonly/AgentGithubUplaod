import { background } from "../../../../shared/background";
import ExcelJS from "exceljs";
import type { ImportSchema } from "../types";
import { SheetDetector } from "./sheet-detector";

export interface IterateRowsOptions {
  onRow?: (
    row: Record<string, unknown>,
    rowIndex: number,
  ) => Promise<void> | void;
  onProgress?: (read: number, total: number) => void;
}

export interface IterateRowsResult {
  rowsRead: number;
  headers: string[];
}

export interface SheetInfo {
  name: string;
  rowCount: number;
  schema: ImportSchema | null;
}

export class ExcelParser {
  private readonly detector: SheetDetector;

  constructor() {
    this.detector = new SheetDetector();
  }

  async open(input: File | ArrayBuffer | Uint8Array): Promise<ExcelJS.Workbook> {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input instanceof File ? await input.arrayBuffer() : input);
    const buffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes : bytes.slice();
    if (typeof Worker !== "undefined") {
      const model = await background<ExcelJS.WorkbookModel | null>(
        () => new Worker(new URL("./workbook.worker.ts", import.meta.url), { type: "module" }),
        buffer, async () => null,
      );
      if (model) {
        const book = new ExcelJS.Workbook();
        book.model = model;
        return book;
      }
    }
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(buffer.buffer as ArrayBuffer);
    return book;
  }

  /** List sheets with detected schema. */
  async listSheets(
    input: File | ArrayBuffer | Uint8Array,
  ): Promise<SheetInfo[]> {
    const wb = await this.open(input);
    return wb.worksheets.map((ws) => {
      // T-414 (IMPORT-111): read the ACTUAL header row for detection — the
      // previous `readHeaderRow(ws, 0)` returned synthetic column letters,
      // which made tier-2/format detection impossible ("ETAT 20262027"
      // exists in both supported workbook formats; only the header row
      // distinguishes them).
      const schema = this.detector.detect(ws.name);
      const headerRowNumber = schema && schema.headerRow > 0 ? schema.headerRow : 1;
      const headerRow = this.readHeaderRow(ws, headerRowNumber);
      const detected = this.detector.detect(ws.name, headerRow);
      return { name: ws.name, rowCount: ws.rowCount, schema: detected ?? schema };
    });
  }

  /**
   * T-414: public header-row reader — the engine's processSheet needs the
   * actual header cells for FORMAT disambiguation before parsing begins.
   */
  readSheetHeaderRow(ws: ExcelJS.Worksheet, rowNumber: number): string[] {
    return this.readHeaderRow(ws, rowNumber);
  }

  private normalizeString(s: string): string {
    return String(s || "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  /**
   * Dynamically search for the header row across the top 30 rows of a sheet.
   */
  private findHeaderRow(
    ws: ExcelJS.Worksheet,
    schema: ImportSchema | null,
  ): { headerRowNumber: number; dataStartRow: number; headers: string[] } {
    if (!schema || schema.headerRow === 0) {
      const colCount = ws.columnCount || 1;
      const headers: string[] = [];
      for (let c = 1; c <= colCount; c++) headers.push(this.colLetter(c));
      return { headerRowNumber: 0, dataStartRow: 1, headers };
    }

    const maxScanRows = Math.min(30, ws.rowCount || 30);
    const requiredHeadersNorm = schema.requiredHeaders.map((h) =>
      this.normalizeString(h),
    );
    const fieldHeadersNorm = schema.fields
      .map((f) => (f.header ? this.normalizeString(f.header) : ""))
      .filter(Boolean);

    let bestRow = schema.headerRow || 1;
    let bestScore = -1;
    let bestHeaders: string[] = [];

    const candidateRows = new Set<number>();
    if (schema.headerRow && schema.headerRow <= ws.rowCount) {
      candidateRows.add(schema.headerRow);
    }
    for (let r = 1; r <= maxScanRows; r++) {
      candidateRows.add(r);
    }

    for (const r of candidateRows) {
      const rowHeaders = this.readHeaderRow(ws, r);
      if (rowHeaders.length === 0) continue;

      const rowHeadersNorm = rowHeaders.map((h) => this.normalizeString(h));

      let reqMatchCount = 0;
      for (const reqH of requiredHeadersNorm) {
        if (
          rowHeadersNorm.some(
            (h) =>
              h === reqH ||
              (h.length >= 3 && reqH.length >= 3 && (h.includes(reqH) || reqH.includes(h))),
          )
        ) {
          reqMatchCount++;
        }
      }

      let fieldMatchCount = 0;
      for (const fieldH of fieldHeadersNorm) {
        if (
          rowHeadersNorm.some(
            (h) =>
              h === fieldH ||
              (h.length >= 3 && fieldH.length >= 3 && (h.includes(fieldH) || fieldH.includes(h))),
          )
        ) {
          fieldMatchCount++;
        }
      }

      const score = reqMatchCount * 10 + fieldMatchCount;
      const isExplicit = schema.headerRow && r === schema.headerRow;

      if (score > bestScore || (score === bestScore && isExplicit)) {
        bestScore = score;
        bestRow = r;
        bestHeaders = rowHeaders;
      }
    }

    let dataStartRow = bestRow + 1;
    if (
      schema.dataStartRow &&
      schema.headerRow &&
      bestRow === schema.headerRow
    ) {
      dataStartRow = schema.dataStartRow;
    }

    return { headerRowNumber: bestRow, dataStartRow, headers: bestHeaders };
  }

  /**
   * Iterate rows of a worksheet.
   */
  async iterateRows(
    ws: ExcelJS.Worksheet,
    schema: ImportSchema | null,
    opts: IterateRowsOptions = {},
  ): Promise<IterateRowsResult> {
    const { onRow, onProgress } = opts;

    const { dataStartRow, headers } = this.findHeaderRow(ws, schema);

    // Count scanned worksheet positions separately from accepted records.
    // Exclude the headers, include gaps, and let the renderer paint between batches.
    const total = Math.max(0, ws.rowCount - dataStartRow + 1);
    let read = 0;

    for (let r = dataStartRow; r <= ws.rowCount; r++) {
      const scanned = r - dataStartRow;
      if (onProgress && scanned && scanned % 100 === 0) {
        onProgress(scanned, total);
        if (typeof window !== "undefined") await new Promise<void>(resolve => setTimeout(resolve, 0));
      }
      const row = ws.getRow(r);
      if (!row || row.cellCount === 0) continue;

      let isEmpty = true;
      const obj: Record<string, unknown> = {};
      const colCount = Math.max(headers.length, ws.columnCount || 0);
      for (let c = 1; c <= colCount; c++) {
        const cell = row.getCell(c);
        const v = this.normalizeCell(cell);
        if (v !== null && v !== "" && v !== undefined) isEmpty = false;
        // T-414 (IMPORT-111): POSITIONAL addressing — every column ALSO
        // lands under its synthetic `__col_<LETTER>` key so field mappings
        // can address columns whose header cell is EMPTY (the 2027-2026
        // format's student-name column F) or AMBIGUOUS (three CREANCE SEPT
        // columns share one header — only the positional keys keep them
        // distinct). Header-keyed values are still emitted for every
        // column that HAS a header.
        obj[`__col_${this.colLetter(c)}`] = v;
        const headerName = headers[c - 1];
        if (headerName) obj[headerName] = v;
      }

      if (isEmpty) {
        read++;
        continue;
      }

      obj.__rowIndex = r;

      if (onRow) await onRow(obj, r);
      read++;
    }

    if (onProgress) onProgress(total, total);

    return { rowsRead: read, headers };
  }

  /** Read the header row cells as a string array. */
  private readHeaderRow(
    ws: ExcelJS.Worksheet,
    headerRowNumber: number,
  ): string[] {
    if (headerRowNumber === 0) {
      const colCount = ws.columnCount || 1;
      const headers: string[] = [];
      for (let c = 1; c <= colCount; c++) headers.push(this.colLetter(c));
      return headers;
    }
    const row = ws.getRow(headerRowNumber);
    if (!row) return [];
    const headers: string[] = [];
    const colCount = Math.max(ws.columnCount || 0, row.cellCount || 0);
    for (let c = 1; c <= colCount; c++) {
      const cell = row.getCell(c);
      let v = this.normalizeCell(cell);
      if (typeof v === "string") v = v.trim();
      headers.push((v ?? "") as string);
    }
    return headers;
  }

  private normalizeCell(cell: ExcelJS.Cell | null | undefined): unknown {
    if (!cell) return null;
    let v: unknown = cell.value;

    if (v && typeof v === "object") {
      const obj = v as {
        result?: unknown;
        sharedFormula?: unknown;
        formula?: unknown;
        text?: string;
        richText?: { text: string }[];
        error?: string;
      };
      if (obj.result !== undefined) {
        v = obj.result;
      } else if (obj.sharedFormula !== undefined || obj.formula !== undefined) {
        v = null;
      } else if (obj.text !== undefined) {
        v = obj.text;
      } else if (Array.isArray(obj.richText)) {
        v = obj.richText.map((t) => t.text).join("");
      } else if (obj.error !== undefined) {
        v = obj.error;
      } else if (v instanceof Date) {
        // keep as-is
      } else {
        try {
          v = JSON.stringify(v);
        } catch {
          v = String(v);
        }
      }
    }

    return v;
  }

  private colLetter(n: number): string {
    let s = "";
    while (n > 0) {
      const m = (n - 1) % 26;
      s = String.fromCharCode(65 + m) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }
}

export const defaultParser = new ExcelParser();
