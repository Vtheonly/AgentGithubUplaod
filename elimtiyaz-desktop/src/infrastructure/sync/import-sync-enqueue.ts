/**
 * buildImportSyncBatchInputs — the mock-mode Excel-import sync-enqueue seam.
 *
 * Extracted VERBATIM from ExcelImportModal's commit path (T-640 workstation
 * continuation, Session 77 / SYNC-305) so the workstation
 * backup/restore/repeated-sync proof drives the EXACT production enqueue
 * loop without mounting React. The modal now calls this helper; its
 * inserted-entity behavior is byte-identical to the old inline loop.
 *
 * SYNC-305 (the reconciliation): the loop's payloads were pure
 * `listInsertedForRun().entities` — WORKBOOK-derived snapshots. When a run
 * lands NEW payments for a student whose schedule already exists, the flush
 * DROPS the already-present tranche rows (cross-run identity dedup) and the
 * repository's `refreshImportCoverage` seam (T-641) re-derives the STORED
 * coverage from PERSISTED receipts — but the queue kept the PRE-REFRESH
 * workbook amounts for those tranches. A later drain (or a drain after
 * restoring an older backup and re-importing) pushed those stale amounts
 * over the refreshed coverage through `upsert_installment_from_import`
 * (amounts are written verbatim from the payload).
 *
 * The seam now appends the run's COVERAGE-REFRESHED schedule snapshots —
 * read back from the canonical repository stream AFTER the refresh (the
 * same store-derived semantics the post-restore staging sink uses) — so
 * the queue's LAST write per tranche is always the refreshed stored state.
 * Stored-tranche correctness and queued-payload correctness are the same
 * thing again. When the storage adapter does not expose the refreshed list
 * (legacy adapters / non-ETAT schemas) the behavior stays byte-identical
 * to the pre-SYNC-305 loop.
 */
import type { StorageRecord } from "../excel/import-engine/storage/storage-adapter";
import type { SyncOperation } from "./sync-types";

/**
 * The entity kinds the import enqueue loop can queue — exactly the kinds
 * `defaultPushHandler` maps to canonical upsert RPCs.
 */
export type ImportSyncEntityKind = "parent" | "student" | "ledger_entry" | "payment" | "installment";

/** One queue batch input — the shape `SyncService.enqueueBatch` accepts. */
export interface ImportSyncBatchInput {
  entity: ImportSyncEntityKind;
  operation: SyncOperation;
  payload: Record<string, unknown>;
  isMock: false;
  sourceFile: string;
  importRunId: string;
}

/**
 * The structural seam the import storage adapter exposes to the queue.
 * Both methods are optional: an adapter without them yields an empty batch
 * (the legacy behavior).
 */
export interface ImportSyncStorage {
  listInsertedForRun?(runId: string): Promise<StorageRecord[]>;
  /**
   * SYNC-305: the run's coverage-refreshed installment snapshots — read
   * from the repository AFTER `refreshImportCoverage` (T-641) re-derived
   * the stored coverage. Optional; absent on adapters without the
   * coverage seam.
   */
  listCoverageRefreshedForRun?(
    runId: string,
  ): Promise<ReadonlyArray<{ kind: "installment"; entity: unknown }>>;
}

/**
 * The canonical server identity of a queued installment payload — the
 * `upsert_installment_from_import` identity-2 lookup: (parent, student,
 * category, tranche-from-label). Null when the label carries no derivable
 * tranche (the FI/T0 registration row — never re-pushed; see the adapter's
 * recording filter).
 */
function installmentIdentity(payload: Record<string, unknown>): string | null {
  const m = /Tranche\s+(\d+)/.exec(String(payload.label ?? ""));
  if (!m) return null;
  const parent = String(payload.parentId ?? payload.parent_id ?? "");
  const student = String(payload.studentId ?? payload.student_id ?? "");
  if (!parent || !student) return null;
  return `${parent}|${student}|${String(payload.category ?? "")}|${m[1]}`;
}

/**
 * Build the mock-mode sync batch for one import run: every resolved
 * inserted entity, then the run's coverage-refreshed schedule snapshots.
 *
 * ORDERING CONTRACT (SYNC-305): a refreshed STORE snapshot REPLACES the
 * same-identity workbook-derived installment inside the SAME batch. Queue
 * ids are minted `sync_<ms>_<random>` — two entries enqueued in the same
 * millisecond order arbitrarily under the queue's primary-key iteration,
 * so "append and hope it sorts later" is not deterministic: without the
 * replacement, the stale workbook amount could be the queue's LAST word
 * (and the server's final state) by random tie-break. With it, the batch
 * carries exactly ONE entry per installment identity — the STORE's
 * post-refresh state — and the queue's last word per tranche is the
 * refreshed coverage by construction. The replacement also keeps a
 * corrected DEVIS (a conflict the refresh deliberately does NOT apply)
 * out of the queue: the workbook's due vector never overwrites the
 * stored obligation through the sync lane (ADR-038).
 */
export async function buildImportSyncBatchInputs(
  storage: ImportSyncStorage,
  runId: string,
  sourceFile: string,
): Promise<ImportSyncBatchInput[]> {
  const batchInputs: ImportSyncBatchInput[] = [];
  const allRecords =
    typeof storage.listInsertedForRun === "function"
      ? await storage.listInsertedForRun(runId)
      : [];
  for (const rec of allRecords) {
    const entities = rec.entities ?? [];
    if (entities.length === 0) continue;
    for (const { kind, entity } of entities) {
      batchInputs.push({
        entity: kind as ImportSyncBatchInput["entity"],
        operation: "insert",
        payload: entity as unknown as Record<string, unknown>,
        isMock: false,
        sourceFile,
        importRunId: runId,
      });
    }
  }
  // SYNC-305: the reconciliation — the refreshed STORE snapshots for every
  // tranche the run's coverage refresh re-derived, REPLACING the
  // same-identity workbook-derived rows (never the workbook's pre-refresh
  // amounts, never its conflicting due vectors).
  const refreshed =
    typeof storage.listCoverageRefreshedForRun === "function"
      ? await storage.listCoverageRefreshedForRun(runId)
      : [];
  if (!refreshed.length) return batchInputs;
  const replacements = new Map<string, Record<string, unknown>>();
  for (const { entity } of refreshed) {
    const payload = entity as unknown as Record<string, unknown>;
    const identity = installmentIdentity(payload);
    if (identity == null) continue;
    // A repeated refresh wins AND moves to its last position, as in remove + append.
    replacements.delete(identity);
    replacements.set(identity, payload);
  }
  if (!replacements.size) return batchInputs;

  // Compact in order without splicing or copying the entire queue per refresh.
  let keep = 0;
  for (const row of batchInputs) {
    const key = row.entity === "installment" ? installmentIdentity(row.payload) : null;
    if (key === null || !replacements.has(key)) batchInputs[keep++] = row;
  }
  batchInputs.length = keep;
  for (const payload of replacements.values()) {
    batchInputs.push({
      entity: "installment",
      operation: "insert",
      payload,
      isMock: false,
      sourceFile,
      importRunId: runId,
    });
  }
  return batchInputs;
}
