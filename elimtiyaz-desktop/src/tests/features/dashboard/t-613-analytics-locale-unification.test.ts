/**
 * Session-70 task 5 (the bounded T-613 increment) — the analytics
 * locale/formatter unification (EXECUTION-PLAN §16.2 item 5, the
 * sentinel/locale lane).
 *
 * THE DEFECT: the engine spoke TWO locales and TWO formatting
 * conventions — the créance risk-reason line formatted money through raw
 * `toLocaleString("fr-FR")` (emitting the U+202F narrow no-break space —
 * the §15.29/BUG-057 class; uncaught by t-586's S2 guard, which scans
 * other surfaces) while the preset titles scrubbed their own
 * `toLocaleString("fr-DZ")`. Two NumberFormat implementations in one file.
 *
 * THE FIX (pinned here): ONE module-scope `dzd` helper delegating to the
 * canonical `formatDzdPlain` (NaN-safe by inheritance — the C-27
 * "unguarded dzd()" residual closed) + the family's locale-stable scrub
 * (§15.3). The sentinel pair (2020-01-01 → 2035-12-31) verified-unified
 * and pinned. Preserved: the rendered UI labels' « DA » suffix convention
 * (a labeling decision, NOT a formatting defect — the DZD-vs-DA question
 * is registered in unknowns for the owner), every derivation value.
 *
 * Run:
 *   npx vitest run src/tests/features/dashboard/t-613-analytics-locale-unification.test.ts
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import {
  evaluateStudentRiskProfiles,
  operationalPresetsFor,
} from "../../../features/dashboard/components/analytics/operational-query-engine";
import type { Student } from "../../../domain/model/student";
import type { Parent } from "../../../domain/model/parent";
import type { DebtSummary } from "../../../domain/model/payment";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC = join(__dirname, "../../../");
const read = (rel: string): string => readFileSync(join(SRC, rel), "utf8");

/* ------------------------- shared fixtures ------------------------- */

const STUDENT: Student = {
  id: "stu-1",
  tenantId: "tenant-1",
  code: "ELV-2026-000001",
  parentId: "par-1",
  firstName: "Sara",
  lastName: "BENALI",
  displayName: "BENALI Sara",
  gender: "female",
  birthDate: "2015-04-02",
  enrollmentDate: "2026-09-01",
  level: "primaire",
  gradeYear: 3,
  gradeLevel: "3ap",
  classId: null,
  photoUrl: null,
  medicalNotes: null,
  transportTier: null,
  status: "active",
  paymentPlan: "tranches",
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-01T00:00:00.000Z",
} as unknown as Student;

const PARENT: Parent = {
  id: "par-1",
  tenantId: "tenant-1",
  code: "PAR-2026-par-1",
  firstName: "Famille",
  lastName: "BENALI",
  displayName: "BENALI",
  phone: "0550000000",
  email: null,
  address: null,
  cityTier: null,
  authUserId: null,
  activationCode: null,
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-01T00:00:00.000Z",
} as unknown as Parent;

function profilesForDebt(outstandingAmount: number, daysOverdue: number) {
  const debtSummaries: DebtSummary[] = [
    {
      parentId: "par-1",
      outstandingAmount,
      daysOverdue,
    } as unknown as DebtSummary,
  ];
  return evaluateStudentRiskProfiles({
    students: [STUDENT],
    parents: [PARENT],
    classes: [],
    subjects: [],
    assessments: [],
    attendance: [],
    debtSummaries,
  });
}

/* --------------- the créance reason line (behavioral) --------------- */

describe("Session-70 task 5 (T-613/§16.2.5) — the créance reason line rides the canonical scrubbed path", () => {
  it("the reason renders locale-stable plain spaces — NO U+202F/U+00A0 (the §15.29/BUG-057 class dies)", () => {
    // 365 000 DZD, 45 days overdue — past the critical edges (30 000 / 30),
    // so the créance reason line fires.
    const [profile] = profilesForDebt(365_000, 45);
    expect(profile.primaryRiskReason).toContain("Reste à payer 365 000 DA (45j)");
    expect(profile.primaryRiskReason).not.toMatch(/[\u202f\u00a0]/);
  });

  it("NaN debt never leaks the literal 'NaN' into a clerk-facing string (the unguarded dzd() residual, C-27)", () => {
    // A NaN edge through the presets — the OLD local dzd() rendered
    // "≥ NaN DA"; the canonical formatter degrades to "0".
    const presets = operationalPresetsFor(Number.NaN);
    const severe = presets.find((p) => p.id === "severe_debt")!;
    expect(severe.title).not.toContain("NaN");
    expect(severe.title).toContain("DA");
  });

  it("PRESERVED: the preset title stays locale-stable and states the configured edge (the t-502 contract)", () => {
    const severe = operationalPresetsFor(40_000).find(
      (p) => p.id === "severe_debt",
    )!;
    expect(severe.title).toContain("40 000 DA");
    expect(severe.title).not.toMatch(/[\u202f\u00a0]/);
  });

  it("PRESERVED: every derivation value is unchanged (the scores/categories ride the same numbers)", () => {
    const [profile] = profilesForDebt(365_000, 45);
    expect(profile.debtAmount).toBe(365_000);
    expect(profile.daysOverdue).toBe(45);
    expect(profile.riskCategory).toBe("financial_tension");
    // 20 pts (critical debt) — the pre-fix score, byte-identical.
    expect(profile.riskScore).toBe(20);
  });
});

/* --------------- the source-scan pins (the family) --------------- */

describe("Session-70 task 5 (T-613/§16.2.5) — the locale/formatter unification pins", () => {
  const ENGINE =
    "features/dashboard/components/analytics/operational-query-engine.ts";
  const CONSOLE =
    "features/dashboard/components/analytics/operational-query-console.tsx";
  const INSPECTOR =
    "features/dashboard/components/analytics/data-inspector-core.tsx";

  it("the engine contains NO raw toLocaleString — every money string routes through the ONE canonical path", () => {
    const src = read(ENGINE);
    expect(src).not.toContain("toLocaleString");
    // The delegation pin: the module-scope helper over formatDzdPlain.
    expect(src).toContain("formatDzdPlain");
    // The scrub (§15.3) stays in the ONE helper, not per-call copies.
    const scrubMatches = src.match(/\\u202f/g) ?? [];
    expect(scrubMatches.length).toBe(1);
  });

  it("the console contains NO raw toLocaleString money formatting (the t-586 S2 family extended to the console)", () => {
    expect(read(CONSOLE)).not.toContain("toLocaleString");
  });

  it("the 2020..2035 sentinel pair is UNIFIED and pinned (the retired 2030 split stays dead)", () => {
    // The console's attendance window. Session-71 (T-613/§16.2.5) re-pinned:
    // the whole-table observeAll died with the Student360Modal targeted
    // on-open fetches — the sentinel dates now ride the STUDENT-SCOPED
    // observeByStudent call (same window, same unified pair, the why
    // annotated here).
    expect(read(CONSOLE)).toContain(
      `observeByStudent(\n        profile?.studentId ?? "",\n        "2020-01-01",\n        "2035-12-31",\n      )`,
    );
    // The inspector's default range fallback.
    for (const source of [INSPECTOR, "features/dashboard/tabs/analytics-tab.tsx"]) {
      expect(read(source)).toContain(`range?.from ?? "2020-01-01"`);
      expect(read(source)).toContain(`range ? inclusiveLastDay(range.to) : "2035-12-31"`);
    }
    // No stray 2030 sentinel anywhere in the family.
    for (const f of [ENGINE, CONSOLE, INSPECTOR]) {
      expect(read(f)).not.toContain("2030-12-31");
    }
  });
});
