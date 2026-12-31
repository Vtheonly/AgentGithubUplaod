// Fresh Supabase projects only. No DDL on an existing school and no cross-project data copying.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { homedir } from "node:os";
import { createInterface } from "node:readline/promises";
import pg from "pg";
import tls from "node:tls";
import { X509Certificate } from "node:crypto";
import { main as writeProfile, classifyPublicKey } from "./prepare-cutover-profile.mjs";

const dir = new URL("../supabase/migrations/", import.meta.url);
export const files = readdirSync(dir).filter(f => f.endsWith(".sql")).sort();
if (files.length < 38 || files.some((f,i) => !/^\d{4}_[a-z0-9_]+\.sql$/.test(f) || +f.slice(0,4) !== i+1))
  throw Error("Missing or unexpected migration. Check your checkout.");

// The PG18 dump duplicates inline NOT NULL constraints as named table constraints.
// PG15–17 accept only the inline form. Prove each duplicate before removing it.
export function compatible(sql, version) {
  if (version < 18) sql = sql.replace(/create table public\.\w+ \(\n[\s\S]*?\n\);/gi, table =>
    table.replace(/^  constraint \w+ NOT NULL (\w+),\n/gm, (_, column) => {
      if (!new RegExp("^  " + column + " [^\\n]*\\bnot null,", "im").test(table))
        throw Error("Missing inline NOT NULL for " + column);
      return "";
    }));
  // Optional, unused by the chain and removed from newer hosted versions.
  return sql.replace(/^create extension if not exists pgjwt +with schema extensions;$/m, "");
}

export function checkTarget(ref, host) {
  if (!/^[a-z]{20}$/.test(ref) || ["hkvkefubghbbotgnteir","vebfehrpzajhstyhinnw","yrmjunctmvbkktghpril"].includes(ref))
    throw Error("Use the project reference of a fresh, active project. Retired targets and organization IDs are excluded.");
  if (!/^aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(host) && host !== "db." + ref + ".supabase.co")
    throw Error("Copy only the Session pooler host from Connect, or use the matching direct database host.");
}

export async function inspect(db) {
  const { rows: [r] } = await db.query(`select
    current_setting('server_version_num')::int / 10000 as version,
    (select count(*)::int from pg_class where relnamespace='public'::regnamespace and relkind in ('r','p','m','v','S')) as relations,
    (select count(*)::int from auth.users) as users,
    (select count(*)::int from storage.buckets) as buckets,
    to_regclass('supabase_migrations.schema_migrations') is not null as tracked,
    to_regclass('supabase_migrations.elimtiyaz_setup') is not null as installed`);
  r.migrations = r.tracked ? (await db.query("select count(*)::int as n from supabase_migrations.schema_migrations")).rows[0].n : 0;
  // Fresh Supabase projects can have automatic RLS enabled in Studio.
  // Return identifiers only. Never log routine bodies or parameter defaults.
  const {rows} = await db.query(`select p.oid, p.proname as name, p.pronargs as args,
    p.prorettype::regtype::text as result,
    (p.proname = 'rls_auto_enable' and p.pronargs = 0
      and p.prorettype = 'event_trigger'::regtype
      and p.prosrc ilike '%pg_event_trigger_ddl_commands%'
      and p.prosrc ilike '%enable row level security%'
      and exists (select 1 from pg_event_trigger t where t.evtfoid=p.oid
        and t.evtevent='ddl_command_end' and t.evtenabled in ('O','A')
        and 'CREATE TABLE'=any(t.evttags))) as automatic
    from pg_proc p where p.pronamespace='public'::regnamespace and not exists
      (select 1 from pg_depend where classid='pg_proc'::regclass and objid=p.oid and deptype='e')
    order by p.proname,p.oid`);
  r.routines = rows.length;
  r.automaticRls = rows.find(row => row.automatic)?.oid ?? null;
  if (!r.installed && rows.length) r.routineDetails = rows.slice(0,10);
  return r;
}

function requireFresh(state) {
  const blockers = ["relations","users","buckets","migrations","installed"].filter(key => state[key]);
  if (state.routines > (state.automaticRls ? 1 : 0)) blockers.push("unrecognized public routines (see routineDetails)");
  if (blockers.length) throw Error("Destination occupied by " + blockers.join(", ") + ". Nothing changed. Do not delete existing objects.");
}

export async function transaction(db, fn) {
  await db.query("begin");
  try {
    await db.query("set local lock_timeout='5s'");
    await db.query("select pg_advisory_xact_lock(194727, 38)");
    await db.query("set local search_path = public, extensions");
    await fn();
    await db.query("commit");
  } catch (error) {
    await db.query("rollback").catch(() => {});
    throw error;
  }
}

export async function install(db, ref, progress = () => {}) {
  await transaction(db, async () => {
    const state = await inspect(db);
    requireFresh(state);
    if (state.version < 15) throw Error("PostgreSQL 15 or newer required.");
    for (const file of files) {
      progress(file);
      const raw = readFileSync(new URL(file, dir), "utf8");
      await db.query(compatible(raw, state.version));
      // 0001 registers itself. Record the others for future CLI comparisons.
      if (!file.startsWith("0001_")) await db.query(
        "insert into supabase_migrations.schema_migrations(version,name,statements) values ($1,$2,array[$3::text])",
        [file.slice(0,4), file.slice(5,-4), raw]);
    }
    const unsafe = await db.query(`select relname from pg_class where relnamespace='public'::regnamespace
      and relkind in ('r','p') and not relrowsecurity`);
    if (unsafe.rows.length) throw Error("Row security check failed.");
    // Hosted default function permissions vary. Keep staff provisioning server-only.
    await db.query(`revoke execute on function public.admin_create_user_account(uuid,text,uuid,uuid,text,uuid,text),
      public.approve_student_application(uuid,uuid,text,uuid,uuid,jsonb,jsonb) from public, anon, authenticated`);
    // New projects may lack the older implicit Data API grants. Keep login reads under RLS.
    await db.query(`grant select on public.user_profiles, public.roles, public.role_assignments,
      public.permissions, public.role_permissions, public.tenant_role_overrides to authenticated`);
    await db.query(`grant execute on function public.current_user_roles(), public.current_user_permissions(),
      public.current_tenant_id(), public.current_user_profile_id(), public.is_global_admin(),
      public.has_role(text), public.has_any_role(text[]), public.has_permission(text) to authenticated`);
    await db.query("create table supabase_migrations.elimtiyaz_setup (ref text primary key, owner_id uuid)");
    await db.query("revoke all on supabase_migrations.elimtiyaz_setup from public, anon, authenticated");
    await db.query("insert into supabase_migrations.elimtiyaz_setup(ref) values ($1)", [ref]);
    const result = await inspect(db);
    if (state.automaticRls && state.automaticRls !== result.automaticRls)
      throw Error("Existing automatic RLS trigger changed. Rolling back.");
    if (result.users || result.migrations !== files.length || result.buckets !== 11 || result.relations < 103)
      throw Error("Incomplete installation.");
    await db.query("notify pgrst, 'reload schema'");
  });
}

// Only a project initialized by this tool, with exactly one confirmed dashboard user.
export async function activate(db, ref, id, email) {
  await transaction(db, async () => {
    const state = await inspect(db);
    if (!state.installed || state.migrations !== files.length || state.users !== 1)
      throw Error("Expected one Auth user in a fresh installation.");
    const row = (await db.query(`select p.id, p.tenant_id, s.owner_id from public.user_profiles p
      join auth.users u on u.id=p.auth_user_id cross join supabase_migrations.elimtiyaz_setup s
      where s.ref=$1 and u.id=$2 and lower(u.email)=lower($3) and u.email_confirmed_at is not null
      and p.tenant_id is not null and p.status='pending' and s.owner_id is null
      and not exists (select from public.role_assignments) for update of p,s`, [ref,id,email])).rows[0];
    if (!row) throw Error("Expected the sole confirmed, pending user and an unused setup. Check email and UUID.");
    await db.query(`select public.admin_create_user_account($1,'super_admin',$2,$3,'Initial school administrator')`,
      [id,row.tenant_id,row.id]);
    await db.query("update supabase_migrations.elimtiyaz_setup set owner_id=$1 where ref=$2", [id,ref]);
    await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({sub:id,role:"authenticated"})]);
    await db.query("set local role authenticated");
    const check = await db.query(`select 'super_admin'=any(public.current_user_roles()) as ok,
      public.current_user_permissions() as permissions from public.user_profiles where auth_user_id=$1 and status='active'`, [id]);
    if (!check.rows[0]?.ok || !check.rows[0]?.permissions?.length) throw Error("Administrator verification failed.");
  });
}

// Public Supabase Studio download (ssl:certificate_url, env=prod). Scope trust to pg.
// https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt
export function databaseTLS(host) {
  const root = new X509Certificate(readFileSync(new URL("./supabase-prod-ca-2021.crt", import.meta.url)));
  if (!root.ca || root.fingerprint256 !== "80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA")
    throw Error("Unexpected database root certificate. Restore the file from the repository.");
  const roots = tls.getCACertificates?.("default") ?? tls.rootCertificates;
  return { rejectUnauthorized:true, servername:host, ca:[...roots,root.toString()] };
}

export function connectionHint(error) {
  const code = error.code ?? error.cause?.code;
  if (["SELF_SIGNED_CERT_IN_CHAIN","DEPTH_ZERO_SELF_SIGNED_CERT","UNABLE_TO_VERIFY_LEAF_SIGNATURE",
    "UNABLE_TO_GET_ISSUER_CERT_LOCALLY","ERR_TLS_CERT_ALTNAME_INVALID","CERT_HAS_EXPIRED","CERT_NOT_YET_VALID"].includes(code))
    return "Database TLS verification failed before password validation. Check the Session pooler host, system clock and certificate from Database Settings. Keep TLS verification enabled.";
  if (code === "28P01" || /password authentication failed/i.test(error.message ?? ""))
    return "Database authentication rejected. Check the project reference, pooler and database password in Supabase Database Settings.";
  return "";
}

async function wizard() {
  const [mode,ref,host] = process.argv.slice(2);
  if (!["check","setup","accounts"].includes(mode)) throw Error("Run bash scripts/school.sh check or bash scripts/school.sh setup");
  checkTarget(ref,host);
  const password = process.env.SCHOOL_DB_PASSWORD;
  delete process.env.SCHOOL_DB_PASSWORD;
  if (!password) throw Error("Missing database password.");
  const url = "https://" + ref + ".supabase.co";
  const config = {
    host, port:5432, database:"postgres", password,
    user:host.startsWith("db.") ? "postgres" : "postgres." + ref,
    ssl:databaseTLS(host), connectionTimeoutMillis:15000,
  };
  const connected = async fn => {
    const db = new pg.Client(config);
    try {
      try {
        await db.connect();
      } catch (error) {
        const hint = connectionHint(error);
        if (hint) throw new Error(hint, { cause:error });
        throw error;
      }
      return await fn(db);
    } finally { await db.end(); }
  };
  const state = await connected(inspect);
  console.log("Database login succeeded.", url, state);
  if (mode === "check") return;
  if (mode === "accounts" && (!state.installed || state.migrations !== files.length))
    throw Error("Run setup to install the school schema first.");
  if (!state.installed) requireFresh(state);
  if (state.automaticRls) console.log("Preserving the existing public.rls_auto_enable() event trigger.");
  const rl = createInterface({input:process.stdin,output:process.stdout});
  const ask = async text => (await rl.question(text + " ")).trim();
  try {
    const key = await ask("Settings → API Keys → Publishable key (sb_publishable_…):");
    if (!classifyPublicKey(key).ok) throw Error("Expected a publishable key only.");
    const settings = await fetch(url + "/auth/v1/settings", {
      headers:{apikey:key}, redirect:"error", signal:AbortSignal.timeout(15000),
    });
    if (!settings.ok) throw Error("Supabase Auth returned HTTP " + settings.status + ". Check the key and project status.");
    if (!state.installed) {
      console.log("Fresh schema only. No existing accounts, school data or files will be copied.");
      if (await ask("To install " + files.length + " migrations, retype the project reference:") !== ref)
        throw Error("Project confirmation did not match.");
      await connected(db => install(db,ref,file => console.log("Applying",file)));
      console.log("Schema committed. If interrupted, rerun setup with this same project.");
    }
    const setup = await connected(async db => (await db.query(
      "select owner_id from supabase_migrations.elimtiyaz_setup where ref=$1",[ref])).rows[0]);
    if (!setup) throw Error("Project setup does not match this reference.");
    if (mode === "accounts") {
      const {parseLogins,authCreator,provision} = await import("./school-accounts.mjs");
      const [secret, line] = readFileSync(3,"utf8").split("\n");
      const accounts = parseLogins(line);
      const create = authCreator(url,secret);
      for (const a of accounts) console.log(a.role, a.email);
      if (await ask("Type ADMIN to provision these test accounts in " + ref + ":") !== "ADMIN")
        throw Error("No accounts created.");
      await connected(db => provision(db,ref,accounts,create,activate,transaction));
    } else if (!setup.owner_id) {
      console.log("In Authentication → Users → Add user, create your own administrator with a unique password and Auto Confirm User.");
      console.log("Only continue with the UUID and email of the user you personally created.");
      const id = await ask("Administrator User UID:");
      const email = await ask("Administrator email:");
      if (!/^[0-9a-f-]{36}$/i.test(id) || !email.includes("@")) throw Error("Invalid UUID or email.");
      if (await ask("Type ADMIN to grant this account the school super_admin role:") !== "ADMIN")
        throw Error("No role granted.");
      await connected(db => activate(db,ref,id,email));
      console.log("Verified administrator role.");
    }
    const root = resolve(homedir(),".config","el-imtiyaz-schools",ref);
    const result = writeProfile(["--write","--userData",resolve(root,"el-imtiyaz-desktop")], {
      SUPABASE_TARGET_URL:url, SUPABASE_TARGET_PUBLISHABLE_KEY:key,
    });
    if (!result.written) throw Error("Profile write failed. Run setup again.");
    console.log("Close other desktop instances. Start the isolated Linux profile with bash scripts/school.sh start " + ref);
  } finally { rl.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  wizard().catch(error => {
    console.error("Setup stopped.", error.code ?? "", error.message, error.cause?.code ?? "");
    process.exitCode=1;
  });
}
