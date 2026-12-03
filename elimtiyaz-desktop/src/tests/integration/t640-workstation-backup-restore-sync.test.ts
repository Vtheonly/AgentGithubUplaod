/**
 * T-640 workstation continuation (Session 77) — the IndexedDB
 * backup/restore + REPEATED-SYNC queued-snapshot proof (SYNC-305).
 *
 * The Session-75/76 handoff queue head, verbatim: "Continue T-640's
 * IndexedDB/workstation backup/restore and repeated-sync proof. Restore an
 * older backup after newer imports, re-import, push repeatedly, and compare
 * independent financial oracles. Inspect listInsertedForRun().entities and
 * ExcelImportModal's mock-mode enqueue loop: those queued snapshots are
 * workbook-derived and need explicit reconciliation against the
 * now-refreshed stored coverage."
 *
 * This suite drives the EXACT production mock-mode path, no React:
 *   - REAL workbooks (ExcelJS bytes, the 2026-2027 ETAT grid — the same
 *     builder shape as the T-640 multi-version suite);
 *   - the REAL ImportEngine + RepositoryStorageAdapter over the REAL mock
 *     repositories (the shared store, delay-instant for test speed);
 *   - the REAL production enqueue seam (buildImportSyncBatchInputs — the
 *     extracted ExcelImportModal loop, with the SYNC-305 reconciliation
 *     append);
 *   - the REAL SyncService + IndexedDB queue (fake-indexeddb) with a
 *     RECORDING push handler that models the canonical upsert RPC identity
 *     semantics (payments by receipt number — idempotent; installments by
 *     the label-derivable "Tranche N" identity — the
 *     upsert_installment_from_import identity-2 lookup; the FI/T0 row has
 *     NO label-derivable tranche — the real RPC INSERTS those per push,
 *     mirrored here as non-deduped);
 *   - the REAL backup vault (runBackup/restore through the AES-256 +
 *     IndexedDB archive path).
 *
 * The independent oracle is computed from the VARIANT DEFINITIONS + the
 * documented domain rules ONLY (the CALC-001 price matrix is pricing DATA;
 * the T-105 DEVIS backward cascade and the waterfall — FI pays T0 first,
 * the pool then fills T1, T2, T3 oldest-first, capped at each tranche's
 * due — are hand-applied arithmetic, never the pipeline's allocator):
 *
 *   AMRANI Karim (CE1, DEVIS 145 000): matrix due [FI 25 000, 97 000,
 *     71 500, 71 500] → T-105 cascade (−120 000) → [25 000, 97 000,
 *     23 000, —]. v1 receipts FI 25 000 + V2 40 000 → T0 25 000, T1 40 000.
 *     v2 adds V3 40 000 → T1 80 000 (Σ paid 105 000). The OLDER subset
 *     (v1 again, after v2) computes T1 40 000 from its own cells — but the
 *     STORE never reduces settlement (T-641: persisted receipts only).
 *   BELKACIM Lina (1AAM, DEVIS 180 000): [25 000, 122 000, 33 000, —],
 *     receipts FI 25 000 + V2 30 000 → T0 25 000, T1 30 000 — the
 *     unchanged control student.
 *
 * Scenario phases (the mandate's sequence, with the STRONGEST divergence
 * case — the OLDER workbook after the NEWER — made explicit):
 *   1. import v1 → backup B1 (the OLDER era) → the queue's snapshots
 *      equal the stored schedule (fresh import: workbook == store);
 *   2. import v2 (the additional V3 payment) → the STORE refreshes
 *      AMRANI's T1 to 80 000 (T-641) → the queue's LAST payload per
 *      tranche must equal the REFRESHED store (SYNC-305);
 *   3. import the OLDER v1 AGAIN (the subset-after-newer class): its
 *      workbook-derived T1 snapshot says 40 000 — the queue's last word
 *      for T1 MUST stay the STORE's 80 000 (the refresh the mismatch
 *      triggers re-snapshots the store). RED pre-fix: the last queued T1
 *      was the older workbook's 40 000;
 *   4. push REPEATEDLY (six forced drains) → the server's per-tranche
 *      final state == the store == the oracle — the settlement is NEVER
 *      reduced server-side; every receipt keeps its exact amount;
 *   5. RESTORE the older backup B1 after the newer imports → the store
 *      reverts to the v1 era → re-import v2 → push repeatedly → exact
 *      convergence (receipts exact, T1 back at 80 000). Production
 *      post-restore behavior kept: restore ARMS mutation staging, so the
 *      re-import's store mutations ALSO stage through the existing queue
 *      (the T-300 lane) alongside the modal enqueue — the final-state
 *      assertions hold under both lanes.
 *
 * Environment: fake-indexeddb; ZERO remote Supabase traffic; no schema,
 * RLS or migration change. The 2026-2027 academic year is SEEDED like the
 * PG harness seeds its year (the shared mock store's seeded calendar ends
 * 2026-06-30 — without a covering window the T-641 refresh fails closed
 * on unknown years; the stale mock-seed calendar is registered separately
 * and is NOT this suite's subject).
 */
import "fake-indexeddb/auto";
import { describe, it, expect, beforeAll, afterEach, afterAll, vi } from "vitest";
import ExcelJS from "exceljs";
import { ImportEngine } from "../../infrastructure/excel/import-engine";
import { RepositoryStorageAdapter } from "../../infrastructure/excel/import-engine/storage/repository-adapter";
import { buildImportSyncBatchInputs } from "../../infrastructure/sync/import-sync-enqueue";
import {
  SyncService,
  initialiseSyncService,
  _resetSyncServiceForTests,
} from "../../infrastructure/sync/sync-service";
import { _resetSyncQueueStoreForTests } from "../../infrastructure/sync/sync-queue-store";
import type { SyncQueueEntry } from "../../infrastructure/sync/sync-types";
import {
  runBackup,
  restore,
  setBackupPassphrase,
  clearRestoredFromMarker,
} from "../../infrastructure/backup/backup-service";
import { store } from "../../infrastructure/mock/repositories/mock-store";
import { mockRepositories } from "../../app/providers/repository-provider";
import { mockInstallmentRepository, mockPaymentRepository } from "../../infrastructure/mock/repositories/financial-repository";
import { mockLedgerRepository } from "../../infrastructure/mock/repositories/ledger-repository";
import { mockParentRepository } from "../../infrastructure/mock/repositories/parent-repository";
import { mockStudentRepository } from "../../infrastructure/mock/repositories/student-repository";
import { REAL_FI_BY_GRADE, REAL_TUITION_BY_GRADE } from "../../domain/calc/pricing/school-price-matrix";
import type { Installment, Payment } from "../../domain/model/payment";

// Mock-mode speed: the shared mock repositories have 120–400 ms artificial
// delays per call. The empty-state-excel-restore suite's convention — the
// REAL repository classes with instant delays.
vi.mock("../../infrastructure/mock/repositories/mock-store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../infrastructure/mock/repositories/mock-store")>();
  return { ...actual, delay: async () => { /* instant — test speed */ } };
});

const TENANT = "t640-workstation";
const ACTOR = "staff-ws";
const TEST_TIMEOUT_MS = 120_000;

/* ── The deterministic dataset (the variant definitions) ─────────────── */

interface RowDef {
  readonly family: string;
  readonly phone: string | null;
  readonly nom: string;
  readonly niveau: string;
  readonly classe: string;
  readonly cells: Readonly<Record<string, number>>; // FI, V2, V3, DEVIS_ANNUEL
}

const ROW_KARIM: RowDef = {
  family: "AMRANI", phone: "0550112233", nom: "AMRANI Karim", niveau: "PRIM", classe: "CE1",
  cells: { DEVIS_ANNUEL: 145_000, FI: 25_000, V2: 40_000 },
};
const ROW_LINA: RowDef = {
  family: "BELKACIM", phone: "0661445566", nom: "BELKACIM Lina", niveau: "COLG", classe: "1AAM",
  cells: { DEVIS_ANNUEL: 180_000, FI: 25_000, V2: 30_000 },
};
/** The OLDER baseline version. */
const V1: readonly RowDef[] = [ROW_KARIM, ROW_LINA];
/** The NEWER version: AMRANI Karim gains a V3 payment (the additional-payment class). */
const V2: readonly RowDef[] = [
  { ...ROW_KARIM, cells: { ...ROW_KARIM.cells, V3: 40_000 } },
  ROW_LINA,
];

/* ── The independent oracle (variant definitions + documented rules) ─── */

/** The documented waterfall: the pool fills T0, T1, T2… oldest-first, capped at each due. */
function handWaterfall(due: readonly number[], receipts: readonly number[]): number[] {
  const paid = due.map(() => 0);
  let pool = receipts.reduce((s, r) => s + r, 0);
  for (let i = 0; i < due.length && pool > 0; i++) {
    const take = Math.min(due[i], pool);
    paid[i] = take;
    pool -= take;
  }
  return paid;
}

/** The T-105 documented rule: the DEVIS delta cascades BACKWARDS from the last tuition tranche, flooring at 0. */
function t105Cascade(due: number[], devisAnnuel: number): number[] {
  let delta = devisAnnuel - due.reduce((s, d) => s + d, 0);
  for (let i = due.length - 1; i >= 1 && delta < 0; i--) {
    const floored = Math.max(0, due[i] + delta);
    delta -= floored - due[i];
    due[i] = floored;
  }
  return due;
}

/** The full hand-derived per-tranche oracle for one student. */
function handOracle(classe: "CE1" | "1AAM", devisAnnuel: number, receipts: readonly number[]): Array<{ tranche: number; due: number; paid: number }> {
  const grade = classe === "CE1" ? "2ap" : "1am";
  const schedule = REAL_TUITION_BY_GRADE[grade as keyof typeof REAL_TUITION_BY_GRADE];
  const fi = REAL_FI_BY_GRADE[grade as keyof typeof REAL_FI_BY_GRADE];
  const due = t105Cascade([fi, schedule.v2, schedule.tranche3, schedule.tranche4], devisAnnuel);
  const paid = handWaterfall(due, receipts);
  return due.map((d, i) => ({ tranche: i, due: d, paid: paid[i] })).filter((t) => t.due > 0);
}

/* ── The workbook builder (the 2026-2027 ETAT grid) ──────────────────── */

async function buildWorkbook(rows: readonly RowDef[]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("ETAT 20262027");
  const HEADERS: Record<number, string> = {
    2: "INFOS", 3: "E-MAIL", 4: "NEM", 5: "TUTEUR", 6: "NOM",
    7: "niveau", 8: "CLASSE", 9: "OPTION", 10: "REMISE", 11: "JUSTIFICATION",
    12: "DEVIS ANNUEL", 13: "REMBOURCEMENT", 14: "DETTES", 15: "REGLEMENTS DETTES",
    16: "TOTAL VERSEMENTS", 17: "TOTAL*CREANCE",
    18: "FI", 19: "V2", 20: "2V", 21: "v3", 22: "DISTINATION", 23: "1T", 24: "T2", 25: "t3",
  };
  const header = ws.getRow(1);
  for (const [col, text] of Object.entries(HEADERS)) header.getCell(Number(col)).value = text;
  const C: Record<string, number> = { DEVIS_ANNUEL: 12, FI: 18, V2: 19, V3: 21 };
  rows.forEach((r, i) => {
    const row = ws.getRow(i + 2);
    if (r.phone) row.getCell(4).value = r.phone;
    row.getCell(5).value = "NV";
    row.getCell(6).value = r.nom;
    row.getCell(7).value = r.niveau;
    row.getCell(8).value = r.classe;
    for (const [field, amount] of Object.entries(r.cells)) {
      const col = C[field];
      if (col != null && amount > 0) row.getCell(col).value = amount;
    }
  });
  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}

/* ── The recording server (the canonical upsert identity semantics) ──── */

function makeRecordingServer() {
  const pushes: SyncQueueEntry[] = [];
  /** receipt number → { amount (last write), pushCount } — upsert_payment_from_import is receipt-idempotent. */
  const payments = new Map<string, { amount: number; pushCount: number }>();
  /** identity key (parent|student|category|tranche-from-label) → last { due, paid }. */
  const installments = new Map<string, { due: number; paid: number }>();
  /** The FI/T0 rows (no label-derivable tranche): the REAL RPC inserts per push. */
  const registrationInserts: number[] = [];
  const parents = new Set<string>();
  const students = new Set<string>();
  return {
    pushes, payments, installments, registrationInserts, parents, students,
    push: async (entry: SyncQueueEntry): Promise<void> => {
      pushes.push(entry);
      const p = (entry.payload ?? {}) as Record<string, unknown>;
      if (entry.entity === "payment") {
        const receipt = String((p.receiptNumber as string) ?? (p.payment_number as string) ?? `anon-${pushes.length}`);
        const prev = payments.get(receipt) ?? { amount: 0, pushCount: 0 };
        payments.set(receipt, { amount: (p.amount as number) ?? 0, pushCount: prev.pushCount + 1 });
      } else if (entry.entity === "installment") {
        const label = String(p.label ?? "");
        const m = /Tranche\s+(\d+)/.exec(label);
        if (m) {
          const key = `${String(p.parentId ?? p.parent_id)}|${String(p.studentId ?? p.student_id)}|${String(p.category)}|${m[1]}`;
          installments.set(key, { due: (p.amountDue as number) ?? (p.amount_due as number) ?? 0, paid: (p.amountPaid as number) ?? (p.amount_paid as number) ?? 0 });
        } else {
          registrationInserts.push((p.amountPaid as number) ?? 0);
        }
      } else if (entry.entity === "parent") {
        parents.add(String(p.phone ?? p.displayName ?? entry.id));
      } else if (entry.entity === "student") {
        students.add(String(p.displayName ?? p.id ?? entry.id));
      }
    },
  };
}

/* ── The harness ─────────────────────────────────────────────────────── */

function makeStubDetector(online: boolean) {
  return {
    start() { /* noop — the stub */ },
    stop() { /* noop — the stub */ },
    subscribe() { return () => { /* noop — the stub */ }; },
    getState: () => ({ navigatorOnline: online, probeOk: online, online, changedAt: new Date().toISOString() }),
    probe: async () => online,
  };
}

function buildEngine(): { engine: ImportEngine; storage: RepositoryStorageAdapter } {
  const storage = new RepositoryStorageAdapter({
    parents: mockParentRepository,
    students: mockStudentRepository,
    ledger: mockLedgerRepository,
    payments: mockPaymentRepository,
    installments: mockInstallmentRepository,
    tenantId: TENANT,
    actorId: ACTOR,
    actorName: "Workstation Prover",
    conflictReviews: mockRepositories.paymentConflictReviews,
  });
  const engine = new ImportEngine({
    storage,
    auditSink: { async logAction() { /* no-op — the audit lane is not under test */ } },
  });
  return { engine, storage };
}

/** The store's tuition rows for one student, tranche-ordered. */
function storeSchedule(studentName: string): Installment[] {
  const student = store.students.find(
    (s) => s.displayName === studentName || `${s.firstName} ${s.lastName}` === studentName,
  );
  expect(student, `student ${studentName} must exist`).toBeDefined();
  return store.installments
    .filter((i) => i.studentId === student!.id && i.category === "tuition")
    .sort((a, b) => (a.trancheNumber ?? 0) - (b.trancheNumber ?? 0));
}

/** The canonical server identity key (label-derivable tranches only — T1+). */
function identityKeyOf(row: { parentId: string | null; studentId: string | null; category: string; trancheNumber?: number | null }): string | null {
  if (!row.parentId || !row.studentId || row.trancheNumber == null || row.trancheNumber < 1) return null;
  return `${row.parentId}|${row.studentId}|${row.category}|${row.trancheNumber}`;
}

/** The queue's LAST installment payload per identity (its final word per tranche). */
async function lastQueuedInstallments(service: SyncService): Promise<Map<string, { due: number; paid: number }>> {
  const queued = await service.getStore().listAll();
  const last = new Map<string, { due: number; paid: number }>();
  for (const e of queued) {
    if (e.entity !== "installment") continue;
    const p = (e.payload ?? {}) as Record<string, unknown>;
    const m = /Tranche\s+(\d+)/.exec(String(p.label ?? ""));
    if (!m) continue;
    const key = `${String(p.parentId)}|${String(p.studentId)}|${String(p.category)}|${m[1]}`;
    last.set(key, { due: (p.amountDue as number) ?? 0, paid: (p.amountPaid as number) ?? 0 }); // listAll returns primary-key (insertion) order — later entries win
  }
  return last;
}

describe("T-640 workstation — backup/restore + repeated-sync queued-snapshot proof (SYNC-305)", () => {
  const server = makeRecordingServer();
  let service: SyncService | null = null;
  let olderBackupId = "";
  let w1: Uint8Array;
  let w2: Uint8Array;

  /** The service options (the t-300 convention — a builder function so the
   * constructor-only onlineDetector override type-checks). */
  function workstationServiceOptions() {
    return {
      tenantId: () => TENANT,
      actorId: () => ACTOR,
      isSupabaseConfigured: () => true,
      isMockMode: () => false,
      push: (entry: SyncQueueEntry) => server.push(entry),
      autoStart: false,
      onlineDetector: makeStubDetector(true) as unknown as ConstructorParameters<typeof SyncService>[0]["onlineDetector"],
    };
  }

  /** Import + enqueue through the EXACT production seam (the modal's path, no React). */
  const importAndEnqueue = async (bytes: Uint8Array, fileName: string): Promise<void> => {
    const { engine, storage } = buildEngine();
    const ctx = await engine.importFile(bytes, fileName, { dryRun: false, source: { user: ACTOR } });
    expect(ctx.stats.rowsRejected).toBe(0);
    const batchInputs = await buildImportSyncBatchInputs(storage, ctx.runId, fileName);
    expect(batchInputs.length).toBeGreaterThan(0);
    if (!service) {
      service = initialiseSyncService(workstationServiceOptions());
      // start() initialises the IndexedDB queue store (autoStart:false —
      // no poll timers, no immediate drain; the drains are explicit).
      await service.start();
    }
    await service.enqueueBatch(batchInputs);
  };

  const drainRepeatedly = async (times = 6): Promise<void> => {
    for (let i = 0; i < times; i++) await service!.syncNow();
  };

  /** The SYNC-305 core assertion: the queue's final word per tranche == the STORE. */
  const expectQueueMatchesStore = async (): Promise<void> => {
    const last = await lastQueuedInstallments(service!);
    for (const row of [...storeSchedule("AMRANI Karim"), ...storeSchedule("BELKACIM Lina")]) {
      const key = identityKeyOf(row);
      if (key == null) continue; // the FI/T0 row: no label-derivable server identity (pre-existing RPC characteristic)
      const queued = last.get(key);
      expect(queued, `a queued payload for ${key}`).toBeDefined();
      expect(queued!.paid, `the queue's LAST payload for ${key} must be the stored (refreshed) amount`).toBe(row.amountPaid);
      expect(queued!.due, `the queue's LAST due for ${key}`).toBe(row.amountDue);
    }
  };

  beforeAll(async () => {
    // The empty workstation database: every CRM + financial collection of
    // the shared store is cleared (the empty-state suite's convention).
    store.parents = [];
    store.students = [];
    store.payments = [];
    store.installments = [];
    store.ledger = [];
    store.audit = [];
    // The 2026-2027 academic year (the PG harness seeds its year the same
    // way) — the current anchors (Sept 2026..Mar 2027) fall outside the
    // store's stale seeded calendar (ends 2026-06-30) and the T-641
    // coverage refresh fails closed on unknown years without it.
    if (!store.academicYears.some((ay) => ay.code === "2026-2027")) {
      store.academicYears.push({
        id: "ay-2026-2027",
        tenantId: store.academicYears[0]?.tenantId ?? "default",
        code: "2026-2027",
        label: "Année scolaire 2026-2027",
        startDate: "2026-09-01",
        endDate: "2027-06-30",
        termStructure: "trimester",
        isCurrent: true,
        isArchived: false,
      } as (typeof store.academicYears)[number]);
      store.notifyAcademicYears();
    }
    store.notifyParents();
    store.notifyStudents();
    store.notifyPayments();
    store.notifyInstallments();
    store.notifyLedger();

    w1 = await buildWorkbook(V1);
    w2 = await buildWorkbook(V2);
    setBackupPassphrase("phrase-t640-workstation");
  }, TEST_TIMEOUT_MS);

  afterEach(() => {
    store.disarmStaging();
    clearRestoredFromMarker();
  });

  afterAll(async () => {
    _resetSyncServiceForTests();
    await _resetSyncQueueStoreForTests();
    setBackupPassphrase(null);
  });

  it("phase 1 — the v1 import lands the hand oracle and queues consistent snapshots; the OLDER backup is taken", async () => {
    await importAndEnqueue(w1, "etat-v1.xlsx");

    // The STORE matches the INDEPENDENT hand oracle for BOTH students.
    const karim = handOracle("CE1", 145_000, [25_000, 40_000]);
    expect(storeSchedule("AMRANI Karim").map((r) => [r.trancheNumber, r.amountDue, r.amountPaid]))
      .toEqual(karim.map((t) => [t.tranche, t.due, t.paid]));
    const lina = handOracle("1AAM", 180_000, [25_000, 30_000]);
    expect(storeSchedule("BELKACIM Lina").map((r) => [r.trancheNumber, r.amountDue, r.amountPaid]))
      .toEqual(lina.map((t) => [t.tranche, t.due, t.paid]));
    // Aggregates (fully receipt-independent): Σ paid == Σ receipts.
    expect(storeSchedule("AMRANI Karim").reduce((s, r) => s + r.amountPaid, 0)).toBe(65_000);
    expect(storeSchedule("BELKACIM Lina").reduce((s, r) => s + r.amountPaid, 0)).toBe(55_000);
    // Three receipts landed with their deterministic IMP- numbers.
    expect(store.payments.filter((p) => p.receiptNumber?.startsWith("IMP-")).length).toBe(4);

    // A fresh import has no refresh — workbook == store, so the queue's
    // snapshots are consistent from the start.
    await expectQueueMatchesStore();

    // The OLDER backup (the v1-era state) — the mandate's restore source.
    const backup = await runBackup(mockRepositories, ACTOR, "Workstation Prover");
    expect(backup.ok).toBe(true);
    if (backup.ok) olderBackupId = backup.value.id;
  }, TEST_TIMEOUT_MS);

  it("phase 2 — the v2 import refreshes the stored coverage (T-641) and the queue carries the REFRESHED snapshots (SYNC-305)", async () => {
    await importAndEnqueue(w2, "etat-v2.xlsx");

    // The STORE: AMRANI's T1 coverage refreshed 40 000 → 80 000 by the
    // canonical waterfall over the persisted receipts; BELKACIM unchanged.
    expect(storeSchedule("AMRANI Karim").map((r) => [r.trancheNumber, r.amountPaid])).toEqual([
      [0, 25_000], [1, 80_000], [2, 0],
    ]);
    expect(storeSchedule("BELKACIM Lina").map((r) => [r.trancheNumber, r.amountPaid])).toEqual([
      [0, 25_000], [1, 30_000], [2, 0],
    ]);
    // Σ paid == Σ receipts (105 000 = 25 000 + 40 000 + 40 000).
    expect(storeSchedule("AMRANI Karim").reduce((s, r) => s + r.amountPaid, 0)).toBe(105_000);

    // The queue's last word per tranche == the refreshed STORE.
    await expectQueueMatchesStore();
  }, TEST_TIMEOUT_MS);

  it("phase 3 — the OLDER subset workbook (after the newer) computes lower amounts; the queue's last word STAYS the store's", async () => {
    await importAndEnqueue(w1, "etat-v1-older.xlsx");

    // The STORE never reduces settlement (T-641: persisted receipts only)
    // — AMRANI's T1 stays 80 000 despite the older workbook's 40 000 cell.
    expect(storeSchedule("AMRANI Karim").map((r) => [r.trancheNumber, r.amountPaid])).toEqual([
      [0, 25_000], [1, 80_000], [2, 0],
    ]);

    // THE SYNC-305 RECONCILIATION: the older workbook's own derived
    // snapshot (T1 = 40 000) is in the queue — but the queue's LAST word
    // per tranche must be the mismatch-triggered refresh's STORE snapshot
    // (80 000). RED before the fix: the last queued T1 payload was the
    // older workbook's 40 000.
    await expectQueueMatchesStore();

    // And the refreshed snapshot EXISTS — the queue's T1 history for
    // AMRANI contains BOTH amounts, with the store's last.
    const queued = await service!.getStore().listAll();
    const karimT1 = storeSchedule("AMRANI Karim")[1];
    const key = identityKeyOf(karimT1)!;
    const t1Payloads = queued
      .filter((e) => e.entity === "installment")
      .map((e) => {
        const p = (e.payload ?? {}) as Record<string, unknown>;
        const m = /Tranche\s+(\d+)/.exec(String(p.label ?? ""));
        return m ? { key: `${String(p.parentId)}|${String(p.studentId)}|${String(p.category)}|${m[1]}`, paid: (p.amountPaid as number) ?? 0 } : null;
      })
      .filter((x): x is { key: string; paid: number } => x !== null && x.key === key);
    expect(t1Payloads.map((x) => x.paid)).toContain(80_000);
    expect(t1Payloads[t1Payloads.length - 1].paid).toBe(80_000);
    // The per-batch identity dedup (SYNC-305): exactly ONE queued T1 entry
    // per import run — the refreshed snapshot REPLACED the workbook-derived
    // row in each batch (without the dedup this is 5: two same-identity
    // entries in run 2 AND run 3, whose same-millisecond queue ids order
    // randomly and can make the stale amount the queue's last word).
    expect(t1Payloads.length).toBe(3);
  }, TEST_TIMEOUT_MS);

  it("phase 4 — repeated pushes never reduce the server settlement; the server equals the store and the oracle", async () => {
    await drainRepeatedly(6);

    // Every receipt the store holds was pushed, with its exact amount —
    // and the server holds ONE row per receipt (receipt-keyed idempotency).
    const receipts = store.payments.filter((p) => p.receiptNumber?.startsWith("IMP-")) as Payment[];
    expect(receipts.length).toBe(5); // Karim FI/V2/V3 + Lina FI/V2
    for (const p of receipts) {
      const landed = server.payments.get(p.receiptNumber!);
      expect(landed, `receipt ${p.receiptNumber} pushed`).toBeDefined();
      expect(landed!.amount, `receipt ${p.receiptNumber} exact amount`).toBe(p.amount);
    }

    // The server's per-tranche final state == the STORE == the oracle:
    // AMRANI T1 at 80 000 — NEVER the older workbook's 40 000.
    for (const row of [...storeSchedule("AMRANI Karim"), ...storeSchedule("BELKACIM Lina")]) {
      const key = identityKeyOf(row);
      if (key == null) continue;
      const landed = server.installments.get(key);
      expect(landed, `server row for ${key}`).toBeDefined();
      expect(landed!.paid, `server ${key} paid — the settlement is never reduced`).toBe(row.amountPaid);
      expect(landed!.due).toBe(row.amountDue);
    }
    const karimOracle = handOracle("CE1", 145_000, [25_000, 40_000, 40_000]);
    for (const t of karimOracle) {
      if (t.tranche < 1) continue;
      const row = storeSchedule("AMRANI Karim").find((r) => r.trancheNumber === t.tranche)!;
      expect(server.installments.get(identityKeyOf(row)!)!.paid).toBe(t.paid);
    }

    // The queue is fully drained — the repeated drains are no-ops.
    const pending = (await service!.getStore().listAll()).filter((e) => e.status === "pending");
    expect(pending).toHaveLength(0);
  }, TEST_TIMEOUT_MS);

  it("phase 5 — RESTORE the older backup, re-import v2, push repeatedly: exact convergence", async () => {
    expect(olderBackupId).not.toBe("");

    // The restore reverts the operational store to the v1-era state.
    const r = await restore(mockRepositories, olderBackupId, ACTOR, "Workstation Prover");
    expect(r.ok).toBe(true);
    // Production behavior kept: restore ARMS post-restore staging (the
    // existing queue — the T-300 lane) alongside the modal enqueue.
    expect(store.stagingArmed).toBe(true);
    expect(storeSchedule("AMRANI Karim").map((x) => [x.trancheNumber, x.amountPaid])).toEqual([
      [0, 25_000], [1, 40_000], [2, 0],
    ]);
    expect(store.payments.filter((p) => p.receiptNumber?.includes("-V3"))).toHaveLength(0);

    // Re-import the NEWER workbook: the V3 receipt lands again, the
    // coverage refreshes back to 80 000.
    await importAndEnqueue(w2, "etat-v2-reimport.xlsx");
    expect(storeSchedule("AMRANI Karim").map((x) => [x.trancheNumber, x.amountPaid])).toEqual([
      [0, 25_000], [1, 80_000], [2, 0],
    ]);
    expect(store.payments.filter((p) => p.receiptNumber?.includes("-V3")).length).toBe(1);

    // Push REPEATEDLY under BOTH lanes (staged store mutations + the
    // modal enqueue — production post-restore reality).
    await drainRepeatedly(6);

    // Convergence: every receipt exact, one server row per receipt.
    for (const p of store.payments.filter((x) => x.receiptNumber?.startsWith("IMP-")) as Payment[]) {
      const landed = server.payments.get(p.receiptNumber);
      expect(landed, `receipt ${p.receiptNumber} on the server`).toBeDefined();
      expect(landed!.amount).toBe(p.amount);
    }
    // The final server schedule == the refreshed STORE == the oracle.
    for (const row of [...storeSchedule("AMRANI Karim"), ...storeSchedule("BELKACIM Lina")]) {
      const key = identityKeyOf(row);
      if (key == null) continue;
      const landed = server.installments.get(key);
      expect(landed, `server row for ${key}`).toBeDefined();
      expect(landed!.paid, `server ${key} after restore + re-import + repeated pushes`).toBe(row.amountPaid);
      expect(landed!.due).toBe(row.amountDue);
    }
    expect(server.installments.get(identityKeyOf(storeSchedule("AMRANI Karim")[1])!)!.paid).toBe(80_000);
  }, TEST_TIMEOUT_MS);
});
