import { agingBucketFromDays } from "../../domain/calc/payment/queries";
/**
 * T-626 — the REAL Excel import + RE-IMPORT end-to-end against the LOCAL
 * OFFLINE PostgreSQL (the T-625 `scripts/schema-test` harness running the
 * canonical chain 0001..0005), through the REAL ImportEngine +
 * RepositoryStorageAdapter and REAL canonical RPCs / table constraints.
 *
 * This is the owner's 2026-11-28 mandate, Step 2:
 *   "Re-test importing and re-importing the real Excel workbooks
 *    (Excel/2027-2026.xlsx ETAT 20262027) against local offline Supabase
 *    (must be idempotent, atomic, zero 409 duplicate crashes or 500
 *    installment errors). Cross-check Excel spreadsheet totals ↔ Local
 *    Supabase ↔ Desktop UI ↔ Website UI so numbers match 100%."
 *
 * The Postgres-backed repositories live in `src/tests/_helpers/local-pg-repos.ts`
 * (mirroring supabase-shared-repositories wire-for-wire). A 23505 (unique
 * violation — the PostgREST "409" class) or an RPC failure (the "500" class)
 * here means the PRODUCTION wire path is broken — the regression class the
 * in-memory twins cannot see.
 *
 * Environment-gated: runs only when the workbook + the harness script exist
 * (or LOCAL_PG_URL is set); otherwise the suite skips with an explicit reason.
 */
import { validateDatabase, account } from "../../infrastructure/offline/school-database";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import ExcelJS from "exceljs";
import { ImportEngine } from "../../infrastructure/excel/import-engine";
import { RepositoryStorageAdapter } from "../../infrastructure/excel/import-engine/storage/repository-adapter";
import { etatAcademicPeriodAnchors } from "../../infrastructure/excel/import-engine/etat-identity";
import { splitFullName } from "../../infrastructure/excel/import-engine/mappers/name-splitter";
import { computeParentSummary } from "../../domain/calc/ledger/balance";
import { runWebhookDiagnostics } from "../../domain/calc/payment/webhook-diagnostics";
import type { LedgerEntry } from "../../domain/model/ledger";
import type { PaymentCategory } from "../../domain/model/payment";
import { buildResolution } from "../../features/dashboard/components/analytics/data-inspector-lineage";
import { inspectorPdf, inspectorExportSheets } from "../../features/dashboard/components/analytics/inspector-export";
import { extractText } from "../_helpers/pdf-text";
import { selectRevenuePayments } from "../../domain/calc/payment/revenue-report";
import { GRADE_LEVELS, GRADE_LEVEL_LABELS_FR } from "../../domain/model/student";
import { mapPaymentRow, mapInstallmentRow } from "../../infrastructure/supabase/repositories/supabase-shared-repositories";

import {
  PgParentRepo,
  PgStudentRepo,
  PgLedgerRepo,
  PgPaymentRepo,
  PgInstallmentRepo,
  type PgCtx,
} from "../_helpers/local-pg-repos";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);



const mapAuditLedgerRow = (e: Record<string, unknown>) => ({
          id: String(e.id),
          tenantId: String(e.tenant_id),
          parentId: String(e.parent_id),
          studentId: e.student_id == null ? null : String(e.student_id),
          accountId: String(e.account_id),
          type: String(e.entry_type) as LedgerEntry["type"],
          amount: Number(e.amount),
          category: (e.category ?? "tuition") as PaymentCategory,
          description: String(e.description ?? ""),
          sourceType: (e.source_type as LedgerEntry["sourceType"]) ?? null,
          sourceId: e.source_id == null ? "" : String(e.source_id),
          method: (e.method as LedgerEntry["method"]) ?? null,
          receiptNumber: e.receipt_number == null ? null : String(e.receipt_number),
          paymentStatus: (e.payment_status as LedgerEntry["paymentStatus"]) ?? null,
          reversesId: e.reverses_id == null ? null : String(e.reverses_id),
          actorId: e.actor_id == null ? "" : String(e.actor_id),
          actorName: e.actor_name == null ? "" : String(e.actor_name),
          at: new Date((e.at ?? e.entry_date) as string | Date).toISOString(),
          metadata: (e.metadata as LedgerEntry["metadata"]) ?? {},
        });

// ── The workbook (the forensic evidence under Excel/) ──────────────────────
const REPO_ROOT = path.resolve(__dirname, "../../..");
const XLSX_CANDIDATES = [
  path.join(REPO_ROOT, "Excel", "2027-2026.xlsx"),
  path.join(REPO_ROOT, "..", "Excel", "2027-2026.xlsx"),
  path.join(REPO_ROOT, "2027-2026.xlsx"),
];
const XLSX_PATH = XLSX_CANDIDATES.find((p) => fs.existsSync(p));

// ── The local offline database (the T-625 harness) ─────────────────────────
const LOCAL_PG_SCRIPT = path.resolve(REPO_ROOT, "scripts/schema-test/local-pg.mjs");
const LOCAL_PG_PORT = Number(process.env.LOCAL_PG_PORT ?? 5435);
const PG_URL = { host: "127.0.0.1", port: LOCAL_PG_PORT, user: "postgres", database: "postgres" };

const IMPORT_TIMEOUT = 15 * 60_000; // the real workbook through real SQL (wasm PGlite)

// ── The suite ───────────────────────────────────────────────────────────────

const canRun = XLSX_PATH != null && (fs.existsSync(LOCAL_PG_SCRIPT) || process.env.LOCAL_PG_URL != null);
const describeOrSkip = canRun ? describe : describe.skip;

interface DbCounts {
  parents: number;
  students: number;
  ledger: number;
  payments: number;
  installments: number;
}

describeOrSkip("Real Excel import + re-import against the LOCAL OFFLINE PostgreSQL (T-626)", () => {
  const fixedCensus = process.env.ETAT_FIXED_CENSUS === "1";
  let server: ChildProcess | null = null;
  let client: Client;
  let tenantId = "";
  let ctx: PgCtx;
  let engine: ImportEngine;
  let import1Stats: { rowsImported: number; rowsUpdated: number; rowsRejected: number };
  let import2Stats: { rowsImported: number; rowsUpdated: number; rowsRejected: number };
  let countsAfter1: DbCounts;

  const dbCounts = async (): Promise<DbCounts> => {
    const q = async (sql: string) => Number((await client.query(sql)).rows[0].n);
    return {
      parents: await q(`select count(*) n from parents where tenant_id = '${tenantId}' and deleted_at is null`),
      students: await q(`select count(*) n from students where tenant_id = '${tenantId}' and deleted_at is null`),
      ledger: await q(`select count(*) n from ledger_entries where tenant_id = '${tenantId}'`),
      payments: await q(`select count(*) n from payments where tenant_id = '${tenantId}'`),
      installments: await q(`select count(*) n from installments where tenant_id = '${tenantId}'`),
    };
  };

  beforeAll(async () => {
    // 1. Boot (or reuse) the local offline database.
    const scriptExists = fs.existsSync(LOCAL_PG_SCRIPT);
    if (scriptExists && process.env.LOCAL_PG_REUSE !== "1") {
      server = spawn(
        process.execPath,
        [LOCAL_PG_SCRIPT, "start", "--fresh", "--port", String(LOCAL_PG_PORT)],
        { stdio: ["ignore", "pipe", "pipe"], cwd: path.dirname(LOCAL_PG_SCRIPT) },
      );
      let startupLog = "";
      server.stdout?.on("data", (d) => { startupLog += String(d); });
      server.stderr?.on("data", (d) => { startupLog += String(d); });
      const deadline = Date.now() + 180_000;
      let ready = false;
      // The state file is shared by independent harness instances. Only a
      // connection to THIS suite's port proves readiness (Session 75).
      while (Date.now() < deadline) {
        if (server.exitCode !== null) throw new Error(`local-pg exited: ${startupLog}`);
        const probe = new Client(PG_URL);
        try {
          await probe.connect();
          await probe.query("select 1");
          ready = true;
          break;
        } catch { /* PostgreSQL has not bound the suite's TCP port yet. */ }
        finally { await probe.end().catch(() => {}); }
        await new Promise((r) => setTimeout(r, 200));
      }
      if (!ready) throw new Error(`local-pg readiness timeout: ${startupLog}`);
    }
    client = new Client(PG_URL);
    await client.connect();

    // 2. Seed the tenant + the staff caller (postgres phase), then become
    //    the authenticated staff caller (the single-backend discipline).
    const tenant = await client.query(
      `insert into tenants (name, slug, country, default_locale, default_currency, timezone, is_active)
       values ('T-626 Local Import', $1, 'DZ', 'fr', 'DZD', 'Africa/Algiers', true) returning id`,
      [`t626-${Date.now() % 1000000}`],
    );
    tenantId = String(tenant.rows[0].id);
    const AUTH_UID = "00000000-0000-0000-0000-0000000000cc";
    await client.query(
      `insert into auth.users (id, email, email_confirmed_at) values ($1, 't626@elimtiyaz.dz', now())
       on conflict (id) do nothing`,
      [AUTH_UID],
    );
    await client.query(
      `update user_profiles set tenant_id = $1, display_name = 'T-626 Staff', status = 'active'
       where auth_user_id = $2`,
      [tenantId, AUTH_UID],
    );
    const profile = await client.query(`select id from user_profiles where auth_user_id = $1`, [AUTH_UID]);
    const profileId = String(profile.rows[0].id);
    await client.query(
      `insert into role_assignments (tenant_id, user_profile_id, role_id)
       select $1, $2, r.id from roles r where r.code = 'super_admin' limit 1`,
      [tenantId, profileId],
    );
    // One academic year so the INV-14 stamping has a window (the seeded
    // 2025-2026 window covers the workbook's 2025-09/2025-12/2026-03 dates).
    await client.query("set role authenticated");
    await client.query("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub: AUTH_UID, role: "authenticated", app_metadata: { tenant_id: tenantId } }),
    ]);
    // Actual importer anchors move with the academic calendar. Seed their
    // window so these controls exercise resolved-year identity, not only
    // the legacy NULL-year fallback (T-642).
    const [firstAnchor, , lastAnchor] = etatAcademicPeriodAnchors();
    const startYear = firstAnchor.slice(0, 4);
    const endYear = lastAnchor.slice(0, 4);
    await client.query(
      `insert into academic_years(tenant_id,code,label,start_date,end_date,term_structure,is_current,is_archived)
       values($1,$2,$2,$3,$4,'trimester',true,false)`,
      [tenantId, `${startYear}-${endYear}`, `${startYear}-09-01`, `${endYear}-06-30`],
    );

    ctx = { client, tenantId, profileId };
    const parents = new PgParentRepo(ctx);
    const students = new PgStudentRepo(ctx);
    const ledger = new PgLedgerRepo(ctx);
    const payments = new PgPaymentRepo(ctx);
    const installments = new PgInstallmentRepo(ctx);
    const storage = new RepositoryStorageAdapter({
      parents, students, ledger, payments, installments,
      tenantId,
      actorId: profileId,
      actorName: "T-626 Staff",
    });
    engine = new ImportEngine({
      storage,
      auditSink: { async logAction() { /* no-op */ } },
    });

    // Non-period receipts and paid installments use the import clock.
    // Freeze that clock too, otherwise a later run invents future rows.
    if (fixedCensus) {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-16T10:00:00Z"));
    }
    // 3. IMPORT #1 — the real workbook, through the real engine + real SQL.
    const bytes = new Uint8Array(fs.readFileSync(XLSX_PATH!));
    // T-661: on a fresh disposable DB, interrupt one real stream immediately
    // after its first committed chunk. Recovery below uses untouched repos,
    // so no in-memory indexes from the interrupted attempt can assist it.
    const fault = process.env.ETAT_STOP_AFTER_CHUNK;
    if (fault) {
      if (process.env.LOCAL_PG_REUSE === "1") throw new Error("Fault injection requires a fresh database");
      const ledger = new PgLedgerRepo(ctx);
      const payments = new PgPaymentRepo(ctx);
      const installments = new PgInstallmentRepo(ctx);
      const interrupt = (progress?: (n: number) => void) => (n: number) => {
        progress?.(n);
        throw new Error("T-661 controlled interruption");
      };
      if (fault === "ledger") {
        const write = ledger.bulkAppendWithProgress.bind(ledger);
        ledger.bulkAppendWithProgress = (rows, progress) => write(rows, interrupt(progress));
      } else if (fault === "payments") {
        const write = payments.bulkCollectWithProgress.bind(payments);
        payments.bulkCollectWithProgress = (rows, progress) => write(rows, interrupt(progress));
      } else if (fault === "installments") {
        const write = installments.bulkImportInstallmentsWithProgress.bind(installments);
        installments.bulkImportInstallmentsWithProgress = (rows, progress) => write(rows, interrupt(progress));
      } else throw new Error("Unknown ETAT_STOP_AFTER_CHUNK stream");
      const interrupted = new ImportEngine({
        storage: new RepositoryStorageAdapter({
          parents: new PgParentRepo(ctx), students: new PgStudentRepo(ctx),
          ledger, payments, installments, tenantId, actorId: profileId, actorName: "T-661",
        }),
        auditSink: { async logAction() { /* disposable fixture */ } },
      });
      await expect(interrupted.importFile(bytes, XLSX_PATH!, { dryRun: false, checkEtat: true }))
        .rejects.toThrow(/T-661 controlled interruption/);
      const partial = await dbCounts();
      console.info("T-661 durable checkpoint", fault, partial);
      expect(partial[fault]).toBe(500);
      expect(partial.parents).toBe(741);
      expect(partial.students).toBe(1137);
    }
    const ctx1 = await engine.importFile(bytes, XLSX_PATH!, { dryRun: false });
    import1Stats = {
      rowsImported: ctx1.stats.rowsImported,
      rowsUpdated: ctx1.stats.rowsUpdated,
      rowsRejected: ctx1.stats.rowsRejected,
    };
    countsAfter1 = await dbCounts();
    if (fault) expect(countsAfter1).toEqual({
      parents: 741, students: 1137, ledger: 3342, payments: 2198, installments: 5956,
    });

    // 4. IMPORT #2 — the SAME workbook again (the re-import).
    const ctx2 = await engine.importFile(bytes, XLSX_PATH!, { dryRun: false });
    import2Stats = {
      rowsImported: ctx2.stats.rowsImported,
      rowsUpdated: ctx2.stats.rowsUpdated,
      rowsRejected: ctx2.stats.rowsRejected,
    };
  }, IMPORT_TIMEOUT * 2);

  afterAll(async () => {
    if (fixedCensus) vi.useRealTimers();
    try { await client?.end(); } catch { /* already closed */ }
    if (server != null && !server.killed) {
      server.kill("SIGTERM");
    }
  }, 30_000);

  it("reopens an encrypted offline copy of the imported workbook without network access", async () => {
    const { IDBFactory, IDBKeyRange } = await import("fake-indexeddb");
    const { webcrypto } = await import("node:crypto");
    const { saveSchool, openSchool } = await import("../../infrastructure/offline/school-file");
    const { hasSchoolCopy } = await import("../../infrastructure/offline/directory");
    const base = (await client.query("select public.workstation_snapshot() as document")).rows[0].document;
    const data = validateDatabase({ version: 2, project: "https://school.invalid", base, events: [], held: [] });
    const secret = webcrypto.randomUUID();
    try {
      vi.stubGlobal("indexedDB", new IDBFactory());
      vi.stubGlobal("IDBKeyRange", IDBKeyRange);
      vi.stubGlobal("crypto", webcrypto);
      vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
      expect(await hasSchoolCopy()).toBe(false);
      const saved = await saveSchool("school", secret, null, data);
      expect(await hasSchoolCopy()).toBe(true);
      const reopened = await openSchool("school", secret);
      expect(reopened.revision).toBe(saved.revision);
      expect(reopened.data.base.families).toHaveLength(741);
      expect(reopened.data.base.students).toHaveLength(1137);
      expect(reopened.data.base.payments).toHaveLength(2198);
      expect(JSON.stringify(reopened.data) === JSON.stringify(data)).toBe(true);
      expect(fetch).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  }, IMPORT_TIMEOUT);

  it("T-661: five same-account connections admit one writer and fence a released attempt", async () => {
    const AUTH_UID = (await client.query("select auth.uid() uid")).rows[0].uid;
    const peers = Array.from({ length: 5 }, () => new Client(PG_URL));
    const begin = "select public.begin_workbook_import() token";
    const finish = "select public.end_workbook_import($1) released";
    const edit = "update parents set email=email where id=(select id from parents limit 1) returning id";
    const tag = (peer: Client, token: string) => peer.query(
      "select set_config('request.headers',$1,false)", [JSON.stringify({ "x-workbook-attempt": token })]);
    try {
      await Promise.all(peers.map(async peer => {
        await peer.connect();
        await peer.query("set role authenticated");
        await peer.query("select set_config('request.jwt.claims',$1,false)", [
          JSON.stringify({ sub: AUTH_UID, role: "authenticated", app_metadata: { tenant_id: tenantId } }),
        ]);
      }));
      const tokens = await Promise.all(peers.map(async peer => (await peer.query(begin)).rows[0].token));
      expect(tokens.filter(Boolean)).toHaveLength(1);
      const token = tokens.find(Boolean);
      await expect(client.query(edit)).rejects.toMatchObject({ code: "55P03" });
      await tag(peers[0], token);
      await peers[0].query("begin");
      expect((await peers[0].query(edit)).rowCount).toBe(1);
      await peers[0].query("rollback");
      expect((await client.query(finish, [token])).rows[0].released).toBe(true);
      await expect(peers[0].query(edit)).rejects.toMatchObject({ code: "55000" });
      const next = (await client.query(begin)).rows[0].token;
      expect(next).toBeTruthy();
      expect(next).not.toBe(token);
      expect((await client.query(finish, [token])).rows[0].released).toBe(false);
      await expect(peers[0].query(edit)).rejects.toMatchObject({ code: "55P03" });
      expect((await client.query(finish, [next])).rows[0].released).toBe(true);
      expect(await dbCounts()).toEqual(countsAfter1);
    } finally {
      await Promise.all(peers.map(peer => peer.end()));
      // The local PGlite bridge multiplexes connections onto one backend.
      await client.query("select set_config('request.headers', '{}', false)");
    }
  }, IMPORT_TIMEOUT);

  it("IMPORT #1: the real 2027-2026.xlsx lands through the canonical RPCs + wire forms", () => {
    // The real workbook carries ~1,139 named student rows (the established
    // census from the in-memory twin).
    expect(import1Stats.rowsImported + import1Stats.rowsUpdated).toBeGreaterThan(1000);
    expect(import1Stats.rowsRejected).toBe(0);

    // The database actually holds them.
    expect(countsAfter1.students).toBeGreaterThanOrEqual(1100);
    expect(countsAfter1.parents).toBeGreaterThan(0);
    expect(countsAfter1.ledger).toBeGreaterThan(1000);
    expect(countsAfter1.payments).toBeGreaterThan(0);
    expect(countsAfter1.installments).toBeGreaterThan(0);
  }, IMPORT_TIMEOUT);

  it("T-660: dated imports persist the validated school year on every financial stream", async () => {
    const { rows: years } = await client.query(
      "select id from academic_years where tenant_id=$1 and is_current", [tenantId],
    );
    expect(years).toHaveLength(1);
    for (const [table, field] of [
      ["payments", "import_academic_year_id::text"],
      ["ledger_entries", "metadata->>'academicYearId'"],
      ["installments", "academic_year_id::text"],
    ]) {
      const { rows } = await client.query(
        `select count(*)::int n from ${table} where tenant_id=$1 and ${field} is distinct from $2`,
        [tenantId, years[0].id],
      );
      expect(rows[0].n, table).toBe(0);
    }
  });

  it("T-660: legacy backfill requires an exact period-stamped payment twin and preserves receipts", async () => {
    const migration = fs.readFileSync(path.join(REPO_ROOT, "supabase/migrations/0018_import_period.sql"), "utf8");
    const backfill = migration.slice(migration.indexOf("update public.payments p")).replaceAll("public.ledger_entries", "original_ledger");
    await client.query("begin");
    try {
      const signature = async () => (await client.query(
        `select count(*)::int n, sum(amount) total, md5(string_agg(receipt_number, ',' order by id)) receipts
         from payments where tenant_id=$1`, [tenantId],
      )).rows[0];
      // Rebuild the legacy fixture without touching the immutable ledger.
      await client.query(`create temp table original_ledger on commit drop as
        select id,tenant_id,parent_id,student_id,entry_type,amount,category,method,payment_status,metadata,
          source_type,student_id::text || ':' || (metadata->>'field') source_id,
          student_id::text || ':' || (metadata->>'field') receipt_number
        from ledger_entries where tenant_id=$1 and source_type='bulk_import'`, [tenantId]);
      await client.query(`update payments set
        payment_number=regexp_replace(payment_number, '@[^-]+-', '-'),
        receipt_number=regexp_replace(receipt_number, '@[^-]+-', '-') where tenant_id=$1`, [tenantId]);
      const before = await signature();
      await client.query("update payments set import_academic_year_id=null where tenant_id=$1", [tenantId]);
      const linked = await client.query(backfill);
      console.info("Explicit payment twin links", linked.rowCount, "of", before.n);
      expect(linked.rowCount).toBe(before.n);
      expect((await client.query(backfill)).rowCount).toBe(0);
      expect(await signature()).toEqual(before);
      const { rows: [payment] } = await client.query(
        "select id from payments where tenant_id=$1 and import_academic_year_id is not null limit 1", [tenantId],
      );
      await client.query("update payments set import_academic_year_id=null, amount=amount+1 where id=$1", [payment.id]);
      expect((await client.query(backfill)).rowCount).toBe(0);
    } finally {
      await client.query("rollback");
    }
  }, IMPORT_TIMEOUT);

  it("T-662: the same version cannot save two edits to either roster", async () => {
    await client.query("begin");
    try {
      for (const [table, field] of [["parents", "occupation"], ["students", "middle_name"]] as const) {
        const { rows: [original] } = await client.query(
          `select id, updated_at::text as revision from ${table} where tenant_id=$1 and deleted_at is null limit 1`,
          [tenantId],
        );
        const save = (value: string) => client.query(
          `update ${table} set ${field}=$1 where id=$2 and updated_at=$3 returning updated_at::text as revision`,
          [value, original.id, original.revision],
        );
        const first = await save("Karim");
        expect(first.rowCount).toBe(1);
        expect(first.rows[0].revision).not.toBe(original.revision);
        expect((await save("Amine")).rowCount).toBe(0);
        const saved = await client.query(`select ${field} from ${table} where id=$1`, [original.id]);
        expect(saved.rows[0][field]).toBe("Karim");
      }
    } finally { await client.query("rollback"); }
  });

  it("T-662: retain a corrected language on repeat import and clear a middle name", async () => {
    await client.query("begin");
    try {
      const register = (language: string) => client.query(
        `select out_parent_id from public.upsert_parent_from_import(
          $1, 'T662-EDIT', 'Test', 'T662', p_preferred_language => $2)`, [tenantId, language],
      );
      const id = (await register("en")).rows[0].out_parent_id;
      const read = async () => (await client.query(
        "select preferred_language from parents where id = $1", [id],
      )).rows[0].preferred_language;
      expect(await read()).toBe("en");
      await client.query("update parents set preferred_language = 'ar' where id = $1", [id]);
      expect((await register("fr")).rows[0].out_parent_id).toBe(id);
      expect(await read()).toBe("ar");
      const student = (await client.query("select id from students where tenant_id = $1 limit 1", [tenantId])).rows[0];
      for (const name of ["Amine", null]) {
        await client.query("update students set middle_name = $1 where id = $2", [name, student.id]);
        expect((await client.query("select middle_name from students where id = $1", [student.id])).rows[0].middle_name).toBe(name);
      }
    } finally {
      await client.query("rollback");
    }
  });

  it("RE-IMPORT #2: is a clean no-op — ZERO 23505/409-class duplicate crashes, ZERO 500-class RPC failures, stable counts", async () => {
    // The re-import either updates (the IMPORT-109 exact-match path) or
    // reports the rows as already-present — but it must NEVER fail.
    expect(import2Stats.rowsRejected).toBe(0);

    // The preflight filters (the T-421 contract) mean the financial streams
    // write NOTHING new: the DB counts are IDENTICAL after the second run.
    const countsAfter2 = await dbCounts();
    expect(countsAfter2).toEqual(countsAfter1);

    // And the ledger stream carries no duplicated source identities (the
    // `ledger_entries_source_uidx` contract — a violation would have raised
    // 23505 on the wire; this is the direct proof).
    const dup = await client.query(
      `select source_id, count(*) as n from ledger_entries
       where tenant_id = $1 and source_type = 'bulk_import' and source_id is not null
       group by source_id having count(*) > 1 limit 1`,
      [tenantId],
    );
    expect(dup.rows.length, "duplicated ledger source identities after re-import").toBe(0);

    const dupPay = await client.query(
      `select payment_number, count(*) as n from payments
       where tenant_id = $1 group by payment_number having count(*) > 1 limit 1`,
      [tenantId],
    );
    expect(dupPay.rows.length, "duplicated payment numbers after re-import").toBe(0);

    const dupIns = await client.query(
      `select parent_id, student_id, category, tranche_number, coalesce(academic_year_id::text,''), count(*) as n
       from installments where tenant_id = $1
       group by 1,2,3,4,5 having count(*) > 1 limit 1`,
      [tenantId],
    );
    expect(dupIns.rows.length, "duplicated tranche identities after re-import").toBe(0);
  }, IMPORT_TIMEOUT);

  it("TOTALS PARITY: workbook column sums ↔ DB ledger sums (the identity-projection oracle)", async () => {
    // THE ORACLE: the engine lands every workbook dinar EXACTLY ONCE per
    // resolved identity. The documented identity semantics (IMPORT-109 +
    // the T-420 first-wins merge):
    //   parent  = first token of NEM (/,; split) or the NOM-derived
    //             placeholder family name when NEM is blank;
    //   student = exact displayName, then (firstName, lastName) via the
    //             CANONICAL splitFullName — reused here, never re-implemented.
    // Two workbook rows that resolve to the same student (the real file
    // carries the KHALEF RAYAN pair + a whitespace-variant HEROUA pair)
    // merge: the FIRST row's financial cells land, the second's are
    // dropped by the within-batch dedup. The projection below computes
    // exactly that; the DB must match it to the dinar.
    const wb = new ExcelJS.Workbook();
    const xlsxBytes = new Uint8Array(fs.readFileSync(XLSX_PATH!));
    await wb.xlsx.load(
      xlsxBytes.buffer.slice(xlsxBytes.byteOffset, xlsxBytes.byteOffset + xlsxBytes.byteLength) as ArrayBuffer,
    );
    const ws = wb.getWorksheet("ETAT 20262027")!;
    const headers: Record<number, string> = {};
    ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => {
      headers[col] = String(cell.value ?? "");
    });
    const val = (row: ExcelJS.Row, col: number): unknown => {
      const v = row.getCell(col).value;
      if (typeof v === "object" && v != null && "result" in (v as object)) {
        return (v as { result?: unknown }).result;
      }
      return v;
    };
    const num = (v: unknown): number => {
      if (typeof v === "number") return v;
      if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
      return 0;
    };
    // Column resolution by the ACTUAL header texts (the etat-2027-2026
    // config's canonical fields; V1 renames to the canonical v2).
    const FIELD_BY_HEADER: Record<string, string> = {
      FI: "FI", V1: "V2", "2V": "V2_ALT", v3: "V3", "1T": "T1", T2: "T2", t3: "T3",
      "DEVIS ANNUEL": "DEVIS_ANNUEL",
    };
    const columnByField: Record<string, number> = {};
    for (const [col, text] of Object.entries(headers)) {
      const field = FIELD_BY_HEADER[text.trim()];
      if (field && !columnByField[field]) columnByField[field] = Number(col);
    }
    expect(columnByField["DEVIS_ANNUEL"], "the DEVIS ANNUEL column must resolve").toBeDefined();
    expect(columnByField["FI"], "the FI column must resolve").toBeDefined();

    // The identity projection (first-wins) + the raw workbook sums.
    const FIELDS = Object.keys(columnByField);
    const projected: Record<string, number> = Object.fromEntries(FIELDS.map((f) => [f, 0]));
    const raw: Record<string, number> = Object.fromEntries(FIELDS.map((f) => [f, 0]));
    const families = new Map<string, Array<{ displayName: string; firstName: string; lastName: string }>>();
    let mergedRows = 0;
    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const nom = String(val(row, 6) ?? "").trim();
      if (!nom) continue;
      for (const [field, col] of Object.entries(columnByField)) {
        raw[field] += num(val(row, col));
      }
      const nemRaw = String(val(row, 4) ?? "").trim();
      const phone = nemRaw.split(/[/,;]/)[0]?.trim() || "(inconnu)";
      const parts = splitFullName(nom);
      const famKey = phone !== "(inconnu)" ? `tel:${phone}` : `fam:${parts.lastName}`;
      if (!families.has(famKey)) families.set(famKey, []);
      const fam = families.get(famKey)!;
      const existing =
        fam.find((st) => st.displayName === nom) ??
        fam.find((st) => st.firstName === parts.firstName && st.lastName === parts.lastName);
      if (existing) {
        mergedRows++;
        continue;
      }
      fam.push({ displayName: nom, firstName: parts.firstName, lastName: parts.lastName });
      for (const [field, col] of Object.entries(columnByField)) {
        projected[field] += num(val(row, col));
      }
    }
    // The merge class is small and documented (the real file: 2 rows).
    expect(mergedRows).toBeLessThanOrEqual(5);

    // The DB ledger sums, grouped by the metadata field contract.
    const { rows: dbSums } = await client.query(
      `select metadata->>'field' as field,
              entry_type,
              sum(amount)::float8 as total,
              count(*)::int as n
       from ledger_entries
       where tenant_id = $1 and source_type = 'bulk_import' and metadata->>'field' is not null
       group by 1, 2`,
      [tenantId],
    );
    const dbByField = new Map<string, { charge: number; payment: number }>();
    for (const r of dbSums) {
      const entry = dbByField.get(r.field) ?? { charge: 0, payment: 0 };
      if (r.entry_type === "charge") entry.charge += Number(r.total);
      if (r.entry_type === "payment") entry.payment += Math.abs(Number(r.total));
      dbByField.set(r.field, entry);
    }

    // T-630/T-634: zero-tolerance parity over the real workbook projection.
    for (const field of FIELDS) {
      const db = dbByField.get(field);
      const dbSum = db ? (field === "DEVIS_ANNUEL" ? db.charge : db.payment) : 0;
      expect(
        Math.abs(projected[field] - dbSum),
        `field ${field}: projection ${projected[field]} vs DB ${dbSum}`,
      ).toBe(0);
    }
    console.info("Workbook/DB parity exact:", JSON.stringify({ projected, mergedRows }));
    // And the merge class accounts for the raw-vs-projected gap.
    for (const field of FIELDS) {
      expect(
        Math.abs(raw[field] - projected[field]),
        `field ${field}: the merged-row drop must stay in the documented class`,
      ).toBeLessThanOrEqual(Math.max(1, raw[field] * 0.01));
    }
  }, IMPORT_TIMEOUT);

  it("T-630: revenue report population equals local SQL over the real re-imported workbook", async () => {
    const { rows } = await client.query<{ row: Parameters<typeof mapPaymentRow>[0] }>(
      "select row_to_json(p) as row from payments p where tenant_id = $1", [tenantId],
    );
    const payments = rows.map(({ row }) => mapPaymentRow(row));
    expect(payments.length).toBeGreaterThan(1000);
    for (const [from, to] of [["2026-07-01", "2026-09-30"], ["2026-12-01", "2026-12-31"], ["2027-03-01", "2027-03-31"]]) {
      const selected = selectRevenuePayments(payments, { from, to });
      const { rows: oracle } = await client.query(
        `select count(*)::int n, coalesce(sum(amount),0)::float8 total from payments
         where tenant_id = $1 and status = 'paid' and collected_at::date between $2::date and $3::date`,
        [tenantId, from, to],
      );
      expect(selected.length).toBe(oracle[0].n);
      expect(selected.reduce((sum, row) => sum + row.amount, 0)).toBe(oracle[0].total);
    }
    // T-632: execute the actual export adapters over ALL real imported
    // payments, not just fixture rows. Names come from the same DB repos.
    const parents = await new PgParentRepo(ctx).search("");
    const students = await new PgStudentRepo(ctx).search("");
    if (!parents.ok || !students.ok) throw new Error("Real export population could not be read");
    const paid = payments.filter((row) => row.status === "paid");
    const resolution = buildResolution({ domain: "revenue", title: "Encaissements", sourceValue: paid.reduce((sum, row) => sum + row.amount, 0) }, {
      payments, parents: parents.value, students: students.value, classes: [], assessments: [], attendance: [],
      installments: [], debts: [], ledger: [], academicYear: "2026-2027",
    });
    expect(resolution.records.length).toBe(paid.length);
    const sheets = inspectorExportSheets(resolution, resolution.records, "");
    expect(sheets[1].rows.length).toBe(paid.length);
    expect(sheets[1].rows.reduce((sum, row) => sum + Number(row.amount), 0)).toBe(resolution.resolvedValue);
    const pdfText = await extractText(await inspectorPdf(resolution, resolution.records, ""));
    for (const row of paid) expect(pdfText).toContain(row.receiptNumber);
    console.info(`Real inspector exports: ${paid.length} payments, complete PDF receipt census and exact Excel row/amount population.`);
  }, IMPORT_TIMEOUT);

  it("AUDITOR: the full persisted workbook yields only evidence-supported findings", async () => {
    const parents = await new PgParentRepo(ctx).search("");
    const students = await new PgStudentRepo(ctx).search("");
    expect(parents.ok && students.ok).toBe(true);
    if (!parents.ok || !students.ok) throw new Error("Audit identity reads failed");
    const paymentRows = (await client.query("select * from payments where tenant_id=$1", [tenantId])).rows;
    const installmentRows = (await client.query("select * from installments where tenant_id=$1", [tenantId])).rows;
    const ledgerRows = (await client.query("select * from ledger_entries where tenant_id=$1", [tenantId])).rows;
    const inputs = { parents: parents.value, students: students.value,
      // pg returns Date instances; PostgREST supplies ISO strings to the
      // production mappers. Preserve that actual wire contract here.
      payments: paymentRows.map((r) => mapPaymentRow(JSON.parse(JSON.stringify(r)))),
      installments: installmentRows.map((r) => mapInstallmentRow(JSON.parse(JSON.stringify(r)))),
      ledgerEntries: ledgerRows.map(mapAuditLedgerRow), allocations: [],
    };
    // Reproduce the previous missing-evidence run before providing independent SQL balances.
    const incomplete = runWebhookDiagnostics({ ...inputs, debtSummaries: [] });
    const missing = "Solde serveur non disponible pour ce compte";
    const absent = incomplete.findings.filter(f => f.title === missing);
    expect(absent).toHaveLength(parents.value.length);
    const { rows: summaries } = await client.query(
      `select p.id, s.total_outstanding from parents p
       cross join lateral compute_parent_summary(p.id, now()) s
       where p.tenant_id=$1 and p.deleted_at is null`, [tenantId],
    );
    const balances = new Map(summaries.map(row => [String(row.id), Number(row.total_outstanding)] as const));
    expect(balances.size).toBe(parents.value.length);
    const debtSummaries = parents.value.map(parent => {
      const outstandingAmount = balances.get(parent.id);
      if (outstandingAmount === undefined || !Number.isFinite(outstandingAmount)) throw new Error("Missing SQL balance");
      return {
        parentId: parent.id, parentName: parent.displayName ?? "", parentPhone: parent.phone,
        studentCount: students.value.filter(s => s.parentId === parent.id).length,
        outstandingAmount, daysOverdue: 0, bucket: agingBucketFromDays(0),
      };
    });
    const report = runWebhookDiagnostics({ ...inputs, debtSummaries });
    expect(report.findings.some(f => f.title === missing)).toBe(false);
    console.info("Independent SQL balance comparisons", balances.size);
    console.info("Remaining evidence", report.findings.filter(f => f.category === "unverified").map(f => f.title).slice(0, 3));
    expect(report.counts.confirmed_mismatch).toBe(0);
    expect(report.counts.duplicate_event).toBe(0);
    expect(report.counts.unjustified_amount).toBe(0);
    expect(report.findings.filter((f) => f.category === "outlier_review").map((f) => f.parentName)).toEqual([
      expect.stringContaining("BENADOUDA"), expect.stringContaining("OUAGED"),
    ]);
    expect(report.findings.find((f) => f.parentName?.includes("TASLGHOUA") && f.id.includes("price-carried-debt")))
      .toMatchObject({ category: "reconciled", amount: 394_000 });
    console.info("Persisted local SQL Auditor census", JSON.stringify(report.counts));
    // T-660: the real-time check above stays active. Independently compare
    // two frozen cutoffs to distinguish period anchors from cash receipts.
    if (!fixedCensus) return;
    for (const now of ["2026-12-16T12:00:00Z", "2027-04-01T12:00:00Z"]) {
      const { rows } = await client.query(
        `select p.id, s.total_outstanding from parents p
         cross join lateral compute_parent_summary(p.id, $2::timestamptz) s
         where p.tenant_id=$1 and p.deleted_at is null`, [tenantId, now]);
      const byParent = new Map(rows.map(r => [String(r.id), Number(r.total_outstanding)]));
      expect(byParent.size).toBe(debtSummaries.length);
      const audit = runWebhookDiagnostics({ ...inputs, now, debtSummaries: debtSummaries.map(d => ({
        ...d, outstandingAmount: byParent.get(d.parentId)!,
      })) });
      const conflicts = audit.findings.filter(f => f.category === "date_semantic_conflict");
      const kinds = conflicts.reduce<Record<string, number>>((summary, f) => {
        const kind = f.id.split(":")[1];
        summary[kind] = (summary[kind] ?? 0) + 1;
        return summary;
      }, {});
      const { rows: [source] } = await client.query(
        `select count(*)::int as payments, count(distinct parent_id)::int as families,
          count(*) filter (where receipt_number not like 'IMP-%')::int as manual,
          count(*) filter (where (collected_at at time zone 'UTC')::date <> date '2027-03-15')::int as other_dates
         from payments where tenant_id=$1 and status in ('paid','partial')
           and collected_at > $2::timestamptz + interval '1 day'`, [tenantId, now]);
      console.info("Fixed-clock audit", now, JSON.stringify({ kinds, source }));
      const beforeMarch = now.startsWith("2026");
      expect(kinds).toEqual(beforeMarch ? { "recon-future": 137 } : {});
      expect(source).toEqual({ payments: beforeMarch ? 280 : 0, families: beforeMarch ? 137 : 0,
        manual: 0, other_dates: 0 });
      const groups = await client.query(
        `select parent_id, sum(amount) as amount from payments
         where tenant_id=$1 and status in ('paid','partial') and collected_at > $2::timestamptz + interval '1 day'
         group by parent_id`, [tenantId, now]);
      const totals = new Map(groups.rows.map(r => [String(r.parent_id), Number(r.amount)]));
      expect(conflicts.every(f => f.parentId && totals.get(f.parentId) === f.amount)).toBe(true);
      expect(new Set(conflicts.map(f => f.parentId)).size).toBe(totals.size);
    }
  }, IMPORT_TIMEOUT);

  // T-660 / handoff §1.2: the positive price-catalogue control. The
  // isolated AUDITOR run above deliberately supplies NO pricing inputs, so
  // its one catalogue finding proves missing test input — not a missing
  // institutional matrix. This control seeds a REAL per-year configuration
  // through the canonical tables, loads it through the same
  // pricing_configs/grade_level_tuition read the repository performs, and
  // proves the diagnostics consult the year's own grid (basis "config"),
  // fall back honestly for a year with no configuration (basis "matrice"),
  // and report the missing catalogue when the read fails.
  async function seedYearPricing(
    yearCode: string,
    configId: string,
    annualByGrade: Readonly<Record<string, number>>,
    active: boolean,
  ): Promise<void> {
    const year = await client.query(
      `select id from academic_years where tenant_id=$1 and code=$2`, [tenantId, yearCode],
    );
    expect(year.rows).toHaveLength(1);
    const levels = await client.query(
      `select id, grade_code from academic_levels where tenant_id=$1`, [tenantId],
    );
    if (levels.rows.length === 0) {
      for (const [index, grade] of GRADE_LEVELS.entries()) {
        const cycle = grade.startsWith("prescolaire") ? "prescolaire"
          : grade.endsWith("ap") ? "primaire"
          : grade.endsWith("am") ? "cem" : "lycee";
        await client.query(
          `insert into academic_levels (tenant_id, cycle, year_label, year_number, grade_code, sort_order, is_active, label_fr)
           values ($1,$2,$3,$4,$5,$6,true,$7)`,
          [tenantId, cycle, GRADE_LEVEL_LABELS_FR[grade], index + 1, grade, index + 1, GRADE_LEVEL_LABELS_FR[grade]],
        );
      }
    }
    await client.query(
      `insert into pricing_configs (id, tenant_id, academic_year_id, label, registration_fee, second_apron_fee, is_active)
       values ($1,$2,$3,$4,5000,2000,$5)
       on conflict (tenant_id, academic_year_id) do update set is_active = excluded.is_active`,
      [configId, tenantId, year.rows[0].id, `Tarification ${yearCode}`, active],
    );
    for (const [grade, annual] of Object.entries(annualByGrade)) {
      const level = await client.query(
        `select id from academic_levels where tenant_id=$1 and grade_code=$2`, [tenantId, grade],
      );
      expect(level.rows).toHaveLength(1);
      // A documented 40/30/30 split; the diagnostics only consumes the
      // annual sticker and the three-tranche presence.
      const t1 = Math.round(annual * 0.4);
      const t2 = Math.round(annual * 0.3);
      const t3 = annual - t1 - t2;
      await client.query(
        `insert into grade_level_tuition
           (pricing_config_id, academic_level_id, annual_amount, tranche_1_amount, tranche_2_amount, tranche_3_amount,
            tranche_1_month, tranche_2_month, tranche_3_month, registration_fee)
         values ($1,$2,$3,$4,$5,$6,9,12,3,$7)
         on conflict (pricing_config_id, academic_level_id) do update
           set annual_amount = excluded.annual_amount,
               tranche_1_amount = excluded.tranche_1_amount,
               tranche_2_amount = excluded.tranche_2_amount,
               tranche_3_amount = excluded.tranche_3_amount,
               registration_fee = excluded.registration_fee`,
        [configId, level.rows[0].id, annual, t1, t2, t3, 25000],
      );
    }
  }

  async function readYearPricing(yearCode: string): Promise<{
    registrationFee: number;
    registrationFeeByGrade: Record<string, number>;
    tuitionByGradeLevel: Record<string, { annualAmount: number; installments: [number, number, number] }>;
  } | null> {
    const { rows } = await client.query(
      `select pc.registration_fee, al.grade_code,
              glt.annual_amount, glt.tranche_1_amount, glt.tranche_2_amount, glt.tranche_3_amount,
              glt.registration_fee as grade_fi
       from pricing_configs pc
       join academic_years ay on ay.id = pc.academic_year_id
       join grade_level_tuition glt on glt.pricing_config_id = pc.id
       join academic_levels al on al.id = glt.academic_level_id
       where pc.tenant_id = $1 and ay.code = $2`,
      [tenantId, yearCode],
    );
    if (rows.length === 0) return null;
    const config = {
      registrationFee: Number(rows[0].registration_fee),
      registrationFeeByGrade: {} as Record<string, number>,
      tuitionByGradeLevel: {} as Record<string, { annualAmount: number; installments: [number, number, number] }>,
    };
    for (const row of rows) {
      config.registrationFeeByGrade[String(row.grade_code)] = Number(row.grade_fi);
      config.tuitionByGradeLevel[String(row.grade_code)] = {
        annualAmount: Number(row.annual_amount),
        installments: [Number(row.tranche_1_amount), Number(row.tranche_2_amount), Number(row.tranche_3_amount)],
      };
    }
    return config;
  }

  it("T-660: a real per-year price catalogue is consulted; a missing year falls back honestly", async () => {
    const parents = await new PgParentRepo(ctx).search("");
    const students = await new PgStudentRepo(ctx).search("");
    if (!parents.ok || !students.ok) throw new Error("Audit identity reads failed");
    const paymentRows = (await client.query("select * from payments where tenant_id=$1", [tenantId])).rows;
    const installmentRows = (await client.query("select * from installments where tenant_id=$1", [tenantId])).rows;
    const ledgerRows = (await client.query("select * from ledger_entries where tenant_id=$1", [tenantId])).rows;
    const inputs = {
      parents: parents.value, students: students.value,
      payments: paymentRows.map((r) => mapPaymentRow(JSON.parse(JSON.stringify(r)))),
      installments: installmentRows.map((r) => mapInstallmentRow(JSON.parse(JSON.stringify(r)))),
      ledgerEntries: ledgerRows.map(mapAuditLedgerRow), allocations: [],
      debtSummaries: [],
    };
    const windows = [
      { code: "2026-2027", startDate: "2026-09-01", endDate: "2027-06-30" },
      { code: "2027-2028", startDate: "2027-09-01", endDate: "2028-06-30" },
    ];

    // 1. The positive control: two REAL configurations with distinct prices.
    await client.query(
      `insert into academic_years (tenant_id, code, label, start_date, end_date, term_structure, is_current, is_archived)
       values ($1,'2027-2028','2027-2028','2027-09-01','2028-06-30','trimester',false,false)
       on conflict do nothing`, [tenantId],
    );
    await seedYearPricing("2026-2027", "11111111-1111-4111-8111-111111111111", { "1ap": 220_000, "2ap": 240_000 }, true);
    await seedYearPricing("2027-2028", "22222222-2222-4222-8222-222222222222", { "1ap": 230_000, "2ap": 250_000 }, false);
    const cfg2026 = await readYearPricing("2026-2027");
    const cfg2027 = await readYearPricing("2027-2028");
    expect(cfg2026).not.toBeNull();
    expect(cfg2027).not.toBeNull();
    expect(cfg2026!.tuitionByGradeLevel["1ap"].annualAmount).toBe(220_000);
    expect(cfg2027!.tuitionByGradeLevel["1ap"].annualAmount).toBe(230_000);
    expect(cfg2027!.tuitionByGradeLevel["2ap"].annualAmount).toBe(250_000);

    // A synthetic 2027-2028 tuition row: the real workbook only carries the
    // 2026-2027 period, so the per-year basis needs one row attributed to
    // the second year (the canonical INV-14 due-date attribution).
    const firstTuition = inputs.installments.find((i) => i.trancheNumber === 1);
    expect(firstTuition).toBeDefined();
    const synthetic2027 = {
      ...firstTuition!,
      id: "inst-2027-synthetic",
      dueDate: "2027-11-15",
      academicYearId: null,
      amountDue: 100_000,
      amountPaid: 0,
      amountPending: 0,
      status: "unpaid" as const,
    };

    const withCatalogue = runWebhookDiagnostics({
      ...inputs,
      installments: [...inputs.installments, synthetic2027],
      debtSummaries: [],
      academicYears: windows,
      pricingConfig: cfg2026,
      yearPricingConfigs: { "2026-2027": cfg2026!, "2027-2028": cfg2027! },
    });
    expect(withCatalogue.coverage.pricingConfig).toBe(true);
    const basis2026 = withCatalogue.coverage.priceBasis.find((b) => b.year === "2026-2027");
    expect(basis2026?.basis).toBe("config");
    const basis2027Config = withCatalogue.coverage.priceBasis.find((b) => b.year === "2027-2028");
    expect(basis2027Config?.basis).toBe("config");
    expect(withCatalogue.findings.some((f) => f.title === "Catalogue de prix non chargé — conformité des montants non vérifiable")).toBe(false);
    console.info("Positive price catalogue census", JSON.stringify(withCatalogue.coverage.priceBasis));

    // 2. A year with NO own configuration falls back to the documented
    //    matrix and says so (never a silent pass).
    const missingYear = runWebhookDiagnostics({
      ...inputs,
      installments: [...inputs.installments, synthetic2027],
      debtSummaries: [],
      academicYears: windows,
      pricingConfig: null,
      yearPricingConfigs: { "2026-2027": cfg2026! },
    });
    expect(missingYear.coverage.pricingConfig).toBe(false);
    const basis2027 = missingYear.coverage.priceBasis.find((b) => b.year === "2027-2028");
    expect(basis2027?.basis).toBe("matrice");

    // 3. A failed read (no catalogue at all) keeps the honest unverified
    //    finding — the control is preserved, not suppressed.
    const failedRead = runWebhookDiagnostics({
      ...inputs,
      debtSummaries: [],
      academicYears: windows,
      pricingConfig: null,
      yearPricingConfigs: {},
    });
    expect(failedRead.coverage.pricingConfig).toBe(false);
    expect(failedRead.findings.some((f) => f.title === "Catalogue de prix non chargé — conformité des montants non vérifiable")).toBe(true);
    console.info("Missing/failed catalogue findings", failedRead.counts.unverified);
  }, IMPORT_TIMEOUT);

  // T-642: use actual persisted workbook rows; roll back every control so
  // subsequent financial oracles still see the exact original population.
  async function registrationRow() {
    const { rows } = await client.query(
      `select i.*, ay.code as year_code from installments i
       join academic_years ay on ay.id=i.academic_year_id
       where i.tenant_id=$1 and i.source_type='bulk_import' and i.tranche_number=0
       order by i.id limit 1`, [tenantId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].label).toBe("Frais d'inscription (FI)");
    return rows[0];
  }

  async function pushInstallment(row: Record<string, unknown>, ref: string | null) {
    return (await client.query(
      `select * from upsert_installment_from_import(
        p_tenant_id := $1, p_parent_id := $2, p_installment_ref := $3,
        p_student_id := $4, p_category := $5, p_label := $6,
        p_amount_due := $7, p_amount_paid := $8, p_amount_pending := $9,
        p_due_date := $10, p_paid_date := $11, p_status := $12,
        p_academic_cycle := $13, p_academic_year := $14)`,
      [tenantId, row.parent_id, ref, row.student_id, row.category, row.label,
        row.amount_due, row.amount_paid, row.amount_pending, row.due_date,
        row.paid_date, row.status, row.academic_cycle, row.year_code],
    )).rows[0];
  }

  it("T-642: repeated registration pushes update the real workbook obligation without duplicates", async () => {
    const row = await registrationRow();
    const counts = await dbCounts();
    await client.query("begin");
    try {
      for (const ref of ["workstation-a-fi", "workstation-a-fi", "workstation-b-fi", null, null, "workstation-c-fi"]) {
        expect(await pushInstallment(row, ref)).toEqual({ installment_id: row.id, was_inserted: false });
      }
      const stored = (await client.query("select * from installments where id=$1", [row.id])).rows[0];
      expect(stored.tranche_number).toBe(0);
      expect(stored.source_type).toBe("bulk_import");
      expect(stored.source_id).toBe(row.source_id);
      expect(stored.amount_due).toBe(row.amount_due);
      expect(stored.amount_paid).toBe(row.amount_paid);
      expect(await dbCounts()).toEqual(counts);
      expect((await pushInstallment({ ...row, amount_paid: "0", amount_pending: "100", status: "unpaid" }, "new-fi")).installment_id).toBe(row.id);
      const changed = (await client.query("select amount_paid,amount_pending from installments where id=$1", [row.id])).rows[0];
      expect(Number(changed.amount_paid)).toBe(0);
      expect(Number(changed.amount_pending)).toBe(100);
      await pushInstallment(row, null);
      expect(await dbCounts()).toEqual(counts);
    } finally { await client.query("rollback"); }
  });

  it("T-642: repeated batch sync preserves registration identity and financial totals", async () => {
    const row = await registrationRow();
    const counts = await dbCounts();
    const totals = async () => (await client.query(
      "select sum(amount_due) due, sum(amount_paid) paid, sum(amount_pending) pending from installments where tenant_id=$1", [tenantId],
    )).rows[0];
    const before = await totals();
    await client.query("begin");
    try {
      for (let attempt = 0; attempt < 6; attempt++) {
        const mutation = {
          id: `t642-fi-batch-${attempt}`, entity: "installment", operation: "insert",
          tenant_id: tenantId, actor_id: ctx.profileId, queued_at: new Date().toISOString(),
          payload: { id: `local-fi-${attempt}`, parentId: row.parent_id, studentId: row.student_id,
            category: row.category, label: row.label, amountDue: Number(row.amount_due),
            amountPaid: Number(row.amount_paid), amountPending: Number(row.amount_pending),
            dueDate: new Date(row.due_date).toISOString().slice(0, 10), status: row.status, academicYear: row.year_code },
        };
        await client.query("select sync_apply_batch($1::jsonb)", [JSON.stringify([mutation])]);
        expect(await dbCounts()).toEqual(counts);
        expect(await totals()).toEqual(before);
      }
    } finally { await client.query("rollback"); }
  });

  it("T-642: registration identity separates years and students and preserves unknown labels", async () => {
    const row = await registrationRow();
    await client.query("begin");
    try {
      await client.query(
        `insert into academic_years(tenant_id,code,label,start_date,end_date,term_structure,is_current,is_archived)
         values($1,'2098-2099','T642 future','2098-09-01','2099-06-30','trimester',false,false)`, [tenantId],
      );
      const next = { ...row, year_code: "2098-2099", due_date: "2098-09-15" };
      const fresh = await pushInstallment(next, "fi-next-year");
      expect(fresh.was_inserted).toBe(true);
      expect(fresh.installment_id).not.toBe(row.id);
      expect(await pushInstallment(next, null)).toEqual({ installment_id: fresh.installment_id, was_inserted: false });
      expect((await pushInstallment(row, null)).installment_id).toBe(row.id);
      const sibling = (await client.query(
        `select i.*, ay.code as year_code from installments i join academic_years ay on ay.id=i.academic_year_id
         where i.tenant_id=$1 and i.tranche_number=0 and i.student_id<>$2 order by i.id limit 1`, [tenantId, row.student_id],
      )).rows[0];
      expect(sibling).toBeTruthy();
      expect((await pushInstallment(sibling, null)).installment_id).toBe(sibling.id);
      // A free-text FI mention is not evidence of a registration obligation.
      const customRow = { ...row, label: "Activité FI facultative" };
      const custom = await pushInstallment(customRow, "fi-custom");
      expect(custom.was_inserted).toBe(true);
      expect((await client.query("select tranche_number from installments where id=$1", [custom.installment_id])).rows[0].tranche_number).toBeNull();
      expect((await pushInstallment(customRow, "fi-custom")).installment_id).toBe(custom.installment_id);
      await client.query("update installments set academic_year_id=null where id=$1", [row.id]);
      expect((await pushInstallment(row, null)).installment_id).toBe(row.id);
      expect((await client.query("select academic_year_id from installments where id=$1", [row.id])).rows[0].academic_year_id).toBe(row.academic_year_id);
    } finally { await client.query("rollback"); }
  });

  it("TOTALS PARITY: the canonical TS engine ↔ the SQL compute_parent_summary RPC (desktop = backend)", async () => {
    // Check the full active cohort, including families with no payments.
    const { rows: families } = await client.query(
      `select p.id from parents p
       where p.tenant_id = $1 and p.deleted_at is null
       order by p.id`,
      [tenantId],
    );
    expect(families).toHaveLength(741);
    const portalSource = path.resolve(REPO_ROOT, "../../elimtiyaz-website/src/lib/canonical/portal-derive.ts");
    const portal = fs.existsSync(portalSource) ? await import(/* @vite-ignore */ portalSource) : null;
    if (!portal) console.info("Portal parity NOT RUN: sibling elimtiyaz-website checkout is unavailable; TS/SQL checks still run.");
    const base = (await client.query("select public.workstation_snapshot() as document")).rows[0].document;
    const portable = validateDatabase({ version: 2, project: "https://school.invalid", base, events: [], held: [] });
    expect(portable.base.payments).toHaveLength(2198);
    expect(portable.base.installments).toHaveLength(5956);
    expect(portable.base.ledger).toHaveLength(3342);
    for (const p of families) {
      // The SQL canonical summary.
      const { rows } = await client.query(`select * from compute_parent_summary($1, now())`, [p.id]);
      const sql = rows[0];

      // The TS canonical engine over the SAME ledger rows.
      const { rows: entries } = await client.query(
        `select * from ledger_entries where tenant_id = $1 and parent_id = $2 order by at asc, created_at asc`,
        [tenantId, p.id],
      );
      const ts = computeParentSummary(
        entries.map(mapAuditLedgerRow),
        String(p.id),
        "", // parentName — display-only for the summary totals
        new Map(), // no overdue map — the totals comparison is the target
      );
      // The live import path writes DZD amounts on BOTH sides (the DB
      // numeric column and the canonical model carry the same unit — the
      // production mapLedgerRow does no conversion); the comparison is
      // direct, with ZERO tolerance for financial drift.
      // T-631: execute the actual sibling portal canonical engine over the
      // SAME locally imported rows (JSON timestamps match PostgREST).
      if (portal) {
        const web = portal.portalFinancialSummary(JSON.parse(JSON.stringify(entries)), String(p.id));
        expect(web.totalCharged).toBe(ts.totalCharged);
        expect(web.totalPaid).toBe(ts.totalPaid);
        expect(web.totalAdjusted).toBe(ts.totalAdjusted);
        expect(web.outstanding).toBe(ts.totalOutstanding);
      }
      expect(account(portable, p.id).confirmed).toBe(ts.totalOutstanding);
      const c = 0;
      expect(Math.abs((ts.totalCharged ?? 0) - Number(sql.total_charged))).toBeLessThanOrEqual(c);
      expect(Math.abs((ts.totalPaid ?? 0) - Number(sql.total_paid))).toBeLessThanOrEqual(c);
      expect(Math.abs((ts.totalOutstanding ?? 0) - Number(sql.total_outstanding))).toBeLessThanOrEqual(c);
    }
    console.info(`Exact financial parity: SQL/Desktop ${families.length} families; Website ${portal ? families.length : "NOT RUN"}.`);
  }, IMPORT_TIMEOUT);

  // Full RPC census is expensive on PGlite. Native Supabase CI also checks it.
  it.runIf(process.env.ETAT_ORIGIN_CENSUS === "1")("T-660: every imported outstanding balance and its origin match the oldest open SQL obligation", async () => {
    const result = await client.query(`
      with open as (
        select i.parent_id, i.id, i.due_date, ay.label,
          i.amount_due-i.amount_paid-i.amount_pending as remaining
        from installments i left join academic_years ay on ay.id=i.academic_year_id
        where i.tenant_id=$1 and i.amount_due > i.amount_paid + i.amount_pending
      ), expected as (
        select parent_id, sum(remaining) balance, (array_agg(label order by due_date,id))[1] origin
        from open group by parent_id
      )
      select count(*) n, count(*) filter (where e.origin is null or
        e.origin is distinct from a.origin_academic_year or e.balance is distinct from a.outstanding_amount) mismatches
      from expected e full join (select * from compute_debt_aging_summary() where outstanding_amount>0) a
      using(parent_id)`, [tenantId]);
    console.info("Origin census", result.rows[0]);
    expect(Number(result.rows[0].n)).toBeGreaterThan(0);
    expect(Number(result.rows[0].mismatches)).toBe(0);
  }, IMPORT_TIMEOUT);

  it.runIf(process.env.ETAT_ORIGIN_CENSUS === "1")("T-660: rescheduling, archived origin, settlement and rollback on one real family", async () => {
    const { rows: [row] } = await client.query(`
      with debts as (
        select i.id, i.parent_id, i.due_date, ay.label,
          i.amount_due-i.amount_paid-i.amount_pending as remaining,
          count(*) over (partition by i.parent_id) as open_count
        from installments i join academic_years ay on ay.id=i.academic_year_id
        where i.tenant_id=$1 and i.amount_due>i.amount_paid+i.amount_pending
      )
      select * from debts where open_count>1 order by due_date,id limit 1`, [tenantId]);
    expect(row).toBeTruthy();
    const read = async () => (await client.query(`
      select origin_academic_year as origin, oldest_due_date::text as due, outstanding_amount as balance
        from compute_debt_aging_summary() where parent_id=$1`, [row.parent_id])).rows[0];
    const before = await read();
    expect(before.origin).toBe(row.label);
    await client.query("begin");
    try {
      const { rows: [old] } = await client.query(`
        insert into academic_years(tenant_id,code,label,start_date,end_date,term_structure,is_current,is_archived)
        values($1,'2001-2002','2001-2002','2001-09-01','2002-06-30','trimester',false,true)
        returning id,label`, [tenantId]);
      // This deliberate backdate changes age. It must not rewrite the saved origin.
      await client.query("update installments set due_date='2001-09-15' where id=$1", [row.id]);
      expect(await read()).toEqual({ ...before, due: "2001-09-15" });
      // A deliberate attribution change must be different from a due-date edit.
      await client.query("update installments set academic_year_id=$1 where id=$2", [old.id, row.id]);
      expect(await read()).toEqual({ ...before, due: "2001-09-15", origin: old.label });
      // Cover just this oldest obligation. The next still-open row owns origin.
      await client.query("update installments set amount_pending=amount_due-amount_paid where id=$1", [row.id]);
      const after = await read();
      expect(after.origin).toBe(before.origin);
      expect(Number(after.balance)).toBe(Number(before.balance) - Number(row.remaining));
    } finally {
      await client.query("rollback");
    }
    expect(await read()).toEqual(before);
  }, IMPORT_TIMEOUT);

  // The generator writes only to a private directory. These controls are opt-in
  // so that a normal test run does not require Python or leave copies of student data.
  const variants = process.env.ETAT_VARIANTS;
  it.runIf(!!variants)("T-660: two operating periods retain distinct keys for identical student cells", async () => {
    const original = await dbCounts();
    const bytes = new Uint8Array(fs.readFileSync(path.join(variants!, "expanded", "older-year.xlsx")));
    await client.query("begin");
    try {
      await client.query(`insert into academic_years(tenant_id,code,label,start_date,end_date,term_structure,is_current,is_archived)
        values($1,'2025-2026','2025-2026','2025-09-01','2026-06-30','trimester',false,false)`, [tenantId]);
      // Simulate the prior operating period. The real-time posting gate remains intact.
      vi.useFakeTimers({toFake: ["Date"]});
      vi.setSystemTime(new Date("2025-12-14T12:00:00Z"));
      const second = new ImportEngine({
        storage: new RepositoryStorageAdapter({
          parents: new PgParentRepo(ctx), students: new PgStudentRepo(ctx),
          ledger: new PgLedgerRepo(ctx), payments: new PgPaymentRepo(ctx),
          installments: new PgInstallmentRepo(ctx), tenantId, actorId: ctx.profileId, actorName: "Period check",
        }),
        auditSink: { async logAction() {} },
      });
      for (let attempt = 0; attempt < 2; attempt++) {
        const result = await second.importFile(bytes, "older-year.xlsx", { dryRun: false, checkEtat: true });
        expect(result.errors).toHaveLength(0);
        expect(await dbCounts()).toEqual({ ...original, payments: original.payments * 2,
          ledger: original.ledger * 2, installments: original.installments * 2 });
      }
    } finally {
      vi.useRealTimers();
      await client.query("rollback");
    }
    expect(await dbCounts()).toEqual(original);
  }, IMPORT_TIMEOUT);

  it.runIf(!!variants)("T-660: inspect both historical formats without changing current books", async () => {
    const before = await dbCounts();
    const sums = async () => (await client.query(
      `select (select sum(amount) from payments where tenant_id=$1) as receipts,
              (select sum(amount_pending) from installments where tenant_id=$1) as outstanding,
              (select sum(amount) from ledger_entries where tenant_id=$1) as ledger`, [tenantId])).rows[0];
    const financial = await sums();
    for (const format of ["legacy", "expanded"]) {
      const bytes = new Uint8Array(fs.readFileSync(path.join(variants!, format, "older-year.xlsx")));
      const preview = await engine.importFile(bytes, "history.xlsx", { dryRun: true, checkEtat: true });
      expect(preview.historicalPreview).toBe("2025–2026");
      expect(preview.stats.rowsRead).toBeGreaterThan(300);
      await expect(engine.importFile(bytes, "history.xlsx", { dryRun: false, checkEtat: true }))
        .rejects.toThrow(/période/);
      expect(await dbCounts()).toEqual(before);
      expect(await sums()).toEqual(financial);
    }
  }, IMPORT_TIMEOUT);

  it.runIf(!!variants)("T-660: an explicitly confirmed historical period posts under today's clock without touching current books", async () => {
    const before = await dbCounts();
    const sums = async (yearCode: string | null) => (await client.query(
      `select
         (select count(*) from payments p join academic_years ay on ay.id=p.import_academic_year_id
           where p.tenant_id=$1 and ($2::text is null or ay.code=$2))::int as payments,
         (select count(*) from ledger_entries l
           where l.tenant_id=$1 and ($2::text is null or l.metadata->>'academicYearId' = (
             select id::text from academic_years where tenant_id=$1 and code=$2 limit 1)))::int as ledger,
         (select coalesce(sum(amount),0) from payments p join academic_years ay on ay.id=p.import_academic_year_id
           where p.tenant_id=$1 and ($2::text is null or ay.code=$2)) as paid,
         (select count(*) from installments i join academic_years ay on ay.id=i.academic_year_id
           where i.tenant_id=$1 and ($2::text is null or ay.code=$2))::int as installments`,
      [tenantId, yearCode],
    )).rows[0];
    const currentBefore = await sums("2026-2027");
    const allBefore = await sums(null);
    const bytes = new Uint8Array(fs.readFileSync(path.join(variants!, "expanded", "older-year.xlsx")));
    await client.query("begin");
    try {
      // 0. WITHOUT the historical year in settings, the confirmed posting
      //    fails cleanly BEFORE any business write (checkedEtatYear).
      const unconfigured = new ImportEngine({
        storage: new RepositoryStorageAdapter({
          parents: new PgParentRepo(ctx), students: new PgStudentRepo(ctx),
          ledger: new PgLedgerRepo(ctx), payments: new PgPaymentRepo(ctx),
          installments: new PgInstallmentRepo(ctx), tenantId, actorId: ctx.profileId, actorName: "History check",
        }),
        auditSink: { async logAction() {} },
      });
      await expect(unconfigured.importFile(bytes, "older-year.xlsx", { dryRun: false, checkEtat: true, historicalPeriod: "2025–2026" }))
        .rejects.toThrow(/année scolaire doit couvrir/);
      expect(await dbCounts()).toEqual(before);

      await client.query(`insert into academic_years(tenant_id,code,label,start_date,end_date,term_structure,is_current,is_archived)
        values($1,'2025-2026','2025-2026','2025-09-01','2026-06-30','trimester',false,false)
        on conflict do nothing`, [tenantId]);
      // A fresh adapter reads the year windows AFTER the historical year
      // exists (the production import run resolves them at write time).
      const historicalEngine = new ImportEngine({
        storage: new RepositoryStorageAdapter({
          parents: new PgParentRepo(ctx), students: new PgStudentRepo(ctx),
          ledger: new PgLedgerRepo(ctx), payments: new PgPaymentRepo(ctx),
          installments: new PgInstallmentRepo(ctx), tenantId, actorId: ctx.profileId, actorName: "History check",
        }),
        auditSink: { async logAction() {} },
      });
      // 1. The normal lane still refuses a historical sheet under today's clock.
      await expect(historicalEngine.importFile(bytes, "older-year.xlsx", { dryRun: false, checkEtat: true }))
        .rejects.toThrow(/période/);
      // 2. A mismatched explicit period is refused.
      await expect(historicalEngine.importFile(bytes, "older-year.xlsx", { dryRun: false, checkEtat: true, historicalPeriod: "2024–2025" }))
        .rejects.toThrow(/ne correspond pas/);
      expect(await dbCounts()).toEqual(before);
      // 3. The exact confirmed period posts, twice, idempotently.
      const posted = await historicalEngine.importFile(bytes, "older-year.xlsx", {
        dryRun: false, checkEtat: true, historicalPeriod: "2025–2026",
      });
      expect(posted.errors).toHaveLength(0);
      const afterFirst = await dbCounts();
      const historical = await sums("2025-2026");
      expect(Number(historical.payments)).toBeGreaterThan(0);
      expect(Number(historical.paid)).toBeGreaterThan(0);
      // The OBLIGATIONS land in the historical year — year-scoped keys, new
      // rows, never deduped into the current-year grid.
      expect(Number(historical.installments)).toBeGreaterThan(0);
      // Current-year rows, sums and obligations are byte-identical.
      expect(await sums("2026-2027")).toEqual(currentBefore);
      expect(Number((await sums(null)).payments)).toBe(Number(allBefore.payments) + Number(historical.payments));
      const again = await historicalEngine.importFile(bytes, "older-year.xlsx", {
        dryRun: false, checkEtat: true, historicalPeriod: "2025–2026",
      });
      expect(again.errors).toHaveLength(0);
      expect(await dbCounts()).toEqual(afterFirst);
      expect(await sums("2026-2027")).toEqual(currentBefore);
      console.info("Historical posting census", JSON.stringify({ before, afterFirst, historical }));
    } finally {
      await client.query("rollback");
    }
    expect(await dbCounts()).toEqual(before);
    expect(await sums("2026-2027")).toEqual(currentBefore);
  }, IMPORT_TIMEOUT);

  it.runIf(!!variants)("T-661: original ETAT edits against a populated database", async () => {
    const totals = async () => (await client.query(`select
      (select sum(amount) from payments where tenant_id=$1) paid,
      (select sum(amount) from ledger_entries where tenant_id=$1) ledger,
      sum(amount_due) due, sum(amount_paid) covered, sum(amount_pending) pending
      from installments where tenant_id=$1`, [tenantId])).rows[0];
    const before = await totals();
    for (const name of ["header", "older-year", "truncated", "missing", "invalid", "reordered", "duplicate", "removed",
      "changed", "conflict", "additional", "added", "overlap"]) {
      const bytes = new Uint8Array(fs.readFileSync(path.join(variants!, "expanded", name + ".xlsx")));
      await client.query("begin");
      try {
        const run = () => engine.importFile(bytes, name + ".xlsx", { dryRun: false, checkEtat: true });
        if (["missing", "invalid"].includes(name)) {
          const preview = await engine.importFile(bytes, name + ".xlsx", { dryRun: true, checkEtat: true });
          expect(preview.errors.some(error => error.rowIndex === 2)).toBe(true);
        } else if (["header", "older-year", "truncated"].includes(name)) {
          await expect(run()).rejects.toThrow();
        } else {
          const result = await run();
          expect(result.errors.length).toBe(0);
          console.info("ETAT copy", name, result.reconciliation?.conflicts, await dbCounts());
          if (["changed", "conflict"].includes(name)) expect(result.reconciliation?.conflicts).toBe(3);
        }
        if (["additional", "added", "overlap"].includes(name)) {
          const counts = await dbCounts();
          const posted = await totals();
          if (name === "additional") expect(Number(posted.paid) - Number(before.paid)).toBe(400);
          else {
            expect(counts.students).toBe(countsAfter1.students + 1);
            expect(counts.parents).toBe(countsAfter1.parents + 1);
          }
          await run();
          expect(await totals()).toEqual(posted);
          expect(await dbCounts()).toEqual(counts);
        } else {
          expect(await dbCounts()).toEqual(countsAfter1);
          expect(await totals()).toEqual(before);
        }
      } finally {
        await client.query("rollback");
      }
      expect(await totals()).toEqual(before);
    }
  }, IMPORT_TIMEOUT);
});
