/**
 * G-DETECT-1 (EXECUTION-PLAN §16.3) — zero false-positive findings per real
 * financial workbook, INDIVIDUALLY.
 *
 * The gate: a clean import of EACH actual financial workbook ALONE —
 * `Excel/Suivis clients  2026_2027.xlsx` (pinned 213,689 B) and
 * `Excel/2027-2026.xlsx` (pinned 558,443 B) — runs the FULL detector
 * (`runWebhookDiagnostics` over the imported streams) plus the import
 * inspector's finance-rule warnings, and the combined census contains ZERO
 * false-positive findings: every finding is either a recorded source-review question
 * of the real data (the allowlist) or an honest-degradation finding (the
 * no-catalog coverage finding + the no-DebtSummary posture). No
 * combined-run masking — each workbook imports into its OWN fresh
 * in-memory bundle (the shared ../_helpers/g-detect-bundle harness).
 */
import { describe, it, expect, beforeAll } from "vitest";
import * as fs from "node:fs";
import { runWebhookDiagnostics } from "../../domain/calc/payment/webhook-diagnostics";
import { writeAuditorEvidence } from "../_helpers/auditor-evidence";
import {
  importWorkbookAlone,
  type GdBundle,
  OLD_XLSX_PATH,
  NEW_XLSX_PATH,
  TEST_TIMEOUT_MS,
} from "../_helpers/g-detect-bundle";


/** The deterministic audit clock: strictly after any import-created date. */
// ═══════════════════════════════════════════════════════════════════════════
// THE GATE (G-DETECT-1, EXECUTION-PLAN §16.3): zero false-positive findings
// per real financial workbook, INDIVIDUALLY. The census below is MEASURED
// (every number below was produced by this suite against the pinned workbook
// bytes) and every remaining finding is classified:
//   - outlier_review  → the workbook's own unresolved quote questions;
//   - unverified      → the honest-degradation classes ONLY (the no-catalog
//                       coverage finding + the no-DebtSummary server-balance
//                       posture) — never an accusation;
//   - finance:*       → the import inspector's source questions (independently classified in evidence)
//                       (the S47 family + the devis outliers).
// Anything OUTSIDE these classes — confirmed_mismatch, duplicate_event,
// unjustified_amount, date_semantic_conflict — is an unexpected finding requiring investigation and fails
// the gate. RED proof: on the pre-G-DETECT-1 engine this suite failed with
// confirmed_mismatch 891 (OLD) / 2 198 (NEW) pay-no-ledger findings and
// duplicate_event 114 / 182 dup-tuple findings (the git-stash round-trip).
// ═══════════════════════════════════════════════════════════════════════════

const OLD_PINNED_BYTES = 213_689; // EXECUTION-PLAN §17.3
const NEW_PINNED_BYTES = 558_443; // EXECUTION-PLAN §17.3

/** The deterministic audit clock: strictly after any import-created date. */
const AUDIT_NOW = new Date(Date.now() + 86_400_000).toISOString();

type Report = ReturnType<typeof runWebhookDiagnostics>;

function censusOf(report: Report): Record<string, number> {
  const census: Record<string, number> = {};
  for (const f of report.findings) {
    const key = `${f.category}/${f.severity}`;
    census[key] = (census[key] ?? 0) + 1;
  }
  return census;
}

function financeWarningCensus(bundle: GdBundle): Record<string, number> {
  const census: Record<string, number> = {};
  for (const w of bundle.importWarnings) {
    if (!w.rule.startsWith("finance:")) continue;
    census[w.rule] = (census[w.rule] ?? 0) + 1;
  }
  return census;
}

function financeWarningMessages(bundle: GdBundle): string[] {
  return bundle.importWarnings.filter((w) => w.rule.startsWith("finance:")).map((w) => w.message);
}

function runDetector(bundle: GdBundle): Report {
  return runWebhookDiagnostics({
    payments: [...bundle.payments.rows.values()],
    installments: [...bundle.installments.rows.values()],
    ledgerEntries: bundle.ledger.rows,
    allocations: [],
    debtSummaries: [],
    parents: [...bundle.parents.rows.values()],
    students: [...bundle.students.rows.values()],
    now: AUDIT_NOW,
  });
}

/** The honest-degradation unverified classes — the ONLY unverified ids allowed. */
const HONEST_UNVERIFIED_ID_PREFIXES = ["unverified:recon-nosrv:", "unverified:price-noconfig:"];

function assertZeroFalsePositives(
  report: Report,
  opts: { label: string; outlierParents: readonly string[]; unverifiedTotal: number },
): void {
  const census = censusOf(report);
  // The false-positive classes: ZERO of each, per workbook, individually.
  expect(report.counts.confirmed_mismatch, `${opts.label} confirmed_mismatch (was 891/2198 pay-no-ledger pre-fix)`).toBe(0);
  expect(report.counts.duplicate_event, `${opts.label} duplicate_event (was 114/182 dup-tuple pre-fix)`).toBe(0);
  expect(report.counts.unjustified_amount, `${opts.label} unjustified_amount`).toBe(0);
  expect(report.counts.date_semantic_conflict, `${opts.label} date_semantic_conflict (import anchors are projections)`).toBe(0);

  // The source-review questions: exactly the independently inspected quote outliers, by family name.
  const outliers = report.findings.filter((f) => f.category === "outlier_review");
  expect(outliers.map((f) => f.parentName ?? ""), `${opts.label} outlier allowlist`).toEqual(opts.outlierParents);

  // The honest degradation: ONLY the two documented classes, exact count.
  expect(report.counts.unverified, `${opts.label} unverified census`).toBe(opts.unverifiedTotal);
  for (const f of report.findings) {
    if (f.category !== "unverified") continue;
    expect(
      HONEST_UNVERIFIED_ID_PREFIXES.some((prefix) => f.id.startsWith(prefix)),
      `${opts.label} unexpected unverified class: ${f.id} — ${f.title}`,
    ).toBe(true);
  }

  // The healthy class is present (traceability is explained, not silent).
  expect(report.counts.reconciled).toBeGreaterThan(0);
  expect(census["reconciled/ok"]).toBe(report.counts.reconciled);
  // The honest no-catalog posture: exactly ONE coverage finding, never spam.
  expect(report.findings.filter((f) => f.id === "unverified:price-noconfig:catalog")).toHaveLength(1);
}

describe.skipIf(!OLD_XLSX_PATH)("G-DETECT-1 — Suivis clients 2026_2027.xlsx ALONE (zero false positives)", () => {
  let bundle: GdBundle;

  beforeAll(async () => {
    bundle = await importWorkbookAlone(OLD_XLSX_PATH!);
  }, TEST_TIMEOUT_MS);

  it("workbook identity is pinned by byte size (the §17.3 forensic pin)", () => {
    expect(fs.statSync(OLD_XLSX_PATH!).size).toBe(OLD_PINNED_BYTES);
  });

  it("the FULL detector run over the clean individual import contains ZERO false-positive findings", async () => {
    const report = runDetector(bundle);
    await writeAuditorEvidence(OLD_XLSX_PATH!, bundle, report);
    assertZeroFalsePositives(report, {
      label: "[OLD]",
      // The measured source quote question of the real workbook (BENHASSEL).
      outlierParents: ["Famille BENHASSEL — 0560988717"],
      // 253 recon-nosrv (no DebtSummary supplied — the honest posture) + 1 price-noconfig.
      unverifiedTotal: 254,
    });
    // Determinism + the read-only charter: the same bundle audits identically.
    const again = runDetector(bundle);
    expect(censusOf(again)).toEqual(censusOf(report));
    expect(JSON.stringify(again.counts)).toBe(JSON.stringify(report.counts));
  }, TEST_TIMEOUT_MS);

  it("the import inspector's finance warnings are the recorded source-review questions only (bounded, named)", () => {
    const census = financeWarningCensus(bundle);
    // The measured census: ONE devis outlier on the real workbook.
    expect(census).toEqual({ "finance:devis_outlier": 1 });
    const messages = financeWarningMessages(bundle);
    expect(messages).toHaveLength(1);
    // The measured true anomaly: BENHASSEL LINA's ×2.3 devis — the honest
    // « legitimate_large » verdict (elevated but not aberrant).
    expect(messages[0]).toContain("[legitimate_large]");
    expect(messages[0]).toContain("BENHASSEL");
  });
});

describe.skipIf(!NEW_XLSX_PATH)("G-DETECT-1 — 2027-2026.xlsx ALONE (zero false positives)", () => {
  let bundle: GdBundle;

  beforeAll(async () => {
    bundle = await importWorkbookAlone(NEW_XLSX_PATH!);
  }, TEST_TIMEOUT_MS);

  it("workbook identity is pinned by byte size (the §17.3 forensic pin)", () => {
    expect(fs.statSync(NEW_XLSX_PATH!).size).toBe(NEW_PINNED_BYTES);
  });

  it("the FULL detector run over the clean individual import contains ZERO false-positive findings", async () => {
    const report = runDetector(bundle);
    await writeAuditorEvidence(NEW_XLSX_PATH!, bundle, report);
    assertZeroFalsePositives(report, {
      label: "[NEW]",
      // The measured source quote questions of the real workbook.
      outlierParents: [
        "Famille BENADOUDA — 0558025362",
        "Famille OUAGED — 0793358127",
      ],
      // 741 recon-nosrv + 1 price-noconfig.
      unverifiedTotal: 742,
    });
    // AUDIT-513: the old allowlist accepted this false price accusation.
    // N814 records 394000 prior debt; 664000 = 270000 + 394000, not a
    // 394000 increase in this year's price. Keep the explanation visible.
    expect(report.findings.find((f) => f.parentName?.includes("TASLGHOUA") && f.id.includes("price-carried-debt")))
      .toMatchObject({ category: "reconciled", amount: 394_000 });
    const again = runDetector(bundle);
    expect(censusOf(again)).toEqual(censusOf(report));
  }, TEST_TIMEOUT_MS);

  it("the import inspector's finance warnings are the recorded source-review questions only (the S47 family)", () => {
    const census = financeWarningCensus(bundle);
    expect(census).toEqual({
      "finance:creance_invariant": 1,
      "finance:devis_outlier": 2,
      "finance:dettes_exceeds_devis": 1,
      "finance:duplicate_identity_conflict": 2,
    });
    const messages = financeWarningMessages(bundle);
    const joined = messages.join(" | ");
    // The S47-pinned real anomalies, by name (the workbook's own defects).
    expect(joined).toContain("OUAGED");          // the ×10 devis typo
    expect(joined).toContain("TASLGHOUA");       // prior-year dettes > devis
    expect(joined).toContain("BERDAI");          // créance ≠ devis − versements
    expect(joined).toContain("HEROUA");          // twin-row contradiction
    expect(joined).toContain("KHALEF");          // twin-row contradiction
    // A clean row never appears in any finding (the S47 negative control).
    expect(joined.includes("ZIREG LEA")).toBe(false);
  });
});
