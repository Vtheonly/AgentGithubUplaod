import { etatSource, etatReceipt, etatKey, legacyEtatKey } from "../../../../domain/calc/payment/etat-key";
/**
 * Repository-backed storage adapter.
 *
 * Bridges the standalone `ImportEngine` to the project's domain
 * repositories. When the engine calls `upsertRecord()` for an ETAT row,
 * this adapter translates the generic record into `CreateParentInput` +
 * `CreateStudentInput` and delegates to `ParentRepository` +
 * `StudentRepository`. This is the missing link that caused the Excel
 * import to silently lose every imported student (the default
 * `InMemoryAdapter` only stored records in an isolated Map).
 *
 * Design notes:
 *  - The adapter depends only on the repository INTERFACES — it works
 *    equally against the mock layer and the Supabase layer. This keeps
 *    the engine testable without React or Supabase.
 *  - Identity for ETAT rows: NEM (parent phone) first; when NEM is
 *    blank, fall back to tuteur name; when both blank, synthesize a
 *    placeholder parent so the student still imports.
 *  - Re-imports are idempotent: an existing parent (matched by phone)
 *    gets its students upserted rather than duplicated.
 *  - The adapter tracks every row it inserts in this run, so
 *    `listInsertedForRun(runId)` can feed the sync queue.
 */
import type { ImportSchema, ImportRecord, UpsertResult } from "../types";
import type { ImportContext } from "../import-context";
import { objectChecksum } from "../utils/checksum";
import { StorageAdapter, type StorageRecord, type RunAuditEntry, type BatchUpsertRow, type BatchProgressCallback, type RollbackOutcome } from "./storage-adapter";
import { uuid } from "../utils/id";
import { mapResult } from "../../../../core/result";
import type { ParentRepository, StudentRepository, LedgerRepository, PaymentRepository, InstallmentRepository, ImportInstallmentInput } from "../../../../domain/repository/repository";
import type { Parent, CreateParentInput, TransportDestination } from "../../../../domain/model/parent";
import { IMPORTED_BIRTH_DATE_PLACEHOLDER, type CreateStudentInput, type Student } from "../../../../domain/model/student";
import type { LedgerEntry } from "../../../../domain/model/ledger";
import type { Payment, Installment, PaymentCategory, AcademicCycle, CollectPaymentInput } from "../../../../domain/model/payment";
import { createChargeEntry, createPaymentEntry, createAdjustmentEntry } from "../../../../domain/calc/ledger/entries";
import { allocatePaymentToInstallments } from "../../../../domain/calc/payment/waterfall-allocator";
import { mapNiveauCode, resolveGradeFromClasse, isAutisteTrack } from "../mappers/niveau-mapper";
// T-438 (ADR-032): the ER-PMAE seam — the T-414 EntityMatcher interface.
// When provided (ONLY when the experimental flag is ON and the user has
// confirmed proposals), the adapter's parent resolution consults it BEFORE
// the legacy exact-match strategy; absent, the path is byte-identical to
// pre-T-438 (INV-40 / INV-45).
import type { CanonicalEntityRef, EntityMatcher } from "../../import-config/extensions";
import { erImportRowObservationId } from "../er-matcher";
import { splitFullName } from "../mappers/name-splitter";
// T-638 / FIN-115 (ADR-038): the ONE shared ETAT identity + payment-spec
// derivations — the commit path here DELEGATES to them so the dry-run
// conflict preview projects EXACTLY what this adapter will write.
import {
  buildEtatParentInput,
  buildEtatPaymentSpecs,
  buildEtatStudentInput,
  etatAcademicPeriodAnchors,
  etatRealScheduleFor,
  etatSchedulePaymentPool,
  ETAT_SCHEDULE_PAYMENT_CELLS,
  extractEtatPhone,
  findEtatStudentInFamily,
  numOrZero as sharedNumOrZero,
} from "../etat-identity";
import { checkedEtatYear } from "../etat-preflight";
// T-640 (the T-625/T-626 follow-up): the commit-time reconciliation
// verdicts — a pending financial row whose canonical identity already
// exists in the books with a DIFFERENT amount (the workbook's corrected
// or additionally-paid tranche) is surfaced as a plain-French finding +
// a payment_conflict_reviews record, never silently dropped (the
// previous behavior) and never auto-overwritten (ADR-038 contract #5).
import {
  classifyReconciliationAmount,
  makeReconciliationFinding,
  reconciliationEvidenceHash,
  reconciliationFindingKey,
  type ReconciliationFinding,
} from "../reconciliation/commit-reconciliation";
import type {
  PaymentConflictReviewRepository,
} from "../../../../domain/repository/payment-conflict-review-repository";
import {
  mapExcelDestinationToCanonical
} from "../mappers/destination-mapper";
// T-435 (UI-317): the canonical due-date triple — ONE implementation
// (the §6 rule; this file previously hardcoded the same dates inline,
// a parallel implementation that could silently drift from the schedule
// every other surface derives from).
import { getOfficialTuitionDueDates } from "../../../../domain/calc/pricing";
import {
  REAL_TRANSPORT_MATRIX,
  REAL_TUITION_BY_GRADE,
  REAL_FI_BY_GRADE,
  REAL_TUITION_AUTISTE,
  REAL_FI_AUTISTE,
} from "../../../../domain/calc/pricing/school-price-matrix";

export interface RepositoryStorageAdapterDeps {
  readonly parents: ParentRepository;
  readonly students: StudentRepository;
  /** Optional — when provided, the adapter writes charge/payment/adjustment
   * ledger entries for each ETAT row's financial fields. Without a ledger,
   * financial data (DEVIS ANNUEL, DETTES, REMISE, REGLEMENTS) is captured
   * in the import context but not persisted. */
  readonly ledger?: LedgerRepository;
  /**
   * Optional — when provided, the adapter writes a `payments` row for each
   * payment-type ledger entry (FI, V2, v3, T1, T2, T3, PSY1, etc.).
   * Without a payments repo, payment history is captured in the ledger but
   * NOT in the `payments` table — the student payments tab reads from
   * `payments` and would show "no payment history" without this.
   */
  readonly payments?: PaymentRepository;
  /**
   * Optional — when provided, the adapter writes `installments` rows for
   * each tuition tranche (Sept 15 / Dec 15 / Mar 15) and each transport
   * tranche, marking them paid/partial/unpaid according to the imported
   * amounts. Without an installments repo, the installment schedule tab
   * would show "no tranches" even though the payments exist.
   */
  readonly installments?: InstallmentRepository;
  readonly tenantId: string;
  readonly actorId?: string;
  readonly actorName?: string;
  /**
   * PERF-503 (T-417): maximum number of concurrently-running family write
   * tasks during a batch import (default 8 — comfortably under typical
   * browser/Electron per-host HTTP limits while HTTP/2 multiplexing makes
   * Supabase unaffected). 1 = fully sequential (the legacy behavior —
   * useful for deterministic debugging).
   *
   * Concurrency is scoped to INDEPENDENT families: all rows of one family
   * (one parent + its students) are processed strictly in row order inside
   * their own task, so intra-family semantics (parent create-once, sibling
   * identity resolution, duplicate-row update chains) are byte-identical
   * to the sequential importer.
   */
  readonly importConcurrency?: number;
  /**
   * T-438 (the T-414 EntityMatcher seam): an optional matcher carrying
   * HUMAN-CONFIRMED identity bindings (row → existing parent). Constructed
   * exclusively from approved ER-PMAE proposals — never from raw engine
   * output (INV-50). Unset ⇒ the legacy resolution only.
   */
  readonly entityMatcher?: EntityMatcher;
  /**
   * T-439 (IDENT-103): the workbook identity the matcher's binding keys
   * are qualified with (e.g. "xlsx:Suivis clients 2027_2026.xlsx") — the
   * SAME sourceSystem the ER analysis persisted its observations under.
   * The matcher seam builds its source-ref ids through
   * `erImportRowObservationId(rowIndex, entityMatchSourceSystem)`; when
   * absent the LEGACY unqualified id is used (the pre-T-439 shape).
   */
  readonly entityMatchSourceSystem?: string;
  /**
   * T-640: the persisted review lane for surfaced import conflicts — when
   * provided, every `existing_conflict` finding is recorded as a
   * `payment_conflict_reviews` row (origin `import`, resolution `deferred`
   * = « preuves insuffisantes — à réexaminer », with the evidence
   * fingerprint) so the worker finds it in the EXISTING T-638 review
   * workflow instead of only in a report file. The record NEVER modifies
   * a financial row (the 0009 safety contract).
   */
  readonly conflictReviews?: PaymentConflictReviewRepository;
}

/**
 * The kind of domain entity that was resolved for an inserted row.
 * The sync queue dispatcher uses this to route the row to the correct
 * `upsert_*_from_import` RPC (migration 0027).
 */
export type InsertedEntityKind = "parent" | "student" | "ledger_entry" | "payment" | "installment" | "raw";

/**
 * A row inserted during an import run, together with the resolved domain
 * entities (Parent / Student / LedgerEntry / Payment / Installment) that
 * were created or updated.
 *
 * The `record` field preserves the raw ImportRecord (French Excel fields)
 * for audit + reporting. The `entities` field carries the canonical domain
 * objects the sync queue needs to push to Supabase.
 *
 * CRITICAL: the sync queue's `defaultPushHandler` reads fields like
 * `firstName`, `lastName`, `displayName`, `parentId`, `amount`, etc. directly
 * off `payload`. Those fields live on the domain entities (Parent / Student /
 * LedgerEntry / Payment / Installment), NOT on the raw ImportRecord. Without
 * this `entities` field, the sync queue would receive a payload shaped like
 * `{ nom, nem, tuteur, ... }` and every RPC call would fail silently with
 * `p_first_name = undefined`.
 */
export interface InsertedRow {
  readonly id: string;
  readonly schemaName: string;
  readonly runId: string;
  readonly record: ImportRecord;
  readonly identity: Record<string, string | number>;
  readonly checksum: string;
  readonly insertedAt: string;
  /** Resolved domain entities for the sync queue. May be empty for non-ETAT schemas. */
  readonly entities: ReadonlyArray<{ kind: InsertedEntityKind; entity: Parent | Student | LedgerEntry | Payment | Installment }>;
}

function formatErrorMessage(err: unknown): string {
  if (!err) return "Unknown error";
  if (typeof err === "string") return err;
  if (typeof err === "object") {
    const obj = err as Record<string, unknown>;
    let msg = "";
    if (typeof obj.message === "string" && obj.message && obj.message !== "[object Object]") {
      msg = obj.message;
    } else if (typeof obj.userMessage === "string" && obj.userMessage) {
      msg = obj.userMessage;
    }
    if (obj.cause && typeof obj.cause === "object") {
      const causeStr = formatErrorMessage(obj.cause);
      if (causeStr && causeStr !== msg && causeStr !== "[object Object]") {
        msg = msg ? `${msg} (${causeStr})` : causeStr;
      }
    } else if (obj.details && typeof obj.details === "string") {
      msg = msg ? `${msg} — ${obj.details}` : obj.details;
    } else if (obj.hint && typeof obj.hint === "string") {
      msg = msg ? `${msg} — ${obj.hint}` : obj.hint;
    }
    if (msg) return msg;
    try {
      const json = JSON.stringify(err);
      if (json && json !== "{}") return json;
    } catch {
      /* ignore */
    }
  }
  return String(err);
}

export class RepositoryStorageAdapter extends StorageAdapter {
  private readonly deps: RepositoryStorageAdapterDeps;
  private readonly rowsByRun: Map<string, InsertedRow[]> = new Map();
  private readonly runs: Map<string, RunAuditEntry> = new Map();
  /**
   * SYNC-305 (T-640 workstation continuation, Session 77): per-run
   * snapshots of the schedules the flush's coverage refresh re-derived —
   * read back from the canonical repository stream so the sync queue can
   * carry the STORE state (never the workbook's pre-refresh amounts).
   */
  private readonly coverageRefreshedByRun = new Map<string, Array<{ kind: "installment"; entity: Installment }>>();
  private initialized = false;
  /** The runId of the import currently in progress — used to tag errors. */
  private currentRunId: string | null = null;
  /** PERF-503 (T-417): bounded-concurrency limit for batch writes. */
  private readonly importConcurrency: number;

  /**
   * BULK IMPORT SPEED FIX: Batch buffers for deferred bulk writes.
   *
   * Instead of writing each ledger entry / payment / installment one-by-one
   * (18,000 RPC calls for a 390-row workbook), we collect them in these
   * buffers during `upsertEtatRecord`, then flush them all at once in
   * `commitTransaction` using the bulk methods (`bulkAppend`, `bulkCollect`,
   * `bulkImportInstallments`). This turns 18,000 RPCs into ~3 INSERT calls.
   */
  private pendingLedgerEntries: LedgerEntry[] = [];
  private pendingPayments: Array<{ input: CollectPaymentInput; collectedBy: string }> = [];
  private pendingInstallments: ImportInstallmentInput[] = [];
  /**
   * VAULT §14.02 — atomicity compensation log: parent/student ids CREATED
   * during the current run. If the run fails, `rollbackTransaction`
   * compensates by deleting them (students first, then parents) so NO
   * partial import ever persists. Previously parents/students were written
   * row-by-row immediately and a later failure left them orphaned.
   */
  private createdStudentIds: string[] = [];
  private createdParentIds: string[] = [];
  /** Progress callback — called after each row is processed. */
  progressCallback: ((processed: number, total: number, currentRow: string) => void) | null = null;
  /**
   * T-640 — the reconciliation state of the CURRENT run: the surfaced
   * conflicts (same identity, different amount), the human labels for
   * every buffered financial identity (family + student names for the
   * plain-French messages — never raw ids in clerk-facing text), the
   * idempotent no-op count and any review-record save failures.
   */
  private reconciliationFindings: ReconciliationFinding[] = [];
  private reconciliationExistingSame = 0;
  private readonly reconciliationLabels = new Map<
    string,
    { parentLabel: string; studentLabel: string | null }
  >();
  private reconciliationReviewFailures: string[] = [];

  constructor(deps: RepositoryStorageAdapterDeps) {
    super();
    this.deps = deps;
    this.importConcurrency = Math.max(1, Math.floor(deps.importConcurrency ?? 8));
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
  }

  /** IMPORT-114 (T-420): the outcome of the last rollback — surfaced by the
   * engine so a partial compensation is never silent. */
  private lastRollbackOutcome: RollbackOutcome | null = null;

  private etatYearId: string | null = null;

  /** T-660: the validated ETAT anchor the engine passed to
   * `beginTransaction` — today's clock for the current period, the period's
   * own 1 September for an explicitly confirmed historical posting. Null
   * until the transaction begins (dry-run previews keep the wall clock). */
  private etatAnchorDate: Date | null = null;

  async beginTransaction(validatedEtatDate?: Date): Promise<void> {
    // Only the explicit period validated by the engine may seed provenance.
    // Never infer an academic year from a receipt or its collection date.
    this.etatYearId = null;
    this.etatAnchorDate = validatedEtatDate ?? null;
    const installments = this.deps.installments;
    if (validatedEtatDate && installments?.resolveImportAcademicYearId) {
      this.etatYearId = await checkedEtatYear(
        date => installments.resolveImportAcademicYearId!(date), validatedEtatDate,
      );
    }
    // Clear the batch buffers + the compensation log at the start of a run.
    this.pendingLedgerEntries = [];
    this.pendingPayments = [];
    this.pendingInstallments = [];
    this.createdStudentIds = [];
    this.createdParentIds = [];
    this.lastRollbackOutcome = null;
    // T-640: the reconciliation state is per-run.
    this.reconciliationFindings = [];
    this.reconciliationExistingSame = 0;
    this.reconciliationLabels.clear();
    this.reconciliationReviewFailures = [];
  }

  async commitTransaction(): Promise<void> {
    // BULK IMPORT SPEED FIX: Flush all pending writes in bulk.
    await this.flushPendingBatches();
    // T-640: record the surfaced reconciliation conflicts in the EXISTING
    // review workflow (payment_conflict_reviews, origin `import`) so the
    // worker finds them in-app — not only in a report file. Resolution
    // `deferred` = « preuves insuffisantes — à réexaminer »: the honest
    // state for a same-identity-different-amount pair the DATA alone
    // cannot adjudicate (correction vs additional payment). The record
    // NEVER modifies a financial row (the 0009 safety contract); a save
    // failure is counted and surfaced as its own warning — the landed
    // import is NOT rolled back for it (the books are correct; only the
    // review reminder failed to persist).
    if (this.reconciliationFindings.length > 0 && this.deps.conflictReviews) {
      for (const finding of this.reconciliationFindings) {
        try {
          const saved = await this.deps.conflictReviews.saveReview({
            tenantId: this.deps.tenantId,
            findingKey: reconciliationFindingKey(finding),
            origin: "import",
            conflictClass: "conflicting_information",
            resolution: "deferred",
            evidenceHash: reconciliationEvidenceHash(finding),
            paymentIds: [],
            note: finding.message,
            resolvedBy: this.deps.actorId ?? null,
            resolvedByName: this.deps.actorName ?? null,
          });
          if (!saved.ok) {
            this.reconciliationReviewFailures.push(finding.message);
          }
        } catch {
          this.reconciliationReviewFailures.push(finding.message);
        }
      }
    }
    // The run succeeded — the created parents/students are now permanent.
    this.createdStudentIds = [];
    this.createdParentIds = [];
  }

  /**
   * T-640 — the conflicts the LAST commitTransaction classified (same
   * canonical identity, different amount: the workbook's corrected or
   * additionally-paid tranches). Read by the engine AFTER the commit so
   * each finding becomes an import warning in plain French (and rides
   * the JSON/Excel reports + the run audit).
   */
  getReconciliationFindings(): readonly ReconciliationFinding[] {
    return [...this.reconciliationFindings];
  }

  /** T-640 — how many dropped rows were the documented idempotent no-op. */
  getReconciliationExistingSameCount(): number {
    return this.reconciliationExistingSame;
  }

  /**
   * T-640 — the French messages whose review record could not be saved
   * (the surfaced warning is still delivered; only the in-app reminder
   * failed). Surfaced by the engine as their own warnings.
   */
  getReconciliationReviewFailures(): readonly string[] {
    return [...this.reconciliationReviewFailures];
  }

  /**
   * Flush all pending ledger entries, payments, and installments using
   * the bulk methods. Called once at the end of the import (in
   * `commitTransaction`). This is the key optimization that turns
   * 18,000 individual RPC calls into ~3 bulk INSERT calls.
   *
   * FIX (silent data loss): bulk flush failures were previously swallowed
   * with `console.warn` and the import still reported SUCCESS — financial
   * data (ledger entries / payments / installments) could silently vanish.
   * Since the pipeline is documented as atomic ("BEGIN…COMMIT — tout réussit
   * ou tout échoue"), a flush failure now FAILS the import with a clear
   * message so the user knows nothing was silently dropped.
   *
   * T-421 (IMPORT-116 — re-import idempotency): all three pending streams
   * are now preflighted against the DATABASE (not a cache): the ledger
   * against `listImportLedgerSourceKeys()` (∪ the observe() cache keys —
   * the legacy IMPORT-107 fast path), the payments against
   * `listImportPaymentNumbers()`, the installments against
   * `listImportInstallmentIdentities()`. Live-proven 2026-09-27:
   * PostgREST's `ignoreDuplicates: true` only arbitrates the PRIMARY KEY,
   * so cross-run conflicts on the financial identity constraints raise
   * 23505 — the DB-level "ON CONFLICT guard" the IMPORT-107 comments
   * promised does not exist on the wire. The preflight is what makes a
   * re-import of an already-imported workbook a clean NO-OP.
   *
   * T-421 (IMPORT-117): the installments Result is now HONORED (the third
   * 409 of the 23:00:40 failure was awaited and dropped — the ledger and
   * payments legs checked their Results, the installments leg did not).
   *
   * T-421 (IMPORT-118 — honest partial-state reporting): each bulk method
   * reports its per-chunk LANDED count through the WithProgress variants;
   * the failure message states exactly what is already on disk instead of
   * the previous (false, live-disproven) "le lot a été annulé (aucune
   * écriture partielle)" — chunks are independently committed and the
   * financial tables are not client-deletable.
   */
  private async flushPendingBatches(): Promise<void> {
    const failures: string[] = [];
    // T-421 (IMPORT-118): the per-table landed-row accounting.
    let ledgerLanded = 0;
    let paymentsLanded = 0;
    let installmentsLanded = 0;

    // T-421 (IMPORT-116): the DB-based cross-run preflight sets. All three
    // reads run in parallel. FAIL-CLOSED: an unreadable preflight (statement
    // timeout under load — live-proven 01:12 during the 01:00 scheduled
    // backup, where the first version's degrade-to-partial fallback filtered
    // only page 1 and walked the rest into the 23505) ABORTS the flush
    // BEFORE any write — writing blind against a database we could not read
    // is exactly the silent-corruption class this contract forbids.
    let dbLedgerKeys: Set<string>;
    let existingPaymentNumbers: Set<string>;
    let existingInstallmentIdentities: Set<string>;
    // T-640: the AMOUNT twins of the three preflight reads — when the
    // repository exposes them, every identity the filter drops is
    // CLASSIFIED (same amount = the documented no-op; different amount =
    // a conflict to surface in French + record for review). A MISSING
    // twin (the legacy pre-T-640 contract) keeps the identity-only
    // behavior. A FAILING twin aborts the flush exactly like its key
    // twin (fail-closed — proceeding without the amounts would silently
    // resurrect the drop-without-verdict defect this preflight closes).
    let ledgerAmounts: Map<string, number> | null = null;
    let paymentAmounts: Map<string, number> | null = null;
    let installmentAmounts: Map<string, { amountDue: number; amountPaid: number }> | null = null;
    try {
      [dbLedgerKeys, existingPaymentNumbers, existingInstallmentIdentities] =
        await Promise.all([
          typeof this.deps.ledger?.listImportLedgerSourceKeys === "function"
            ? this.deps.ledger.listImportLedgerSourceKeys()
            : Promise.resolve(new Set<string>()),
          typeof this.deps.payments?.listImportPaymentNumbers === "function"
            ? this.deps.payments.listImportPaymentNumbers()
            : Promise.resolve(new Set<string>()),
          typeof this.deps.installments?.listImportInstallmentIdentities === "function"
            ? this.deps.installments.listImportInstallmentIdentities()
            : Promise.resolve(new Set<string>()),
        ]);
      [ledgerAmounts, paymentAmounts, installmentAmounts] = await Promise.all([
        typeof this.deps.ledger?.listImportLedgerSourceAmounts === "function"
          ? this.deps.ledger.listImportLedgerSourceAmounts()
          : Promise.resolve(null),
        typeof this.deps.payments?.listImportPaymentAmounts === "function"
          ? this.deps.payments.listImportPaymentAmounts()
          : Promise.resolve(null),
        typeof this.deps.installments?.listImportInstallmentAmounts === "function"
          ? this.deps.installments.listImportInstallmentAmounts()
          : Promise.resolve(null),
      ]);
    } catch (e) {
      throw new Error(
        `Échec de la vérification préalable (preflight) — ${e instanceof Error ? e.message : String(e)}. ` +
          "AUCUNE écriture financière n'a été tentée (l'état de la base est intact). L'import a été annulé — " +
          "relancez-le dans quelques minutes.",
      );
    }
    // The ledger preflight unions the DB keys with the in-process cache
    // keys (the legacy IMPORT-107 filter) — the cache may hold rows a
    // concurrent writer in THIS process just added.
    const existingLedgerKeys = new Set<string>([
      ...dbLedgerKeys,
      ...this.collectExistingImportLedgerKeys(),
    ]);

    // T-439 (DATA-055): the pending installments' year-scoped preflight
    // keys. The 0129 identity index keys by COALESCE(academic_year_id,
    // zero-uuid) — the preflight key must carry the SAME year component
    // or the filter is wrong in BOTH directions: a re-import of the same
    // workbook must still be a no-op (same year → same key), while a
    // NEXT-YEAR workbook's tranches for a continuing student (a
    // DIFFERENT obligation) must NOT be dropped as duplicates — the old
    // year-blind key silently ate every new-year tranche at the next
    // academic-year transition. The year resolves through the SAME
    // repository resolver the write path stamps with
    // (`resolveImportAcademicYearId`); a repository without the resolver
    // (the pre-T-439 contract) falls back to the LEGACY year-blind key,
    // matching its own year-blind identity listing.
    const installmentYearResolver =
      typeof this.deps.installments?.resolveImportAcademicYearId === "function"
        ? this.deps.installments.resolveImportAcademicYearId.bind(this.deps.installments)
        : null;
    const installmentYearByDueDate = new Map<string, string | null>();
    /**
     * The year component of a pending row's preflight key. Returns
     * `undefined` (NOT null) when the repository carries no resolver —
     * the LEGACY year-blind-key marker; `null` = resolved to no year
     * (the COALESCE zero-uuid group).
     */
    const installmentYearForKey = async (dueDate: string): Promise<string | null | undefined> => {
      if (!installmentYearResolver) return undefined;
      if (!installmentYearByDueDate.has(dueDate)) {
        installmentYearByDueDate.set(dueDate, await installmentYearResolver(dueDate));
      }
      return installmentYearByDueDate.get(dueDate) ?? null;
    };

    // Never create a parallel receipt when a legacy record lacks a verified period.
    const scoped = new Set<string>();
    for (const key of [...existingLedgerKeys, ...existingPaymentNumbers]) {
      const base = legacyEtatKey(key);
      if (base !== key) scoped.add(base);
    }
    const ambiguous = (key: string, existing: Set<string>) => {
      const legacy = legacyEtatKey(key);
      return legacy !== key ? existing.has(legacy) : scoped.has(key);
    };
    if (this.pendingLedgerEntries.some(e => ambiguous(`${e.sourceType}|${e.sourceId}`, existingLedgerKeys)) ||
        this.pendingPayments.some(p => ambiguous(p.input.receiptNumber ?? "", existingPaymentNumbers))) {
      throw new Error("Une écriture antérieure ne précise pas l’année scolaire. Vérifiez son année avant de reprendre.");
    }

    // Flush ledger entries.
    if (this.pendingLedgerEntries.length > 0 && this.deps.ledger) {
      // IMPORT-107 (re-import idempotency): the canonical identity of an
      // imported ledger entry is (tenant, source_type, source_id) — the
      // migration-0027 `upsert_ledger_entry_from_import` contract, enforced
      // live by the `ledger_entries_source_uidx` unique index. Dedupe the
      // pending batch against the CURRENT database state first so a
      // re-import of the same file is a no-op.
      let newLedgerEntries = this.pendingLedgerEntries.filter(
        (e) => e.sourceType == null || e.sourceId == null || !existingLedgerKeys.has(`${e.sourceType}|${e.sourceId}`),
      );
      // T-640: classify every DROPPED ledger row against the registered
      // amount — the silently-swallowed corrected workbook version is the
      // defect this closes. Payment-type entries are ALSO carried by the
      // payments stream (same cell, same amount); to keep ONE French
      // message per changed fact, the payment stream is the primary
      // reporter and only NON-payment entries (the charges: DEVIS_ANNUEL,
      // DETTES, …) report here.
      for (const e of this.pendingLedgerEntries) {
        if (e.sourceType == null || e.sourceId == null) continue;
        const key = `${e.sourceType}|${e.sourceId}`;
        if (!existingLedgerKeys.has(key)) continue;
        if (e.type === "payment") continue; // the payments stream reports it
        if (!ledgerAmounts) continue; // the legacy contract — no verdict (byte-identical drop)
        const verdict = classifyReconciliationAmount(e.amount, ledgerAmounts.get(key));
        if (verdict === "existing_conflict") {
          const labels = this.reconciliationLabels.get(key);
          this.reconciliationFindings.push(
            makeReconciliationFinding({
              stream: "ledger",
              identityKey: key,
              label: e.description || "Écriture du classeur",
              parentLabel: labels?.parentLabel ?? "Famille concernée",
              studentLabel: labels?.studentLabel ?? null,
              incomingAmount: e.amount,
              registeredAmount: ledgerAmounts.get(key) ?? 0,
            }),
          );
        } else if (verdict === "existing_same") {
          this.reconciliationExistingSame++;
        }
      }
      // T-420 (IMPORT-115, 2026-09-27): WITHIN-BATCH dedup — the same
      // workbook can carry TWO rows for the same student (the real
      // 2027-2026.xlsx has two same-family same-name pairs: the second row
      // UPDATES the first's student per IMPORT-109, and BOTH rows' financial
      // entries are buffered with the SAME `${studentId}:${field}`
      // sourceIds). PostgreSQL's `ON CONFLICT DO NOTHING` — the wire form
      // bulkAppend uses — can NOT suppress duplicates WITHIN one INSERT
      // statement: the chunk carrying both copies dies with `duplicate key
      // value violates unique constraint "ledger_entries_source_uidx"`
      // (live-proven: the deterministic 2,000/1,500/4,000 truncation —
      // chunks 1-4 landed, chunk 5 failed, and the pre-T-420 fallbacks
      // swallowed the error into the issue-#20 "everyone fully paid"
      // state). FIRST WINS — the exact semantics the DB would produce
      // chunk-by-chunk, and what the cross-batch dedup above already
      // implements for re-imports.
      const seenLedgerKeys = new Set<string>();
      newLedgerEntries = newLedgerEntries.filter((e) => {
        if (e.sourceType == null || e.sourceId == null) return true;
        const key = `${e.sourceType}|${e.sourceId}`;
        if (seenLedgerKeys.has(key)) return false;
        seenLedgerKeys.add(key);
        return true;
      });
      if (newLedgerEntries.length > 0) {
        this.preserveFinancialLinks();
        try {
          const result =
            typeof this.deps.ledger.bulkAppendWithProgress === "function"
              ? await this.deps.ledger.bulkAppendWithProgress(newLedgerEntries, (landed) => {
                  ledgerLanded = landed;
                })
              : typeof this.deps.ledger.bulkAppend === "function"
                ? await this.deps.ledger.bulkAppend(newLedgerEntries)
                : await this.deps.ledger.appendMany(newLedgerEntries);
          // A silent Err here would resurrect the exact silent-partial-
          // application defect the atomic contract forbids (the same
          // T-012 fix applied to bulkCollect) — honour the Result.
          if (result && result.ok === false) {
            failures.push(
              `écritures du journal (${newLedgerEntries.length}): ${result.error?.message ?? "erreur inconnue"}`,
            );
          } else if (result && result.ok) {
            ledgerLanded = result.value.length;
          }
        } catch (e) {
          failures.push(
            `écritures du journal (${newLedgerEntries.length}): ${e instanceof Error ? e.message : String(e)}`,
          );
        }
      }
      this.pendingLedgerEntries = [];
    }
    // T-661: never start a dependent stream after a failed or uncertain write.
    // Retry reconciles any durable chunks with the preserved family links.
    // T-640 (hoisted): the students whose NEW payments are landing in this
    // flush — their tranche schedule legitimately re-pools (the waterfall
    // redistributes the richer pool), so the installment stream must NOT
    // report the schedule shift as a workbook conflict: the money and the
    // ledger AGREE with the workbook. Only a tranche change WITHOUT new
    // landed payments (a pure schedule/amountDue change, or a non-landing
    // conflicting cell) is a finding.
    const newlyPaidStudentIds = new Set<string>();
    if (failures.length === 0 && this.pendingPayments.length > 0 && this.deps.payments) {
      try {
        // T-421 (IMPORT-116): CROSS-RUN dedup — imported payment rows carry
        // the deterministic receiptNumber `IMP-{studentId}-{field}` (the
        // (tenant_id, payment_number) unique constraint's value for imports).
        // Payments previously had NO cross-run filter at all: a re-import
        // died on its very first all-conflicting chunk (live-proven 23505 —
        // `ignoreDuplicates` arbitrates only the primary key).
        const seenReceipts = new Set<string>();
        const newPendingPayments = this.pendingPayments.filter(({ input }) => {
          const receipt = input.receiptNumber ?? null;
          if (receipt == null) return true; // server-allocated number — always new
          if (existingPaymentNumbers.has(receipt)) {
            // T-640: the dropped receipt is CLASSIFIED — the same receipt
            // with a different amount is the corrected/additionally-paid
            // tranche, surfaced as a French finding + a review record
            // (never a silent drop, never an overwrite). Without the
            // amount twin (the legacy contract) the drop stays verdictless
            // — byte-identical to the pre-T-640 behavior.
            if (paymentAmounts) {
              const verdict = classifyReconciliationAmount(
                input.amount,
                paymentAmounts.get(receipt),
              );
              if (verdict === "existing_conflict") {
                const labels = this.reconciliationLabels.get(receipt);
                this.reconciliationFindings.push(
                  makeReconciliationFinding({
                    stream: "payment",
                    identityKey: receipt,
                    label: input.notes || "Paiement du classeur",
                    parentLabel: labels?.parentLabel ?? "Famille concernée",
                    studentLabel: labels?.studentLabel ?? null,
                    incomingAmount: input.amount,
                    registeredAmount: paymentAmounts.get(receipt) ?? 0,
                  }),
                );
              } else if (verdict === "existing_same") {
                this.reconciliationExistingSame++;
              }
            }
            return false; // already in the DB
          }
          // T-420 (IMPORT-115): WITHIN-BATCH dedup — the same-name merge
          // rows that duplicate the ledger sourceIds duplicate the
          // receiptNumbers; a chunk carrying both copies dies with an
          // unsuppressible within-statement duplicate-key error
          // (live-proven: the payments truncation at exactly 1,500).
          // FIRST WINS — the DB's own chunk-by-chunk semantics.
          if (seenReceipts.has(receipt)) return false;
          seenReceipts.add(receipt);
          const studentOfReceipt = /^IMP-(.+?)-([A-Z0-9_]+)$/.exec(legacyEtatKey(receipt));
          if (studentOfReceipt && ETAT_SCHEDULE_PAYMENT_CELLS.some(([field]) => field === studentOfReceipt[2])) {
            newlyPaidStudentIds.add(studentOfReceipt[1]);
          }
          return true;
        });
        if (newPendingPayments.length > 0) {
          this.preserveFinancialLinks();
          // T-421: capture the optional method references once so TS narrows
          // them (the `||` typeof guard cannot narrow through the ternary).
          const bulkWithProgress = this.deps.payments.bulkCollectWithProgress;
          const bulkPlain = this.deps.payments.bulkCollect;
          if (typeof bulkWithProgress === "function" || typeof bulkPlain === "function") {
            const bulk =
              typeof bulkWithProgress === "function"
                ? await bulkWithProgress.call(this.deps.payments, newPendingPayments, (landed) => {
                    paymentsLanded = landed;
                  })
                : await bulkPlain!.call(this.deps.payments, newPendingPayments);
            // T-012 (BUSINESS-100): bulkCollect fails fast and returns Err
            // instead of Ok(partial). Honour the Result so the import
            // transaction is canceled — a swallowed Err here would
            // resurrect the exact silent-partial-application defect this
            // contract forbids.
            if (bulk && bulk.ok === false) {
              failures.push(`paiements (${newPendingPayments.length}): ${bulk.error?.message ?? "erreur inconnue"}`);
            } else if (bulk && bulk.ok) {
              paymentsLanded = bulk.value.length;
            }
          } else {
            for (const { input, collectedBy } of newPendingPayments) {
              const result = await this.deps.payments.collect(input, collectedBy);
              if (!result.ok) throw new Error(result.error.message);
              paymentsLanded++;
            }
          }
        }
      } catch (e) {
        failures.push(
          `paiements (${this.pendingPayments.length}): ${e instanceof Error ? e.message : String(e)}`,
        );
      }
      this.pendingPayments = [];
    }
    // T-641: only students with an EXISTING schedule can need a coverage
    // refresh. A mismatch also retries a previously interrupted refresh:
    // all receipts may already exist, so "new this run" alone is unsafe.
    const coverageRefreshStudents = new Set<string>();
    // Flush installments.
    if (failures.length === 0 && this.pendingInstallments.length > 0 && this.deps.installments) {
      try {
        // T-421 (IMPORT-116): CROSS-RUN dedup by the canonical tranche
        // identity — (tenant, parent, student, category, tranche_number,
        // COALESCE(academic_year_id, zero-uuid)), the 0129 YEAR-SCOPED
        // `installments_bulk_import_identity_idx` contract (a PARTIAL
        // index the PostgREST wire cannot arbitrate — live-proven
        // 23505/42P10). Installments previously had NO cross-run filter;
        // T-439 (DATA-055) added the year component so a continuing
        // student's new-year tranches are a DIFFERENT key, not a silent
        // duplicate-drop. WITHIN-BATCH dedup stays first-wins per key.
        const seenTrancheKeys = new Set<string>();
        const newPendingInstallments: typeof this.pendingInstallments = [];
        for (const input of this.pendingInstallments) {
          const yearKey = await installmentYearForKey(input.dueDate);
          const key =
            yearKey === undefined
              ? `${input.parentId}|${input.studentId}|${input.category}|${input.trancheNumber}`
              : `${input.parentId}|${input.studentId}|${input.category}|${input.trancheNumber}|${yearKey ?? ""}`;
          if (existingInstallmentIdentities.has(key)) {
            const current = installmentAmounts?.get(key);
            if (input.studentId && (newlyPaidStudentIds.has(input.studentId) ||
                (current && yearKey != null && current.amountPaid !== input.amountPaid))) {
              coverageRefreshStudents.add(input.studentId);
            }
            // T-640: the dropped tranche is CLASSIFIED. The payment stream
            // already reports a changed PAYMENT cell; the tranche finding
            // adds only what it alone can see — a changed EXPECTED amount
            // (amountDue) or a paid amount no payment finding carries.
            // Without the amount twin (the legacy contract) the drop stays
            // verdictless — byte-identical to the pre-T-640 behavior.
            const registered = installmentAmounts?.get(key);
            if (installmentAmounts) {
              const paidVerdict = classifyReconciliationAmount(input.amountPaid, registered?.amountPaid);
              const dueVerdict = classifyReconciliationAmount(input.amountDue, registered?.amountDue);
              if (paidVerdict === "existing_conflict" || dueVerdict === "existing_conflict") {
                const labels =
                  this.reconciliationLabels.get(key) ??
                  this.reconciliationLabels.get(
                    `${input.parentId}|${input.studentId}|${input.category}|${input.trancheNumber}`,
                  );
                // Skip when the payment stream already reported a changed
                // cell for the SAME student — the waterfall re-pools every
                // tranche of that student, so one changed cell would
                // otherwise emit a burst of tranche copies. ONE message per
                // changed fact; the tranche stream speaks only for facts
                // the payment stream cannot see.
                const studentIdOf = (f: ReconciliationFinding): string | null => {
                  const imp = /^IMP-(.+?)-[A-Z0-9_]+$/.exec(legacyEtatKey(f.identityKey));
                  if (imp) return imp[1];
                  const led = /^bulk_import\|(.+):/.exec(legacyEtatKey(f.identityKey));
                  if (led) return led[1];
                  const parts = f.identityKey.split("|");
                  return parts.length >= 2 ? parts[1] : null;
                };
                const alreadyReportedForThisStudent = this.reconciliationFindings.some(
                  (f) =>
                    (f.stream === "payment" || f.stream === "ledger") &&
                    studentIdOf(f) === input.studentId,
                );
                // T-640: a NEW payment landing for this student re-pools the
                // schedule by design — the ledger agrees with the workbook,
                // so the schedule shift is NOT a conflict. (The tranche
                // view's refresh after additional payments is the registered
                // follow-up lane — the money is correct, the payment landed.)
                const scheduleRePooledByNewPayments =
                  input.studentId != null && newlyPaidStudentIds.has(input.studentId);
                // Older/partial workbooks may omit already-recorded payments.
                // That is not a correction to the authoritative schedule.
                // Actual changed cells still report in the payment lane.
                const coveredByRecordedPayments = !!this.deps.installments?.refreshImportCoverage &&
                  dueVerdict === "existing_same" && registered != null && input.amountPaid <= registered.amountPaid;
                if (!alreadyReportedForThisStudent && !scheduleRePooledByNewPayments && !coveredByRecordedPayments) {
                  this.reconciliationFindings.push(
                    makeReconciliationFinding({
                      stream: "installment",
                      identityKey: key,
                      label: input.label || "Tranche du classeur",
                      parentLabel: labels?.parentLabel ?? "Famille concernée",
                      studentLabel: labels?.studentLabel ?? null,
                      incomingAmount: input.amountPaid,
                      registeredAmount: registered?.amountPaid ?? 0,
                    }),
                  );
                } else {
                  this.reconciliationExistingSame++;
                }
              } else if (paidVerdict === "existing_same" && dueVerdict === "existing_same") {
                this.reconciliationExistingSame++;
              }
            }
            continue; // already in the DB
          }
          // T-420 (IMPORT-115): WITHIN-BATCH dedup. FIRST WINS.
          if (seenTrancheKeys.has(key)) continue;
          seenTrancheKeys.add(key);
          newPendingInstallments.push(input);
        }
        if (newPendingInstallments.length > 0) {
          this.preserveFinancialLinks();
          // T-421: capture the optional method references once so TS narrows
          // them (the `||` typeof guard cannot narrow through the ternary).
          const bulkWithProgress = this.deps.installments.bulkImportInstallmentsWithProgress;
          const bulkPlain = this.deps.installments.bulkImportInstallments;
          if (typeof bulkWithProgress === "function" || typeof bulkPlain === "function") {
            const bulk =
              typeof bulkWithProgress === "function"
                ? await bulkWithProgress.call(this.deps.installments, newPendingInstallments, (landed) => {
                    installmentsLanded = landed;
                  })
                : await bulkPlain!.call(this.deps.installments, newPendingInstallments);
            // T-421 (IMPORT-117): the installments Result is now HONORED.
            // This call site previously awaited the Result and dropped it —
            // the third 409 of the 23:00:40 failure (visible in the
            // browser console) never reached the surfaced error message,
            // and had the other two legs not also failed, the import would
            // have reported SUCCESS with the installments silently missing
            // — the exact silent-partial-application class the atomic
            // contract forbids.
            if (bulk && bulk.ok === false) {
              failures.push(`tranches (${newPendingInstallments.length}): ${bulk.error?.message ?? "erreur inconnue"}`);
            } else if (bulk && bulk.ok) {
              installmentsLanded = bulk.value.length;
            }
          } else {
            for (const input of newPendingInstallments) {
              const result = await this.deps.installments.importInstallment(input);
              if (!result.ok) throw new Error(result.error.message);
              installmentsLanded++;
            }
          }
        }
      } catch (e) {
        failures.push(
          `tranches (${this.pendingInstallments.length}): ${e instanceof Error ? e.message : String(e)}`,
        );
      }
      this.pendingInstallments = [];
    }
    let coverageRefreshAttempted = false;
    // Every financial batch must succeed before refreshing derived coverage.
    // The repository re-reads PERSISTED receipts and obligations; incoming
    // conflicts/removed cells cannot alter these inputs (ADR-038).
    if (failures.length === 0 && this.deps.installments?.refreshImportCoverage) {
      for (const studentId of coverageRefreshStudents) {
        try {
          this.preserveFinancialLinks();
          coverageRefreshAttempted = true;
          const result = await this.deps.installments.refreshImportCoverage(studentId, this.deps.actorId, this.deps.actorName);
          if (!result.ok) throw new Error(result.error.message);
          // SYNC-305: the refreshed STORE schedule is snapshotted for the
          // sync-queue enqueue seam — the queued payload for a refreshed
          // tranche must be the post-refresh stored state, never the
          // workbook's pre-refresh amounts.
          this.recordCoverageRefreshed(studentId);
        } catch (e) {
          failures.push(`mise à jour de l'échéancier : ${formatErrorMessage(e)}`);
          break;
        }
      }
    }
    if (failures.length > 0) {
      // T-421 (IMPORT-118): the honest end-state sentence. The old
      // unconditional "le lot a été annulé (aucune écriture partielle)" was
      // live-DISPROVEN (2026-09-26 23:01–23:06: ledger chunks 1–4, payment
      // chunks 1–3 and installment chunks 1–7 were already committed when
      // the failing chunks died — ~2,000 + ~1,500 + ~4,000 orphaned rows
      // the operator had to repair by hand). Chunks are independent
      // PostgREST transactions; ledger_entries and payments have NO
      // delete policy (0019) so the compensating rollback cannot touch
      // them. When rows landed, the message now says exactly that.
      const landedTotal = ledgerLanded + paymentsLanded + installmentsLanded;
      const stateSentence =
        landedTotal > 0 || coverageRefreshAttempted
          ? `ÉTAT PARTIEL — Enregistrements confirmés : ${ledgerLanded} écriture(s) du journal, ${paymentsLanded} paiement(s), ${installmentsLanded} tranche(s). ` +
            (coverageRefreshAttempted ? "Vérifiez aussi les échéanciers. " : "") +
            "Les familles et les élèves sont conservés. Vérifiez les montants avant de reprendre."
          : "Import à vérifier. Aucune écriture financière confirmée. Contrôlez les familles et les montants avant de reprendre.";
      throw new Error(
        `Échec de l'écriture en base (flush bulk) — ${failures.join(" ; ")}. ` +
          `${stateSentence}`,
      );
    }
  }

  // T-661: independent financial chunks can commit even if the response
  // is lost. From the first dispatch, keep the entire identity graph for
  // reconciliation and retry. Validation failures still compensate normally.
  private preserveFinancialLinks(): void {
    this.createdStudentIds = [];
    this.createdParentIds = [];
  }

  async rollbackTransaction(): Promise<void> {
    // VAULT §14.02 — compensating rollback: "If any row fails validation,
    // the ENTIRE import rolls back via atomic transaction. No partial
    // imports." Parents/students were inserted row-by-row during the run;
    // reverse them (students BEFORE parents — parents with children cannot
    // be deleted) so the database returns to its pre-import state.
    //
    // IMPORT-114 (T-420): the deletes stay BEST-EFFORT (a dead pool must not
    // stop us compensating the rows it can still reach), but every failure
    // is now COUNTED and exposed via getRollbackOutcome() — the engine
    // appends an explicit partial-state warning to the thrown error so the
    // user knows the database is inconsistent (live evidence: the issue-#20
    // rollback died partway — 384 soft-deletes landed, 463 students from
    // the "failed" import survived — and the user was told the import had
    // been annulled).
    let studentsDeleted = 0;
    let failedStudents = 0;
    for (const studentId of this.createdStudentIds.reverse()) {
      try {
        await this.deps.students.deleteStudent(studentId);
        studentsDeleted++;
      } catch {
        // Best-effort compensation — count and continue with the rest.
        failedStudents++;
      }
    }
    let parentsDeleted = 0;
    let failedParents = 0;
    for (const parentId of this.createdParentIds.reverse()) {
      try {
        await this.deps.parents.deleteParent(parentId);
        parentsDeleted++;
      } catch {
        // Best-effort compensation.
        failedParents++;
      }
    }
    this.lastRollbackOutcome = { studentsDeleted, parentsDeleted, failedStudents, failedParents };
    // Clear the batch buffers + per-run insertion log on rollback.
    this.pendingLedgerEntries = [];
    this.pendingPayments = [];
    this.pendingInstallments = [];
    this.createdStudentIds = [];
    this.createdParentIds = [];
    this.rowsByRun.clear();
  }

  /** IMPORT-114 (T-420): what the last rollback actually achieved. */
  getRollbackOutcome(): RollbackOutcome | null {
    return this.lastRollbackOutcome;
  }

  async upsertRecord(
    schema: ImportSchema,
    record: ImportRecord,
    identityKeys: readonly string[],
    runId: string,
  ): Promise<UpsertResult> {
    // PERF-503 (T-417): the single-row entry point delegates to the batch
    // seam with one row — ONE row-processing implementation for both entry
    // points (the §9 no-parallel-implementations rule). The rowIndex is
    // recovered exactly the way the legacy per-row error paths did
    // (record.__rowIndex, defaulting to 0).
    const rowIndex =
      typeof (record as { __rowIndex?: number }).__rowIndex === "number"
        ? (record as { __rowIndex: number }).__rowIndex
        : 0;
    const results = await this.upsertRecordsBatch(
      schema,
      [{ record, rowIndex }],
      identityKeys,
      runId,
    );
    return results[0] ?? { action: "skip" };
  }

  /**
   * PERF-503 (T-417) — the batch upsert.
   *
   * Non-ETAT schemas (BON, Devis, REF) keep the per-row tracked upsert
   * (in-memory, instant — no optimization needed or possible).
   *
   * ETAT rows go through `upsertEtatBatch`, which replaces the legacy
   * ~1,026 per-row `search()` round trips with TWO snapshot reads +
   * in-memory identity resolution, and replaces the sequential per-row
   * createParent/createStudent/updateStudent awaits with a bounded-
   * concurrency pool over INDEPENDENT families. Within one family the
   * per-row sequence is byte-identical to the legacy importer:
   *
   *   1. ensureParent — find (phone → email → placeholder multi-pronged
   *      match, incl. the "Tuteur" legacy format) or create; on create
   *      failure record the row error and SKIP the row (the NEXT row of
   *      the same family retries the create with its own input — the
   *      legacy retry semantics);
   *   2. findExistingStudent — the IMPORT-109 EXACT match (parentId +
   *      displayName, then parentId + exact first/last name), so a
   *      re-import UPDATES instead of duplicating;
   *   3. createStudent / updateStudent (with the legacy update-failure
   *      fallback that still lands financial rows against the existing
   *      student);
   *   4. the deferred financial buffers (ledger / payments / installments
   *      — flushed in `commitTransaction` by the bulk methods, unchanged).
   *
   * The returned results are in INPUT ROW ORDER regardless of completion
   * order, so the engine's counters and per-row events are identical to
   * the sequential path's.
   */
  async upsertRecordsBatch(
    schema: ImportSchema,
    rows: ReadonlyArray<BatchUpsertRow>,
    identityKeys: readonly string[],
    runId: string,
    onProgress?: BatchProgressCallback,
  ): Promise<UpsertResult[]> {
    this.currentRunId = runId;
    if (schema.name !== "etat") {
      const results: UpsertResult[] = [];
      for (const { record } of rows) {
        results.push(await this.upsertTrackedRecord(schema, record, identityKeys, runId));
      }
      return results;
    }
    return this.upsertEtatBatch(rows, runId, onProgress);
  }

  // ── PERF-503 (T-417): the ETAT batch machinery ────────────────────────

  private async upsertEtatBatch(
    rows: ReadonlyArray<BatchUpsertRow>,
    runId: string,
    onProgress?: BatchProgressCallback,
  ): Promise<UpsertResult[]> {
    // Phase 0 — ONE snapshot of each identity store (2 search calls total,
    // replacing the legacy per-row storm: measured 636 parent searches +
    // 390 student searches for the real 390-row workbook).
    //
    // search("") returns the FULL list in both repository layers (mock:
    // the whole store; Supabase: the seeded in-memory cache), and every
    // legacy find predicate was EXACT equality over that list — so an
    // in-memory filter over the snapshot is result-identical to the
    // per-row search+find. A failing snapshot read degrades to an empty
    // list, which is the same fallback shape the legacy per-row search
    // Err path produced (find fails → create path).
    const [parentsSnapshot, studentsSnapshot] = await Promise.all([
      this.snapshotParents(),
      this.snapshotStudents(),
    ]);

    // Students grouped per parent (search("") order preserved — the order
    // the per-row repository search would have returned them in).
    const studentsByParent = new Map<string, Student[]>();
    for (const s of studentsSnapshot) {
      const list = studentsByParent.get(s.parentId) ?? [];
      list.push(s);
      studentsByParent.set(s.parentId, list);
    }

    // Phase 1 — sequential pre-resolution (in-memory, no awaits): group
    // rows into families. This MUST be sequential because a family's
    // existence depends on every earlier row's resolution (a later row
    // with the same phone joins the family the earlier row created — the
    // legacy sequential semantics, preserved without the round trips).
    //
    // Index ordering: entries are PREPENDED (newest first), mirroring how
    // both repository layers surface created rows in search results —
    // snapshot parents are seeded first, run intents are prepended as
    // rows register them.
    const parentIndex = new BatchParentIndex((parent) => {
      // Lazy family construction for a pre-existing parent: resolved + its
      // snapshot students (the exact candidates the legacy per-row
      // findExistingStudent searched).
      const existingFamily: EtatFamily = {
        pendingInput: null,
        resolvedParent: parent,
        snapshotStudents: studentsByParent.get(parent.id) ?? [],
        createdStudents: [],
        rowTaskIndexes: [],
      };
      return existingFamily;
    });
    // Seed the index with EVERY pre-existing parent — the batch-time
    // equivalent of the legacy per-row `findExistingParent` search space.
    for (const parent of parentsSnapshot) {
      parentIndex.addExisting(parent);
    }

    const families: EtatFamily[] = [];
    const seen = new Set<EtatFamily>();
    const track = (family: EtatFamily): EtatFamily => {
      if (!seen.has(family)) {
        seen.add(family);
        families.push(family);
      }
      return family;
    };
    const rowTasks: EtatRowTask[] = rows.map(({ record, rowIndex }) => ({
      record,
      rowIndex,
      studentInput: null as unknown as CreateStudentInput,
      action: "skip" as "insert" | "update" | "skip",
    }));

    // Phase 1a — T-438 (the T-414 seam): PRE-RESOLVE the ER-confirmed
    // bindings. The matcher is consulted once per row here (async, before
    // the synchronous family loop); a matched row binds to the EXISTING
    // family — the same canonical path the legacy phone-match uses.
    const erBindings = new Map<number, string>();
    if (this.deps.entityMatcher) {
      const existingRefs = parentIndex.toEntityRefs();
      for (const { record, rowIndex } of rows) {
        const input = this.buildParentInput(record);
        const sourceRef: CanonicalEntityRef = {
          kind: "parent",
          // T-439 (IDENT-103): source-qualified — the binding key the
          // commit-time matcher was built from (same sourceSystem as the
          // analysis).
          id: erImportRowObservationId(rowIndex, this.deps.entityMatchSourceSystem),
          attributes: {
            displayName: input.displayName ?? `${input.firstName} ${input.lastName}`.trim(),
            phone: input.phone ?? "",
          },
        };
        const outcome = await this.deps.entityMatcher.match(sourceRef, existingRefs);
        if (outcome.matched) erBindings.set(rowIndex, outcome.target.id);
      }
    }

    for (let i = 0; i < rowTasks.length; i++) {
      const task = rowTasks[i];
      const parentInput = this.buildParentInput(task.record);
      task.studentInput = this.buildStudentInput(task.record);
      // resolveFamilyFor lazily binds a snapshot family on first match —
      // track() registers EVERY family that carries rows, whether it came
      // from the snapshot (lazily created) or from a new create intent.
      let family = erBindings.size > 0
        ? parentIndex.resolveFamilyByParentId(erBindings.get(task.rowIndex) ?? "")
        : null;
      if (!family) family = parentIndex.resolveFamilyFor(parentInput);
      if (!family) {
        family = track({
          pendingInput: parentInput,
          resolvedParent: null,
          snapshotStudents: [],
          createdStudents: [],
          rowTaskIndexes: [],
        });
        parentIndex.registerIntent(parentInput, family);
      } else {
        track(family);
      }
      family.rowTaskIndexes.push(i);
    }

    // Phase 2 — bounded-concurrency pool over INDEPENDENT families (only
    // families that actually carry rows — snapshot-only parents are no-ops).
    const runnable = families.filter((f) => f.rowTaskIndexes.length > 0);
    const total = rowTasks.length;
    let written = 0;
    const reportProgress = (): void => {
      const done = ++written;
      if (onProgress) onProgress(done, total, "");
    };

    await runPool(runnable, this.importConcurrency, async (family) => {
      await this.processEtatFamily(family, rowTasks, runId, reportProgress);
    });

    // Errors recorded by concurrent tasks interleave in completion order;
    // sort by rowIndex so "Première erreur" in the modal names the
    // LOWEST failing row — the same row the sequential path would have
    // reported first.
    this.sortRunErrorsByRowIndex(runId);
    this.emitThrottledImportErrorLogs(runId);

    return rowTasks.map((t) => ({ action: t.action }));
  }

  /**
   * Process ONE family's rows in row order — the legacy per-row sequence
   * (ensureParent → findExistingStudent → create/update → financial
   * buffering → entity tracking), with the identity lookups served from
   * the family's in-memory indexes instead of repository searches.
   */
  private async processEtatFamily(
    family: EtatFamily,
    rowTasks: readonly EtatRowTask[],
    runId: string,
    onRowDone: () => void,
  ): Promise<void> {
    for (const taskIndex of family.rowTaskIndexes) {
      const task = rowTasks[taskIndex];
      const { record } = task;

      // ── ensureParent (legacy semantics, index-backed) ──────────────
      let parent: Parent | null = family.resolvedParent;
      if (!parent && !family.pendingInput) {
        // A snapshot-matched family always has resolvedParent — unreachable
        // guard kept for structural safety.
        this.recordRowError(runId, task, "Parent resolution failed (no family parent)");
        task.action = "skip";
        onRowDone();
        continue;
      }
      if (!parent) {
        // First row of a new family (or a retry after an earlier create
        // failure — the legacy per-row retry semantics): create with THIS
        // row's own input.
        const input = family.pendingInput ?? this.buildParentInput(record);
        // T-421 (IMPORT-119): the tracked create surfaces the upsert RPC's
        // out_was_inserted. On the Supabase path createParent is an UPSERT
        // (deterministic parent_code): when the batch snapshot missed a
        // pre-existing parent, this "create" actually UPDATES it — and the
        // pre-existing id must NOT join the compensation log (a later flush
        // failure would otherwise soft-delete REAL parents).
        const createResult =
          typeof this.deps.parents.createParentTracked === "function"
            ? await this.deps.parents.createParentTracked(input)
            : mapResult(await this.deps.parents.createParent(input), (parent) => ({ parent, wasInserted: true }));
        if (!createResult.ok) {
          // Same per-row error recording as the legacy ensureParent: the
          // row is skipped, the NEXT row of this family retries.
          const errMsg = formatErrorMessage(createResult.error);
          this.recordRowError(
            runId,
            task,
            errMsg,
            input.displayName ?? input.phone ?? input.lastName ?? "(unknown)",
          );
          task.action = "skip";
          onRowDone();
          continue;
        }
        parent = createResult.value.parent;
        family.resolvedParent = parent;
        family.pendingInput = null;
        // VAULT §14.02 — record the created parent for compensating rollback
        // (T-421/IMPORT-119: ONLY when the run actually created it).
        if (createResult.value.wasInserted) {
          this.createdParentIds.push(parent.id);
        }
      }

      // ── findExistingStudent (IMPORT-109 EXACT match, family-scoped) ─
      const studentInput: CreateStudentInput = task.studentInput;
      const existing = this.findStudentInFamily(family, parent, studentInput);

      let action: "insert" | "update" | "skip";
      let studentId: string | null = null;
      let resolvedStudent: Student | null = null;
      if (existing) {
        // Actually call updateStudent() so changes to grade level,
        // transport tier, class assignment, etc. propagate on re-import
        // (preserved verbatim from the legacy path).
        const updateResult = await this.deps.students.updateStudent(existing.id, {
          firstName: studentInput.firstName,
          lastName: studentInput.lastName,
          displayName: studentInput.displayName,
          level: studentInput.level,
          gradeYear: studentInput.gradeYear,
          gradeLevel: studentInput.gradeLevel,
          classId: studentInput.classId,
          medicalNotes: studentInput.medicalNotes,
          transportTier: studentInput.transportTier,
        });
        if (updateResult.ok) {
          action = "update";
          studentId = updateResult.value.id;
          resolvedStudent = updateResult.value;
        } else {
          // Update failed — fall back to the existing ID so financial
          // entries still land against the right student (legacy behavior).
          action = "update";
          studentId = existing.id;
          resolvedStudent = existing;
        }
      } else {
        // T-421 (IMPORT-119): the tracked create surfaces the upsert RPC's
        // out_was_inserted. On the Supabase path createStudent is an UPSERT
        // (deterministic student_code on (year, parentId, displayName)):
        // when the batch snapshot is stale/empty (seed failure, freshness
        // window, lazy cache), this "create" actually UPDATES a
        // pre-existing student — the id must NOT join the compensation log
        // (a later flush failure would otherwise soft-delete REAL students
        // — the IMPORT-119 blast radius), and the run stats must count it
        // as an UPDATE (the live 23:00:40 run misreported "1,137 imported /
        // 2 updated" for what were 1,137 upserts).
        const createResult =
          typeof this.deps.students.createStudentTracked === "function"
            ? await this.deps.students.createStudentTracked(parent.id, studentInput)
            : mapResult(await this.deps.students.createStudent(parent.id, studentInput), (student) => ({
                student,
                wasInserted: true,
              }));
        if (!createResult.ok) {
          // Surface the student creation error (legacy pattern).
          const errMsg = formatErrorMessage(createResult.error);
          const identity =
            studentInput.displayName ?? `${studentInput.firstName} ${studentInput.lastName}`;
          this.recordRowError(runId, task, `Student creation failed: ${errMsg}`, identity);
          task.action = "skip";
          onRowDone();
          continue;
        }
        const created = createResult.value;
        action = created.wasInserted ? "insert" : "update";
        studentId = created.student.id;
        resolvedStudent = created.student;
        // The family's in-batch identity index gets the student regardless
        // of insert-vs-upsert — a later same-name row of this family must
        // find it (the IMPORT-109/115 merge semantics).
        family.createdStudents.unshift(created.student);
        // VAULT §14.02 — record the created student for compensating
        // rollback (T-421/IMPORT-119: ONLY when the run actually created
        // it — an upsert-matched pre-existing student is NOT ours to delete).
        if (created.wasInserted) {
          this.createdStudentIds.push(created.student.id);
        }
      }

      // ── deferred financial buffers (BULK IMPORT SPEED FIX, unchanged) ─
      // T-640: register this row's HUMAN labels under every financial
      // identity it buffers — the flush's French findings name the family
      // and the student, never raw ids (the clerk-language mandate).
      const reconcileParentLabel = parent.displayName ?? `Famille ${parent.lastName}`;
      const reconcileStudentLabel =
        (record.nom as string | undefined)?.trim() || resolvedStudent?.displayName || null;
      const registerLabel = (key: string): void => {
        if (!this.reconciliationLabels.has(key)) {
          this.reconciliationLabels.set(key, {
            parentLabel: reconcileParentLabel,
            studentLabel: reconcileStudentLabel,
          });
        }
      };
      let ledgerEntries: LedgerEntry[] = [];
      if (this.deps.ledger && studentId) {
        ledgerEntries = this.buildFinancialEntries(record, parent.id, studentId, runId);
        this.pendingLedgerEntries.push(...ledgerEntries.map(entry => this.etatYearId
          ? { ...entry, metadata: { ...entry.metadata, academicYearId: this.etatYearId } }
          : entry));
        for (const e of ledgerEntries) {
          if (e.sourceType != null && e.sourceId != null) {
            registerLabel(`${e.sourceType}|${e.sourceId}`);
          }
        }
      }
      let paymentRows: Payment[] = [];
      if (this.deps.payments && studentId) {
        paymentRows = this.buildPaymentRows(record, parent.id, studentId, runId);
        for (const p of paymentRows) {
          if (p.receiptNumber) registerLabel(p.receiptNumber);
          this.pendingPayments.push({
            input: {
              parentId: p.parentId,
              studentId: p.studentId,
              ...(this.etatYearId ? { importAcademicYearId: this.etatYearId } : {}),
              amount: p.amount,
              method: p.method,
              category: p.category,
              installmentId: p.installmentId,
              notes: p.notes,
              receiptNumber: p.receiptNumber,
              collectedAt: p.collectedAt,
            },
            collectedBy: this.deps.actorId ?? "excel-import",
          });
        }
      }
      let installmentRows: Installment[] = [];
      if (this.deps.installments && studentId) {
        installmentRows = this.buildInstallmentRows(record, parent.id, studentId, resolvedStudent, runId);
        for (const inst of installmentRows) {
          // Tranche number is parsed from the deterministic id
          // (`imp-…-<category>-T<n>` — T0 = the registration fee) — NOT
          // from the label: labels are free-text ("Frais d'inscription
          // (FI)", "Tranche 1 — Scolarité (V1)"…) and would never reliably
          // match a label regex, silently collapsing every tuition
          // installment onto tranche 1 (the T-105 C3 regression).
          const trancheNum = Number(/-T(\d)$/.exec(inst.id)?.[1] ?? "1") as 0 | 1 | 2 | 3;
          registerLabel(`${inst.parentId}|${inst.studentId ?? studentId}|${inst.category}|${trancheNum}`);
          this.pendingInstallments.push({
            parentId: inst.parentId,
            studentId: inst.studentId ?? studentId,
            category: inst.category,
            trancheNumber: trancheNum,
            label: inst.label,
            amountDue: inst.amountDue,
            amountPaid: inst.amountPaid,
            dueDate: inst.dueDate,
            paidDate: inst.paidDate,
            status: inst.status as "unpaid" | "partial" | "paid" | "overdue" | "pending_clearance",
            academicCycle: inst.academicCycle,
            paymentPlan: inst.paymentPlan,
            sourceType: "bulk_import",
            sourceId: `imp-${inst.studentId ?? studentId}-${inst.category}-T${trancheNum}`,
            actorId: this.deps.actorId,
            actorName: this.deps.actorName,
          });
        }
      }

      // Notify progress callbacks if registered (real counts — the legacy
      // vestige passed (0, 0, name)).
      if (this.progressCallback) {
        this.progressCallback(0, 0, String(record.nom ?? ""));
      }

      // ── resolved-entities list for the sync queue (unchanged shape) ──
      const entities: Array<{
        kind: InsertedEntityKind;
        entity: Parent | Student | LedgerEntry | Payment | Installment;
      }> = [{ kind: "parent", entity: parent }];
      if (resolvedStudent) {
        entities.push({ kind: "student", entity: resolvedStudent });
      }
      for (const le of ledgerEntries) {
        entities.push({ kind: "ledger_entry", entity: le });
      }
      for (const p of paymentRows) {
        entities.push({ kind: "payment", entity: p });
      }
      for (const i of installmentRows) {
        entities.push({ kind: "installment", entity: i });
      }
      this.trackInsertedRow("etat", record, ["NEM", "NOM"], runId, entities);
      task.action = action;
      onRowDone();
    }
  }

  /**
   * IMPORT-109 EXACT match, family-scoped: parentId + displayName first,
   * then parentId + exact (firstName, lastName). The candidate list is
   * [created-in-this-family (newest first), …snapshot students of the
   * parent] — the same order the repository search would return (both
   * layers PREPEND created rows).
   */
  private findStudentInFamily(
    family: EtatFamily,
    parent: Parent,
    input: CreateStudentInput,
  ): Student | null {
    // T-638: the shared derivation (etat-identity.ts) — the conflict
    // preview matches students through the SAME IMPORT-109 exact rule.
    return findEtatStudentInFamily(
      [...family.createdStudents, ...family.snapshotStudents].filter(
        (st) => st.parentId === parent.id,
      ),
      input,
    );
  }

  /** One snapshot read of the parents store — Err degrades to []. */
  private async snapshotParents(): Promise<Parent[]> {
    try {
      const result = await this.deps.parents.search("");
      return result.ok ? result.value : [];
    } catch {
      return [];
    }
  }

  /** One snapshot read of the students store — Err degrades to []. */
  private async snapshotStudents(): Promise<Student[]> {
    try {
      const result = await this.deps.students.search("");
      return result.ok ? result.value : [];
    } catch {
      return [];
    }
  }

  /**
   * Record a per-row error (the legacy errorsByRun surface, unchanged
   * shape — { rowIndex, identity, error }).
   */
  private recordRowError(
    runId: string,
    task: EtatRowTask,
    error: string,
    identity?: string,
  ): void {
    const list = this.errorsByRun.get(runId) ?? [];
    list.push({ rowIndex: task.rowIndex, identity: identity ?? "(unknown)", error });
    this.errorsByRun.set(runId, list);
  }

  /** Sort a run's collected errors by rowIndex (row-order reporting parity). */
  private sortRunErrorsByRowIndex(runId: string): void {
    const list = this.errorsByRun.get(runId);
    if (list && list.length > 1) {
      list.sort((a, b) => a.rowIndex - b.rowIndex);
    }
  }

  /**
   * The throttled console logging the legacy per-row path performed
   * inline — only the FIRST parent-class and FIRST student-class failure
   * of the run log the full error (flooding the console with 390 identical
   * errors makes DevTools unusable). Because concurrent tasks complete
   * out of order, the throttle is applied AFTER the row-order sort, so
   * "first" means the lowest failing row — the same row the sequential
   * path logged.
   */
  private emitThrottledImportErrorLogs(runId: string): void {
    const list = this.errorsByRun.get(runId) ?? [];
    const firstParent = list.find((e) => !e.error.startsWith("Student creation failed"));
    if (firstParent) {
      // eslint-disable-next-line no-console
      console.error(
        `[ExcelImport] Parent creation FAILED for row ${firstParent.rowIndex} (${firstParent.identity}): ${firstParent.error}`,
      );
      // eslint-disable-next-line no-console
      console.warn(
        `[ExcelImport] Further parent creation failures in this run will be ` +
          `collected silently and shown in the modal. Run ID: ${runId}`,
      );
    }
    const firstStudent = list.find((e) => e.error.startsWith("Student creation failed"));
    if (firstStudent) {
      // eslint-disable-next-line no-console
      console.error(
        `[ExcelImport] Student creation FAILED for row ${firstStudent.rowIndex} (${firstStudent.identity}): ${firstStudent.error}`,
      );
    }
  }

  async insertRecord(table: string, record: ImportRecord): Promise<UpsertResult> {
    // Reference tables (REF schema) are not persisted as domain entities.
    // They are tracked for audit + reporting only.
    return { action: "insert" };
  }

  async saveAuditRun(context: ImportContext): Promise<void> {
    const status: RunAuditEntry["status"] =
      context.stats.rowsRejected > 0
        ? context.stats.rowsImported > 0
          ? "partial"
          : "failed"
        : "success";
    this.runs.set(context.runId, {
      runId: context.runId,
      filePath: context.filePath,
      fileChecksum: context.fileChecksum,
      fileSize: context.fileSize,
      startedAt: context.startedAt.toISOString(),
      finishedAt: context.finishedAt ? context.finishedAt.toISOString() : null,
      durationMs: context.durationMs,
      options: context.options as Record<string, unknown>,
      source: context.source as Record<string, unknown>,
      stats: context.stats,
      sheetResults: context.sheetResults,
      errors: context.errors,
      warnings: context.warnings,
      status,
    });
  }

  async listRecords(_schemaName: string): Promise<StorageRecord[]> {
    return [];
  }

  async listRefRecords(_table: string): Promise<StorageRecord[]> {
    return [];
  }

  async listRuns(): Promise<RunAuditEntry[]> {
    return Array.from(this.runs.values()).sort(
      (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
    );
  }

  async getRun(runId: string): Promise<RunAuditEntry | null> {
    return this.runs.get(runId) ?? null;
  }

  async close(): Promise<void> {
    this.rowsByRun.clear();
    this.runs.clear();
    this.coverageRefreshedByRun.clear();
  }

  /** Return every record inserted during the given run — used by the sync queue. */
  async listInsertedForRun(runId: string): Promise<StorageRecord[]> {
    const rows = this.rowsByRun.get(runId) ?? [];
    return rows.map((r) => ({
      id: r.id,
      schemaName: r.schemaName,
      record: r.record,
      identity: r.identity,
      firstImportedRunId: r.runId,
      firstImportedAt: r.insertedAt,
      lastUpdatedRunId: r.runId,
      lastUpdatedAt: r.insertedAt,
      checksum: r.checksum,
      entities: r.entities,
    }));
  }

  /**
   * SYNC-305: the run's coverage-refreshed schedule snapshots — read back
   * from the canonical repository stream AFTER `refreshImportCoverage`
   * (T-641) re-derived the stored coverage. Consumed by the sync-enqueue
   * seam (`buildImportSyncBatchInputs`) so the queue's LAST write per
   * tranche is the refreshed STORE state.
   */
  async listCoverageRefreshedForRun(
    runId: string,
  ): Promise<ReadonlyArray<{ kind: "installment"; entity: Installment }>> {
    return this.coverageRefreshedByRun.get(runId) ?? [];
  }

  /**
   * SYNC-305: snapshot the student's import-owned schedule from the
   * canonical repository stream after a successful coverage refresh,
   * keyed by the CURRENT run. Only rows whose identity the server push
   * path can derive are recorded — `imp-` import rows whose label carries
   * the canonical "Tranche N" wave number (the `upsert_installment_from_import`
   * identity-2 lookup key). The registration row ("Frais d'inscription
   * (FI)", tranche 0) has NO label-derivable tranche — re-pushing it would
   * INSERT a server duplicate (a pre-existing RPC characteristic, the
   * registered follow-up) — so it keeps its original queued snapshot,
   * exactly as before this seam.
   */
  private recordCoverageRefreshed(studentId: string): void {
    const runId = this.currentRunId;
    const installments = this.deps.installments;
    if (!runId || !installments) return;
    try {
      const obs = installments.observeByStudent(studentId);
      const rows = typeof obs.get === "function" ? obs.get() : [];
      const eligible = rows.filter(
        (row) =>
          typeof row.id === "string" &&
          row.id.startsWith("imp-") &&
          /Tranche\s+\d+/.test(row.label ?? ""),
      );
      if (eligible.length === 0) return;
      const list = this.coverageRefreshedByRun.get(runId) ?? [];
      for (const row of eligible) {
        // The freshest read per tranche wins inside the run (a repeated
        // refresh of the same student keeps the LAST snapshot).
        const idx = list.findIndex((e) => e.entity.id === row.id);
        if (idx >= 0) list[idx] = { kind: "installment", entity: row };
        else list.push({ kind: "installment", entity: row });
      }
      this.coverageRefreshedByRun.set(runId, list);
    } catch {
      // The queue read-back is an ENHANCEMENT — it must never fail the
      // flush that already refreshed the stored coverage.
    }
  }

  /**
   * Track per-row errors so the modal can show WHY rows were skipped
   * instead of the previous opaque "X ignoré(s)" message. The key is
   * the runId; the value is a list of { rowIndex, identity, error }.
   */
  private readonly errorsByRun: Map<string, Array<{ rowIndex: number; identity: string; error: string }>> = new Map();

  /** Return the collected errors for a run (used by the modal). */
  getErrorsForRun(runId: string): Array<{ rowIndex: number; identity: string; error: string }> {
    return this.errorsByRun.get(runId) ?? [];
  }


  private buildParentInput(record: ImportRecord): CreateParentInput {
    // T-638: the shared derivation (etat-identity.ts) — the conflict
    // preview resolves families through the SAME logic.
    return buildEtatParentInput(record);
  }

  private buildStudentInput(record: ImportRecord): CreateStudentInput {
    // T-638: the shared derivation (etat-identity.ts).
    return buildEtatStudentInput(record);
  }

  private extractPhone(record: ImportRecord): string {
    // T-638: the shared derivation (etat-identity.ts).
    return extractEtatPhone(record);
  }

/**
   * IMPORT-107: collect the (sourceType|sourceId) identity keys of every
   * bulk-import ledger entry currently visible in the ledger stream.
   *
   * The LedgerRepository interface doesn't expose a synchronous "list"
   * method, but every implementation's `observe()` returns an Observable
   * whose `.get()` returns the current cached array (mock: the store-backed
   * SubjectBehavior — always current; Supabase: the client cache — may be
   * lazy, in which case this returns an empty set and the DB-level guard
   * (`ledger_entries_source_uidx` + `bulkAppend`'s ignore-duplicates) is
   * the authoritative dedupe).
   */
  private collectExistingImportLedgerKeys(): Set<string> {
    const keys = new Set<string>();
    if (!this.deps.ledger) return keys;
    try {
      const obs = this.deps.ledger.observe();
      const all = typeof obs.get === "function" ? obs.get() : [];
      for (const e of all) {
        if (e.sourceType != null && e.sourceId != null) {
          keys.add(etatKey(`${e.sourceType}|${e.sourceId}`, typeof e.metadata?.academicYearId === "string" ? e.metadata.academicYearId : null));
        }
      }
    } catch {
      // Dedupe unavailable — fall through with an empty set; the
      // DB-level unique index still guards the Supabase path.
    }
    return keys;
  }

  // ── Financial persistence ─────────────────────────────────────────────
  //
  // Each ETAT row carries financial fields that MUST be persisted to the
  // ledger so each student's transactions, balances, and payment history
  // are queryable from the CRM. The field set is aligned with the REAL
  // `Suivis clients 2026_2027.xlsx` structure documented in
  // `Clients_Sheet_Merged.md`:
  //
  //   DEVIS ANNUEL      (L)  → charge entry (category: tuition)
  //   DETTES            (N)  → charge entry (category: tuition — prior-year debt)
  //   REMISE            (J)  → adjustment entry (negative — discount)
  //   REMBOURSEMENT     (M)  → adjustment entry (negative — refund)
  //   REGLEMENTS DETTES (O)  → payment entry (category: tuition — debt payment)
  //   FI                (R)  → payment entry (category: tuition — registration fee)
  //   V2                (S)  → payment entry (category: tuition — 2nd installment)
  //   2V                (T)  → payment entry (category: tuition — alt 2nd installment)
  //   v3                (U)  → payment entry (category: tuition — 3rd installment)
  //   1T                (W)  → payment entry (category: transport — 1st tranche)
  //   T2                (X)  → payment entry (category: transport — 2nd tranche)
  //   t3                (Y)  → payment entry (category: transport — 3rd tranche)
  //
  // All entries are tagged with sourceType="bulk_import". The sourceId is
  // STABLE per (studentId, field) — `${studentId}:${field}` — so re-importing
  // the same file is idempotent at the ledger level: the adapter queries
  // existing entries for the parent and skips any whose (studentId, field)
  // key already exists. This prevents the "ledger doubles on re-import"
  // bug that would otherwise break the round-trip verification.
  /**
   * BULD FINANCIAL ENTRIES (deferred write — added to pendingLedgerEntries).
   *
   * Previously this method called `ledger.appendMany(entries)` immediately,
   * which for a 390-row workbook meant 390 separate `appendMany` calls
   * (each looping `append` → 1 RPC per entry = ~8,580 RPCs total).
   *
   * Now it ONLY builds the entries and returns them. The caller
   * (`upsertEtatRecord`) adds them to `pendingLedgerEntries`, and the
   * actual write happens ONCE in `commitTransaction` via `bulkAppend`.
   *
   * Dedup note (IMPORT-107): re-import idempotency is enforced at THREE
   * levels — (1) this adapter's flush dedupes the pending batch against
   * the current ledger stream by (sourceType, sourceId) identity;
   * (2) the DB-level `upsert_ledger_entry_from_import` RPC matches on
   * (tenant, source_type, source_id) for the sync-queue path; (3) the
   * live `ledger_entries_source_uidx` unique index + `bulkAppend`'s
   * ignore-duplicates guard the direct Supabase insert. Payments dedupe
   * by deterministic receiptNumber and installments by
   * (parent, student, category, trancheNumber) — all three financial
   * streams are now re-import-safe.
   */
  private buildFinancialEntries(
    record: ImportRecord,
    parentId: string,
    studentId: string,
    runId: string,
  ): LedgerEntry[] {
    const tenantId = this.deps.tenantId;
    const actorId = this.deps.actorId ?? "excel-import";
    const actorName = this.deps.actorName ?? "Excel Import";
    const at = new Date().toISOString();

    const entries: LedgerEntry[] = [];

    const devisAnnuel = numOrZero(record.devisAnnuel);
    const dettes = numOrZero(record.dettes);
    const remise = numOrZero(record.remise);
    const remboursement = numOrZero(record.remboursement);
    const reglementsDettes = numOrZero(record.reglementsDettes);
    const fi = numOrZero(record.fi);
    const v2 = numOrZero(record.v2);
    const v2Alt = numOrZero(record.v2Alt);
    const v3 = numOrZero(record.v3);
    const t1 = numOrZero(record.t1);
    const t2 = numOrZero(record.t2);
    const t3 = numOrZero(record.t3);
    // Extended columns (PSY/ORTH/E-PLANT/Ratrapage/quarterly).
    const psy1 = numOrZero(record.psy1);
    const psy2 = numOrZero(record.psy2);
    const orth1 = numOrZero(record.orth1);
    const orth2 = numOrZero(record.orth2);
    const eplant = numOrZero(record.eplant);
    const ratrapage = numOrZero(record.ratrapage);
    const septembre = numOrZero(record.septembre);
    const decembre = numOrZero(record.decembre);
    const mars = numOrZero(record.mars);

    // Stable sourceId per (student, field) — used for idempotent re-imports.
    const sid = (field: string): string => etatSource(studentId, field, this.etatYearId);

    // DEVIS ANNUEL — the annual tuition quote (always a charge).
    if (devisAnnuel > 0) {
      entries.push(
        createChargeEntry({
          tenantId,
          parentId,
          studentId,
          category: "tuition",
          amount: devisAnnuel,
          sourceType: "bulk_import",
          sourceId: sid("DEVIS_ANNUEL"),
          description: `Devis annuel (import Excel run ${runId})`,
          actorId,
          actorName,
          at,
          metadata: { field: "DEVIS_ANNUEL", importRunId: runId },
        }),
      );
    }

    // DETTES — outstanding debt carried over from prior years (additional charge).
    if (dettes > 0) {
      entries.push(
        createChargeEntry({
          tenantId,
          parentId,
          studentId,
          category: "tuition",
          amount: dettes,
          sourceType: "bulk_import",
          sourceId: sid("DETTES"),
          description: `Dettes antérieures (import Excel run ${runId})`,
          actorId,
          actorName,
          at,
          metadata: { field: "DETTES", importRunId: runId },
        }),
      );
    }

    // REMISE — NO ledger adjustment (T-105 / DATA-010 fix, 2026-09-01).
    // The workbook's DEVIS ANNUEL (column L) is ALREADY net of the remise —
    // its formula is "components − J" (e.g. row 2: '=25000+205000+35000-J2',
    // verified across all 390 rows of Suivis clients  2026_2027.xlsx). Writing
    // a separate "Remise sur devis" adjustment on top of the devis charge
    // double-discounted every parent (223 parents, Σ −9,709,700 DZD live —
    // repaired by migration 0063). The remise remains visible in the tranche
    // proration (buildInstallmentRows) and in the import report only — no
    // ledger entry is written for it.
    void remise;

    // REMBOURSEMENT — refund issued to the parent.
    if (remboursement > 0) {
      // Refunds are negative entries (money out). We model them as an
      // adjustment with a negative amount — using createAdjustmentEntry
      // because createRefundEntry doesn't accept the same sourceType
      // metadata shape in this codebase.
      entries.push(
        createAdjustmentEntry({
          tenantId,
          parentId,
          studentId,
          category: "tuition",
          amount: -remboursement,
          reason: `Remboursement (import Excel run ${runId})`,
          sourceType: "bulk_import",
          sourceId: sid("REMBOURSEMENT"),
          actorId,
          actorName,
          at,
          metadata: { field: "REMBOURSEMENT", importRunId: runId },
        }),
      );
    }

    // REGLEMENTS DETTES — payment toward prior-year debts (single column).
    if (reglementsDettes > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "tuition",
          amount: reglementsDettes,
          method: "cash",
          receiptNumber: sid("REGLEMENTS_DETTES"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("REGLEMENTS_DETTES"),
          description: `Règlement dettes antérieures (import Excel run ${runId})`,
          actorId,
          actorName,
          at,
          metadata: { field: "REGLEMENTS_DETTES", importRunId: runId },
        }),
      );
    }

    // FI — registration fee payment (tuition category).
    if (fi > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "tuition",
          amount: fi,
          method: "cash",
          receiptNumber: sid("FI"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("FI"),
          description: `Frais d'inscription (FI) — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "FI", importRunId: runId },
        }),
      );
    }

    // V2 — 2nd tuition installment.
    if (v2 > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "tuition",
          amount: v2,
          method: "cash",
          receiptNumber: sid("V2"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("V2"),
          description: `Versement 2 (V2) — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "V2", importRunId: runId },
        }),
      );
    }

    // 2V — alternate 2nd tuition installment (split payment).
    if (v2Alt > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "tuition",
          amount: v2Alt,
          method: "cash",
          receiptNumber: sid("V2_ALT"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("V2_ALT"),
          description: `Versement 2 alternatif (2V) — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "V2_ALT", importRunId: runId },
        }),
      );
    }

    // v3 — 3rd tuition installment.
    if (v3 > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "tuition",
          amount: v3,
          method: "cash",
          receiptNumber: sid("V3"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("V3"),
          description: `Versement 3 (v3) — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "V3", importRunId: runId },
        }),
      );
    }

    // 1T — 1st transport tranche.
    if (t1 > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "transport",
          amount: t1,
          method: "cash",
          receiptNumber: sid("T1"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("T1"),
          description: `Tranche 1 transport (1T) — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "T1", importRunId: runId },
        }),
      );
    }

    // T2 — 2nd transport tranche.
    if (t2 > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "transport",
          amount: t2,
          method: "cash",
          receiptNumber: sid("T2"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("T2"),
          description: `Tranche 2 transport (T2) — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "T2", importRunId: runId },
        }),
      );
    }

    // t3 — 3rd transport tranche.
    if (t3 > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "transport",
          amount: t3,
          method: "cash",
          receiptNumber: sid("T3"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("T3"),
          description: `Tranche 3 transport (t3) — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "T3", importRunId: runId },
        }),
      );
    }

    // ── Therapy + extra sessions block (Z–AE) ─────────────────────────────
    // These categories were added to the ledger_entries_category_check by
    // migration 0026/0027. Each therapy session is a separate payment entry
    // so the student's therapy history is queryable per session.

    // PSY1 — psychology session 1.
    if (psy1 > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "therapy_psychology",
          amount: psy1,
          method: "cash",
          receiptNumber: sid("PSY1"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("PSY1"),
          description: `Séance psychologie 1 (PSY1) — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "PSY1", importRunId: runId },
        }),
      );
    }

    // PSY2 — psychology session 2.
    if (psy2 > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "therapy_psychology",
          amount: psy2,
          method: "cash",
          receiptNumber: sid("PSY2"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("PSY2"),
          description: `Séance psychologie 2 (PSY2) — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "PSY2", importRunId: runId },
        }),
      );
    }

    // ORTH1 — speech therapy session 1.
    if (orth1 > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "therapy_speech",
          amount: orth1,
          method: "cash",
          receiptNumber: sid("ORTH1"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("ORTH1"),
          description: `Séance orthophonie 1 (ORTH1) — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "ORTH1", importRunId: runId },
        }),
      );
    }

    // ORTH2 — speech therapy session 2.
    if (orth2 > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "therapy_speech",
          amount: orth2,
          method: "cash",
          receiptNumber: sid("ORTH2"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("ORTH2"),
          description: `Séance orthophonie 2 (ORTH2) — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "ORTH2", importRunId: runId },
        }),
      );
    }

    // E-PLANT — extra support plan payment (modeled as "other").
    if (eplant > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "other",
          amount: eplant,
          method: "cash",
          receiptNumber: sid("EPLANT"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("EPLANT"),
          description: `E-PLANT (plan d'accompagnement) — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "EPLANT", importRunId: runId },
        }),
      );
    }

    // Ratrapage — catch-up session payment (modeled as "tuition").
    if (ratrapage > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "tuition",
          amount: ratrapage,
          method: "cash",
          receiptNumber: sid("RATRAPAGE"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("RATRAPAGE"),
          description: `Rattrapage — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "RATRAPAGE", importRunId: runId },
        }),
      );
    }

    // ── Quarterly tranches (AF, AH, AJ) ───────────────────────────────────
    // September / December / March quarterly tuition tranches.

    if (septembre > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "tuition",
          amount: septembre,
          method: "cash",
          receiptNumber: sid("SEPTEMBRE"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("SEPTEMBRE"),
          description: `Tranche septembre — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "SEPTEMBRE", importRunId: runId },
        }),
      );
    }

    if (decembre > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "tuition",
          amount: decembre,
          method: "cash",
          receiptNumber: sid("DECEMBRE"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("DECEMBRE"),
          description: `Tranche décembre — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "DECEMBRE", importRunId: runId },
        }),
      );
    }

    if (mars > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "tuition",
          amount: mars,
          method: "cash",
          receiptNumber: sid("MARS"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("MARS"),
          description: `Tranche mars — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "MARS", importRunId: runId },
        }),
      );
    }

    // ── T-414 (IMPORT-111): the 2027-2026 format's expanded columns ─────
    // PSY3…PSY14 — the expanded therapy grid (all psychology sessions,
    // same category + expected amount as PSY1/PSY2). Driven by the
    // canonical record keys the etat-2027-2026 configuration maps.
    for (let n = 3; n <= 14; n++) {
      const amount = numOrZero(record[`psy${n}`]);
      if (amount > 0) {
        const field = `PSY${n}`;
        entries.push(
          createPaymentEntry({
            tenantId,
            parentId,
            studentId,
            category: "therapy_psychology",
            amount,
            method: "cash",
            receiptNumber: sid(field),
            paymentStatus: "paid",
            sourceType: "bulk_import",
            sourceId: sid(field),
            description: `Séance psychologie ${n} (${field}) — import Excel run ${runId}`,
            actorId,
            actorName,
            at,
            metadata: { field, importRunId: runId },
          }),
        );
      }
    }

    // COURS SUP — supplementary tutoring payment (tuition family).
    const coursSup = numOrZero(record.coursSup);
    if (coursSup > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "tuition",
          amount: coursSup,
          method: "cash",
          receiptNumber: sid("COURS_SUP"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("COURS_SUP"),
          description: `COURS SUP (cours de soutien) — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "COURS_SUP", importRunId: runId },
        }),
      );
    }

    // LIVRES — textbook payment (books — promoted from a free-text note in
    // the 2026/2027 format to a structured column).
    const livres = numOrZero(record.livres);
    if (livres > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "books",
          amount: livres,
          method: "cash",
          receiptNumber: sid("LIVRES"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("LIVRES"),
          description: `Livres scolaires — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "LIVRES", importRunId: runId },
        }),
      );
    }

    // CLUB — extracurricular club payment.
    const club = numOrZero(record.club);
    if (club > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "extracurricular",
          amount: club,
          method: "cash",
          receiptNumber: sid("CLUB"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("CLUB"),
          description: `Club (activité extrascolaire) — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "CLUB", importRunId: runId },
        }),
      );
    }

    // SORTIES — school-trip payment (extracurricular).
    const sorties = numOrZero(record.sorties);
    if (sorties > 0) {
      entries.push(
        createPaymentEntry({
          tenantId,
          parentId,
          studentId,
          category: "extracurricular",
          amount: sorties,
          method: "cash",
          receiptNumber: sid("SORTIES"),
          paymentStatus: "paid",
          sourceType: "bulk_import",
          sourceId: sid("SORTIES"),
          description: `Sortie scolaire — import Excel run ${runId}`,
          actorId,
          actorName,
          at,
          metadata: { field: "SORTIES", importRunId: runId },
        }),
      );
    }

    // NOTE (T-414): the informational columns CREANCE SEPT (×3) and
    // TT CREANCE are DELIBERATELY not ledgered — balances are recomputed
    // by the canonical ledger replay (INV-1), never copied from the
    // workbook's own formulas. They remain on the raw record for the
    // import report / audit trail.
    void record.creanceSept;
    void record.creanceSept2;
    void record.creanceSept3;
    void record.ttCreance;

    return entries;
  }

  // ── Payment rows persistence ──────────────────────────────────────────
  //
  // The student payments tab reads `repos.payments.observeByStudent(studentId)`
  // which queries the `payments` table — NOT the ledger. So in addition to
  // creating ledger entries (above), the importer MUST also create `payments`
  // rows for each payment-type field. Each payment gets a deterministic
  // receipt number derived from `(studentId, field)` so re-imports are
  // idempotent at the payments level.

  /**
   * BUILD PAYMENT ROWS (deferred write — added to pendingPayments).
   *
   * Returns Payment objects WITHOUT calling `payments.collect()`. The
   * caller adds them to `pendingPayments`, and the actual write happens
   * ONCE in `commitTransaction` via `bulkCollect`.
   *
   * PAYMENT BREAKDOWN: Each payment includes `expectedAmount` — the REAL
   * expected amount for the corresponding tranche from the CALC-001 matrix
   * (`school-price-matrix.ts`). When the paid amount exceeds the expected,
   * `excessAmount` + `excessRemark` are set so the UI can show the
   * overpayment clearly.
   */
  /**
   * The REAL schedule for an imported row — the CALC-001 matrix (per-grade
   * FI + the 3-tranche V1/2V/v3 schedule with the REMISE on the 1st
   * versement ONLY — the matrix fields are still NAMED v2/tranche3/
   * tranche4 from the BON era but ARE the V1/2V/v3 stickers; per-town
   * transport). AUTISTE rows (detected via the CLASSE column) use the
   * dedicated autism schedule (23 000 + 250 000).
   */
  private realScheduleFor(record: ImportRecord): {
    fi: number;
    tuitionTranches: [number, number, number]; // [V2, 2V, v3] stickers
    transport: readonly [number, number, number, number];
    destination: TransportDestination;
  } {
    // T-638: the shared derivation (etat-identity.ts) — the dry-run
    // conflict preview prices rows through the SAME matrix.
    return etatRealScheduleFor(record);
  }

  /**
   * T-502 (DATA-062): the academic year's CANONICAL period anchors — the
   * OFFICIAL tranche schedule (getOfficialTuitionDueDates: Sept 15 /
   * Dec 15 / Mar 15 of the following year), sliced to the bare
   * yyyy-MM-dd form this pipeline stores. ONE derivation shared by the
   * installment due dates (T-425/T-435) and the payment collectedAt
   * attribution (T-502) — the billing and the collection sides of the
   * import can never disagree about the academic calendar.
   */
  private academicPeriodAnchors(): readonly [string, string, string] {
    // T-638: the shared derivation (etat-identity.ts) — one schedule for
    // the commit, the installments and the dry-run preview.
    // T-660: a CONFIRMED HISTORICAL posting anchors to the period's own
    // clock (its 1 September), so the obligations, the dues and the
    // collection attribution all land in THAT year — never in the
    // current one under today's wall clock.
    return etatAcademicPeriodAnchors(this.etatAnchorDate ?? new Date());
  }

  private buildPaymentRows(
    record: ImportRecord,
    parentId: string,
    studentId: string,
    runId: string,
  ): Payment[] {
    const actorId = this.deps.actorId ?? "excel-import";
    const at = new Date().toISOString();
    // T-502 (DATA-062): the per-field RECORDED-PERIOD anchors. The ETAT
    // workbook records payments as TRANCHE/MONTH buckets (FI/V2/2V/v3,
    // 1T/T2/t3, SEPTEMBRE/DECEMBRE/MARS) — it carries NO per-payment exact
    // dates (the deep-inspection census: Dates: 0 on the ETAT sheets; the
    // only date-bearing sheet, Devis, holds QUOTE dates). Each field's
    // collectedAt anchors to the CANONICAL period of the bucket it was
    // recorded under — the OFFICIAL tranche schedule
    // (getOfficialTuitionDueDates: Sept 15 / Dec 15 / Mar 15) — the SAME
    // anchors the installment rows' due dates use (one schedule, both
    // sides of the import). Fields with NO recorded period (therapy
    // sessions, ancillary services, prior-debt settlements) keep the
    // run timestamp as the honest "recorded at import" value.
    const anchors = this.academicPeriodAnchors();
    // Normalize each bare yyyy-MM-dd anchor to a UTC-midnight ISO timestamp
    // (the collectedAt field's wire format — a bare date string would be
    // parsed inconsistently across the mock/Supabase paths). UTC midnight
    // is also 01:00 Algiers — the calendar day is stable in BOTH zones.
    const anchorTs: readonly [string, string, string] = [
      `${anchors[0]}T00:00:00.000Z`,
      `${anchors[1]}T00:00:00.000Z`,
      `${anchors[2]}T00:00:00.000Z`,
    ];

    // CALC-001 REAL PRICING — expected amounts from the real matrix.
    const { fi: fiExpected, tuitionTranches, transport: transportSchedule, destination } =
      this.realScheduleFor(record);
    const remise = numOrZero(record.remise);

    // The REMISE lands on the V2 tranche ONLY (workbook column-S rule:
    // `=122000-J58`); 2V / v3 are never discounted.
    const expectedTuitionTranches: [number, number, number] = [
      Math.max(0, tuitionTranches[0] - remise),
      tuitionTranches[1],
      tuitionTranches[2],
    ];

    // Expected transport tranche amounts.
    const expectedTransportTranches: [number, number, number] = [
      transportSchedule[1],
      transportSchedule[2],
      transportSchedule[3],
    ];

    // T-638 (FIN-115): the payment-spec table now lives in ONE place
    // (etat-identity.ts → buildEtatPaymentSpecs) — this commit path and
    // the dry-run conflict preview consume the SAME table, so the preview
    // projects exactly what this method will write. The per-field
    // recorded-period anchor rides the spec (period index).
    const specs = buildEtatPaymentSpecs(record, {
      fiExpected,
      expectedTuitionTranches,
      expectedTransportTranches,
      destination,
    });

    const results: Payment[] = [];
    for (const spec of specs) {
      const { field, amount, category, description, expectedAmount } = spec;
      if (amount <= 0) continue;
      const receiptNumber = etatReceipt(studentId, field, this.etatYearId);
      // T-502 (DATA-062): the recorded-period anchor (or the run
      // timestamp for fields with no recorded period) — see the comment
      // at the top of this method.
      const collectedAt = spec.period !== null ? anchorTs[spec.period] : at;
      // PAYMENT BREAKDOWN: detect overpayment — when the paid amount
      // exceeds the expected amount for this tranche.
      const excessAmount = expectedAmount > 0 ? Math.max(0, amount - expectedAmount) : 0;
      const excessRemark = excessAmount > 0
        ? `Surpaiement: payé ${amount} DA au lieu de ${expectedAmount} DA attendus. Excédent ${excessAmount} DA conservé comme crédit parent.`
        : null;
      const payment: Payment = {
        id: `imp-pay-${studentId}-${field}`,
        tenantId: this.deps.tenantId,
        receiptNumber,
        parentId,
        studentId,
        amount,
        method: "cash",
        status: "paid",
        category,
        installmentId: null,
        proofUrl: null,
        notes: `${description} — import Excel run ${runId}`,
        collectedBy: actorId,
        collectedAt,
        createdAt: at,
        updatedAt: at,
        expectedAmount,
        excessAmount,
        excessRemark,
      };
      results.push(payment);
    }
    return results;
  }

  // ── Installments persistence ─────────────────────────────────────────
  //
  // T-425 (the owner's confirmed official model — DATA-044): the Excel
  // file models tuition as the Registration + 3-Tranche structure —
  // FI is a FEE (not a tranche; tranche 0, a non-wave row due at signup)
  // and the tuition tranches are V1/2V/v3 due Sept 15 / Dec 15 / Mar 15
  // (getOfficialTuitionDueDates — the canonical schedule). Transport is
  // 3 tranches (1T/T2/t3) on the same Sept/Dec/Mar rhythm. There is NO
  // 4th tranche — the old "4ème TRANCHE" labels came from the DELETED
  // old workbook's erroneous BON receipt template (migration 0090
  // canonized the error; T-425 corrects it).

  /**
   * BUILD INSTALLMENT ROWS (deferred write — added to pendingInstallments).
   *
   * Returns Installment objects WITHOUT calling `installments.importInstallment()`.
   * The caller adds them to `pendingInstallments`, and the actual write
   * happens ONCE in `commitTransaction` via `bulkImportInstallments`.
   *
   * CALC-001 REAL PRICING: the tuition schedule is the official
   * Registration + 3-Tranche structure (T-425) — the registration FEE
   * (FI, tranche 0, due at signup) + Tranches 1/2/3 (V1/2V/v3, due
   * Sept 15 / Dec 15 / Mar 15) — with the REMISE deducted from the 1st
   * versement (V1 — workbook column-S rule `=122000-J58`; the matrix
   * field is still NAMED v2 from the BON era but IS the V1 sticker).
   * Transport tranches come from the REAL per-town matrix.
   *
   * Negotiated-price rows (the school wrote custom constants in its own
   * workbook formula) are realigned by the T-105 reconciliation below,
   * which absorbs the residual delta into the latest tranche.
   */
  private buildInstallmentRows(
    record: ImportRecord,
    parentId: string,
    studentId: string,
    student: Student | null,
    runId: string,
  ): Installment[] {
    void runId;
    void student;
    const now = new Date();

    // Resolve the academic cycle for the installment rows.
    const mapping = resolveGradeFromClasse(record.classe, record.niveau);
    const cycle: AcademicCycle = mapping.academicLevel === "lycee"
      ? "lycee"
      : mapping.academicLevel === "cem"
        ? "cem"
        : "primaire";

    // Due dates — T-425: the OFFICIAL schedule (getOfficialTuitionDueDates
    // — Sept 15 / Dec 15 / Mar 15, the same triple the batchRegister path
    // and the Finance wave strip use). The registration fee is due at
    // signup (Sept 15); there is no June date anymore (the old Jun 15
    // slot was the phantom 4th tranche's).
    // T-435 (UI-317): now derived from the CANONICAL generator (sliced to
    // the bare yyyy-MM-dd form this pipeline has always stored — the
    // generator's full ISO timestamps are byte-equivalent up to the slice,
    // so the stored format is unchanged).
    // T-502 (DATA-062): the year-derivation + slicing now live in the
    // SHARED academicPeriodAnchors() helper — the SAME anchors the
    // payment rows' collectedAt attribution uses (one schedule, both
    // sides of the import).
    const tuitionDueDates = this.academicPeriodAnchors();
    const registrationDueDate = tuitionDueDates[0];

    // REAL TUITION PRICES from the CALC-001 matrix — per grade (or the
    // AUTISTE schedule). The REMISE lands on the 1st versement (V1 — the
    // matrix's v2 field) ONLY.
    const { fi: fiDue, tuitionTranches, transport: transportSchedule, destination } =
      this.realScheduleFor(record);
    const remise = numOrZero(record.remise);
    // T-425: the official 3-tranche due vector (V1/2V/v3) — the
    // registration fee rides SEPARATELY at tranche 0.
    const netTuitionTrancheDue: readonly [number, number, number] = [
      Math.max(0, tuitionTranches[0] - remise), // Tranche 1 (V1) — remise here only
      tuitionTranches[1],                        // Tranche 2 (2V)
      tuitionTranches[2],                        // Tranche 3 (v3)
    ];

    // Tuition amounts PAID — from the Excel payment columns (grouped for
    // documentation only; the waterfall below POOLS them).
    // T-424 (DATA-041): these columns are the PAYMENT STREAM, not a per-
    // tranche attribution. The 2027/2026 workbook restructured its payment
    // columns (the config-documented V2→V1 relabel: V1 is the FIRST
    // versement with the inscription folded INTO it — the FI column is
    // dead: Σ25,000 across 1 row of 1,139), so mapping V1 straight onto
    // T2 left T1 (INSCRIPTION) permanently unpaid for 1,132/1,137 students
    // while 1,281 rows ended overpaid. The canonical semantics — the SAME
    // `allocatePaymentToInstallments` waterfall the live
    // `collect_and_allocate_payment` RPC implements (oldest-due-first,
    // INV-4 capacity, cross-category when no filter is passed) — is
    // workbook-agnostic: pooled payments fill T1 first, then T2, ... The
    // in-memory oracle (scripts/t-424-tranche-attribution-analysis.ts)
    // proves it matches the workbook's own TOTAL*CREANCE per student for
    // 1,133/1,133 comparable rows (Σremaining 193,477,900 = the workbook
    // exactly) where the straight mapping matched 236/1,138.
    // T-425: the payment POOL is unchanged (the waterfall semantics —
    // DATA-041's fix); only the tranche STRUCTURE it fills changed.
    const tuitionLabels: readonly [string, string, string] = [
      "Tranche 1 — Scolarité (V1)",
      "Tranche 2 — Scolarité (2V)",
      "Tranche 3 — Scolarité (v3)",
    ];
    const registrationLabel = "Frais d'inscription (FI)";

    // REAL TRANSPORT PRICES — per-town from the CALC-001 matrix.
    const hasTransport =
      !!record.distination ||
      String(record.option ?? "").toUpperCase() === "TRNSP";
    const canonicalDestination = destination;
    const transportTrancheDue: [number, number, number] = [
      transportSchedule[1],
      transportSchedule[2],
      transportSchedule[3],
    ];
    let results: Installment[] = [];

    const buildInstallment = (
      category: PaymentCategory,
      trancheNumber: 0 | 1 | 2 | 3,
      label: string,
      amountDue: number,
      amountPaid: number,
      dueDate: string,
    ): Installment => {
      const status = amountPaid >= amountDue && amountDue > 0
        ? "paid"
        : amountPaid > 0
          ? "partial"
          : amountDue > 0
            ? "unpaid"
            : "paid";
      return {
        id: `imp-${parentId}-${studentId}-${category}-T${trancheNumber}`,
        parentId,
        studentId,
        category,
        label,
        amountDue,
        amountPaid,
        amountPending: 0,
        dueDate,
        paidDate: status === "paid" ? now.toISOString() : null,
        status: status as "unpaid" | "partial" | "paid" | "overdue" | "pending_clearance",
        academicCycle: cycle,
        paymentPlan: "tranches",
        isCustomSchedule: false,
        customScheduleNote: null,
      };
    };

    // Tuition installments — T-425 (the owner's official model): the
    // registration FEE at tranche 0 (a non-wave row, due at signup) +
    // EXACTLY 3 tranches (V1/2V/v3) on the official Sept/Dec/Mar schedule.
    // T-424 (DATA-041): built UNPAID — the payment attribution happens
    // through the canonical waterfall AFTER the T-105 due reconciliation
    // (see below), never column-by-column.
    if (fiDue > 0) {
      results.push(buildInstallment(
        "tuition", 0, registrationLabel,
        fiDue, 0, registrationDueDate,
      ));
    }
    for (let i = 0; i < 3; i++) {
      const trancheNumber = (i + 1) as 1 | 2 | 3;
      const amountDue = netTuitionTrancheDue[i];
      if (amountDue === 0) continue;
      results.push(buildInstallment(
        "tuition", trancheNumber, tuitionLabels[i],
        amountDue, 0, tuitionDueDates[i],
      ));
    }

    // Transport installments (3 tranches — 1T/T2/t3) — REAL per-town
    // matrix amounts, on the same official Sept/Dec/Mar rhythm.
    // T-424: built UNPAID (same waterfall rule as tuition).
    if (hasTransport) {
      for (let i = 0; i < 3; i++) {
        const trancheNumber = (i + 1) as 1 | 2 | 3;
        const amountDue = transportTrancheDue[i];
        if (amountDue === 0) continue;
        results.push(buildInstallment(
          "transport", trancheNumber, `Tranche ${trancheNumber} — Transport (${canonicalDestination})`,
          amountDue, 0, tuitionDueDates[i],
        ));
      }
    }

    // ── T-105 / C3 reconciliation (2026-09-01) ────────────────────────────
    // The ledger writes the DEVIS ANNUEL charge as imported from column L
    // (custom negotiated total, ALREADY net of remise), while the tranches
    // above come from the Prices.md grids. Without this step the schedule
    // disagrees with the ledger (the DATA-003 family — migration 0062/0063
    // had to repair it live). Deterministic rule (0062 precedent): the LAST
    // tuition tranche absorbs the delta; a negative delta cascades backwards
    // across tranches, flooring each at 0. Installment is immutable — shifted
    // tranches are REBUILT by index, never mutated.
    const ledgerTarget =
      numOrZero(record.devisAnnuel) + numOrZero(record.dettes) - numOrZero(record.remboursement);
    const tranchesTotal = results.reduce((sum, t) => sum + t.amountDue, 0);
    let alignDelta = Math.round(ledgerTarget - tranchesTotal);
    const byDueDesc = (a: Installment, b: Installment) =>
      new Date(b.dueDate).getTime() - new Date(a.dueDate).getTime() ||
      b.label.localeCompare(a.label);
    if (Math.abs(alignDelta) >= 1) {
      if (alignDelta > 0) {
        const lastTuitionIdx = results
          .map((t, i) => ({ t, i }))
          .filter(({ t }) => t.category === "tuition")
          .sort((a, b) => byDueDesc(a.t, b.t))[0]?.i;
        if (lastTuitionIdx !== undefined) {
          const t = results[lastTuitionIdx];
          results[lastTuitionIdx] = {
            ...t,
            amountDue: t.amountDue + alignDelta,
            customScheduleNote:
              `Alignement devis Excel (T-105): +${alignDelta} DZD absorbés par la dernière tranche`,
          };
        } else {
          results.push(buildInstallment(
            "tuition", 1, "Tranche 1 — Scolarité", alignDelta, 0, tuitionDueDates[2],
          ));
        }
      } else {
        // T-425: the negative cascade mirrors the positive branch's scope —
        // TUITION tranches only, newest-due first (v3 → 2V → V1 → FI). The
        // pre-T-425 code cascaded over EVERY row (transport included): with
        // the BON due dates that was mostly masked (v3@Jun sorted first),
        // but the official schedule (v3@Mar) puts transport T3 ahead of
        // tuition in the date order — flooring fixed per-town transport
        // costs for negotiated-discount rows (14 transport rows on the
        // regression workbook). Transport is a fixed service cost; the
        // negotiated devis delta comes off the tuition, exactly as the
        // T-105 rule documents ("cascades backwards across tranches").
        const ordered = results
          .map((t, i) => ({ t, i }))
          .filter(({ t }) => t.category === "tuition")
          .sort((a, b) => byDueDesc(a.t, b.t));
        for (const { t, i } of ordered) {
          if (alignDelta >= 0) break;
          const take = Math.min(t.amountDue, -alignDelta);
          if (take > 0) {
            results[i] = { ...t, amountDue: t.amountDue - take };
            alignDelta += take;
          }
        }
      }
      // Recompute statuses + paidDate for the shifted tranches (a tranche
      // marked "paid" under the old amountDue may now be partial, and vice
      // versa a reduced tranche may now be fully covered by amountPaid).
      results = results.map((t) => {
        const newStatus: Installment["status"] =
          t.amountDue > 0 && t.amountPaid >= t.amountDue
            ? "paid"
            : t.amountPaid > 0
              ? "partial"
              : t.amountDue > 0
                ? "unpaid"
                : "paid";
        if (newStatus !== t.status) {
          return {
            ...t,
            status: newStatus,
            paidDate: newStatus === "paid" ? now.toISOString() : null,
          };
        }
        return t;
      });
    }

    // ── T-424 / DATA-041 — the canonical waterfall attribution ──────────
    // The row's payment streams (tuition columns + prior-debt settlements
    // + transport columns) are POOLED and allocated oldest-tranche-first
    // through the domain's canonical `allocatePaymentToInstallments` —
    // the SAME INV-4 semantics as the live `collect_and_allocate_payment`
    // RPC (cross-category: a transport versement can complete a tuition
    // tranche, exactly as a counter payment does in the app). This makes
    // the import's per-tranche state agree with (a) the ledger replay
    // (Σdue = L+N−M by the T-105 reconciliation above; Σpaid = the row's
    // payments) and therefore (b) the workbook's own TOTAL*CREANCE per
    // student — the t-424 oracle. The straight column→tranche mapping
    // this replaces produced "T1 INSCRIPTION permanently unpaid while its
    // payments show paid" (the owner's report) on the 2027/2026 workbook.
    // T-425: every tuition-family payment stream is POOLED (the FI column,
    // the three versement columns, the legacy monthly columns and the
    // catch-up) — the waterfall fills the registration fee first (its id
    // `…-T0` sorts before `…-T1` on the Sept-15 due-date tie), then
    // Tranches 1..3. The pool's TOTAL is byte-identical to the pre-T-425
    // sum (the same columns, regrouped) — the waterfall oracle's
    // Σremaining = the workbook's TOTAL*CREANCE is preserved.
    const paymentPool = etatSchedulePaymentPool(record);
    if (paymentPool > 0 && results.length > 0) {
      const allocation = allocatePaymentToInstallments(results, paymentPool, null);
      const byId = new Map(allocation.allocations.map((a) => [a.installmentId, a]));
      results = results.map((t) => {
        const a = byId.get(t.id);
        if (!a) return t;
        return {
          ...t,
          amountPaid: Math.round(a.newAmountPaid),
          amountPending: Math.round(a.newAmountPending),
          status: a.newStatus,
          paidDate: a.fullySatisfied ? now.toISOString() : null,
        };
      });
    }

    // Drop zero-due rows the reconciliation may have emptied (the build-time
    // skip rule's post-reconciliation twin — a 0-due/0-paid row carries no
    // information and would render as a phantom "paid" tranche).
    results = results.filter((t) => t.amountDue > 0 || t.amountPaid > 0);

    return results;
  }

  // ── Generic tracked upsert (BON, Devis, REF) ──────────────────────────

  private async upsertTrackedRecord(
    schema: ImportSchema,
    record: ImportRecord,
    identityKeys: readonly string[],
    runId: string,
  ): Promise<UpsertResult> {
    // Non-ETAT schemas don't resolve to domain entities — pass an empty list.
    this.trackInsertedRow(schema.name, record, identityKeys, runId, []);
    return { action: "insert" };
  }

  private trackInsertedRow(
    schemaName: string,
    record: ImportRecord,
    identityKeys: readonly string[],
    runId: string,
    entities: ReadonlyArray<{ kind: InsertedEntityKind; entity: Parent | Student | LedgerEntry | Payment | Installment }>,
  ): void {
    const identity: Record<string, string | number> = {};
    for (const key of identityKeys) {
      const v = record[key.toLowerCase()] ?? record[key];
      if (v !== undefined && v !== null && v !== "") {
        identity[key] = typeof v === "number" ? v : String(v);
      }
    }
    const row: InsertedRow = {
      id: uuid(),
      schemaName,
      runId,
      record,
      identity,
      checksum: "", // Computed lazily to avoid async in sync helper.
      insertedAt: new Date().toISOString(),
      entities,
    };
    const list = this.rowsByRun.get(runId) ?? [];
    list.push(row);
    this.rowsByRun.set(runId, list);
  }
}

// ── PERF-503 (T-417): module-scope batch support types ─────────────────────

/**
 * One row of an ETAT batch, carrying the prebuilt student input and the
 * row's resolved action (filled in as the family task processes it).
 */
interface EtatRowTask {
  readonly record: ImportRecord;
  readonly rowIndex: number;
  studentInput: CreateStudentInput;
  action: "insert" | "update" | "skip";
}

/**
 * One family — the CONCURRENCY UNIT of the ETAT batch. All rows that
 * resolve to the same parent identity are processed strictly in row
 * order inside one family task, so every intra-family semantic of the
 * sequential importer is preserved (parent create-once, sibling student
 * identity resolution, duplicate-row update chains, per-row retry after
 * a create failure).
 *
 * - `resolvedParent` is set for snapshot-matched families (pre-existing
 *   parent) and for intent families once the first `createParent` lands.
 * - `pendingInput` is the FIRST row's parent input — the one the create
 *   uses; a later row of the same family retries with ITS OWN input when
 *   an earlier attempt failed (the legacy per-row retry semantics).
 * - `snapshotStudents` are the pre-existing students of the resolved
 *   parent (search("") order); `createdStudents` are the students this
 *   run created for the family (newest first — search parity).
 */
interface EtatFamily {
  pendingInput: CreateParentInput | null;
  resolvedParent: Parent | null;
  readonly snapshotStudents: Student[];
  createdStudents: Student[];
  readonly rowTaskIndexes: number[];
}

/**
 * The in-memory parent index behind the batch pre-resolution — ONE
 * implementation of the legacy multi-pronged parent identity match
 * (phone → email → placeholder name stages, incl. the legacy "Tuteur"
 * format), served from a snapshot instead of per-row repository
 * searches.
 *
 * Entries are PREPENDED as they are registered (intents) or lazily
 * created (snapshot parents), mirroring how both repository layers
 * surface newly created rows FIRST in search results.
 */
class BatchParentIndex {
  private entries: Array<{
    phone: string | null;
    email: string | null;
    firstName: string;
    lastName: string;
    displayName: string | null;
    family: EtatFamily | null;
    parent: Parent | null;
  }> = [];

  constructor(
    private readonly makeExistingFamily: (parent: Parent) => EtatFamily,
  ) {}

  /** Register a snapshot (pre-existing) parent. */
  addExisting(parent: Parent): void {
    this.entries.unshift({
      phone: parent.phone,
      email: parent.email,
      firstName: parent.firstName,
      lastName: parent.lastName,
      displayName: parent.displayName,
      family: null, // lazily bound on first resolve
      parent,
    });
  }

  /** Register a pending create intent for a NEW family. */
  registerIntent(input: CreateParentInput, family: EtatFamily): void {
    this.entries.unshift({
      phone: input.phone ?? null,
      email: input.email ?? null,
      firstName: input.firstName,
      lastName: input.lastName,
      displayName: input.displayName ?? null,
      family,
      parent: null,
    });
  }

  /**
   * The legacy `findExistingParent` match strategy, verbatim:
   *   1. exact phone match (when the input phone is real);
   *   2. exact email match;
   *   3. placeholder stages — (firstName, lastName) under a "(inconnu)"
   *      phone, then exact displayName, then the legacy "Tuteur"
   *      firstName format.
   * Returns the bound family, or null when the row must CREATE the
   * parent.
   */
  resolveFamilyFor(input: CreateParentInput): EtatFamily | null {
    if (input.phone && input.phone !== "(inconnu)") {
      const hit = this.entries.find((e) => e.phone === input.phone);
      if (hit) return this.bind(hit);
    }
    if (input.email) {
      const hit = this.entries.find((e) => e.email === input.email);
      if (hit) return this.bind(hit);
    }
    // Placeholder parent — match by name to keep re-imports idempotent.
    const byName = this.entries.find(
      (e) =>
        e.phone === "(inconnu)" &&
        e.firstName === input.firstName &&
        e.lastName === input.lastName,
    );
    if (byName) return this.bind(byName);
    const byDisplayName = this.entries.find(
      (e) =>
        e.phone === "(inconnu)" &&
        input.displayName !== null &&
        e.displayName === input.displayName,
    );
    if (byDisplayName) return this.bind(byDisplayName);
    // Backward-compat: also match the OLD placeholder format where
    // firstName was "Tuteur".
    const byLegacyTuteur = this.entries.find(
      (e) =>
        e.phone === "(inconnu)" &&
        e.firstName === "Tuteur" &&
        e.lastName === input.lastName,
    );
    if (byLegacyTuteur) return this.bind(byLegacyTuteur);
    return null;
  }

  /**
   * T-438: resolve the family for a KNOWN parent id (an ER-confirmed
   * binding's target). Returns null when the id is not in the index (the
   * caller falls back to the legacy strategy).
   */
  resolveFamilyByParentId(parentId: string): EtatFamily | null {
    const hit = this.entries.find((e) => e.parent?.id === parentId);
    if (!hit) return null;
    return this.bind(hit);
  }

  /** The snapshot parents as T-414 CanonicalEntityRefs (the matcher's view). */
  toEntityRefs(): CanonicalEntityRef[] {
    return this.entries
      .filter((e) => e.parent !== null)
      .map((e) => ({
        kind: "parent" as const,
        id: (e.parent as NonNullable<typeof e.parent>).id,
        attributes: {
          code: (e.parent as NonNullable<typeof e.parent>).code,
          displayName: (e.parent as NonNullable<typeof e.parent>).displayName ?? "",
          phone: (e.parent as NonNullable<typeof e.parent>).phone,
          firstName: (e.parent as NonNullable<typeof e.parent>).firstName,
          lastName: (e.parent as NonNullable<typeof e.parent>).lastName,
        },
      }));
  }

  /** Bind a snapshot entry to its (lazily created) family. */
  private bind(entry: { parent: Parent | null; family: EtatFamily | null }): EtatFamily | null {
    if (entry.family) return entry.family;
    if (entry.parent) {
      const family = this.makeExistingFamily(entry.parent);
      entry.family = family;
      return family;
    }
    return null;
  }
}

/**
 * PERF-503 (T-417): a bounded-concurrency worker pool.
 *
 * Processes `items` through `worker` with at most `limit` workers
 * running at any time (work-stealing over a shared cursor — JS's
 * single-threaded event loop makes the cursor increment atomic between
 * awaits, so no locking is needed). Workers never throw: a worker error
 * propagates out of `runPool` after the in-flight workers settle — the
 * caller (the engine) turns it into the atomic rollback, exactly like a
 * legacy per-row throw.
 */
async function runPool<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const width = Math.max(1, Math.min(limit, items.length));
  const runners: Array<Promise<void>> = [];
  for (let w = 0; w < width; w++) {
    runners.push(
      (async () => {
        while (true) {
          const index = cursor++;
          if (index >= items.length) return;
          await worker(items[index]);
        }
      })(),
    );
  }
  await Promise.all(runners);
}

/** Compute checksums asynchronously after batching (kept for API parity). */
export async function hashRecord(record: ImportRecord): Promise<string> {
  return objectChecksum(record as Record<string, unknown>);
}

/** Coerce a possibly-null/undefined/NaN field value to a clean number. */
function numOrZero(v: unknown): number {
  // T-638: the shared implementation (etat-identity.ts) — one home.
  return sharedNumOrZero(v);
}
