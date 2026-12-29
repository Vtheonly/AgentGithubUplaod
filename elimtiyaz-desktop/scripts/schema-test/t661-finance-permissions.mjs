// Disposable local database only. Exercise the same SQL used by the release operator.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { CENSUS_SQL, evaluateCensus, rowsToCensus } from "../preflight-target.mjs";
import { bootAndApply } from "./local-pg.mjs";

const sql = await readFile(new URL("./hosted-finance-preflight.sql", import.meta.url), "utf8");
const { db, chainFiles } = await bootAndApply();
async function check(expectedFailures) {
  const results = (await db.exec(sql)).flatMap((result) => result.rows);
  assert.equal(results.length, 7);
  assert.deepEqual(results.filter((r) => r.passed !== true).map((r) => r.check_name), expectedFailures);
}

try {
  // Only 0001 self-registers. Simulate CLI registration for applied files here.
  await check(["migration_versions_0001_to_0038"]);
  for (const file of chainFiles.slice(1)) {
    await db.query("insert into supabase_migrations.schema_migrations(version) values ($1)", [file.slice(0, 4)]);
  }
  await check([]);
  // Check the release tool against the same freshly built database as the SQL gate.
  const catalog = {};
  for (const [axis, query] of Object.entries(CENSUS_SQL)) {
    catalog[axis] = (await db.query(query)).rows;
  }
  assert.deepEqual(evaluateCensus(rowsToCensus(catalog)).failures, []);
  await db.exec(await readFile(new URL("../verify_t-436-batch.sql", import.meta.url), "utf8"));
  await db.exec("set role anon");
  for (const query of [
    "select public.workstation_state()",
    "select public.workstation_snapshot()",
    "select * from public.read_payments_collection()",
    "select * from public.payments",
    "select * from public.installments",
    "select * from public.ledger_entries",
    "select * from public.workbook_progress",
    "select * from public.workbook_admission",
  ]) {
    await assert.rejects(db.query(query), { code: "42501" });
  }
  await db.exec("reset role; set role authenticated");
  for (const table of ["workbook_progress", "workbook_admission"]) {
    await assert.rejects(db.query("select * from public." + table), { code: "42501" });
  }
  await db.exec("reset role");
  // Introduce drift in this disposable instance, including column-only grants.
  await db.exec("grant execute on function public.read_payments_collection() to public");
  await check(["eight_guarded_rpcs"]);
  await db.exec("grant select (amount) on public.payments to anon");
  await check(["eight_guarded_rpcs", "finance_read_policies"]);
  await db.exec("grant update (digest) on public.workbook_progress to authenticated");
  await check(["checkpoint_private", "eight_guarded_rpcs", "finance_read_policies"]);
  console.log("Finance permissions, role denials and preflight drift checks passed.");
} finally {
  await db.close();
}
