import { SCHOOL_LOGO } from "./school-logo";
/**
 * Shared PDF primitives — brand colors, layout constants, page type, and the
 * internal drawing helpers used by every receipt-pdf generator.
 *
 * Extracted from the original `receipt-pdf.ts` (plan §07.05) so each
 * generator module can stay focused. Behavior is identical — only the
 * file location and import paths changed.
 *
 * T-368 (67th session, REPT-500/501/502) — three draw-layer repairs:
 *   1. WINANSI SAFETY (REPT-500): every text drawn through this module is
 *      sanitized (the fr-FR DZD grouping separator U+202F and Arabic-script
 *      names made pdf-lib's Helvetica throw "WinAnsi cannot encode" on
 *      every realistic amount). Amounts go through `dzdPdf()` which keeps
 *      the digit grouping but with an ASCII space. This is the SAME seam
 *      the website port fixed in T-194/T-195 — the desktop reference now
 *      carries it too (the drift closes at the source).
 *   2. HONEST PAGINATION (REPT-502): `drawFooter` no longer hardcodes
 *      "Page 1/1"; `stampPageFooters(doc, …)` writes the true
 *      "Page i/N" on EVERY page after the generator finished rendering.
 *   3. FLOW SUPPORT (REPT-501): `continuationHeader()` gives table-heavy
 *      generators the report-document continuation-page pattern.
 */
import { PDFDocument, rgb, type PDFFont } from "pdf-lib";
import { formatDateTime } from "../../core/format/date";

/* ------------------------------------------------------------------ */
/*  Brand colors — match design tokens (RGB 0..1)                     */
/* ------------------------------------------------------------------ */

export const BRAND_BLUE = rgb(0x34 / 255, 0x9b / 255, 0xd4 / 255);
export const BRAND_BLUE_DEEP = rgb(0x2b / 255, 0x7f / 255, 0xb0 / 255);
export const TEXT_PRIMARY = rgb(0x1e / 255, 0x1f / 255, 0x20 / 255);
export const TEXT_MUTED = rgb(0x6b / 255, 0x70 / 255, 0x75 / 255);
export const BORDER = rgb(0xcc / 255, 0xcc / 255, 0xcc / 255);
export const SUCCESS = rgb(0x3f / 255, 0xa6 / 255, 0x6e / 255);
export const WARNING = rgb(0xc8 / 255, 0xa9 / 255, 0x8c / 255);
// Iteration 9 — additional palette for bulletin / payslip PDFs.
export const DANGER = rgb(0xc0 / 255, 0x50 / 255, 0x4d / 255);
export const ACCENT_BG = rgb(0xf5 / 255, 0xf7 / 255, 0xfa / 255);
export const PRIMARY_BG = rgb(0xe6 / 255, 0xf3 / 255, 0xfb / 255);

/* ------------------------------------------------------------------ */
/*  Layout helpers                                                     */
/* ------------------------------------------------------------------ */

export const PAGE_W = 595.28; // A4 width in points (72 dpi)
export const PAGE_H = 841.89;
export const MARGIN = 50;
export const CONTENT_W = PAGE_W - MARGIN * 2;

/** Rows/footers must not render below this baseline. */
export const PAGE_BOTTOM_LIMIT = 100;

export type PdfPage = ReturnType<PDFDocument["addPage"]>;

/**
 * Sanitize text for StandardFonts.Helvetica which only supports WinAnsi.
 *
 * Iteration 9 — pdf-lib's StandardFonts.Helvetica throws on characters
 * outside its glyph table (e.g. accented characters that aren't in
 * WinAnsi, certain symbols). To stay safe and avoid embedding a custom
 * font (which would balloon the PDF size), we normalize accented
 * characters to their ASCII equivalents before drawing.
 *
 * This is a lossy conversion — acceptable for internal PDF reports.
 *
 * T-368 (REPT-500): NULL-SAFE — undefined/null (label-map misses, optional
 * domain fields) render as "" instead of crashing `String.normalize`.
 */
export function sanitizePdfText(text: string | null | undefined): string {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, "?");
}

/**
 * T-368 (REPT-500) — WinAnsi-safe DZD amount string.
 *
 * `formatDzdPlain` intentionally emits U+202F (NARROW NO-BREAK SPACE) as
 * the fr-FR grouping separator — correct for HTML display (UI-301), fatal
 * for Helvetica drawText. This formatter keeps the visual grouping but
 * replaces non-ASCII spaces with a regular space, and never throws.
 */
export function dzdPdf(amount: number): string {
  if (!Number.isFinite(amount)) return "0";
  return amount
    .toLocaleString("fr-FR", { maximumFractionDigits: 0, useGrouping: true })
    .replace(/[\u202f\u00a0\u2009]/g, " ");
}

export function drawHeader(doc: PDFDocument, font: PDFFont, title: string): PdfPage {
  const page = doc.addPage([PAGE_W, PAGE_H]);
  const navy = rgb(0.055, 0.18, 0.32);
  const blue = rgb(0.01, 0.40, 0.74);
  const nameX = MARGIN + 70;
  page.drawRectangle({x:MARGIN,y:PAGE_H-80,width:CONTENT_W,height:2,color:blue});
  page.drawRectangle({x:MARGIN,y:PAGE_H-80,width:62,height:2,color:rgb(1,0.43,0.02)});
  page.drawText("EL-IMTIYAZ", {x:nameX,y:PAGE_H-40,size:19,font,color:navy});
  page.drawText("Établissement Scolaire Privé", {x:nameX,y:PAGE_H-56,size:9,font,color:blue});
  const available = PAGE_W - MARGIN - nameX - Math.max(
    font.widthOfTextAtSize("EL-IMTIYAZ",19),
    font.widthOfTextAtSize("Établissement Scolaire Privé",9)
  ) - 18;
  const supported = new Set(font.getCharacterSet());
  const heading = Array.from(title.normalize("NFC").replace(/[–—]/g, "-"), c => c.codePointAt(0)! <= 255 && supported.has(c.codePointAt(0)!) ? c : "?").join("");
  const lines = wrapText(heading, font, 13, available);
  const size = Math.min(13, 46 / Math.max(1, lines.length),
    ...lines.map(line => available * 13 / Math.max(1,font.widthOfTextAtSize(line,13))));
  lines.forEach((line,j)=>page.drawText(line,{
    x:PAGE_W-MARGIN-font.widthOfTextAtSize(line,size),
    y:PAGE_H-44+((lines.length-1)/2-j)*size*1.2,
    size,font,color:navy,
  }));
  return page;
}

// One embedded asset per document, shared by every continuation page.
// The bytes are bundled so offline exports never need file or HTTP access.
export async function saveSchoolPdf(doc: PDFDocument, header: "classic" | "history" = "classic") {
  const logo = await doc.embedPng(SCHOOL_LOGO);
  const {width,height} = logo.scaleToFit(header === "history" ? 56 : 60, 36);
  const y = PAGE_H - (header === "history" ? 39 : 40) - height / 2;
  for (const page of doc.getPages()) {
    page.drawImage(logo, {x:MARGIN,y,width,height});
  }
  return doc.save();
}

/**
 * T-368 (REPT-501) — continuation-page header for table-flow generators.
 *
 * The report-document pattern generalized: "(suite)" keeps the operator
 * orientated when a table spans pages.
 */
export function continuationHeader(
  doc: PDFDocument,
  font: PDFFont,
  title: string,
): PdfPage {
  return drawHeader(doc, font, `${title} (suite)`);
}

/**
 * Contact-line footer (drawn by stampPageFooters on every page).
 *
 * T-368 (REPT-502): the old implementation hardcoded "Page 1/1" — a lie on
 * every multi-page document. Page numbers now come from
 * `stampPageFooters` AFTER all content is rendered (two-pass: render, then
 * stamp the true count).
 *
 * S47 (the owner-reported "still misaligned" PDF): the contact line is
 * ~310pt wide at size 8, but "Généré le …" was pinned at a fixed
 * `PAGE_W - MARGIN - 200` (x≈345) — the two footer texts OVERLAPPED by
 * ~15pt on every page of every generated document. The right-side texts
 * are now MEASURED and right-aligned at the margin, so any date length
 * keeps a real gap after the contact line.
 */
export function drawFooter(page: PdfPage, font: PDFFont, generatedAt: string) {
  const y = 40;
  page.drawLine({
    start: { x: MARGIN, y: y + 20 },
    end: { x: PAGE_W - MARGIN, y: y + 20 },
    thickness: 0.5,
    color: BORDER,
  });
  page.drawText(
    "El-Imtiyaz · Oran, Algérie",
    { x: MARGIN, y, size: 8, font, color: TEXT_MUTED },
  );
  const gen = `Généré le ${formatDateTime(generatedAt)}`;
  page.drawText(gen, {
    x: PAGE_W - MARGIN - font.widthOfTextAtSize(gen, 8),
    y,
    size: 8,
    font,
    color: TEXT_MUTED,
  });
}

/**
 * T-368 (REPT-502) — two-pass page numbering: call AFTER the generator has
 * rendered every page. Writes the separator + contact line + the TRUE
 * "Page i/N" on EVERY page (continuation pages previously carried no
 * footer at all). S47: the label is right-aligned at the margin (was a
 * fixed offset that left it floating mid-right).
 */
export function stampPageFooters(doc: PDFDocument, font: PDFFont, generatedAt = new Date().toISOString()) {
  const pages = doc.getPages();
  const total = pages.length;
  pages.forEach((page, i) => {
    drawFooter(page, font, generatedAt);
    const label = `Page ${i + 1}/${total}`;
    page.drawText(label, {
      x: PAGE_W - MARGIN - font.widthOfTextAtSize(label, 8),
      y: 26,
      size: 8,
      font,
      color: TEXT_MUTED,
    });
  });
}

/**
 * T-368 (REPT-500) — WinAnsi-safe key/value draw. The website port (T-194)
 * sanitizes at this seam; the desktop reference now does the same.
 */
export function drawKeyValue(
  page: PdfPage,
  font: PDFFont,
  x: number,
  y: number,
  label: string,
  value: string | null | undefined,
  labelWidth = 110,
) {
  page.drawText(sanitizePdfText(label), { x, y, size: 9, font, color: TEXT_MUTED });
  page.drawText(sanitizePdfText(value), { x: x + labelWidth, y, size: 10, font, color: TEXT_PRIMARY });
}

export function drawBox(
  page: PdfPage,
  x: number,
  y: number,
  w: number,
  h: number,
  fill?: ReturnType<typeof rgb>,
  stroke?: ReturnType<typeof rgb>,
) {
  page.drawRectangle({
    x, y, width: w, height: h,
    color: fill,
    borderColor: stroke,
    borderWidth: stroke ? 0.5 : 0,
  });
}

/**
 * S46 (the statement-alignment fix) — draw a table cell, clipping with an
 * ellipsis when the text would run past its column width. Long labels (the
 * 95pt "En cours d'encaissement", a long receipt number) can never collide
 * with the next column again; the ellipsis keeps the truncation honest.
 */
export function drawCellClipped(
  page: PdfPage,
  font: PDFFont,
  text: string,
  x: number,
  y: number,
  size: number,
  maxW: number,
  color: ReturnType<typeof rgb>,
) {
  const t = sanitizePdfText(text);
  if (font.widthOfTextAtSize(t, size) <= maxW) {
    page.drawText(t, { x, y, size, font, color });
    return;
  }
  let s = t;
  while (s.length > 0 && font.widthOfTextAtSize(`${s}...`, size) > maxW) {
    s = s.slice(0, -1);
  }
  page.drawText(`${s}...`, { x, y, size, font, color });
}

export function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (font.widthOfTextAtSize(test, size) > maxWidth) {
      if (current) lines.push(current);
      current = w;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}
