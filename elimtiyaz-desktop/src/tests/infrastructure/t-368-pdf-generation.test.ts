/**
 * T-368 (67th session) — the PDF generation RED→GREEN suite (REPT-500/501/502).
 *
 * Documents the owner mandate: "every section where PDF generation exists
 * must produce correct results". The suite pins, per document type:
 *
 *   REPT-500 — WinAnsi safety: every generator must render REALISTIC data
 *     (amounts >= 1 000 DZD — formatDzdPlain emits U+202F grouping; Arabic-
 *     script names) without pdf-lib's Helvetica throwing
 *     "WinAnsi cannot encode". RED proof (probe, 2026-09-14):
 *     `new Intl.NumberFormat("fr-FR").format(175000)` = "175 000"
 *     (codepoints 31 37 35 202f 30 30 30) → drawText THROWS.
 *
 *   REPT-501 — completeness: long documents must paginate instead of
 *     silently truncating (the account statement's 25-row cap + y<100
 *     breaks; the bulletin's y<100 break).
 *
 *   REPT-502 — honest pagination: multi-page documents must carry a real
 *     "Page i/N" on every page (the old drawFooter hardcodes "Page 1/1").
 *
 * Verification ladder for this file: vitest (this suite) + the FULL repo
 * suite + tsc --noEmit + eslint (re-run after every change, incl. tests).
 */
import { describe, it, expect } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { generatePaymentReceiptPdf } from "../../infrastructure/receipt-pdf/payment-receipt";
import { generateAccountStatementPdf } from "../../infrastructure/receipt-pdf/account-statement";
import { generateBulletinPdf } from "../../infrastructure/receipt-pdf/bulletin";
import { generatePayslipPdf } from "../../infrastructure/receipt-pdf/payslip";
import { generateReportPdf, type ReportSpec } from "../../infrastructure/receipt-pdf/report-document";
import type { Payment, ParentFinancialProfile } from "../../domain/model/payment";
import type { Parent } from "../../domain/model/parent";
import type { Student, AcademicLevel } from "../../domain/model/student";
import type { Assessment, Subject, AcademicTerm } from "../../domain/model/academic";
import type { Personnel } from "../../domain/model/personnel";

/* ============================================================ */
/*  Fixtures (domain-typed per REG-007 — no `as unknown` casts)  */
/* ============================================================ */

const BASE_ISO = "2026-09-10T10:00:00.000Z";

function makeParent(overrides: Partial<Parent> = {}): Parent {
  return {
    id: "par-001",
    tenantId: "ten-001",
    code: "PAR-2026-A4F9",
    firstName: "Mourad",
    lastName: "BENCHIKH",
    displayName: "BENCHIKH Mourad",
    gender: "male",
    phone: "+213 555 010 203",
    whatsapp: null,
    email: "benchik@example.dz",
    occupation: null,
    address: null,
    cityTier: null,
    transportDestination: null,
    preferredLanguage: "fr",
    avatarUrl: null,
    ...overrides,
  } as Parent;
}

function makePayment(overrides: Partial<Payment> = {}): Payment {
  return {
    id: "8f14e45f-ceea-4672-8eaf-000000000001",
    tenantId: "ten-001",
    receiptNumber: "REC-2026-000123",
    parentId: "par-001",
    studentId: null,
    amount: 45_000,
    method: "cash",
    status: "paid",
    category: "tuition",
    installmentId: null,
    proofUrl: null,
    notes: null,
    collectedBy: "Comptoir staff",
    collectedAt: BASE_ISO,
    createdAt: BASE_ISO,
    updatedAt: BASE_ISO,
    ...overrides,
  };
}

function makeStudent(overrides: Partial<Student> = {}): Student {
  return {
    id: "stu-001",
    tenantId: "ten-001",
    code: "ELV-2026-001234",
    parentId: "par-001",
    firstName: "Sara",
    lastName: "BENCHIKH",
    displayName: "BENCHIKH Sara",
    gender: "female",
    birthDate: "2014-03-12",
    enrollmentDate: "2026-09-01",
    level: "primaire" as AcademicLevel,
    gradeYear: 3,
    gradeLevel: "3AP" as Student["gradeLevel"],
    classId: "cls-001",
    photoUrl: null,
    medicalNotes: null,
    transportTier: null,
    status: "active",
    ...overrides,
  } as Student;
}

function makeAssessment(overrides: Partial<Assessment> = {}): Assessment {
  return {
    id: `asm-${Math.random().toString(36).slice(2, 10)}`,
    studentId: "stu-001",
    classId: "cls-001",
    subjectId: "sub-001",
    term: "T1" as AcademicTerm,
    academicYear: "2026/2027",
    devoir1: 14,
    devoir2: 12,
    examen: 15,
    cc: null,
    subjectAverage: 13.8,
    coefficient: 2,
    coefficientDevoir1: 1,
    coefficientDevoir2: 1,
    coefficientExamen: 2,
    coefficientCc: 0,
    enteredBy: "staff",
    ...overrides,
  } as Assessment;
}

function makeSubject(overrides: Partial<Subject> = {}): Subject {
  return {
    id: "sub-001",
    tenantId: "ten-001",
    code: "MATH",
    name: "Mathematiques",
    nameAr: null,
    cycle: "primaire",
    level: "primaire" as AcademicLevel,
    coefficient: 2,
    passingGrade: 10,
    isExtracurricular: false,
    isActive: true,
    teacherId: null,
    ...overrides,
  } as Subject;
}

function makePersonnel(overrides: Partial<Personnel> = {}): Personnel {
  return {
    id: "per-001",
    tenantId: "ten-001",
    userId: null,
    firstName: "Amina",
    lastName: "HAMIDI",
    staffCategory: "teacher",
    roleId: "teacher",
    departmentId: null,
    supervisorId: null,
    position: "Professeure de mathematiques",
    phone: "+213 555 040 506",
    email: "a.hamidi@elimtiyaz.dz",
    address: null,
    hireDate: "2025-09-01",
    terminationDate: null,
    salary: 65_000,
    paymentMethod: null,
    bankAccount: null,
    weeklyHoursTarget: 36,
    weeklyHoursLogged: 34,
    avatarUrl: null,
    status: "active",
    bonuses: [],
    documents: [],
    notes: [],
    emergencyContact: null,
    ...overrides,
  } as Personnel;
}

/** Load generated bytes back into pdf-lib — proves a structurally valid PDF. */
async function loadPdf(bytes: Uint8Array): Promise<PDFDocument> {
  return PDFDocument.load(bytes, { ignoreEncryption: true });
}

/**
 * Extract the drawn text of every page (T-368 verification layer).
 *
 * pdf-lib writes text operators as hex strings (`<4D41524B…> Tj`) or
 * literal strings (`(Page 1/2) Tj`) inside Flate-compressed content
 * streams. This helper inflates each page's streams (Node zlib) and
 * decodes both string forms — giving the suite REAL text assertions
 * (row completeness, page labels, footnote markers) without an external
 * PDF parser.
 */
import zlib from "node:zlib";
import { PDFRawStream, PDFArray } from "pdf-lib";

function decodeDrawnStrings(content: string): string[] {
  const out: string[] = [];
  for (const m of content.matchAll(/<([0-9A-Fa-f\s]+)>\s*Tj/g)) {
    const hex = m[1].replace(/\s+/g, "");
    let s = "";
    for (let i = 0; i + 1 < hex.length; i += 2) {
      s += String.fromCharCode(Number.parseInt(hex.slice(i, i + 2), 16));
    }
    out.push(s);
  }
  for (const m of content.matchAll(/\(((?:[^()\\]|\\.)*)\)\s*Tj/g)) {
    out.push(m[1].replace(/\\([()\\])/g, "$1"));
  }
  return out;
}

async function extractPageText(doc: PDFDocument): Promise<string[]> {
  const pages: string[] = [];
  for (const page of doc.getPages()) {
    const contents = page.node.Contents();
    let text = "";
    const collect = (obj: unknown) => {
      if (obj instanceof PDFRawStream) {
        const raw = obj.getContents();
        text += zlib.inflateSync(Buffer.from(raw)).toString("latin1");
      }
    };
    if (contents instanceof PDFArray) {
      for (let i = 0; i < contents.size(); i++) {
        collect(doc.context.lookup(contents.get(i)));
      }
    } else {
      collect(doc.context.lookup(contents));
    }
    pages.push(decodeDrawnStrings(text).join("\u000a"));
  }
  return pages;
}

/* ============================================================ */
/*  REPT-500 — WinAnsi safety on realistic amounts                */
/* ============================================================ */

describe("T-368 / REPT-500 — PDF generators survive realistic DZD amounts", () => {
  it("payment receipt renders a 45 000 DZD payment (U+202F grouping) without throwing", async () => {
    const payment = makePayment({ amount: 45_000 });
    const bytes = await generatePaymentReceiptPdf(payment, makeParent());
    const doc = await loadPdf(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(bytes.length).toBeGreaterThan(1_000);
  });

  it("payment receipt renders non-cash method-specific payments (check fields)", async () => {
    const payment = makePayment({
      amount: 120_000,
      method: "check",
      status: "pending",
      checkNumber: "CHQ-778899",
      checkBankName: "BNA — Agence Boumerdes",
      notes: "Chèque postdaté, encaissement fin de mois après autorisation de la direction.",
    });
    const bytes = await generatePaymentReceiptPdf(payment, makeParent());
    await loadPdf(bytes);
  });

  it("payment receipt renders Arabic-script parent names without throwing", async () => {
    const parent = makeParent({
      displayName: "بن شيخ مراد",
      firstName: "مراد",
      lastName: "بن شيخ",
    });
    const bytes = await generatePaymentReceiptPdf(makePayment({ amount: 9_500 }), parent);
    await loadPdf(bytes);
  });

  it("account statement renders paid/pending/refunded totals >= 1000 DZD without throwing", async () => {
    const payments = [
      makePayment({ amount: 210_000, status: "paid" }),
      makePayment({ amount: 95_000, status: "paid" }),
      makePayment({ amount: 15_000, status: "pending" }),
      makePayment({ amount: 7_500, status: "refunded" }),
    ];
    const bytes = await generateAccountStatementPdf(payments, makeParent());
    await loadPdf(bytes);
  });

  it("payslip renders a 65 000 DZD salary without throwing", async () => {
    const bytes = await generatePayslipPdf(makePersonnel({ salary: 65_000 }));
    await loadPdf(bytes);
  });

  it("bulletin renders accented French student identity without throwing", async () => {
    const bytes = await generateBulletinPdf({
      student: makeStudent({ firstName: "Éléonore", lastName: "MAÏZIÈRE" }),
      term: "T1",
      assessments: [makeAssessment()],
      gpa: 12.5,
      subjects: [makeSubject()],
      className: "3AP-A",
    });
    await loadPdf(bytes);
  });
});

/* ============================================================ */
/*  REPT-501 — completeness: no silent truncation                 */
/* ============================================================ */

describe("T-368 / REPT-501 — long PDFs paginate instead of truncating", () => {
  it("account statement with 60 payments renders MULTIPLE pages (the old cap was 25)", async () => {
    const payments = Array.from({ length: 60 }, (_, i) =>
      makePayment({
        amount: 5_000 + i * 100,
        receiptNumber: `REC-2026-${String(i + 1).padStart(6, "0")}`,
        collectedAt: new Date(Date.parse(BASE_ISO) - i * 86_400_000).toISOString(),
      }),
    );
    const bytes = await generateAccountStatementPdf(payments, makeParent());
    const doc = await loadPdf(bytes);
    // 60 rows × 16pt ≈ 960pt of table alone — cannot fit a single 841pt page.
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
    // REPT-501 completeness pin: EVERY receipt number is drawn somewhere.
    const pages = await extractPageText(doc);
    const allText = pages.join("\u000a");
    for (const p of payments) {
      expect(allText).toContain(p.receiptNumber);
    }
    expect(allText).toContain("60 transaction(s)");
  });

  it("bulletin with 50 assessment rows renders MULTIPLE pages (the old y<100 break lost rows)", async () => {
    const subjects = Array.from({ length: 10 }, (_, i) =>
      makeSubject({ id: `sub-${i}`, name: `Matiere ${i + 1}`, code: `SUB${i}` }),
    );
    const assessments = Array.from({ length: 50 }, (_, i) =>
      makeAssessment({ subjectId: `sub-${i % 10}` }),
    );
    const bytes = await generateBulletinPdf({
      student: makeStudent(),
      term: "T1",
      assessments,
      gpa: 11.4,
      subjects,
      className: "3AP-A",
    });
    const doc = await loadPdf(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
  });

  it("report document renders its footnote even when tables fill pages", async () => {
    const spec: ReportSpec = {
      title: "RAPPORT DE VERIFICATION",
      meta: [["Periode", "2026/2027"]],
      sections: Array.from({ length: 3 }, (_, s) => ({
        heading: `Section ${s + 1}`,
        table: {
          columns: ["#", "Libelle", "Montant"],
          widths: [0.6, 3, 1.6],
          rows: Array.from({ length: 40 }, (_, i) => [
            String(s * 40 + i + 1),
            "Ligne de verification du moteur de restitution",
            "12 500",
          ]),
        },
      })),
      footnote: "FOOTNOTE-PRESENTE-MARQUEUR — document de travail interne.",
    };
    const bytes = await generateReportPdf(spec);
    const doc = await loadPdf(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
    // REPT-501 completeness pin: the footnote text is actually DRAWN (the
    // old code silently dropped it when the tables filled the pages).
    const pages = await extractPageText(doc);
    expect(pages.join("\u000a")).toContain("FOOTNOTE-PRESENTE-MARQUEUR");
  });
});

/* ============================================================ */
/*  REPT-502 — honest page numbers                                */
/* ============================================================ */

describe("T-368 / REPT-502 — multi-page documents carry real page counts", () => {
  it("a multi-page statement no longer claims 'Page 1/1'", async () => {
    const payments = Array.from({ length: 40 }, (_, i) =>
      makePayment({ receiptNumber: `REC-2026-${String(i + 1).padStart(6, "0")}`, amount: 4_200 }),
    );
    const bytes = await generateAccountStatementPdf(payments, makeParent());
    const doc = await loadPdf(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
    const pages = await extractPageText(doc);
    const total = doc.getPageCount();
    // REPT-502: every page carries the TRUE count — page 1 says 1/N, the
    // last page says N/N, and no page claims "Page 1/1" on a multi-page doc.
    pages.forEach((pageText, i) => {
      expect(pageText).toContain(`Page ${i + 1}/${total}`);
    });
    expect(pages.some((t) => t.includes("Page 1/1"))).toBe(false);
  });

  it("a single-page receipt still says 'Page 1/1'", async () => {
    const bytes = await generatePaymentReceiptPdf(makePayment(), makeParent());
    const doc = await loadPdf(bytes);
    expect(doc.getPageCount()).toBe(1);
    const pages = await extractPageText(doc);
    expect(pages[0]).toContain("Page 1/1");
  });
});


/* ============================================================ */
/*  S46 — the statement's DRAWN GEOMETRY (the alignment fix)     */
/* ============================================================ */

/**
 * S46 (the owner-reported "visually misaligned" statement): three geometry
 * defects, proven by extracting the ACTUAL drawn text positions from the
 * produced PDF (inflate the Flate content streams, parse the Tm/Tj pairs):
 *
 *   1. The "Émis le" date drew at x=600 on a 595pt page — off the sheet,
 *      invisible on EVERY statement ever generated.
 *   2. The amount column was left-fixed at x=+460: ragged digits (7
 *      distinct right edges) and 7-digit amounts ran past the right margin.
 *   3. Continuation-page rows overlapped the table-header box; the summary
 *      row ended 8pt short of the right margin.
 */
import { inflateSync } from "node:zlib";
import { PAGE_W, MARGIN } from "../../infrastructure/receipt-pdf/shared";

interface DrawnText { x: number; y: number; size: number; bold: boolean; str: string; right: number }

/** Inflate the Flate content streams and extract every drawn text item. */
function extractTextGeometry(pdfBytes: Uint8Array): DrawnText[] {
  const buf = Buffer.from(pdfBytes);
  const latin = buf.toString("latin1");
  const out: DrawnText[] = [];
  const re = /\/Filter\s*\/FlateDecode\s*\/Length\s+(\d+)|\/Length\s+(\d+)\s*\/Filter\s*\/FlateDecode/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(latin))) {
    const len = Number(m[1] || m[2]);
    const kw = latin.indexOf("stream", m.index);
    let start = kw + 6;
    if (latin[start] === "\r") start++;
    if (latin[start] === "\n") start++;
    let content: string;
    try {
      content = inflateSync(buf.subarray(start, start + len)).toString("latin1");
    } catch {
      continue;
    }
    for (const block of content.split("BT").slice(1)) {
      const et = block.indexOf("ET");
      const body = et >= 0 ? block.slice(0, et) : block;
      const tf = body.match(/\/([A-Za-z0-9-]+)\s+([\d.]+)\s+Tf/);
      const tm = body.match(/1 0 0 1\s+(-?[\d.]+)\s+(-?[\d.]+)\s+Tm/);
      const tj = body.match(/<([0-9A-Fa-f]+)>\s+Tj/);
      if (!tf || !tm || !tj) continue;
      const hex = tj[1];
      const bytes = new Uint8Array(hex.length / 2);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
      const str = Buffer.from(bytes).toString("latin1");
      // Width via pdf-lib's own Helvetica metrics (the generator's fonts).
      const size = Number(tf[2]);
      const bold = tf[1].includes("Bold");
      const width = bold
        ? helveticaBoldMetrics.widthOfTextAtSize(str, size)
        : helveticaMetrics.widthOfTextAtSize(str, size);
      out.push({ x: Number(tm[1]), y: Number(tm[2]), size, bold, str, right: Number(tm[1]) + width });
    }
  }
  return out;
}

// The metrics instance (created once at module scope — embedding is sync-safe
// against a fresh empty doc).
const metricsDoc = await PDFDocument.create();
const helveticaMetrics = await metricsDoc.embedFont(StandardFonts.Helvetica);
const helveticaBoldMetrics = await metricsDoc.embedFont(StandardFonts.HelveticaBold);

describe("S46 — the account statement's drawn geometry", () => {
  // The alignment-defect vector: every method, the two long labels, and the
  // 7-digit amount that overflowed the margin.
  const ALIGN_PAYMENTS: Payment[] = Array.from({ length: 12 }, (_, i) =>
    makePayment({
      amount: i === 0 ? 1_350_000 : 102_000,
      method: (["cash", "check", "transfer"] as const)[i % 3],
      status: i === 1 ? "pending_clearance" : "paid",
      category: i === 2 ? "extracurricular" : "tuition",
      receiptNumber: `REC-2026-${String(i + 1).padStart(6, "0")}`,
    }),
  );

  it("NO drawn text breaches the 50pt content margins (the Émis-le date drew at x=600 — off the 595pt sheet)", async () => {
    const bytes = await generateAccountStatementPdf(ALIGN_PAYMENTS, makeParent());
    const items = extractTextGeometry(bytes);
    expect(items.length).toBeGreaterThan(40);
    const rightLimit = PAGE_W - MARGIN + 0.75; // 546.03
    for (const it of items) {
      expect(
        it.right,
        `"${it.str}" (x=${it.x}, size ${it.size}) breaches the right margin`,
      ).toBeLessThanOrEqual(rightLimit);
    }
  });

  it("the amount column shares ONE right edge — right-aligned digits (was left-fixed at +460: ragged, overflowing)", async () => {
    const bytes = await generateAccountStatementPdf(ALIGN_PAYMENTS, makeParent());
    const items = extractTextGeometry(bytes);
    // Table-row amounts: BOLD grouped numbers (the synthèse totals are size
    // 12; the count note is size 8 regular).
    const rowAmounts = items.filter(
      (it) =>
        it.bold &&
        it.size === 9 &&
        /^\d{1,3}( \d{3})+$/.test(it.str.trim()),
    );
    expect(rowAmounts.length).toBe(ALIGN_PAYMENTS.length);
    const rights = new Set(rowAmounts.map((a) => Math.round(a.right)));
    expect(rights.size).toBe(1);
    // ...and the shared edge is INSIDE the content width.
    const edge = [...rights][0];
    expect(edge).toBeLessThanOrEqual(PAGE_W - MARGIN);
    expect(edge).toBeGreaterThan(PAGE_W - MARGIN - 30);
  });

  it("the Émis-le date renders INSIDE the page (its own meta row now)", async () => {
    const bytes = await generateAccountStatementPdf(ALIGN_PAYMENTS, makeParent());
    const items = extractTextGeometry(bytes);
    const dateItems = items.filter((it) => /^\d{2}\/\d{2}\/\d{4}$/.test(it.str.trim()));
    expect(dateItems.length).toBeGreaterThanOrEqual(1);
    for (const d of dateItems) {
      expect(d.x).toBeGreaterThan(0);
      expect(d.right).toBeLessThanOrEqual(PAGE_W - MARGIN + 0.75);
    }
  });

  it("S47 — the footer never overlaps: the contact line and the 'Généré le' text keep a real gap (the ~15pt collision on EVERY page of every document, fixed)", async () => {
    const bytes = await generateAccountStatementPdf(
      Array.from({ length: 3 }, (_, i) => makePayment({ amount: 100_000 + i })),
      makeParent(),
    );
    const items = extractTextGeometry(bytes);
    const contact = items.find((it) => it.str.startsWith("El-Imtiyaz · Oran"));
    const gen = items.find((it) => it.str.startsWith("Généré le"));
    expect(contact).toBeDefined();
    expect(gen).toBeDefined();
    // The contact line ends where it ends; the generated-at text is
    // right-aligned at the margin — the gap must be POSITIVE.
    expect(gen!.x - contact!.right).toBeGreaterThanOrEqual(4);
    // And the page label sits below, right-aligned at the margin.
    const pageLabel = items.find((it) => /^Page 1\/1$/.test(it.str.trim()));
    expect(pageLabel).toBeDefined();
    expect(pageLabel!.right).toBeLessThanOrEqual(PAGE_W - MARGIN + 0.75);
  });
});

/* ============================================================ */
/*  T-579 — the every-detail receipt/statement contract (v2.3)   */
/* ============================================================ */
/*
 * The owner's v2.3 expansion: the Encaissement receipt and the account
 * statement include EVERY detail — what was paid now, the family's
 * paid-to-date, Prix justifié (net), the EXACT reste dû, the per-tranche
 * (FI/T1/T2/T3) AND per-category breakdown, the full check/transfer field
 * set, the collector, and the academic year.
 *
 * NOTE ON ACCENTS: every drawn string passes sanitizePdfText (NFD + strip
 * combining marks) — WinAnsi safety — so the assertions use the SANITIZED
 * forms ("Annee scolaire", "Prix justifie", "Reste du", "Excedent").
 */
describe("T-579 — the every-detail receipt PDF contract", () => {
  const YEAR_ID = "ay-2026-2027";
  const YEARS = [
    {
      id: YEAR_ID,
      tenantId: "ten-001",
      code: "2026-2027",
      label: "Année scolaire 2026-2027",
      startDate: "2026-09-01",
      endDate: "2027-06-30",
      termStructure: "trimestres" as never,
      isCurrent: true,
      isArchived: false,
    },
  ];

  /** The family's 4-wave commitment: FI 20k + T1..T3 100k each = 320k. */
  const INSTALLMENTS = [
    { id: "inst-fi", label: "Frais d'inscription (FI)", trancheNumber: 0 as const, amountDue: 20_000, category: "tuition" as const },
    { id: "inst-t1", label: "Tranche 1", trancheNumber: 1 as const, amountDue: 100_000, category: "tuition" as const },
    { id: "inst-t2", label: "Tranche 2", trancheNumber: 2 as const, amountDue: 100_000, category: "tuition" as const },
    { id: "inst-t3", label: "Tranche 3", trancheNumber: 3 as const, amountDue: 100_000, category: "tuition" as const },
  ].map((i) => ({
    parentId: "par-001",
    studentId: "stu-001",
    amountPaid: 0,
    amountPending: 0,
    dueDate: "2026-09-15",
    paidDate: null,
    status: "unpaid" as const,
    academicYearId: YEAR_ID,
    ...i,
  }));

  /** The check payment under test: 70k covering FI (20k) + T1 tuition (40k) + T1 transport (10k). */
  const CHECK_PAYMENT = makePayment({
    id: "pay-t579-check",
    method: "check",
    amount: 70_000,
    expectedAmount: 65_000,
    excessAmount: 5_000,
    category: null,
    academicYearId: YEAR_ID,
    checkNumber: "CHQ-2026-4471",
    checkBankName: "CPA Oran",
    checkIssueDate: "2026-11-02",
    checkClearanceDate: "2026-11-09",
    collectedBy: "Mme. KAHINA (guichet)",
  });

  const CHECK_ALLOCATIONS = [
    { id: "al-fi", installmentId: "inst-fi", category: "tuition" as const, allocatedAmount: 20_000, label: "Frais d'inscription (FI)" },
    { id: "al-t1-tui", installmentId: "inst-t1", category: "tuition" as const, allocatedAmount: 40_000, label: "Tranche 1" },
    { id: "al-t1-tra", installmentId: "inst-t1", category: "transport" as const, allocatedAmount: 10_000, label: "Transport - Tranche 1" },
  ].map((a) => ({ paymentId: CHECK_PAYMENT.id, chargeId: null, createdAt: BASE_ISO, ...a }));

  /** Earlier cleared history: 50k + 30k → paid-to-date = 150k with this payment. */
  const PRIOR_PAYMENTS = [
    makePayment({ id: "pay-prior-1", amount: 50_000, collectedAt: "2026-09-20T09:00:00.000Z", receiptNumber: "REC-2026-000101", academicYearId: YEAR_ID }),
    makePayment({ id: "pay-prior-2", amount: 30_000, collectedAt: "2026-10-05T09:00:00.000Z", receiptNumber: "REC-2026-000102", academicYearId: YEAR_ID }),
  ];

  async function receiptText(coverage?: object): Promise<string> {
    const bytes = await generatePaymentReceiptPdf(CHECK_PAYMENT, makeParent(), coverage as never);
    const pages = await extractPageText(await loadPdf(bytes));
    return pages.join("\n");
  }

  it("renders the full check field set (MODALITÉS DE PAIEMENT + N° chèque + banque + dates)", async () => {
    const text = await receiptText({});
    // Static section headers draw RAW (WinAnsi-safe literals — the file's
    // established convention); key/value labels go through the sanitizer.
    expect(text).toContain("MODALITÉS DE PAIEMENT");
    expect(text).toContain("CHQ-2026-4471");
    expect(text).toContain("CPA Oran");
    // The collector (contract #7).
    expect(text).toContain("Encaisse par:");
    expect(text).toContain("Mme. KAHINA (guichet)");
  });

  it("renders AFFECTATION / COUVERTURE — allocation labels, per-tranche AND per-category breakdowns", async () => {
    const text = await receiptText({
      allocations: CHECK_ALLOCATIONS,
      installments: INSTALLMENTS,
      academicYears: YEARS,
    });
    expect(text).toContain("AFFECTATION / COUVERTURE");
    // The allocation lines (labels).
    expect(text).toContain("Frais d'inscription (FI)");
    expect(text).toContain("Transport - Tranche 1");
    // Per-tranche: FI 20k · T1 50k (40k tuition + 10k transport).
    expect(text).toContain("Par tranche");
    expect(text).toContain("FI 20 000");
    expect(text).toContain("T1 50 000");
    // Per-category: Scolarité 60k · Transport 10k.
    expect(text).toContain("Par categorie");
    expect(text).toContain("Scolarite 60 000");
    expect(text).toContain("Transport 10 000");
  });

  it("renders the totals contract — payé maintenant, total attendu, excédent, payé à ce jour, prix justifié, reste dû, année scolaire", async () => {
    const text = await receiptText({
      allocations: CHECK_ALLOCATIONS,
      installments: INSTALLMENTS,
      familyPayments: [...PRIOR_PAYMENTS, CHECK_PAYMENT],
      academicYears: YEARS,
    });
    // 1) paid now.
    expect(text).toContain("Payé maintenant");
    expect(text).toContain("70 000");
    // The card's expected/excess pair.
    expect(text).toContain("Total attendu");
    expect(text).toContain("65 000");
    expect(text).toContain("Excédent (crédit parent)");
    expect(text).toContain("+5 000");
    // 2) paid historically: 50k + 30k + this 70k = 150k.
    expect(text).toContain("Payé à ce jour (famille)");
    expect(text).toContain("150 000");
    // 3) Prix justifié: FI 20k + T1..T3 300k = 320k.
    expect(text).toContain("Prix justifié (net)");
    expect(text).toContain("320 000");
    // 4) The EXACT remaining balance: 320k − 150k = 170k.
    expect(text).toContain("Reste à payer");
    expect(text).toContain("170 000");
    // 8) The academic year (raw label + sanitized value).
    expect(text).toContain("Année scolaire : 2026-2027");
  });

  it("a bare call (no coverage) renders the legacy layout — additive contract", async () => {
    const text = await receiptText(undefined);
    // The externally-resolved AFFECTATION/COUVERTURE section is OMITTED…
    expect(text).not.toContain("AFFECTATION / COUVERTURE");
    // …while the payment-OWN data (method fields, collector) is the v2.3
    // contract and renders regardless. The pre-T-579 anchor survives.
    expect(text).toContain("MODALITÉS DE PAIEMENT");
    expect(text).toContain("TOTAL PAYÉ");
  });
});

describe("T-579 — the every-detail account-statement PDF contract", () => {
  const YEAR_ID = "ay-2026-2027";
  const YEARS = [
    {
      id: YEAR_ID,
      tenantId: "ten-001",
      code: "2026-2027",
      label: "Année scolaire 2026-2027",
      startDate: "2026-09-01",
      endDate: "2027-06-30",
      termStructure: "trimestres" as never,
      isCurrent: true,
      isArchived: false,
    },
  ];
  const INSTALLMENTS = [
    { id: "inst-fi", label: "Frais d'inscription (FI)", trancheNumber: 0 as const, amountDue: 20_000, category: "tuition" as const },
    { id: "inst-t1", label: "Tranche 1", trancheNumber: 1 as const, amountDue: 100_000, category: "tuition" as const },
  ].map((i) => ({
    parentId: "par-001",
    studentId: "stu-001",
    amountPaid: 0,
    amountPending: 0,
    dueDate: "2026-09-15",
    paidDate: null,
    status: "unpaid" as const,
    academicYearId: YEAR_ID,
    ...i,
  }));
  const PAYMENTS = [
    makePayment({ id: "st-pay-1", amount: 50_000, collectedAt: "2026-09-20T09:00:00.000Z", receiptNumber: "REC-2026-000201", academicYearId: YEAR_ID }),
    makePayment({ id: "st-pay-2", amount: 30_000, method: "check", checkNumber: "CHQ-9", collectedAt: "2026-10-05T09:00:00.000Z", receiptNumber: "REC-2026-000202", academicYearId: YEAR_ID }),
  ];
  const ALLOCS_BY_PAYMENT = new Map<string, readonly import("../../domain/model/payment").PaymentAllocation[]>([
    [
      "st-pay-1",
      [
        {
          id: "al-1", paymentId: "st-pay-1", chargeId: null, installmentId: "inst-fi",
          category: "tuition" as const, allocatedAmount: 20_000, label: "Frais d'inscription (FI)", createdAt: BASE_ISO,
        },
        {
          id: "al-2", paymentId: "st-pay-1", chargeId: null, installmentId: "inst-t1",
          category: "tuition" as const, allocatedAmount: 30_000, label: "Tranche 1", createdAt: BASE_ISO,
        },
      ],
    ],
  ]);

  it("renders the coverage sub-rows under the paying transaction (label + tranche + amount)", async () => {
    const bytes = await generateAccountStatementPdf(PAYMENTS, makeParent(), {
      allocationsByPayment: ALLOCS_BY_PAYMENT,
      installments: INSTALLMENTS,
      academicYears: YEARS,
    });
    const text = (await extractPageText(await loadPdf(bytes))).join("\n");
    expect(text).toContain("- Frais d'inscription (FI) (FI)");
    expect(text).toContain("- Tranche 1 (T1)");
    expect(text).toContain("20 000");
  });

  it("renders the SYNTHÈSE extension — Prix justifié, Reste à payer, année scolaire (single-year statement)", async () => {
    const bytes = await generateAccountStatementPdf(PAYMENTS, makeParent(), {
      allocationsByPayment: ALLOCS_BY_PAYMENT,
      installments: INSTALLMENTS,
      academicYears: YEARS,
    });
    const text = (await extractPageText(await loadPdf(bytes))).join("\n");
    // Prix justifié: 20k + 100k = 120k.
    expect(text).toContain("Prix justifié (net)");
    expect(text).toContain("120 000");
    // Reste à payer: 120k − 80k paid = 40k.
    expect(text).toContain("Reste à payer");
    expect(text).toContain("40 000");
    expect(text).not.toContain("Famille à jour");
    // The single covering year shows.
    expect(text).toContain("Année scolaire : 2026-2027");
  });

  it("a bare call (no coverage) renders the legacy SYNTHÈSE — additive contract", async () => {
    const bytes = await generateAccountStatementPdf(PAYMENTS, makeParent());
    const text = (await extractPageText(await loadPdf(bytes))).join("\n");
    expect(text).not.toContain("Prix justifié (net)");
    expect(text).not.toContain("Reste à payer");
    expect(text).toContain("SYNTHÈSE");
  });
});

/* Type-only import guard (fixtures above reference these shapes). */
export type { ParentFinancialProfile };
