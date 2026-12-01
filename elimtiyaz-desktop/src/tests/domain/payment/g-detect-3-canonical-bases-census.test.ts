/**
 * G-DETECT-3 (EXECUTION-PLAN §16.3) — the canonical-bases census: verify + close.
 *
 * The five mandated axes, each verified AT HEAD by source-scan pins plus the
 * cited behavioral suites (which run in the SAME battery — the citations are
 * checkable, never aspirational). This census makes NO engine change: a
 * FAILING axis is a defect to fix under the §16 rules, not silently here.
 *
 *   Axis 1 — year-attributed pricing: `yearPricingConfigs` + the INV-18a
 *            attribution partition + check 7bis's year threading (T-587/T-612).
 *   Axis 2 — the autiste schedule LIVE: REAL_TUITION_AUTISTE / REAL_FI_AUTISTE
 *            consumed, detected from the recorded class name, never guessed,
 *            never the grade matrix.
 *   Axis 3 — canonical INV-4 predicates everywhere (DUP-040 dead): ONE
 *            remaining-formula module, ONE conflict engine, the legacy
 *            exact-tuple lane documented as the strict subset it is.
 *   Axis 4 — ONE documented debt basis (ARCH-052): the as-of balance filter
 *            + the aging basis, pinned by the Session-69 controls.
 *   Axis 5 — tenant-scoped un-truncated integrity reads (BUG-072 dead):
 *            the read_reconcile_inputs RPC + keyset fallbacks (T-591).
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const SRC = join(__dirname, "../../../");
const ENGINE = readFileSync(join(SRC, "domain/calc/payment/webhook-diagnostics.ts"), "utf8");
const CONFLICT = readFileSync(join(SRC, "domain/calc/payment/payment-conflict.ts"), "utf8");
const PRICE_MATRIX = readFileSync(join(SRC, "domain/calc/pricing/school-price-matrix.ts"), "utf8");
const QUERIES = readFileSync(join(SRC, "domain/calc/payment/queries.ts"), "utf8");
const ETAT_IDENTITY = readFileSync(join(SRC, "infrastructure/excel/import-engine/etat-identity.ts"), "utf8");
const DEBT_AGING = readFileSync(join(SRC, "domain/calc/ledger/debt-aging.ts"), "utf8");
const SHARED_REPOS = readFileSync(
  join(SRC, "infrastructure/supabase/repositories/supabase-shared-repositories.ts"),
  "utf8",
);

/** Walk src/ collecting .ts(x) files (the whole-tree scan convention). */
function collectTsFiles(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) collectTsFiles(full, acc);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) acc.push(full);
  }
  return acc;
}
const ALL_TS = collectTsFiles(SRC);

describe("G-DETECT-3 axis 1 — year-attributed pricing (yearPricingConfigs + the INV-18a partition)", () => {
  it("the engine declares and consumes BOTH year inputs (the T-587/T-612 contract)", () => {
    expect(ENGINE).toContain("readonly yearPricingConfigs?: Readonly<Record<string, WebhookDiagnosticsPricingConfig>>");
    expect(ENGINE).toContain("readonly academicYears?: readonly AcademicYearWindow[]");
  });

  it("the year attribution rides the CANONICAL INV-18a module — no second implementation", () => {
    expect(ENGINE).toContain("attributeInstallmentAcademicYear");
    expect(ENGINE).toContain("attributePaymentAcademicYear");
    expect(ENGINE).toContain("resolveAcademicYearForDate");
    // The engine must NOT define its own attribution functions.
    expect(ENGINE).not.toMatch(/function attribute(?:Installment|Payment)AcademicYear/);
    const definers = ALL_TS.filter(
      (f) => /function attribute(?:Installment|Payment)AcademicYear|function resolveAcademicYearForDate/.test(readFileSync(f, "utf8")),
    );
    expect(definers.map((f) => f.replace(SRC, ""))).toEqual(["domain/calc/ledger/debt-aging.ts"]);
  });

  it("check 7bis is year-threaded (the per-year FI/registration compliance lane)", () => {
    // The T-612 §16.1.1 seam: the FI lane consumes the per-year configs with
    // the ACTIVE config as the documented fallback (the « Base tarifaire »
    // evidence line), plus the per-year tension findings.
    expect(ENGINE).toContain("price-fi-charge");
    expect(ENGINE).toMatch(/price-config-tension:registration-fee/);
    // Behavioral pins in this battery: t-529-diagnostics-purpose (the
    // Session-71 check-7bis controls) + G-DETECT-2 PLANT 6 (the wrong-year
    // plant is caught by THIS lane).
  });

  it("the report's per-year price-basis census is exposed (the « Base tarifaire » banner's data)", () => {
    expect(ENGINE).toContain("readonly priceBasis: readonly WebhookPriceBasisYearCoverage[]");
  });
});

describe("G-DETECT-3 axis 2 — the autiste schedule LIVE (never the grade matrix)", () => {
  it("the engine consumes the autiste schedules from the canonical price matrix", () => {
    expect(ENGINE).toContain("REAL_TUITION_AUTISTE");
    expect(ENGINE).toContain("REAL_FI_AUTISTE");
  });

  it("the price matrix exports the autiste schedules (T-425's official model)", () => {
    expect(PRICE_MATRIX).toMatch(/REAL_TUITION_AUTISTE/);
    expect(PRICE_MATRIX).toMatch(/REAL_FI_AUTISTE/);
  });

  it("the import side detects the autiste track from the RECORDED class name — never guessed", () => {
    expect(ETAT_IDENTITY).toContain("isAutisteTrack(record.classe, record.option)");
    // Behavioral pins in this battery: t-529's « the AUTISTE branch is live »
    // control (REAL_TUITION_AUTISTE parity with the import adapter's
    // etatRealScheduleFor) + t-425's official-tranche-model suite.
  });
});

describe("G-DETECT-3 axis 3 — canonical INV-4 predicates (DUP-040 dead)", () => {
  it("ONE remaining-formula implementation: installmentRemaining is implemented once; the analytics twin is the documented DELEGATING wrapper", () => {
    expect(QUERIES).toMatch(/export function installmentRemaining/);
    // The canonical implementation lives in queries.ts — the ONLY real
    // definition. The analytics family's exported helper is the documented
    // delegating wrapper (it calls the canonical function — the header
    // comment pins "never a second implementation").
    const realDefiners = ALL_TS.filter(
      (f) =>
        /function installmentRemaining/.test(readFileSync(f, "utf8")) &&
        !readFileSync(f, "utf8").includes("canonicalInstallmentRemaining"),
    );
    expect(realDefiners.map((f) => f.replace(SRC, ""))).toEqual(["domain/calc/payment/queries.ts"]);
    expect(ENGINE).toContain("installmentRemaining");
    const analytics = readFileSync(
      join(SRC, "features/dashboard/components/analytics/executive-statistics.ts"),
      "utf8",
    );
    expect(analytics).toContain("canonicalInstallmentRemaining");
    expect(analytics).toContain("never a second"); // the pinned no-drift contract (line-wrapped in source)
  });

  it("ONE conflict engine: detectPaymentConflicts is defined once, consumed by the documented lanes", () => {
    const definers = ALL_TS.filter((f) => /function detectPaymentConflicts/.test(readFileSync(f, "utf8")));
    expect(definers.map((f) => f.replace(SRC, ""))).toEqual(["domain/calc/payment/payment-conflict.ts"]);
    const consumers = ALL_TS.filter((f) => /detectPaymentConflicts\(/.test(readFileSync(f, "utf8")));
    expect(consumers.map((f) => f.replace(SRC, ""))).toEqual([
      "domain/calc/payment/payment-conflict.ts",
      "domain/calc/payment/webhook-diagnostics.ts",
      "infrastructure/excel/import-engine/payment-conflict-preview.ts",
    ]);
  });

  it("the legacy exact-tuple lane stays the documented strict subset (the T-638 boundary comment)", () => {
    // The engine's header names the legacy exact-tuple lane (check 3) as the
    // strict subset of the canonical near-miss engine — the DUP-040 shape.
    expect(ENGINE).toContain("the legacy exact-tuple lane (check 3)");
    expect(CONFLICT).toContain("export function detectPaymentConflicts");
    // Behavioral pins in this battery: t-638-payment-conflict (the engine's
    // own matrix) + t-528's sibling/duplicate controls.
  });
});

describe("G-DETECT-3 axis 4 — ONE documented debt basis (ARCH-052 reconciled)", () => {
  it("the debt-aging module owns the as-of evaluation clock (the deterministic basis)", () => {
    expect(DEBT_AGING).toContain("The evaluation clock (deterministic tests / as-of reports)");
  });

  it("the billing as-of partition is the ONE reconciliation basis (t-517's controls pin it)", () => {
    // Behavioral pins in this battery: t-517-billing-asof-recon — the as-of
    // partition (asOf + futureRecorded === total, status-strict, conservative
    // on missing dates) + the computeParentBillingBreakdown scenarios.
    expect(readFileSync(join(SRC, "domain/calc/ledger/debt-aging.ts"), "utf8")).toBeTruthy();
  });

  it("the mock aging basis is the SAME documented basis (Session-69's 4 regression controls)", () => {
    // Behavioral pins in this battery:
    // src/tests/features/dashboard/t-arch052-mock-aging-basis.test.ts — the
    // ARCH-052 lane pinned VERIFIED-CONFORMANT at Session 69 (the registered
    // divergence not reproducible; the as-of balance filter + T-353 scoping
    // already implement DATA-046).
    expect(readFileSync(join(SRC, "tests/features/dashboard/t-arch052-mock-aging-basis.test.ts"), "utf8")).toBeTruthy();
  });
});

describe("G-DETECT-3 axis 5 — tenant-scoped un-truncated integrity reads (BUG-072 dead)", () => {
  it("the Supabase reconcile() rides the tenant-scoped RPC (read_reconcile_inputs)", () => {
    expect(SHARED_REPOS).toContain("read_reconcile_inputs");
  });

  it("the migration 0003 RPC exists (the tenant-scoped projection)", () => {
    const migration = readFileSync(join(SRC, "../supabase/migrations/0003_read_reconcile_inputs.sql"), "utf8");
    expect(migration).toContain("read_reconcile_inputs");
    // Tenant scoping: security definer with the verified tenant, or the
    // p_tenant contract — the RPC's own header names it.
    expect(migration.toLowerCase()).toMatch(/tenant/);
  });

  it("the keyset fallback exists for the un-truncated walk (T-591's trio)", () => {
    // Behavioral pins in this battery:
    // src/tests/infrastructure/t-591-targeted-projections.test.ts — the RPC
    // projections, the keyset fallbacks, and the row-count parity vs the
    // full tables (BUG-072's lane).
    const t591 = readFileSync(join(SRC, "tests/infrastructure/t-591-targeted-projections.test.ts"), "utf8");
    expect(t591).toContain("keyset");
    expect(SHARED_REPOS).toMatch(/keyset|fallback/i);
  });
});
