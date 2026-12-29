// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { OFFICIAL_BEM_COEFFICIENTS } from "../../domain/calc/academics/algerian-curriculum";
// @ts-expect-error The standalone Node harness has no TypeScript declarations.
import { bootAndApply } from "../../../scripts/schema-test/local-pg.mjs";

describe("Effective schema on a clean offline database", () => {
  let db: PGlite;
  beforeAll(async () => {
    const boot = await bootAndApply();
    db = boot.db;
    expect(boot.chainFiles[0]).toBe("0001_initial_consolidated_schema.sql");
    expect(boot.chainFiles.at(-1)).toBe("0038_academic_continuity.sql");
  }, 120_000);
  afterAll(async () => { await db?.close(); });

  it("preserves the family, source class and unknown mark through promotion and re-enrollment", async () => {
    await db.exec("begin");
    try {
      await db.exec(readFileSync(join(process.cwd(),"scripts/schema-test/academic-continuity.sql"),"utf8"));
    } finally {
      await db.exec("rollback");
    }
  },30000);

  // These probes roll back their data. Pin the row counts to prevent a
  // missing check or an accidentally empty result set from passing.
  for (const [id, count] of Object.entries({ "041": 10, "115": 19, "236": 10, "439": 14, weak030: 11 })) {
    it("passes every SQL assertion in verify_t-" + id, async () => {
      const sql = readFileSync(join(process.cwd(), "scripts", "verify_t-" + id + ".sql"), "utf8");
      try {
        // The family import probe models the service caller required by 0030.
        if (id === "115") await db.exec(`set request.jwt.claims = '{"role":"service_role"}'`);
        const checks = (await db.exec(sql)).flatMap(result => result.rows) as Array<{ok?: boolean; outcome?: string}>;
        expect(checks).toHaveLength(count);
        expect(checks.filter(row => id === "weak030"
          ? !["PASS", "PASS (expected fail)"].includes(row.outcome ?? "")
          : row.ok !== true)).toEqual([]);
      } finally {
        await db.exec("rollback; reset request.jwt.claims");
      }
    }, 30_000);
  }

  it("denies family registration without an authorized caller", async () => {
    await expect(db.query("select * from public.batch_register_family(null,'{}','[]',null)"))
      .rejects.toMatchObject({code: "42501"});
  });

  it("uses the official 4AM coefficients on the seeded subjects", async () => {
    const {rows} = await db.query<{code: string; coefficient: string}>(`
      select s.code, c.coefficient from public.subject_configurations c
      join public.academic_levels l on l.id=c.academic_level_id and l.tenant_id=c.tenant_id
      join public.subjects s on s.id=c.subject_id and s.tenant_id=c.tenant_id
      where l.grade_code='4am' and c.is_active`);
    for (const [code, coefficient] of Object.entries(OFFICIAL_BEM_COEFFICIENTS)) {
      expect(rows.filter(row => row.code === code).map(row => Number(row.coefficient)), code).toEqual([coefficient]);
    }
  });

  it("preserves all six read timeouts through subsequent RPC replacements", async () => {
    const {rows} = await db.query(`
      select fn::text from unnest(array[
        'public.read_payments_collection()','public.read_installments_collection()',
        'public.read_ledger_entries_collection()','public.read_debt_summary_collection()',
        'public.compute_debt_aging_summary(timestamptz)','public.compute_debt_aging_rows(uuid,timestamptz)'
      ]::regprocedure[]) fn join pg_proc p on p.oid=fn
      where 'statement_timeout=30s'=any(p.proconfig)`);
    expect(rows).toHaveLength(6);
  });

  it("keeps only one purge RPC with dry-run enabled by default", async () => {
    const {rows} = await db.query(`
      select pg_get_function_arguments(oid) as args, prosecdef,
        has_function_privilege('authenticated', oid, 'EXECUTE') as staff,
        has_function_privilege('service_role', oid, 'EXECUTE') as service
      from pg_proc where pronamespace='public'::regnamespace and proname='purge_student_parent_domain'`);
    expect(rows).toEqual([{args: expect.stringContaining("p_dry_run boolean DEFAULT true"),
      prosecdef: true, staff: true, service: true}]);
  });

  it("stores the severe debt threshold as a bounded number", async () => {
    const {rows} = await db.query(`
      select value, validation_min::int as low, validation_max::int as high
      from public.system_settings where key='debt.severe_debt_dzd' and jsonb_typeof(value)='number'`);
    expect(rows).toEqual([{value: 40000, low: 0, high: 100000000}]);
  });
});
