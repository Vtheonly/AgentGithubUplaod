/**
 * T-640 — the MULTI-VERSION Excel import + reconciliation E2E against the
 * LOCAL OFFLINE PostgreSQL (the T-625 harness), through the REAL
 * ImportEngine + RepositoryStorageAdapter + canonical RPCs.
 *
 * This is the owner's 2026-12-01 follow-up to T-625/T-626: the identical
 * re-import was already proven a no-op; real operations carry MANY VERSIONS
 * of the same workbook. Every scenario family the mandate names is pinned
 * here with an INDEPENDENT totals oracle — the expected database state is
 * computed from the VARIANT DEFINITIONS (first-wins semantics), never from
 * the import's own counters or success messages:
 *
 *   (a) the same workbook twice            — a pure idempotent no-op;
 *   (b) a NEWER version with additions     — every new record lands;
 *   (c) an OLDER version after a NEWER one — nothing is lost, nothing
 *        duplicates (imports never delete; absence is not a reversal);
 *   (d) partially overlapping workbooks    — the union lands once;
 *   (e) CORRECTED amounts                  — same identity + different
 *        amount = a CONFLICT: the registered amount is kept (never
 *        auto-overwritten), the finding is surfaced in plain French with
 *        real names and DZD amounts, and recorded in the review lane;
 *   (f) REMOVED records                    — the rows stay (financial
 *        preservation; an import never deletes);
 *   (g) a legitimate ADDITIONAL payment (a higher tranche total in a newer
 *        version) — flagged for human review: the data alone cannot
 *        distinguish it from a correction (the honest posture);
 *   (h) the SAME underlying data in the OTHER supported format (the
 *        2026-2027 grid vs the 2027-2026 grid) — the canonical identities
 *        are format-independent: a pure no-op;
 *   (i) missing dates / inconsistent descriptions / insufficient
 *        identifiers (empty NEM, placeholder families) — still idempotent;
 *   (j) overlapping workbooks in DIFFERENT ORDERS — two clean databases,
 *        [A,B] vs [B,A]: the final financial state is identical;
 *   (k) an INTERRUPTED import (the payments flush dies after the ledger
 *        landed) — the honest partial-state error, then the re-import of
 *        the SAME workbook completes the state with ZERO duplicates.
 *
 * Environment-gated like the T-626 suite: runs only when the harness script
 * exists; ZERO remote Supabase traffic (OPS-015/G2-safe by construction).
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import ExcelJS from "exceljs";
import { installmentRemaining } from "../../domain/calc/payment/queries";
import { ImportEngine } from "../../infrastructure/excel/import-engine";
import { RepositoryStorageAdapter } from "../../infrastructure/excel/import-engine/storage/repository-adapter";
import type { ReconciliationFinding } from "../../infrastructure/excel/import-engine/reconciliation/commit-reconciliation";
import type {
  PaymentConflictReviewRepository,
  SavePaymentConflictReviewInput,
  PaymentConflictReview,
} from "../../domain/repository/payment-conflict-review-repository";
import type { Result } from "../../core/result";
import { Ok } from "../../core/result";
import type { Observable } from "../../domain/repository/repository";
import { SubjectBehavior } from "../../infrastructure/mock/subject-behavior";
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

// ── The harness (three instances: the main sequence + the two orders) ──────
const REPO_ROOT = path.resolve(__dirname, "../../..");
const LOCAL_PG_SCRIPT = path.resolve(REPO_ROOT, "scripts/schema-test/local-pg.mjs");
const PORTS = [5441, 5442, 5443] as const;
const IMPORT_TIMEOUT = 15 * 60_000;

const canRun = fs.existsSync(LOCAL_PG_SCRIPT);
const describeOrSkip = canRun ? describe : describe.skip;

// ── The deterministic dataset ───────────────────────────────────────────────

/** One workbook row: the identity + the financial cells (DZD). */
interface RowDef {
  readonly family: string;
  readonly phone: string | null;
  readonly nom: string;
  readonly niveau: string;
  readonly classe: string;
  readonly option?: string;
  readonly distination?: string;
  readonly remise?: number;
  readonly cells: Readonly<Record<string, number>>; // FI, V2, V2_ALT, V3, T1, T2, T3, REGLEMENTS_DETTES, DEVIS_ANNUEL, DETTES
}

/** The payment fields the pipeline lands (the receipt identities). */
const PAYMENT_FIELDS = ["REGLEMENTS_DETTES", "FI", "V2", "V2_ALT", "V3", "T1", "T2", "T3"] as const;
/** The charge fields the pipeline lands (no payment row — ledger only). */
const CHARGE_FIELDS = ["DEVIS_ANNUEL", "DETTES"] as const;

const BASE: readonly RowDef[] = [
  {
    family: "AMRANI", phone: "0550112233", nom: "AMRANI Karim", niveau: "PRIM", classe: "CE1",
    cells: { DEVIS_ANNUEL: 260000, FI: 25000, V2: 40000, V2_ALT: 40000 },
  },
  {
    family: "AMRANI", phone: "0550112233", nom: "AMRANI Yacine", niveau: "PRIM", classe: "CE2",
    cells: { DEVIS_ANNUEL: 260000, FI: 25000, V2: 40000 },
  },
  {
    family: "BELKACIM", phone: "0661445566", nom: "BELKACIM Lina", niveau: "COLG", classe: "1AAM",
    cells: { DEVIS_ANNUEL: 180000, FI: 25000, V2: 30000, V2_ALT: 30000, V3: 30000, DETTES: 15000 },
  },
  {
    family: "CHERIF", phone: "0770778899", nom: "CHERIF Adam", niveau: "PRIM", classe: "CP",
    cells: { DEVIS_ANNUEL: 240000, FI: 25000, V2: 35000, T1: 8000, T2: 8000 },
    option: "TRNSP", distination: "BIRTOUTA",
  },
  {
    family: "DJEBBAR", phone: null, nom: "DJEBBAR Sofia", niveau: "PRIM", classe: "GS",
    cells: { DEVIS_ANNUEL: 150000, FI: 20000, V2: 25000, REGLEMENTS_DETTES: 5000 },
  },
  {
    family: "HADDAD", phone: "0559998877", nom: "HADDAD Mohamed", niveau: "PRIM", classe: "2AP",
    cells: { DEVIS_ANNUEL: 220000, FI: 25000, V2: 30000, V2_ALT: 30000, V3: 30000 },
  },
  {
    family: "HADDAD", phone: "0559998877", nom: "HADDAD Nour", niveau: "PRIM", classe: "1AP",
    cells: { DEVIS_ANNUEL: 220000, FI: 25000, V2: 30000 },
  },
  {
    family: "MERZOUGUI", phone: "0552223344", nom: "MERZOUGUI Amine", niveau: "PRIM", classe: "3AP",
    cells: { DEVIS_ANNUEL: 220000, FI: 25000, V2: 30000, V2_ALT: 30000 },
  },
  {
    family: "OUKACI", phone: "0771110099", nom: "OUKACI Yanis", niveau: "PRIM", classe: "CE2",
    cells: { DEVIS_ANNUEL: 250000, FI: 25000, V2: 45000 },
    remise: 5000,
  },
];

/** A row override map: nom → the changed cells. */
type RowOverrides = Record<string, Partial<Record<string, number>>>;

function withOverrides(rows: readonly RowDef[], overrides: RowOverrides): RowDef[] {
  return rows.map((r) => {
    const changes = overrides[r.nom];
    if (!changes) return r;
    const cells: Record<string, number> = { ...r.cells };
    for (const [field, amount] of Object.entries(changes)) {
      if (amount == null) delete cells[field];
      else cells[field] = amount;
    }
    return { ...r, cells };
  });
}

// The variants (each = one realistic workbook version).
const V_BASE = BASE;
const V_NEWER: readonly RowDef[] = [
  ...BASE,
  // (b) a newer version adds two NEW families…
  {
    family: "TALEB", phone: "0669887766", nom: "TALEB Rania", niveau: "COLG", classe: "2AAM",
    cells: { DEVIS_ANNUEL: 180000, FI: 25000, V2: 30000 },
  },
  {
    family: "SAADI", phone: "0554445566", nom: "SAADI Ilyes", niveau: "PRIM", classe: "CM1",
    cells: { DEVIS_ANNUEL: 230000, FI: 25000, V2: 35000, V2_ALT: 35000 },
  },
  // …and an ADDITIONAL payment for an existing student (V3 was absent).
  ...BASE.filter((r) => r.nom === "AMRANI Karim").map((r) => ({
    ...r,
    cells: { ...r.cells, V3: 40000 },
  })),
];
const V_CORRECTED = withOverrides(BASE, {
  // (e) corrections: a downward tuition correction and an upward transport one…
  "BELKACIM Lina": { V2: 28000 },
  "CHERIF Adam": { T1: 12000 },
  // …and a corrected annual quote (the ledger-charge stream).
  "AMRANI Karim": { DEVIS_ANNUEL: 240000 },
});
const V_ADDITIONAL = withOverrides(BASE, {
  // (g) a legitimate ADDITIONAL payment: the tranche total grew (30 000 → 45 000).
  "HADDAD Nour": { V2: 45000 },
});
const V_REMOVED = BASE.filter((r) => r.family !== "DJEBBAR" && r.family !== "HADDAD");
const V_OVERLAP_A = BASE.filter((r) => ["AMRANI", "BELKACIM", "CHERIF", "DJEBBAR", "HADDAD"].includes(r.family));
const V_OVERLAP_B = BASE.filter((r) => ["HADDAD", "MERZOUGUI", "OUKACI", "DJEBBAR", "CHERIF"].includes(r.family));
const V_REVERSED = [...BASE].reverse();
const V_INTERRUPT: readonly RowDef[] = [
  {
    family: "ZIANI", phone: "0665554433", nom: "ZIANI Omar", niveau: "COLG", classe: "3AAM",
    cells: { DEVIS_ANNUEL: 180000, FI: 25000, V2: 30000, V2_ALT: 30000 },
  },
  {
    family: "BOUAZIZ", phone: "0557776655", nom: "BOUAZIZ Nora", niveau: "PRIM", classe: "CM2",
    cells: { DEVIS_ANNUEL: 230000, FI: 25000, V2: 35000 },
  },
];

// ── The independent oracle (first-wins over the import sequence) ───────────

interface SimState {
  /** `${nom}|${field}` → the registered amount (payments AND charges). */
  readonly landed: Map<string, number>;
  /** The number of surfaced conflicts per import (one per changed cell). */
  readonly conflictsPerImport: number[];
}

function simulateFirstWins(sequence: readonly (readonly RowDef[])[]): SimState {
  const landed = new Map<string, number>();
  const conflictsPerImport: number[] = [];
  for (const rows of sequence) {
    let conflicts = 0;
    const seen = new Set<string>();
    for (const row of rows) {
      for (const [field, amount] of Object.entries(row.cells)) {
        if (!(amount > 0)) continue;
        const key = `${row.nom}|${field}`;
        if (seen.has(key)) continue; // the within-batch first-wins (IMPORT-115)
        seen.add(key);
        const existing = landed.get(key);
        if (existing === undefined) {
          landed.set(key, amount);
        } else if (Math.abs(existing - amount) > 1) {
          conflicts += 1; // ONE finding per changed cell (the stream dedup)
        }
      }
    }
    conflictsPerImport.push(conflicts);
  }
  return { landed, conflictsPerImport };
}

/** The oracle's per-field sums, payments and charges separately. */
function oracleSums(landed: Map<string, number>) {
  const payments = new Map<string, number>();
  const charges = new Map<string, number>();
  for (const [key, amount] of landed) {
    const field = key.split("|")[1]!;
    const target = (PAYMENT_FIELDS as readonly string[]).includes(field) ? payments : charges;
    target.set(field, (target.get(field) ?? 0) + amount);
  }
  return { payments, charges };
}

// ── The workbook builders (REAL .xlsx bytes, both supported formats) ───────

/** The 2027-2026 grid: headerless F, V1 at S, the PSY3-14 grid, AS-AU. */
async function buildWorkbook2027(rows: readonly RowDef[]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("ETAT 20262027");
  const HEADERS: Record<number, string> = {
    2: "INFOS", 3: "E-MAIL", 4: "NEM", 5: "TUTEUR",
    7: "niveau", 8: "CLASSE", 9: "OPTION", 10: "REMISE", 11: "JUSTIFICATION",
    12: "DEVIS ANNUEL", 13: "REMBOURCEMENT", 14: "DETTES", 15: "REGLEMENTS DETTES",
    16: "TOTAL VERSEMENTS", 17: "TOTAL*CREANCE",
    18: "FI", 19: "V1", 20: "2V", 21: "v3", 22: "DISTINATION", 23: "1T", 24: "T2", 25: "t3",
    // Z..AM: PSY1..PSY14 — emitted for header fidelity.
    ...Object.fromEntries(Array.from({ length: 14 }, (_, i) => [26 + i, `PSY${i + 1}`])),
    40: "CREANCE SEPT", 41: "CREANCE SEPT", 42: "CREANCE SEPT", 43: "TT CREANCE",
    44: "COURS SUP", 45: "LIVRES", 46: "CLUB", 47: "SORTIES",
  };
  const header = ws.getRow(1);
  for (const [col, text] of Object.entries(HEADERS)) header.getCell(Number(col)).value = text;
  // Column F (6) stays EMPTY — the 2027-2026 format's headerless NOM column.
  rows.forEach((r, i) => {
    const row = ws.getRow(i + 2);
    if (r.phone) row.getCell(4).value = r.phone;
    row.getCell(5).value = "NV";
    row.getCell(6).value = r.nom;
    row.getCell(7).value = r.niveau;
    row.getCell(8).value = r.classe;
    if (r.option) row.getCell(9).value = r.option;
    if (r.remise) row.getCell(10).value = r.remise;
    if (r.distination) row.getCell(22).value = r.distination;
    const C: Record<string, number> = { DEVIS_ANNUEL: 12, DETTES: 14, REGLEMENTS_DETTES: 15, FI: 18, V2: 19, V2_ALT: 20, V3: 21, T1: 23, T2: 24, T3: 25 };
    for (const [field, amount] of Object.entries(r.cells)) {
      const col = C[field];
      if (col != null && amount > 0) row.getCell(col).value = amount;
    }
  });
  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}

/** The 2026-2027 grid: NOM header at F, V2 at S (the pre-relabeling). */
async function buildWorkbook2026(rows: readonly RowDef[]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("ETAT 20262027");
  const HEADERS: Record<number, string> = {
    2: "INFOS", 3: "E-MAIL", 4: "NEM", 5: "TUTEUR", 6: "NOM",
    7: "niveau", 8: "CLASSE", 9: "OPTION", 10: "REMISE", 11: "JUSTIFICATION",
    12: "DEVIS ANNUEL", 13: "REMBOURCEMENT", 14: "DETTES", 15: "REGLEMENTS DETTES",
    16: "TOTAL VERSEMENTS", 17: "TOTAL*CREANCE",
    18: "FI", 19: "V2", 20: "2V", 21: "v3", 22: "DISTINATION", 23: "1T", 24: "T2", 25: "t3",
    26: "PSY1", 27: "PSY2", 28: "ORTH1", 29: "ORTH2", 30: "E-PLANT", 31: "Ratrapage",
  };
  const header = ws.getRow(1);
  for (const [col, text] of Object.entries(HEADERS)) header.getCell(Number(col)).value = text;
  rows.forEach((r, i) => {
    const row = ws.getRow(i + 2);
    if (r.phone) row.getCell(4).value = r.phone;
    row.getCell(5).value = "NV";
    row.getCell(6).value = r.nom;
    row.getCell(7).value = r.niveau;
    row.getCell(8).value = r.classe;
    if (r.option) row.getCell(9).value = r.option;
    if (r.remise) row.getCell(10).value = r.remise;
    if (r.distination) row.getCell(22).value = r.distination;
    const C: Record<string, number> = { DEVIS_ANNUEL: 12, DETTES: 14, REGLEMENTS_DETTES: 15, FI: 18, V2: 19, V2_ALT: 20, V3: 21, T1: 23, T2: 24, T3: 25 };
    for (const [field, amount] of Object.entries(r.cells)) {
      const col = C[field];
      if (col != null && amount > 0) row.getCell(col).value = amount;
    }
  });
  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}

// ── The review-lane twin over the real payment_conflict_reviews table ──────

class PgConflictReviewRepo implements PaymentConflictReviewRepository {
  private readonly cache = new SubjectBehavior<readonly PaymentConflictReview[]>([]);
  constructor(private readonly ctx: PgCtx) {}
  observe(): Observable<readonly PaymentConflictReview[]> { return this.cache; }
  async saveReview(input: SavePaymentConflictReviewInput): Promise<Result<PaymentConflictReview>> {
    const { rows } = await this.ctx.client.query(
      `insert into payment_conflict_reviews (
         tenant_id, finding_key, origin, conflict_class, resolution,
         evidence_hash, payment_ids, note, resolved_by, resolved_by_name)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       on conflict (tenant_id, finding_key) do update set
         origin = excluded.origin, conflict_class = excluded.conflict_class,
         resolution = excluded.resolution, evidence_hash = excluded.evidence_hash,
         payment_ids = excluded.payment_ids, note = excluded.note,
         resolved_by = excluded.resolved_by, resolved_by_name = excluded.resolved_by_name,
         updated_at = now()
       returning id, tenant_id, finding_key, origin, conflict_class, resolution,
                 evidence_hash, payment_ids, note, resolved_by, resolved_by_name,
                 resolved_at, updated_at`,
      [
        input.tenantId, input.findingKey, input.origin, input.conflictClass,
        input.resolution, input.evidenceHash, input.paymentIds, input.note,
        input.resolvedBy, input.resolvedByName,
      ],
    );
    const r = rows[0] as Record<string, unknown>;
    this.cache.set([{
      id: String(r.id), tenantId: String(r.tenant_id), findingKey: String(r.finding_key),
      origin: r.origin as "auditor" | "import", conflictClass: String(r.conflict_class),
      resolution: r.resolution as PaymentConflictReview["resolution"],
      evidenceHash: String(r.evidence_hash), paymentIds: (r.payment_ids as string[]) ?? [],
      note: (r.note as string) ?? null, resolvedBy: (r.resolved_by as string) ?? null,
      resolvedByName: (r.resolved_by_name as string) ?? null,
      resolvedAt: new Date(r.resolved_at as string).toISOString(),
      updatedAt: new Date(r.updated_at as string).toISOString(),
    }]);
    return Ok(this.cache.get()[0]!);
  }
}

// ── The suite ───────────────────────────────────────────────────────────────

interface ImportOutcome {
  readonly stats: { rowsImported: number; rowsUpdated: number; rowsRejected: number };
  readonly reconciliation: {
    readonly conflicts: number;
    readonly findings: readonly ReconciliationFinding[];
  } | null;
}

describeOrSkip("Real multi-version Excel import + reconciliation against the LOCAL OFFLINE PostgreSQL (T-640)", () => {
  const servers: ChildProcess[] = [];
  const clients: Client[] = [];
  // Server 1: the main sequence. Servers 2+3: the two import orders.
  let ctx1: PgCtx;
  let client1: Client;
  let tenant1 = "";
  const orderTenants = new Map<number, string>();
  const outcomes: ImportOutcome[] = [];
  let interrupted: { ledgerLanded: number; paymentsLanded: number } | null = null;

  const bootServer = async (port: number): Promise<void> => {
    const server = spawn(
      process.execPath,
      [LOCAL_PG_SCRIPT, "start", "--fresh", "--port", String(port)],
      { stdio: ["ignore", "pipe", "pipe"], cwd: path.dirname(LOCAL_PG_SCRIPT) },
    );
    servers.push(server);
    // Readiness = a SUCCESSFUL wire connection on the port. The harness's
    // shared .local-pg.json state file is written by whichever instance
    // boots LAST — polling it for a specific (port, pid) pair races when
    // several instances boot together; the TCP probe cannot.
    const deadline = Date.now() + 300_000;
    for (;;) {
      if (Date.now() > deadline) throw new Error(`local-pg harness (port ${port}) failed to become READY within 300 s`);
      const probe = new Client({ host: "127.0.0.1", port, user: "postgres", database: "postgres" });
      try {
        await probe.connect();
        await probe.end();
        return;
      } catch {
        try { await probe.end(); } catch { /* not connected */ }
        await new Promise((r) => setTimeout(r, 750));
      }
    }
  };

  /** Seed a tenant + staff caller + the 2026-2027 academic year; become the caller. */
  const seedTenant = async (client: Client, label: string): Promise<PgCtx> => {
    const tenant = await client.query(
      `insert into tenants (name, slug, country, default_locale, default_currency, timezone, is_active)
       values ($1, $2, 'DZ', 'fr', 'DZD', 'Africa/Algiers', true) returning id`,
      [label, `t640-${label.toLowerCase().replace(/[^a-z0-9]+/g, "")}-${Date.now() % 1000000}`],
    );
    const tenantId = String(tenant.rows[0].id);
    const AUTH_UID = label === "MAIN"
      ? "00000000-0000-0000-0000-0000000000aa"
      : label === "ORDAB"
        ? "00000000-0000-0000-0000-0000000000bb"
        : "00000000-0000-0000-0000-0000000000cc";
    await client.query(
      `insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())
       on conflict (id) do nothing`,
      [AUTH_UID, `t640-${label.toLowerCase()}@elimtiyaz.dz`],
    );
    await client.query(
      `update user_profiles set tenant_id = $1, display_name = $2, status = 'active'
       where auth_user_id = $3`,
      [tenantId, `T-640 ${label}`, AUTH_UID],
    );
    const profile = await client.query(`select id from user_profiles where auth_user_id = $1`, [AUTH_UID]);
    const profileId = String(profile.rows[0].id);
    await client.query(
      `insert into role_assignments (tenant_id, user_profile_id, role_id)
       select $1, $2, r.id from roles r where r.code = 'super_admin' limit 1`,
      [tenantId, profileId],
    );
    // The 2026-2027 window so the INV-14 stamping covers the anchors
    // (2026-09-15 / 2026-12-15 / 2027-03-15).
    await client.query(
      `insert into academic_years (tenant_id, code, label, term_structure, start_date, end_date, is_current)
       values ($1, '2026-2027', '2026-2027', 'trimester', '2026-09-01', '2027-06-30', false)`,
      [tenantId],
    );
    await client.query("set role authenticated");
    await client.query("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub: AUTH_UID, role: "authenticated", app_metadata: { tenant_id: tenantId } }),
    ]);
    return { client, tenantId, profileId };
  };

  const buildEngine = (ctx: PgCtx): ImportEngine =>
    new ImportEngine({
      storage: new RepositoryStorageAdapter({
        parents: new PgParentRepo(ctx),
        students: new PgStudentRepo(ctx),
        ledger: new PgLedgerRepo(ctx),
        payments: new PgPaymentRepo(ctx),
        installments: new PgInstallmentRepo(ctx),
        tenantId: ctx.tenantId,
        actorId: ctx.profileId,
        actorName: "T-640 Staff",
        conflictReviews: new PgConflictReviewRepo(ctx),
      }),
      auditSink: { async logAction() { /* no-op */ } },
    });

  const importRows = async (ctx: PgCtx, rows: readonly RowDef[], fileName: string): Promise<ImportOutcome> => {
    const bytes = await buildWorkbook2027(rows);
    const result = await buildEngine(ctx).importFile(bytes, `/data/${fileName}.xlsx`, { dryRun: false });
    return {
      stats: {
        rowsImported: result.stats.rowsImported,
        rowsUpdated: result.stats.rowsUpdated,
        rowsRejected: result.stats.rowsRejected,
      },
      reconciliation: result.reconciliation
        ? { conflicts: result.reconciliation.conflicts, findings: result.reconciliation.findings }
        : null,
    };
  };

  /** The DB's per-field sums (ledger payments |charges|, and the payments table). */
  const dbSums = async (tenantId: string) => {
    const ledgerPayments = new Map<string, number>();
    const ledgerCharges = new Map<string, number>();
    const { rows } = await client1.query(
      `select metadata->>'field' as field, entry_type, sum(amount)::float8 as total
       from ledger_entries
       where tenant_id = $1 and source_type = 'bulk_import' and metadata->>'field' is not null
       group by 1, 2`,
      [tenantId],
    );
    for (const r of rows) {
      const target = r.entry_type === "charge" ? ledgerCharges : ledgerPayments;
      target.set(r.field, (target.get(r.field) ?? 0) + Math.abs(Number(r.total)));
    }
    const pay = await client1.query(
      `select count(*)::int n, coalesce(sum(amount),0)::float8 total from payments where tenant_id = $1`,
      [tenantId],
    );
    return {
      ledgerPayments, ledgerCharges,
      paymentCount: pay.rows[0].n as number,
      paymentTotal: Number(pay.rows[0].total),
    };
  };

  /** Zero duplicate identities on any of the three canonical constraints. */
  const expectNoDuplicateIdentities = async (tenantId: string): Promise<void> => {
    const dupLedger = await client1.query(
      `select source_id from ledger_entries
       where tenant_id = $1 and source_type = 'bulk_import' and source_id is not null
       group by source_id having count(*) > 1 limit 1`, [tenantId],
    );
    expect(dupLedger.rows.length, "duplicated ledger source identities").toBe(0);
    const dupPay = await client1.query(
      `select payment_number from payments where tenant_id = $1
       group by payment_number having count(*) > 1 limit 1`, [tenantId],
    );
    expect(dupPay.rows.length, "duplicated payment numbers").toBe(0);
    const dupIns = await client1.query(
      `select parent_id, student_id, category, tranche_number, coalesce(academic_year_id::text,'') from installments
       where tenant_id = $1 group by 1,2,3,4,5 having count(*) > 1 limit 1`, [tenantId],
    );
    expect(dupIns.rows.length, "duplicated tranche identities").toBe(0);
  };

  beforeAll(async () => {
    // 1. Boot the three local offline databases in parallel.
    await Promise.all(PORTS.map((p) => bootServer(p)));
    client1 = new Client({ host: "127.0.0.1", port: PORTS[0], user: "postgres", database: "postgres" });
    await client1.connect();
    clients.push(client1);
    ctx1 = await seedTenant(client1, "MAIN");
    tenant1 = ctx1.tenantId;

    // 2. The MAIN import sequence — every scenario rides the same database,
    //    exactly like the school's real operating history.
    outcomes.push(await importRows(ctx1, V_BASE, "base"));           // (i) incl. the no-phone family
    outcomes.push(await importRows(ctx1, V_BASE, "base-again"));     // (a) the identical re-import
    outcomes.push(await importRows(ctx1, V_NEWER, "newer"));         // (b) additions
    outcomes.push(await importRows(ctx1, V_BASE, "older-after-newer")); // (c) the OLDER version after
    outcomes.push(await importRows(ctx1, V_CORRECTED, "corrected")); // (e) corrections
    outcomes.push(await importRows(ctx1, V_ADDITIONAL, "additional")); // (g) an additional payment
    outcomes.push(await importRows(ctx1, V_REMOVED, "removed"));     // (f) removed records
    outcomes.push(await buildWorkbook2026(V_BASE).then(async (bytes) => {
      const result = await buildEngine(ctx1).importFile(bytes, "/data/legacy-format.xlsx", { dryRun: false }); // (h)
      return {
        stats: { rowsImported: result.stats.rowsImported, rowsUpdated: result.stats.rowsUpdated, rowsRejected: result.stats.rowsRejected },
        reconciliation: result.reconciliation
          ? { conflicts: result.reconciliation.conflicts, findings: result.reconciliation.findings }
          : null,
      } satisfies ImportOutcome;
    }));
    outcomes.push(await importRows(ctx1, V_REVERSED, "reversed"));   // (j-in) row order inside one file

    // 3. (k) the INTERRUPTED import: the payments flush dies after the
    //    ledger landed — a wrapper repo whose bulk writes throw.
    {
      const failingPayments = new PgPaymentRepo(ctx1) as PgPaymentRepo & {
        bulkCollectWithProgress: () => Promise<never>;
        bulkCollect: () => Promise<never>;
      };
      failingPayments.bulkCollectWithProgress = () => {
        throw new Error("connexion perdue pendant l'écriture des paiements (simulé)");
      };
      failingPayments.bulkCollect = () => {
        throw new Error("connexion perdue pendant l'écriture des paiements (simulé)");
      };
      const engine = new ImportEngine({
        storage: new RepositoryStorageAdapter({
          parents: new PgParentRepo(ctx1),
          students: new PgStudentRepo(ctx1),
          ledger: new PgLedgerRepo(ctx1),
          payments: failingPayments,
          installments: new PgInstallmentRepo(ctx1),
          tenantId: ctx1.tenantId,
          actorId: ctx1.profileId,
          actorName: "T-640 Staff",
        }),
        auditSink: { async logAction() { /* no-op */ } },
      });
      const bytes = await buildWorkbook2027(V_INTERRUPT);
      await expect(engine.importFile(bytes, "/data/interrupted.xlsx", { dryRun: false }))
        .rejects.toThrow(/paiements|écritures/i);
      // The honest partial state: the ledger landed, the payments did not.
      const ledgerLanded = await client1.query(
        `select count(*)::int n from ledger_entries
         where tenant_id = $1 and source_type = 'bulk_import' and source_id like '%:DEVIS_ANNUEL'
           and metadata->>'importRunId' is not null
           and student_id in (select id from students where tenant_id = $1 and display_name in ('ZIANI Omar','BOUAZIZ Nora'))`,
        [tenant1],
      );
      const paymentsLanded = await client1.query(
        `select count(*)::int n from payments where tenant_id = $1 and student_id in (
           select id from students where tenant_id = $1 and display_name in ('ZIANI Omar','BOUAZIZ Nora'))`,
        [tenant1],
      );
      interrupted = { ledgerLanded: ledgerLanded.rows[0].n as number, paymentsLanded: paymentsLanded.rows[0].n as number };
      // The recovery: re-import the SAME workbook through the healthy path.
      outcomes.push(await importRows(ctx1, V_INTERRUPT, "interrupted-recovery"));
    }

    // 4. (j) the ORDER-INDEPENDENCE pair on the two other databases.
    for (const [port, label, first, second] of [
      [PORTS[1], "ORDAB", V_OVERLAP_A, V_OVERLAP_B] as const,
      [PORTS[2], "ORDBA", V_OVERLAP_B, V_OVERLAP_A] as const,
    ]) {
      const client = new Client({ host: "127.0.0.1", port, user: "postgres", database: "postgres" });
      await client.connect();
      clients.push(client);
      const ctx = await seedTenant(client, label);
      orderTenants.set(port, ctx.tenantId);
      await importRows(ctx, first, `order-${label}-1`);
      await importRows(ctx, second, `order-${label}-2`);
    }
  }, 12 * 60_000);

  afterAll(async () => {
    for (const c of clients) {
      try { await c.end(); } catch { /* already closed */ }
    }
    for (const s of servers) {
      if (!s.killed) s.kill("SIGTERM");
    }
  }, 30_000);

  // ── The oracle over the MAIN sequence ────────────────────────────────────

  it("the independent first-wins oracle matches the database TO THE DINAR (every scenario, every stream)", async () => {
    const MAIN_SEQUENCE = [V_BASE, V_BASE, V_NEWER, V_BASE, V_CORRECTED, V_ADDITIONAL, V_REMOVED, V_BASE, V_BASE, V_INTERRUPT];
    const sim = simulateFirstWins(MAIN_SEQUENCE);
    const { payments, charges } = oracleSums(sim.landed);
    const db = await dbSums(tenant1);

    for (const [field, expected] of payments) {
      expect(
        Math.abs((db.ledgerPayments.get(field) ?? 0) - expected),
        `payment field ${field}: oracle ${expected} vs DB ${db.ledgerPayments.get(field) ?? 0}`,
      ).toBe(0);
    }
    for (const [field, expected] of charges) {
      expect(
        Math.abs((db.ledgerCharges.get(field) ?? 0) - expected),
        `charge field ${field}: oracle ${expected} vs DB ${db.ledgerCharges.get(field) ?? 0}`,
      ).toBe(0);
    }
    // The payments table carries exactly the landed identities, once each.
    const expectedPaymentCount = [...sim.landed.keys()].filter((k) =>
      (PAYMENT_FIELDS as readonly string[]).includes(k.split("|")[1]!)).length;
    expect(db.paymentCount).toBe(expectedPaymentCount);
    const expectedPaymentTotal = [...payments.values()].reduce((a, b) => a + b, 0);
    expect(Math.abs(db.paymentTotal - expectedPaymentTotal)).toBe(0);
  }, IMPORT_TIMEOUT);

  it("(a) the identical re-import is a PURE no-op — zero findings, stable counts", async () => {
    const again = outcomes[1]!;
    expect(again.stats.rowsRejected).toBe(0);
    expect(again.reconciliation?.conflicts ?? 0).toBe(0);
    // The count probe: no duplicates anywhere.
    await expectNoDuplicateIdentities(tenant1);
  }, IMPORT_TIMEOUT);

  it("(b) the NEWER version's additional records land — the additions are in the books", async () => {
    const newer = outcomes[2]!;
    expect(newer.stats.rowsRejected).toBe(0);
    expect(newer.reconciliation?.conflicts ?? 0).toBe(0);
    const taleb = await client1.query(
      `select count(*)::int n from students where tenant_id = $1 and display_name = 'TALEB Rania'`,
      [tenant1],
    );
    expect(taleb.rows[0].n).toBe(1);
    const karimV3 = await client1.query(
      `select coalesce(sum(abs(amount)),0)::float8 total from ledger_entries
       where tenant_id = $1 and source_type = 'bulk_import' and source_id like '%:V3'
         and student_id in (select id from students where tenant_id = $1 and display_name = 'AMRANI Karim')`,
      [tenant1],
    );
    expect(Number(karimV3.rows[0].total)).toBe(40000);
    // T-641 / IMPORT-122: later corrections and older versions must not
    // undo the additional 40,000 that genuinely landed.
    const coverage = await client1.query(
      `select sum(i.amount_due)::float8 due, sum(i.amount_paid)::float8 paid,
              sum(greatest(0, i.amount_due-i.amount_paid-i.amount_pending))::float8 remaining
       from installments i join students s on s.id=i.student_id
       where i.tenant_id=$1 and s.display_name='AMRANI Karim'`, [tenant1],
    );
    expect(Number(coverage.rows[0].due)).toBe(260000);
    expect(Number(coverage.rows[0].paid)).toBe(145000);
    expect(Number(coverage.rows[0].remaining)).toBe(115000);
    const { rows: trancheRows } = await client1.query(`select i.* from installments i
      join students s on s.id=i.student_id where i.tenant_id=$1 and s.display_name='AMRANI Karim'`, [tenant1]);
    const desktopRemaining = trancheRows.reduce((sum, row) => sum + installmentRemaining({
      amountDue: Number(row.amount_due), amountPaid: Number(row.amount_paid), amountPending: Number(row.amount_pending),
    }), 0);
    expect(desktopRemaining).toBe(115000);
    const portalSource = path.resolve(REPO_ROOT, "../../elimtiyaz-website/src/lib/canonical/portal-derive.ts");
    if (fs.existsSync(portalSource)) {
      const portal = await import(/* @vite-ignore */ portalSource);
      const websiteRemaining = trancheRows.reduce((sum, row) => sum + portal.installmentRemainingAmount(row), 0);
      expect(websiteRemaining).toBe(desktopRemaining);
      console.info(`T-641 refreshed tranche parity SQL/Desktop/Website: ${websiteRemaining} DZD remaining.`);
    } else console.info("T-641 refreshed tranche Website parity NOT RUN: sibling checkout unavailable.");
  }, IMPORT_TIMEOUT);

  it("(c) the OLDER version after the NEWER one loses NOTHING and duplicates NOTHING", async () => {
    const older = outcomes[3]!;
    expect(older.stats.rowsRejected).toBe(0);
    // The newer additions SURVIVED the older import (absence never deletes).
    const taleb = await client1.query(
      `select count(*)::int n from students where tenant_id = $1 and display_name = 'TALEB Rania'`,
      [tenant1],
    );
    expect(taleb.rows[0].n).toBe(1);
    await expectNoDuplicateIdentities(tenant1);
  }, IMPORT_TIMEOUT);

  it("(e) CORRECTED amounts: the registered books are kept, the conflict is surfaced in French with real names and DZD amounts, and recorded for review", async () => {
    const corrected = outcomes[4]!;
    // Three changed cells (V2 down, T1 up, DEVIS_ANNUEL) → three findings.
    expect(corrected.reconciliation?.conflicts).toBe(3);
    const findings = corrected.reconciliation?.findings ?? [];
    // The French messages name the people and the tranches, with both amounts.
    const v2Finding = findings.find((f) => f.studentLabel === "BELKACIM Lina");
    expect(v2Finding).toBeDefined();
    expect(v2Finding!.message).toContain("BELKACIM Lina");
    expect(v2Finding!.message).toContain("Tranche 1");
    expect(v2Finding!.incomingAmount).toBe(28000);
    expect(v2Finding!.registeredAmount).toBe(30000);
    expect(v2Finding!.message).not.toContain("IMP-"); // no raw receipts in clerk text
    const t1Finding = findings.find((f) => f.studentLabel === "CHERIF Adam");
    expect(t1Finding!.incomingAmount).toBe(12000);
    expect(t1Finding!.registeredAmount).toBe(8000);
    const devisFinding = findings.find((f) => f.studentLabel === "AMRANI Karim" && f.stream === "ledger");
    expect(devisFinding!.incomingAmount).toBe(240000);
    expect(devisFinding!.registeredAmount).toBe(260000);
    // The BOOKS were kept: the DB still carries the FIRST amounts.
    const linaV2 = await client1.query(
      `select abs(amount)::float8 total from ledger_entries
       where tenant_id = $1 and source_type = 'bulk_import' and source_id like '%:V2'
         and student_id in (select id from students where tenant_id = $1 and display_name = 'BELKACIM Lina')`,
      [tenant1],
    );
    expect(Number(linaV2.rows[0].total)).toBe(30000);
    // And the review lane carries the findings (origin import, deferred).
    const reviews = await client1.query(
      `select finding_key, origin, resolution, note from payment_conflict_reviews where tenant_id = $1 order by finding_key`,
      [tenant1],
    );
    expect(reviews.rows.length).toBeGreaterThanOrEqual(3);
    for (const r of reviews.rows) {
      expect(r.origin).toBe("import");
      expect(r.resolution).toBe("deferred");
      expect(String(r.note)).toContain("DZD");
    }
  }, IMPORT_TIMEOUT);

  it("(g) the legitimate ADDITIONAL payment is flagged for human review (the data alone cannot distinguish it from a correction)", async () => {
    const additional = outcomes[5]!;
    expect(additional.reconciliation?.conflicts).toBe(1);
    const finding = additional.reconciliation!.findings[0]!;
    expect(finding.studentLabel).toBe("HADDAD Nour");
    expect(finding.incomingAmount).toBe(45000);
    expect(finding.registeredAmount).toBe(30000);
    // The books keep 30 000 — never auto-overwritten.
    const nourV2 = await client1.query(
      `select abs(amount)::float8 total from ledger_entries
       where tenant_id = $1 and source_type = 'bulk_import' and source_id like '%:V2'
         and student_id in (select id from students where tenant_id = $1 and display_name = 'HADDAD Nour')`,
      [tenant1],
    );
    expect(Number(nourV2.rows[0].total)).toBe(30000);
  }, IMPORT_TIMEOUT);

  it("(f) REMOVED records: the rows stay in the books (an import never deletes)", async () => {
    const removed = outcomes[6]!;
    expect(removed.stats.rowsRejected).toBe(0);
    expect(removed.reconciliation?.conflicts ?? 0).toBe(0);
    for (const nom of ["DJEBBAR Sofia", "HADDAD Mohamed", "HADDAD Nour"]) {
      const still = await client1.query(
        `select count(*)::int n from students where tenant_id = $1 and display_name = $2`,
        [tenant1, nom],
      );
      expect(still.rows[0].n, `${nom} must survive a removal-carrying re-import`).toBe(1);
    }
  }, IMPORT_TIMEOUT);

  it("(h) the SAME data in the OTHER supported format is a pure no-op — the canonical identities are format-independent", async () => {
    const legacy = outcomes[7]!;
    expect(legacy.stats.rowsRejected).toBe(0);
    expect(legacy.reconciliation?.conflicts ?? 0).toBe(0);
    await expectNoDuplicateIdentities(tenant1);
  }, IMPORT_TIMEOUT);

  it("(i) the no-phone family imported through the placeholder path and stays idempotent", async () => {
    const sofia = await client1.query(
      `select count(*)::int n from students where tenant_id = $1 and display_name = 'DJEBBAR Sofia'`,
      [tenant1],
    );
    expect(sofia.rows[0].n).toBe(1);
    const placeholderParents = await client1.query(
      `select count(*)::int n from parents where tenant_id = $1 and primary_phone = '(inconnu)'`,
      [tenant1],
    );
    expect(placeholderParents.rows[0].n).toBe(1);
  }, IMPORT_TIMEOUT);

  it("(k) the INTERRUPTED import left the honest partial state, and the re-import completed it with ZERO duplicates", async () => {
    expect(interrupted).not.toBeNull();
    // The ledger landed for the interrupted families before the payments died.
    expect(interrupted!.ledgerLanded).toBe(2);
    expect(interrupted!.paymentsLanded).toBe(0);
    // After the recovery import: complete and unique.
    const perFamily = await client1.query(
      `select s.display_name, count(distinct l.id)::int ledger_rows,
              (select count(*)::int from payments p where p.tenant_id = $1 and p.student_id = s.id) as payment_rows
       from students s
       join ledger_entries l on l.student_id = s.id and l.tenant_id = s.tenant_id and l.source_type = 'bulk_import'
       where s.tenant_id = $1 and s.display_name in ('ZIANI Omar','BOUAZIZ Nora')
       group by s.id, s.display_name`,
      [tenant1],
    );
    expect(perFamily.rows.length).toBe(2);
    for (const r of perFamily.rows) {
      // ZIANI: devis + FI + V2 + 2V = 4 ledger rows / 3 payments; BOUAZIZ: 3 / 2.
      expect(r.ledger_rows).toBe(r.display_name === "ZIANI Omar" ? 4 : 3);
      expect(r.payment_rows).toBe(r.display_name === "ZIANI Omar" ? 3 : 2);
    }
    await expectNoDuplicateIdentities(tenant1);
  }, IMPORT_TIMEOUT);

  it("(j) ORDER-INDEPENDENCE: [A,B] and [B,A] land the SAME financial state", async () => {
    const sums = async (port: number): Promise<Record<string, number>> => {
      const c = clients.find((cl) => (cl as unknown as { connectionParameters: { port: number } }).connectionParameters.port === port)!;
      const tenantId = orderTenants.get(port)!;
      const { rows } = await c.query(
        `select l.entry_type, l.metadata->>'field' as field, sum(abs(l.amount))::float8 total, count(*)::int n
         from ledger_entries l where l.tenant_id = $1
           and l.source_type = 'bulk_import'
         group by 1, 2 order by 1, 2`,
        [tenantId],
      );
      const out: Record<string, number> = {};
      for (const r of rows) out[`${r.entry_type}|${r.field}`] = Number(r.total);
      out.__rows = rows.reduce((a, r) => a + Number(r.n), 0);
      return out;
    };
    const ab = await sums(PORTS[1]);
    const ba = await sums(PORTS[2]);
    expect(ab).toEqual(ba);
    // And that state is the union of the two overlapping workbooks, once each.
    const union = simulateFirstWins([V_OVERLAP_A, V_OVERLAP_B]);
    const { payments, charges } = oracleSums(union.landed);
    for (const [field, expected] of [...payments, ...charges]) {
      const key = `${(PAYMENT_FIELDS as readonly string[]).includes(field) ? "payment" : "charge"}|${field}`;
      expect(ab[key] ?? 0, `${key}: union oracle ${expected} vs [A,B] ${ab[key] ?? 0}`).toBe(expected);
    }
  }, IMPORT_TIMEOUT);

  it("T-641: an interrupted coverage update recovers from persisted receipts without duplicate allocation", async () => {
    const variant = withOverrides(BASE.filter((r) => r.nom === "OUKACI Yanis"), { "OUKACI Yanis": { V3: 180000 } });
    let writes = 0;
    const interruptedClient = new Proxy(client1, {
      get(target, key) {
        if (key === "query") return (...args: unknown[]) => {
          if (typeof args[0] === "string" && args[0].startsWith("update installments set amount_paid=")) {
            writes++;
            if (writes === 2) throw new Error("connexion perdue après la première tranche (simulé)");
          }
          return Reflect.apply(target.query, target, args);
        };
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await expect(importRows({ ...ctx1, client: interruptedClient }, variant, "coverage-interrupted"))
      .rejects.toThrow(/ÉTAT PARTIEL/);
    expect(writes).toBe(2);
    // The payment is already immutable; a re-import must finish the view,
    // not allocate the same 180,000 a second time.
    await importRows(ctx1, variant, "coverage-recovery");
    await importRows(ctx1, variant, "coverage-recovery-again");
    const { rows } = await client1.query(
      `select sum(i.amount_due)::float8 due, sum(i.amount_paid)::float8 paid
       from installments i join students s on s.id=i.student_id
       where i.tenant_id=$1 and s.display_name='OUKACI Yanis'`, [tenant1]);
    expect(Number(rows[0].due)).toBe(250000);
    expect(Number(rows[0].paid)).toBe(250000);
    const money = await client1.query(`select count(*)::int n, sum(amount)::float8 total
      from payments where tenant_id=$1 and student_id in
      (select id from students where tenant_id=$1 and display_name='OUKACI Yanis')`, [tenant1]);
    expect(money.rows[0].n).toBe(3);
    expect(Number(money.rows[0].total)).toBe(250000);
    const audit = await client1.query(`select count(*)::int n from audit_logs
      where tenant_id=$1 and action='installment.import_coverage_refreshed'`, [tenant1]);
    expect(audit.rows[0].n).toBeGreaterThan(0);
    await expectNoDuplicateIdentities(tenant1);
  }, IMPORT_TIMEOUT);

});
