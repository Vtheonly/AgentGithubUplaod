/**
 * G-DETECT-4 (EXECUTION-PLAN §16.3) — the light-theme + exports acceptance
 * gate: verify + close.
 *
 * The fourth and last §16 gate, delivered census-style (the G-DETECT-3
 * precedent): each axis is verified AT HEAD by source-scan pins plus
 * behavioral artifact checks; NO restyle or engine change happens here — a
 * FAILING axis is a defect to fix under the §16 rules, never silently
 * suppressed.
 *
 *   Axis 1 — FULL-LIGHT inspector/console census: every inspector/console
 *            surface renders in the light primary theme — zero fixed-dark
 *            surfaces (utilities or hexes) outside the theme tokens; the
 *            light-first boot seams pinned (index.html class="light" +
 *            #f7f9fb meta; dashboard-theme getter fallbacks light-first);
 *            BUG-075's module-level palette capture verified DEAD at HEAD
 *            (the mix-cards live resolvers). Behavioral theme coverage in
 *            the same battery: t-546's 25 Clair-Épuré flip pins (the token
 *            system, the :root inversion, the boot chain, the channel
 *            twins, the stale-capture death).
 *
 *   Axis 2 — the ≥100-row WinAnsi-safe exports: BOTH export stacks
 *            (inspectorPdf → generateReportPdf; inspectorXlsx →
 *            buildXlsxBuffer) produce COMPLETE, CORRECTLY-PAGINATED,
 *            WinAnsi-safe artifacts from a 120-record corpus carrying
 *            é/è and Arabic content. The UI-level click-path pins are
 *            t-632's (95 records, the failed-download toast, the searched
 *            XLSX subset, the support-details confinement) — this gate
 *            extends the corpus past the 100-row mandate.
 *
 * Census surface family (the §16.2 inspector/console scope, documented):
 *   analytics-tab.tsx · components/enrollment-breakdown.tsx · the analytics/ family
 *   (data-inspector*, operational-query-console, mix-cards, the cards) ·
 *   the financials inspector pair (webhook-diagnostics-card,
 *   anomaly-explainer-modal) · shared/ui/dashboard-theme.ts.
 *   Classified allowlist (NOT dark leftovers): status-badge/segment
 *   `text-white` ON colored fills, and the documented theme-stable chart
 *   constant tables (AGING_COLORS, INSPECTOR_CONTRIBUTOR_PALETTE,
 *   CATEGORY_TILES) — fills for chart marks, never surfaces.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { sanitizePdfText } from "../../../infrastructure/receipt-pdf/shared";
import { inspectorPdf, inspectorXlsx } from "../../../features/dashboard/components/analytics/inspector-export";
import { buildResolution } from "../../../features/dashboard/components/analytics/data-inspector-lineage";
import { extractText } from "../../_helpers/pdf-text";
import type { Parent } from "../../../domain/model/parent";
import type { Payment } from "../../../domain/model/payment";

const SRC = join(__dirname, "../../../");
const ANALYTICS_DIR = join(SRC, "features/dashboard/components/analytics");

/** Walk a directory collecting .ts(x) files (the census scan convention —
 *  test files excluded, the G-DETECT-3 whole-tree rule). */
function collectFiles(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) collectFiles(full, acc);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) acc.push(full);
  }
  return acc;
}

/** The documented inspector/console surface census family. */
const CENSUS_SURFACES: string[] = [
  join(SRC, "features/dashboard/tabs/analytics-tab.tsx"),
  join(SRC, "features/dashboard/components/enrollment-breakdown.tsx"),
  ...collectFiles(ANALYTICS_DIR),
  join(SRC, "features/financials/webhook-diagnostics-card.tsx"),
  join(SRC, "ai/ui/anomaly-explainer-modal.tsx"),
  join(SRC, "shared/ui/dashboard-theme.ts"),
];
const CENSUS_TEXT = CENSUS_SURFACES.map((f) => readFileSync(f, "utf8"));

/** Fixed-DARK surface patterns that ignore the theme tokens — none may
 *  remain in the census family. Chart fills and status-badge text on
 *  colored backgrounds are the classified allowlist, not surfaces. */
const DARK_SURFACE_PATTERNS: [string, RegExp][] = [
  ["dark bg utilities (bg-slate/gray/zinc/neutral/stone-800..950)", /\bbg-(?:slate|gray|zinc|neutral|stone)-(?:8\d\d|9\d\d)\b/],
  ["bg-black", /\bbg-black\b/],
  ["dark arbitrary bg hex (bg-[#0xxxxx..#3xxxxx])", /bg-\[#(?:[0-3][0-9a-fA-F]{5})\]/],
  ["inline dark backgroundColor hex literal", /backgroundColor:\s*["']#(?:[0-3][0-9a-fA-F]{5})["']/],
];

describe("G-DETECT-4 axis 1 — the full-light inspector/console census", () => {
  it("the census family is present and non-trivial (the documented scope)", () => {
    // The family must cover the inspector, the console, the student breakdown and the
    // financials inspector pair — the census is over REAL files, not a wish list.
    expect(CENSUS_SURFACES.length).toBeGreaterThan(20);
    for (const required of [
      "tabs/analytics-tab.tsx",
      "components/enrollment-breakdown.tsx",
      "data-inspector-core.tsx",
      "data-inspector-lineage.ts",
      "operational-query-console.tsx",
      "mix-cards.tsx",
      "webhook-diagnostics-card.tsx",
      "anomaly-explainer-modal.tsx",
      "dashboard-theme.ts",
    ]) {
      expect(CENSUS_SURFACES.some((f) => f.includes(required)), required).toBe(true);
    }
  });

  it("zero dark surface leftovers across the whole inspector/console family", () => {
    for (const [label, pattern] of DARK_SURFACE_PATTERNS) {
      const offenders: string[] = [];
      CENSUS_SURFACES.forEach((f, i) => {
        if (pattern.test(CENSUS_TEXT[i])) offenders.push(f.replace(SRC, ""));
      });
      expect(offenders, `${label}: ${offenders.join(", ")}`).toEqual([]);
    }
  });

  it("the boot chain is light-first (T-589/D-19: class=\"light\" + the #f7f9fb meta)", () => {
    const html = readFileSync(join(SRC, "..", "index.html"), "utf8");
    expect(html).toContain('<html lang="fr" class="light">');
    expect(html).toContain('name="theme-color" content="#f7f9fb"');
  });

  it("the shared dashboard theme resolves LIVE with light-first fallbacks (BUG-075's capture class dead)", () => {
    const theme = readFileSync(join(SRC, "shared/ui/dashboard-theme.ts"), "utf8");
    // The getter discipline: every chartPalette member re-reads the ACTIVE tokens.
    expect(theme).toContain("get primary()");
    expect(theme).toMatch(/resolveToken\("--brand-blue", "#2563eb"\)/);
    expect(theme).toMatch(/resolveToken\("--status-danger", "#dc2626"\)/);
    // T-589: the var() fallbacks are light-first (:root IS the light set).
    expect(theme).toContain("the fallbacks are now the LIGHT-first");
  });

  it("BUG-075 verified dead at HEAD — mix-cards resolves through the LIVE chartPalette getters", () => {
    const mix = readFileSync(join(ANALYTICS_DIR, "mix-cards.tsx"), "utf8");
    expect(mix).toContain("get cash()");
    expect(mix).toContain("return chartPalette.primary;");
    // The frozen module-level capture class: a const colors map of literal
    // hexes — the T-546 stale-capture family's last survivor must stay dead.
    expect(mix).not.toMatch(/const colors[^=]*=\s*\{\s*(?:cash|check|transfer):\s*["']#/);
  });

  it("the inspector's rogue export stacks stay dead (T-632: no second ExcelJS/PDFDocument engine)", () => {
    const core = readFileSync(join(ANALYTICS_DIR, "data-inspector-core.tsx"), "utf8");
    expect(core).not.toContain("ExcelJS");
    expect(core).not.toContain("PDFDocument");
    // The old 80-row / 130-character truncation constants.
    expect(core).not.toMatch(/slice\(0,\s*(?:80|130)\)/);
    const exportAdapter = readFileSync(join(ANALYTICS_DIR, "inspector-export.ts"), "utf8");
    expect(exportAdapter).toContain("generateReportPdf");
    expect(exportAdapter).toContain("dzdPdf");
    expect(exportAdapter).toContain("buildXlsxBuffer");
    expect(exportAdapter).not.toMatch(/from\s+["'](?:pdf-lib|exceljs)["']/);
  });

  it("the WinAnsi pair + the unified engines are each defined ONCE (the whole-tree scan)", () => {
    const all = collectFiles(SRC).map((f) => ({ f, t: readFileSync(f, "utf8") }));
    const definersOf = (re: RegExp) => all.filter(({ t }) => re.test(t)).map(({ f }) => f.replace(SRC, ""));
    expect(definersOf(/export function sanitizePdfText\b/)).toEqual(["infrastructure/receipt-pdf/shared.ts"]);
    expect(definersOf(/export function dzdPdf\b/)).toEqual(["infrastructure/receipt-pdf/shared.ts"]);
    expect(definersOf(/export async function generateReportPdf\b/)).toEqual(["infrastructure/receipt-pdf/report-document.ts"]);
    expect(definersOf(/export (?:async )?function buildXlsxBuffer\b/)).toEqual(["infrastructure/excel/export-engine.ts"]);
  });
});

/* ================================================================== */
/* Axis 2 — the ≥100-row WinAnsi-safe export corpus (é / è / Arabic)  */
/* ================================================================== */

/** The G-DETECT-4 corpus: 120 records — MORE than the mandated 100 — with
 *  accented French and Arabic family names, real receipt numbers. */
const CORPUS_SIZE = 120;
const ARABIC_FAMILY = "عائلة بن يوسف محمد";
const ACCENTED_FAMILY = "Famille Béchard-Léon";
const parents = [
  { id: "parent-arabic", displayName: ARABIC_FAMILY, firstName: "", lastName: "", code: "PAR-1001", phone: "0550 11 22 33" },
  { id: "parent-accented", displayName: ACCENTED_FAMILY, firstName: "", lastName: "", code: "PAR-1002", phone: "0550 44 55 66" },
  { id: "parent-plain", displayName: "Famille Tahar Amrane", firstName: "", lastName: "", code: "PAR-1003", phone: "0550 77 88 99" },
] as unknown as Parent[];

const payments: Payment[] = Array.from({ length: CORPUS_SIZE }, (_, i): Payment => ({
  id: `g4-${i}`,
  tenantId: "t1",
  parentId: parents[i % 3].id,
  studentId: null,
  receiptNumber: `REC-2026-${String(i + 1).padStart(6, "0")}`,
  amount: 1000,
  category: "tuition",
  installmentId: null,
  proofUrl: null,
  notes: "Versement scolarité école El-Imtiyaz",
  method: "cash",
  status: "paid",
  collectedBy: "staff",
  collectedAt: `2026-10-${String((i % 20) + 5).padStart(2, "0")}T10:00:00Z`,
  createdAt: "2026-10-01T10:00:00Z",
  updatedAt: "2026-10-01T10:00:00Z",
}));

const resolved = buildResolution(
  { domain: "revenue", title: "Recettes", sourceValue: CORPUS_SIZE * 1000 },
  {
    students: [], parents, classes: [], assessments: [], attendance: [],
    payments, installments: [], debts: [], ledger: [],
    academicYear: "2026-2027",
    range: { from: "2026-09-01", to: "2027-06-30" },
  },
);

describe("G-DETECT-4 axis 2 — the ≥100-row WinAnsi-safe exports", () => {
  it("the corpus resolves completely (120 lineage records over the 100-row mandate)", () => {
    expect(resolved.records).toHaveLength(CORPUS_SIZE);
    // The accented + Arabic contributors are really inside the resolved rows.
    const names = resolved.records.map((r) => r.contributorName);
    expect(names).toContain(ACCENTED_FAMILY);
    expect(names).toContain(ARABIC_FAMILY);
    expect(resolved.resolvedValue).toBe(CORPUS_SIZE * 1000);
  });

  it("the PDF export is complete: every one of the 120 references is drawn", async () => {
    const bytes = await inspectorPdf(resolved, resolved.records, "");
    const pdf = await PDFDocument.load(bytes);
    // Correctly paginated: 120 sections CANNOT fit one page.
    expect(pdf.getPageCount()).toBeGreaterThan(3);
    const text = await extractText(bytes);
    for (const p of payments) expect(text).toContain(p.receiptNumber);
  });

  it("the PDF is WinAnsi-safe with é/è/Arabic: accents fold, Arabic degrades to the documented '?' form, nothing throws", async () => {
    const bytes = await inspectorPdf(resolved, resolved.records, "");
    const text = await extractText(bytes);
    // é/è fold to their ASCII equivalents through sanitizePdfText (NFD strip).
    expect(text).toContain(sanitizePdfText(ACCENTED_FAMILY));
    // Arabic is outside WinAnsi: the documented lossy '?' conversion — the
    // draw never throws (loading + extraction above IS the safety proof).
    expect(text).toContain(sanitizePdfText(ARABIC_FAMILY));
    expect(sanitizePdfText(ARABIC_FAMILY)).toMatch(/^\?+/);
  });

  it("the PDF pagination is TRUE pagination (the real Page i/N stamps on every page)", async () => {
    const bytes = await inspectorPdf(resolved, resolved.records, "");
    const pdf = await PDFDocument.load(bytes);
    const total = pdf.getPageCount();
    const text = await extractText(bytes);
    expect(text).toContain(`Page 1/${total}`);
    expect(text).toContain(`Page ${total}/${total}`);
  });

  it("the XLSX export is complete: the Détail census is 121 rows (120 records + header)", async () => {
    const bytes = await inspectorXlsx(resolved, resolved.records, "");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer);
    const detail = wb.getWorksheet("Détail");
    expect(detail?.rowCount).toBe(CORPUS_SIZE + 1);
    expect(wb.getWorksheet("Détails techniques")?.rowCount).toBe(CORPUS_SIZE + 1);
    // The Synthèse declares the true exported census (found by label, not
    // position — the formula-steps rows follow and would shift a pin).
    const synthese = wb.getWorksheet("Synthèse");
    let exportedCount: unknown;
    synthese?.eachRow((row) => {
      if (row.getCell(1).value === "Lignes exportées") exportedCount = row.getCell(2).value;
    });
    expect(exportedCount).toBe(CORPUS_SIZE);
  });

  it("the XLSX preserves é/è/Arabic verbatim (Unicode-safe) and keeps amounts numeric", async () => {
    const bytes = await inspectorXlsx(resolved, resolved.records, "");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer);
    const detail = wb.getWorksheet("Détail");
    const familyCells: string[] = [];
    const amounts: unknown[] = [];
    for (let r = 2; r <= (CORPUS_SIZE + 1); r += 1) {
      familyCells.push(String(detail?.getRow(r).getCell(1).value ?? ""));
      amounts.push(detail?.getRow(r).getCell(7).value);
    }
    // Verbatim Unicode — NO sanitization on the XLSX side.
    expect(familyCells).toContain(ARABIC_FAMILY);
    expect(familyCells).toContain(ACCENTED_FAMILY);
    // Every amount is the numeric 1000, never a formatted string.
    expect(amounts.filter((v) => v === 1000)).toHaveLength(CORPUS_SIZE);
    expect(amounts.some((v) => typeof v === "string")).toBe(false);
  });
});
