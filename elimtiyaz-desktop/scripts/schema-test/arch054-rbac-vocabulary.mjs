/**
 * ARCH-054 / ADR-040 — the 0011_rbac_default_matrix_vocabulary
 * verification against the LOCAL OFFLINE database (the Rule-3 gate; zero
 * remote egress).
 *
 * Phase A (the wire server on 5433 — the standard chain with 0011
 * applied): the after-state persona matrix —
 *   - the four narrow-only translations landed;
 *   - the legacy vocabulary is GONE from every default matrix;
 *   - super_admin = exactly the 71 desktop codes (rule 6);
 *   - the editor's read_rbac_effective_matrix speaks the same truth;
 *   - the census (71 catalog rows) + the idempotence double-run.
 *
 * Phase B (an in-process PGlite): the DEFINITIVE before/after per-role
 * default-matrix snapshots (the chain through 0010 → snapshot → apply
 * 0011 → snapshot → the delta must be EXACTLY the legacy exits + the four
 * translations, nothing else), plus the override-dormancy path — a tenant
 * override seeded on a legacy code BEFORE 0011 keeps the catalog row
 * alive (dormant) and the override intact (ADR rules 4-5).
 *
 * Run: node scripts/schema-test/arch054-rbac-vocabulary.mjs   (server on 5433)
 */
import { Client } from "pg";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.LOCAL_PG_PORT || 5433);
const TEACHER_UID = "00000000-0000-0000-0000-00000000e721";
const FINANCE_UID = "00000000-0000-0000-0000-00000000e722";
const MANAGER_UID = "00000000-0000-0000-0000-00000000e723";
const ADMIN_UID = "00000000-0000-0000-0000-00000000e724";
const PARENT_UID = "00000000-0000-0000-0000-00000000e725";
const claims = (sub, tenantId) =>
  JSON.stringify({ sub, role: "authenticated", app_metadata: { tenant_id: tenantId } });

let failures = 0;
function check(label, ok, detail = "") {
  console.log((ok ? "OK   " : "FAIL ") + label + (detail ? " — " + detail : ""));
  if (!ok) failures++;
}

const __dirname = dirname(fileURLToPath(import.meta.url));

const LEGACY_CODES = [
  "assign_tasks", "batch_register", "create_alert", "enroll_student",
  "execute_workflow", "export_data", "import_data", "log_releve",
  "manage_alerts", "manage_calendar", "manage_installments", "manage_rbac",
  "push_homework", "settle_expense", "view_calendar", "view_dashboard",
  "view_notifications", "view_operations", "view_own_attendance",
  "view_own_children", "view_own_financials", "view_own_grades",
  "view_students", "view_workforce",
];
const MAPPED = {
  push_homework: "assign_homework",
  settle_expense: "settle_expense_proof",
  log_releve: "view_releve",
  view_workforce: "view_personnel",
};

/* ══════════════════════════════════════════════════════════════════════
 * Phase A — the standard chain (0011 applied at boot)
 * ══════════════════════════════════════════════════════════════════════ */
const c = new Client({ host: "127.0.0.1", port: PORT, user: "postgres", database: "postgres" });
await c.connect();

const CANONICAL_TENANT = "00000000-0000-0000-0000-000000000001";

async function provisionPersona(authUid, email, name, roleCode) {
  await c.query(
    `insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now()) on conflict (id) do nothing`,
    [authUid, email],
  );
  await c.query(
    `update user_profiles set tenant_id = $1, display_name = $2, status = 'active' where auth_user_id = $3`,
    [CANONICAL_TENANT, name, authUid],
  );
  const prof = await c.query(`select id from user_profiles where auth_user_id = $1`, [authUid]);
  await c.query(
    `insert into role_assignments (tenant_id, user_profile_id, role_id)
     select $1, $2, r.id from roles r where r.code = $3 limit 1
     on conflict do nothing`,
    [CANONICAL_TENANT, prof.rows[0].id, roleCode],
  );
  return prof.rows[0].id;
}
await provisionPersona(TEACHER_UID, "a54-teacher@elimtiyaz.dz", "A54 Teacher", "teacher");
await provisionPersona(FINANCE_UID, "a54-finance@elimtiyaz.dz", "A54 Finance", "financial_officer");
await provisionPersona(MANAGER_UID, "a54-manager@elimtiyaz.dz", "A54 Manager", "manager");
await provisionPersona(ADMIN_UID, "a54-admin@elimtiyaz.dz", "A54 Admin", "super_admin");
await provisionPersona(PARENT_UID, "a54-parent@elimtiyaz.dz", "A54 Parent", "parent");

async function effectiveFor(uid) {
  await c.query("set role authenticated");
  await c.query("select set_config('request.jwt.claims', $1, false)", [claims(uid, CANONICAL_TENANT)]);
  const r = await c.query("select current_user_permissions() as perms");
  await c.query("reset role");
  return r.rows[0].perms;
}

// 1. The four narrow-only translations landed.
const teacherPerms = await effectiveFor(TEACHER_UID);
check("the teacher's push_homework translated to assign_homework",
  teacherPerms.includes("assign_homework") && !teacherPerms.includes("push_homework"));
check("the teacher's log_releve translated to view_releve",
  teacherPerms.includes("view_releve") && !teacherPerms.includes("log_releve"));

const financePerms = await effectiveFor(FINANCE_UID);
check("the financial_officer's settle_expense translated to settle_expense_proof",
  financePerms.includes("settle_expense_proof") && !financePerms.includes("settle_expense"));

const managerPerms = await effectiveFor(MANAGER_UID);
check("the manager's view_workforce translated to view_personnel (the mechanically identical twin)",
  managerPerms.includes("view_personnel") && !managerPerms.includes("view_workforce"));

// 2. The rule 3(b) rejections: the REJECTED audited pairs are gone — the
//    REJECTED pairs' canonical codes did NOT appear BY THE MIGRATION
//    (view_roster's presence, where 0001 granted it directly, is a
//    pre-existing canonical grant that 0011 neither adds nor removes —
//    the ADR's scope is the legacy vocabulary only).
check("the teacher's view_students default grant is GONE (the T-234 translation rejected)",
  !teacherPerms.includes("view_students"));
check("the teacher's assign_tasks default grant is GONE (the manage_tasks translation rejected)",
  !teacherPerms.includes("assign_tasks") && !teacherPerms.includes("manage_tasks"));

// 3. The legacy vocabulary is gone from EVERY default matrix.
for (const [label, perms] of [
  ["teacher", teacherPerms],
  ["financial_officer", financePerms],
  ["manager", managerPerms],
  ["super_admin", await effectiveFor(ADMIN_UID)],
  ["parent", await effectiveFor(PARENT_UID)],
]) {
  const leaked = LEGACY_CODES.filter((code) => perms.includes(code));
  check(`zero legacy codes in the ${label} default matrix`, leaked.length === 0, leaked.join(","));
}

// 4. super_admin = exactly the 71 desktop codes (rule 6 — the power
//    unchanged: all canonical, all present).
const adminPerms = await effectiveFor(ADMIN_UID);
const catalog = await c.query(`select code from permissions order by code`);
const catalogCodes = catalog.rows.map((r) => r.code);
check("the catalog is exactly the 71 desktop codes (24 retired, none referenced)",
  catalogCodes.length === 71, `catalog=${catalogCodes.length}`);
check("super_admin holds every canonical code (the T-266 invariant, one vocabulary)",
  adminPerms.length >= 71 && catalogCodes.every((code) => adminPerms.includes(code)),
  `super_admin=${adminPerms.length}`);

// 5. The editor's effective matrix speaks the same truth.
await c.query("set role authenticated");
await c.query("select set_config('request.jwt.claims', $1, false)", [claims(ADMIN_UID, CANONICAL_TENANT)]);
const matrix = await c.query("select read_rbac_effective_matrix() as m");
await c.query("reset role");
const m = matrix.rows[0].m;
const teacherMatrixCodes = m.teacher ?? m.find?.((x) => x.role === "teacher")?.permissions;
check("read_rbac_effective_matrix carries the teacher's translation and no legacy codes",
  !!teacherMatrixCodes && teacherMatrixCodes.includes("assign_homework") &&
    !teacherMatrixCodes.some((code) => LEGACY_CODES.includes(code)),
  JSON.stringify(teacherMatrixCodes?.slice?.(0, 5)));

// 6. The census (the empirical after-state: 186 pre-0011 grants - the 70
//    legacy grants + the 4 translations = 120; the catalog 95 - 24 = 71).
const grants = await c.query(`select count(*)::int as n from role_permissions`);
check("rolePermissions = 120 (186 - the 68 legacy grants + the 2 additions the holders lacked)", grants.rows[0].n === 120, String(grants.rows[0].n));

// 7. Idempotence: re-running 0011's three statements changes nothing.
const sql11 = readFileSync(join(__dirname, "../../supabase/migrations/0011_rbac_default_matrix_vocabulary.sql"), "utf8");
const stmts = sql11
  .replace(/--[^\n]*/g, "")
  .split(";")
  .map((s) => s.trim())
  .filter((s) => s.length > 0);
for (const stmt of stmts) await c.query(stmt);
const grants2 = await c.query(`select count(*)::int as n from role_permissions`);
const catalog2 = await c.query(`select count(*)::int as n from permissions`);
check("the double-run is a no-op (idempotent by construction)",
  grants2.rows[0].n === 120 && catalog2.rows[0].n === 71,
  `grants=${grants2.rows[0].n} catalog=${catalog2.rows[0].n}`);

await c.end();

/* ══════════════════════════════════════════════════════════════════════
 * Phase B — the before/after snapshots + the override-dormancy path
 * ══════════════════════════════════════════════════════════════════════ */
const { PGlite } = await import("@electric-sql/pglite");
const { pgcrypto } = await import("@electric-sql/pglite/contrib/pgcrypto");
const { pg_trgm } = await import("@electric-sql/pglite/contrib/pg_trgm");
const { btree_gist } = await import("@electric-sql/pglite/contrib/btree_gist");
const { uuid_ossp } = await import("@electric-sql/pglite/contrib/uuid_ossp");
const { pg_stat_statements } = await import("@electric-sql/pglite/contrib/pg_stat_statements");
// The harness's own dollar-quote-aware splitter (0001 is one huge
// multi-statement file — PGlite's exec takes ONE statement at a time).
const { splitSql } = await import("./local-pg.mjs");
// The harness's own skip-guard (the one documented exception: pgjwt is
// created-never-called in the chain).
const PGJWT_RE = /^\s*create\s+extension\s+if\s+not\s+exists\s+pgjwt\b/i;
const applyChainFile = async (db, absPath) => {
  const raw = readFileSync(absPath, "utf8");
  for (const stmt of splitSql(raw)) {
    if (PGJWT_RE.test(stmt)) continue;
    await db.exec(stmt);
  }
};

const db = await PGlite.create({
  extensions: { pgcrypto, pg_trgm, btree_gist, uuid_ossp, pg_stat_statements },
});
// The local-compat prologue + the chain through 0010 (0011 NOT yet).
const prologue = readFileSync(join(__dirname, "0000_local_compat.sql"), "utf8");
for (const stmt of splitSql(prologue)) await db.exec(stmt);
for (const f of [
  "0001_initial_consolidated_schema.sql",
  "0002_stage_a_dashboard_aggregation.sql",
  "0003_read_reconcile_inputs.sql",
  "0004_pull_installments_for_sync.sql",
  "0005_sync_apply_batch.sql",
  "0006_rbac_matrix_persistence.sql",
  "0007_tenant_public_settings.sql",
  "0008_student_import_code_collisions.sql",
  "0009_payment_conflict_reviews.sql",
  "0010_placement_drafts.sql",
]) {
  await applyChainFile(db, join(__dirname, "../../supabase/migrations", f));
}

const roles = await db.query(`select code from roles order by code`);
/** The per-role DEFAULT matrix (role_permissions defaults — overrides excluded). */
async function defaultMatrix() {
  const rows = await db.query(
    `select r.code as role, p.code as perm
       from role_permissions rp
       join roles r on r.id = rp.role_id
       join permissions p on p.id = rp.permission_id
      order by r.code, p.code`,
  );
  const m = {};
  for (const row of rows.rows) (m[row.role] ??= []).push(row.perm);
  return m;
}

const BEFORE = await defaultMatrix();
// The exact per-code legacy-grant counts (the empirical annex numbers —
// the 0001 seed carries more than one insert shape, so the registry's
// annex cites THESE measured counts, not a regex over the file).
const legacyCounts = await db.query(
  `select p.code, count(*)::int as n, array_agg(distinct r.code order by r.code) as roles
     from role_permissions rp
     join roles r on r.id = rp.role_id
     join permissions p on p.id = rp.permission_id
    where p.code = any($1)
    group by p.code order by p.code`,
  [LEGACY_CODES],
);
console.log("— the measured legacy grants (pre-0011) —");
for (const row of legacyCounts.rows) console.log(`  ${row.code} = ${row.n} (${row.roles.join(",")})`);
const legacyTotal = legacyCounts.rows.reduce((sum, r) => sum + r.n, 0);
const preAll = await db.query(`select count(*)::int as n from role_permissions`);
console.log(`  TOTAL: ${legacyTotal} of ${preAll.rows[0].n} grants are legacy`);
// Seed a tenant override on a LEGACY code (view_students, grant, teacher)
// BEFORE 0011 — the pre-migration state a live database could hold.
const teacherRole = await db.query(`select id from roles where code = 'teacher'`);
const vsPerm = await db.query(`select id from permissions where code = 'view_students'`);
await db.query(
  `insert into tenant_role_overrides (tenant_id, role_id, permission_id, action)
   values ('00000000-0000-0000-0000-000000000001', $1, $2, 'grant')`,
  [teacherRole.rows[0].id, vsPerm.rows[0].id],
);

// Apply 0011 for real.
await applyChainFile(db, join(__dirname, "../../supabase/migrations/0011_rbac_default_matrix_vocabulary.sql"));

const AFTER = await defaultMatrix();
for (const role of Object.keys(BEFORE)) {
  const before = new Set(BEFORE[role]);
  const after = new Set(AFTER[role] ?? []);
  const removed = [...before].filter((code) => !after.has(code));
  const added = [...after].filter((code) => !before.has(code));
  const badRemoved = removed.filter((code) => !LEGACY_CODES.includes(code));
  const badAdded = added.filter((code) => !Object.values(MAPPED).includes(code));
  check(`the ${role} delta is EXACTLY the legacy exits + the translations (nothing else moved)`,
    badRemoved.length === 0 && badAdded.length === 0,
    `removed-nonlegacy=[${badRemoved}] added-nontranslation=[${badAdded}]`);
}
// The translations land as ADDITIONS only where the holder did NOT
// already hold the canonical code (the ON CONFLICT DO NOTHING no-op where
// the 0001 matrix already granted it — e.g. the teacher's view_releve and
// the manager's view_personnel were ALREADY canonical grants: the mapping
// aligns the vocabulary, it never duplicates a grant the PK holds apart).
const deltas = {};
let totalAdded = 0;
let totalRemoved = 0;
for (const role of Object.keys(BEFORE)) {
  const before = new Set(BEFORE[role]);
  const after = new Set(AFTER[role] ?? []);
  const added = [...after].filter((code) => !before.has(code));
  totalRemoved += [...before].filter((code) => !after.has(code)).length;
  totalAdded += added.length;
  if (added.length > 0) deltas[role] = added.sort();
}
check("the translation ADDITIONS are exactly the two the holders lacked (the other two were already canonical grants — the DO NOTHING no-op)",
  JSON.stringify(deltas) === JSON.stringify({
    financial_officer: ["settle_expense_proof"],
    teacher: ["assign_homework"],
  }),
  JSON.stringify(deltas));
check("the grant census moves exactly 186 -> 120 (the legacy exits + the additions)",
  preAll.rows[0].n === 186 &&
    (await db.query(`select count(*)::int as n from role_permissions`)).rows[0].n === 120,
  `before=${preAll.rows[0].n} added=${totalAdded} removed=${totalRemoved}`);

// The override-dormancy path.
const overrideAfter = await db.query(`select action from tenant_role_overrides`);
check("the tenant override on the legacy code SURVIVES untouched (ADR rule 4)",
  overrideAfter.rows.length === 1 && overrideAfter.rows[0].action === "grant");

const dormant = await db.query(`select code from permissions where code = 'view_students'`);
check("the referenced legacy catalog row stays DORMANT (the FK cascade trap avoided — ADR rule 5)",
  dormant.rows.length === 1);

const retired = await db.query(
  `select count(*)::int as n from permissions where code = any($1)`,
  [LEGACY_CODES.filter((code) => code !== "view_students")],
);
check("the 23 UNREFERENCED legacy catalog rows retired", retired.rows[0].n === 0, String(retired.rows[0].n));

const catalogB = await db.query(`select count(*)::int as n from permissions`);
check("the dormancy census: 72 catalog rows (71 + the dormant view_students)", catalogB.rows[0].n === 72, String(catalogB.rows[0].n));

await db.close();

console.log(failures === 0 ? "\nARCH-054 vocabulary persona matrix: ALL GREEN" : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
