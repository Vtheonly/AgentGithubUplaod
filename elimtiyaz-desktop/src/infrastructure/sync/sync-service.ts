import { heartbeat } from "../../shared/heartbeat";
import { isBackendRestricted } from "../../core/backend-restriction";
/**
 * SyncService — the heart of the offline-first sync layer.
 *
 * Responsibilities:
 *   1. Queue Excel-imported mutations (insert/update/delete) locally.
 *   2. NEVER queue mock data — auto-mark them as `skipped_mock` so the
 *      UI can show "X records excluded as mock".
 *   3. Detect online/offline transitions (delegates to OnlineDetector).
 *   4. When online + Supabase configured: drain the pending queue,
 *      pushing each entry via the registered `push` handler.
 *   5. Auto-sync triggers:
 *        - On app startup (if online + configured).
 *        - When the network comes back online (transition offline → online).
 *        - When new entries are queued (debounced 2s).
 *        - On manual `syncNow()` call.
 *   6. Retry with exponential backoff on push failures. After
 *      `maxAttempts` retries, an entry is marked `failed` and surfaces
 *      in the UI.
 *   7. Emit status snapshots via `subscribe()` so the UI (topbar
 *      indicator, settings page) can render the current state.
 *   8. T-171 (SYNC-200) recovery surface: `retryFailed()` re-queues
 *      terminal-failed entries (attempts reset so they get a full fresh
 *      backoff budget), `discardFailed()` removes residue whose data is
 *      already server-side, and `lastSyncAt` is PERSISTED so "Dernière
 *      synchro" survives app restarts and reflects a healthy no-op drain.
 *
 * CRITICAL INVARIANT: mock data is NEVER pushed to Supabase. The
 * `enqueue()` method checks the `isMock` flag at queue time AND the
 * `drain()` method re-checks before each push (defense in depth).
 */

import type {
  SyncConflictRecord,
  SyncEntityKind,
  SyncOperation,
  SyncQueueEntry,
  SyncServiceOptions,
  SyncStatusSnapshot,
} from "./sync-types";
import { SYNC_APPLY_BATCH_SIZE } from "./default-push-handler";
import { getSyncQueueStore } from "./sync-queue-store";
import { getOnlineDetector, OnlineDetector } from "./online-detector";
import {
  computeThreeWay,
  resolveThreeWay,
  type ConflictChoices,
} from "../../domain/calc/diff/three-way";

const DEBOUNCE_MS = 2_000;
const BACKOFF_BASE_MS = 1_000;

/**
 * T-171 (SYNC-200): persisted "last successful sync" timestamp.
 *
 * The pre-T-171 `lastSyncAt` lived ONLY in the in-memory snapshot: every
 * app restart reset it to null, so the settings page showed "Dernière
 * synchro: Jamais" even for a queue whose 3 544 entries were all synced
 * server-side. localStorage survives Electron renderer restarts; the
 * access is wrapped so environments without it degrade to the old
 * in-memory behaviour.
 */
const LAST_SYNC_STORAGE_KEY = "el-imtiyaz.sync.lastSyncAt";

function loadPersistedLastSyncAt(key: string): string | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(key);
    return raw && !Number.isNaN(Date.parse(raw)) ? raw : null;
  } catch {
    return null;
  }
}

function persistLastSyncAt(key: string, iso: string): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(key, iso);
    }
  } catch {
    // Quota/private-mode — the in-memory value still works this session.
  }
}

export interface SyncServiceConstructorOptions extends SyncServiceOptions {
  /**
   * Optional OnlineDetector override. Tests inject a stubbed detector
   * so they can control the online state without touching `navigator`.
   * Production code leaves this undefined — the singleton detector
   * is used.
   */
  onlineDetector?: OnlineDetector;
}

export class SyncService {
  /**
   * The core options get Required<> defaults; the T-298 conflict hooks
   * stay OPTIONAL (undefined = no detection — mock mode / tests); the
   * T-593 batch seam stays OPTIONAL (undefined = the per-item pipeline —
   * version-skew / pre-0005 DBs).
   */
  private readonly opts: Required<Omit<SyncServiceOptions, "origin" | "conflictGuard" | "onConflictDetected" | "onConflictResolved" | "pushBatch">> &
    Pick<SyncServiceOptions, "origin" | "conflictGuard" | "onConflictDetected" | "onConflictResolved" | "pushBatch">;
  private readonly store = getSyncQueueStore();
  private readonly detector: OnlineDetector;
  private snapshot: SyncStatusSnapshot;
  private listeners = new Set<(s: SyncStatusSnapshot) => void>();
  private drainTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: (() => void) | null = null;
  private sessionEpoch = 0;
  private draining = false;
  private restrictedUntil = 0;
  private started = false;
  private generation = 0;
  private unsubscribeDetector?: () => void;
  private opening?: Promise<void>;
  private storageReady = false;

  constructor(opts: SyncServiceConstructorOptions) {
    const { onlineDetector, ...rest } = opts;
    this.opts = {
      autoStart: true,
      pollIntervalMs: 30_000,
      offlinePollIntervalMs: 120_000,
      maxAttempts: 5,
      ...rest,
    };
    this.detector = onlineDetector ?? getOnlineDetector();
    this.snapshot = {
      online: false,
      supabaseConfigured: false,
      syncing: false,
      pendingCount: 0,
      syncedCount: 0,
      failedCount: 0,
      skippedMockCount: 0,
      conflictCount: 0,
      queueUsingFallback: false,
      // T-171: restore the persisted timestamp (was always null at boot).
      lastSyncAt: loadPersistedLastSyncAt(this.lastSyncKey()),
      lastAttemptAt: null,
      lastError: null,
    };
  }

  /** Initialise storage + start listeners. Safe to call multiple times. */
  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    const generation = ++this.generation;
    try {
      await (this.opening ??= this.store.init());
    } catch (error) {
      this.opening = undefined;
      this.started = false;
      throw error;
    }
    if (generation !== this.generation) return;
    this.storageReady = true;
    this.detector.start();
    this.unsubscribeDetector = this.detector.subscribe(() => this.handleOnlineChange());
    // Initial snapshot.
    await this.refreshSnapshot();
    if (generation === this.generation && this.opts.autoStart) {
      this.schedulePoll();
      // Try an immediate drain in case the app started online.
      void this.drain();
    }
  }

  /** Stop all timers + listeners. Used in tests + app shutdown. */
  stop(): void {
    if (this.pollTimer) this.pollTimer();
    if (this.drainTimer) clearTimeout(this.drainTimer);
    ++this.generation;
    this.unsubscribeDetector?.();
    this.detector.stop();
    this.started = false;
  }

  /**
   * Enqueue a mutation for sync.
   *
   * MOCK DATA INVARIANT: when `isMock` is true, the entry is recorded
   * with status `skipped_mock` and is NEVER pushed to Supabase. The
   * entry still counts toward the snapshot so the UI can show "X
   * records excluded as mock".
   *
   * @returns the created queue entry's ID.
   */
  async enqueue(input: {
    entity: SyncEntityKind;
    operation: SyncOperation;
    payload: Record<string, unknown>;
    isMock: boolean;
    sourceFile?: string;
    importRunId?: string;
    /** T-298 (OFFLINE-400): the server-row snapshot at edit start (3-way base). */
    basePayload?: Record<string, unknown> | null;
  }): Promise<string> {
    const origin = this.writeOrigin(input.isMock);
    const id = generateId();
    const now = new Date().toISOString();
    const entry: SyncQueueEntry = {
      id,
      queuedAt: now,
      origin,
      lastAttemptAt: null,
      entity: input.entity,
      operation: input.operation,
      tenantId: this.opts.tenantId(),
      actorId: this.opts.actorId(),
      payload: input.payload,
      isMock: input.isMock,
      sourceFile: input.sourceFile,
      importRunId: input.importRunId,
      basePayload: input.basePayload ?? null,
      conflict: null,
      status: input.isMock ? "skipped_mock" : "pending",
      attempts: 0,
      lastError: null,
    };
    await this.store.add(entry);
    await this.refreshSnapshot();

    // Trigger a drain (debounced) — but only for non-mock entries.
    if (!entry.isMock) {
      this.scheduleDebouncedDrain();
    }
    return id;
  }

  /**
   * Enqueue MULTIPLE mutations in ONE shot — used by the Excel import
   * path which would otherwise call `enqueue()` ~1,170 times in a tight
   * loop (parent + student + ledger_entry per row × ~390 rows).
   *
   * Why this matters: every `enqueue()` call calls `refreshSnapshot()`
   * which emits a snapshot to every subscriber. With 1,170 calls, every
   * subscriber (SyncIndicator, SyncTab, anywhere `useSyncStatus()` is
   * used) re-renders 1,170 times during a single Excel commit. The UI
   * freezes for seconds and the user sees a flood of "sync
   * notifications" — even though only the FINAL count matters.
   *
   * Batching cuts all of that to:
   *   - ONE IndexedDB transaction (much faster than N round-trips).
   *   - ONE `refreshSnapshot()` call (ONE React re-render per consumer).
   *   - ONE debounced drain schedule.
   *
   * @returns the created queue entry IDs in order.
   */
  async enqueueBatch(
    inputs: ReadonlyArray<{
      entity: SyncEntityKind;
      operation: SyncOperation;
      payload: Record<string, unknown>;
      isMock: boolean;
      sourceFile?: string;
      importRunId?: string;
      basePayload?: Record<string, unknown> | null;
    }>,
  ): Promise<string[]> {
    if (inputs.length === 0) return [];
    const tenantId = this.opts.tenantId();
    const actorId = this.opts.actorId();
    // Build all entries up-front so we can write them in a single
    // IndexedDB transaction. Generating IDs + timestamps here (not in
    // a loop inside the store) keeps the store's `addBatch` pure.
    const now = new Date().toISOString();
    const origin = this.writeOrigin(inputs.every(item => item.isMock));
    const entries: SyncQueueEntry[] = inputs.map((input) => {
      const id = generateId();
      return {
        id,
        queuedAt: now,
        origin,
        lastAttemptAt: null,
        entity: input.entity,
        operation: input.operation,
        tenantId,
        actorId,
        payload: input.payload,
        isMock: input.isMock,
        sourceFile: input.sourceFile,
        importRunId: input.importRunId,
        basePayload: input.basePayload ?? null,
        conflict: null,
        status: input.isMock ? "skipped_mock" : "pending",
        attempts: 0,
        lastError: null,
      };
    });
    await this.store.addBatch(entries);
    // ONE snapshot refresh for the whole batch — instead of N.
    await this.refreshSnapshot();

    // Schedule ONE debounced drain (not N). The drain itself already
    // processes all pending entries in a single pass, so multiple
    // schedules would just dedupe to the same timer.
    const hasNonMock = entries.some((e) => !e.isMock);
    if (hasNonMock) {
      this.scheduleDebouncedDrain();
    }
    return entries.map((e) => e.id);
  }

  /**
   * Manually trigger a sync drain. Returns when the drain completes
   * (success or failure). Safe to call when offline — it'll no-op.
   */
  async syncNow(): Promise<{ pushed: number; failed: number; skippedMock: number }> {
    return this.drain({ force: true });
  }

  /**
   * T-171 (SYNC-200): re-queue every TERMINAL-failed entry for a fresh
   * retry cycle.
   *
   * Why this exists: the pre-T-171 drain listed only `pending` entries, so
   * an entry that exhausted `maxAttempts` (5) was dead forever — "Synchroniser
   * maintenant" answered "Aucune entrée à synchroniser" while the topbar
   * badge showed the failures (the owner's 1 170-badge report). Retry resets
   * `attempts` (full fresh backoff budget) and clears `lastAttemptAt` (the
   * backoff window re-opens immediately); `lastError` is kept as history
   * until the next attempt outcome overwrites it.
   *
   * @returns the number of entries re-queued.
   */
  async retryFailed(): Promise<number> {
    // T-662: recovery actions are OWNER-SCOPED — another operator's
    // terminal failures (preserved in the durable store since sign-out no
    // longer clears the queue) are never re-queued from this session.
    const isCurrent = this.sessionGuard();
    const failed = (await this.store.listByStatus("failed")).filter((e) =>
      this.isEntryVisibleToCurrentSession(e),
    );
    if (!isCurrent() || failed.length === 0) return 0;
    await this.store.addBatch(failed.map((entry) => ({
      ...entry,
      status: "pending",
      attempts: 0,
      lastAttemptAt: null,
    })));
    await this.refreshSnapshot();
    if (!isCurrent()) return 0;
    // The re-queued entries are immediately drainable (no backoff window).
    this.scheduleDebouncedDrain();
    return failed.length;
  }

  /**
   * T-171 (SYNC-200): permanently REMOVE every terminal-failed entry.
   *
   * For STALE residue — e.g. the owner's 1 170 mock-era student entries whose
   * data is already present server-side (live-verified: 390 students, no
   * duplicate codes) — retrying can never succeed (mock-era payloads carry
   * local-store IDs that fail server FK validation). Discarding is the
   * honest remedy; the caller must confirm with the user (destructive).
   *
   * @returns the number of entries removed.
   */
  async discardFailed(): Promise<number> {
    // T-662: discard is destructive — it may only remove the CURRENT
    // session owner's terminal failures, never another operator's work.
    const isCurrent = this.sessionGuard();
    const failed = (await this.store.listByStatus("failed")).filter((e) =>
      this.isEntryVisibleToCurrentSession(e),
    );
    if (!isCurrent() || failed.length === 0) return 0;
    await this.store.deleteMany(failed.map((e) => e.id));
    await this.refreshSnapshot();
    return isCurrent() ? failed.length : 0;
  }

  /** Subscribe to snapshot changes (UI indicator, settings page). */
  subscribe(fn: (s: SyncStatusSnapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.snapshot);
    return () => this.listeners.delete(fn);
  }

  /**
   * T-298 (OFFLINE-400): list the entries parked in `conflict` status —
   * the resolver modal's work list (each entry carries its basePayload /
   * payload / conflict record; the 3-way is recomputed at render time).
   */
  async listConflicts(): Promise<SyncQueueEntry[]> {
    const isCurrent = this.sessionGuard();
    const entries = await this.store.listByStatus("conflict");
    return isCurrent() ? entries.filter((e) => this.isEntryVisibleToCurrentSession(e)) : [];
  }

  /**
   * T-298 (OFFLINE-400): apply the resolver's per-field choices to a
   * conflict-parked entry.
   *
   * The 3-way is RECOMPUTED from the entry's own three sides (base =
   * basePayload, local = payload, remote = the conflict record's
   * remotePayload) — no values were duplicated at detection time. The
   * resolved tree replaces the entry payload, the entry re-enters
   * `pending`, the conflict record is cleared, and `onConflictResolved`
   * fires (audit + notification in the production wiring). The next
   * drain re-runs the guard against the LIVE server row: if the remote
   * moved again on the same paths a fresh conflict is detected — never a
   * silent overwrite.
   *
   * @returns the resolved entry, or null when the entry does not exist /
   *         is not parked in conflict status.
   */
  async resolveConflict(
    entryId: string,
    choices: ConflictChoices,
  ): Promise<SyncQueueEntry | null> {
    const isCurrent = this.sessionGuard();
    const conflicts = await this.store.listByStatus("conflict");
    if (!isCurrent()) return null;
    const entry = conflicts.find((e) => e.id === entryId);
    if (!entry || !entry.conflict) return null;
    // T-662: only the current session's owner may adjudicate this
    // conflict — a foreign operator's parked entry is refused (returns
    // null, stays untouched in storage).
    if (!this.isEntryVisibleToCurrentSession(entry)) return null;

    const base = entry.basePayload ?? null;
    const local = entry.payload;
    const remote = entry.conflict.remotePayload;
    const threeWay = computeThreeWay(base, local, remote);
    const resolvedValue = resolveThreeWay(threeWay, choices);
    const resolvedPayload =
      resolvedValue && typeof resolvedValue === "object" && !Array.isArray(resolvedValue)
        ? (resolvedValue as Record<string, unknown>)
        : { value: resolvedValue };

    const resolved: SyncQueueEntry = {
      ...entry,
      payload: resolvedPayload,
      // T-415 (SYNC-109): the adjudicated remote state becomes the NEW BASE —
      // the pre-edit base is stale (the user just decided against it), and
      // keeping it made the next drain re-detect the SAME conflict forever
      // (the resolve → re-park loop; only "remote" choices could terminate).
      // With the remotePayload as the base: an UNMOVED remote equals the new
      // base → only the local side changed → the push proceeds; a remote that
      // genuinely moved again still diverges → a FRESH conflict fires.
      basePayload: entry.conflict?.remotePayload ?? entry.basePayload ?? null,
      status: "pending",
      attempts: 0,
      lastAttemptAt: null,
      lastError: null,
      conflict: null,
    };
    await this.store.update(resolved);
    await this.refreshSnapshot();

    if (!isCurrent()) return null;
    if (this.opts.onConflictResolved) {
      try {
        await this.opts.onConflictResolved(entry, resolved, {
          chosenPaths: Object.keys(choices),
          payload: resolvedPayload,
        });
      } catch {
        // The audit/notification side-effect must never block the queue.
      }
    }

    if (!isCurrent()) return null;
    // The resolved entry is immediately drainable.
    this.scheduleDebouncedDrain();
    return resolved;
  }

  /** Current snapshot (immutable copy). */
  getSnapshot(): SyncStatusSnapshot {
    return { ...this.snapshot };
  }

  /**
   * T-662: re-scope the visible view after a session change (sign-in,
   * sign-out or tenant switch). The durable queue persists across
   * sign-out; the counts, the conflict list and the recovery actions belong
   * to the CURRENT session identity only. Wired by the SyncProvider's
   * session effect.
   */
  async onSessionChanged(): Promise<void> {
    ++this.sessionEpoch;
    this.snapshot = {
      ...this.snapshot,
      pendingCount: 0, syncedCount: 0, failedCount: 0, skippedMockCount: 0, conflictCount: 0,
      lastError: null, lastAttemptAt: null,
      lastSyncAt: loadPersistedLastSyncAt(this.lastSyncKey()),
    };
    this.emit();
    // The provider's first session effect can run while IndexedDB is opening.
    // start() takes the initial snapshot after storage is ready.
    if (this.storageReady) await this.refreshSnapshot();
  }

  /** Settings and its destructive actions share the same ownership rule. */
  async listEntries(): Promise<SyncQueueEntry[]> {
    const isCurrent = this.sessionGuard();
    const entries = await this.store.listAll();
    return isCurrent() ? entries.filter((e) => this.isEntryVisibleToCurrentSession(e)) : [];
  }

  async clearQueue(): Promise<void> {
    const isCurrent = this.sessionGuard();
    const entries = await this.listEntries();
    if (!isCurrent() || this.draining) throw new Error("La session ou la synchronisation a changé. Réessayez.");
    await this.store.deleteMany(entries.map((entry) => entry.id));
    await this.refreshSnapshot();
  }

  /** Raw device store for persistence tests. UI consumers use listEntries(). */
  getStore() {
    return this.store;
  }

  // ── Private helpers ────────────────────────────────────────────────

  // The legacy device-wide timestamp has no trustworthy owner.
  private lastSyncKey(): string {
    const suffix = [this.opts.tenantId(), this.opts.actorId()];
    const origin = this.origin();
    if (origin) suffix.push(origin.project, origin.device);
    return LAST_SYNC_STORAGE_KEY + "." + JSON.stringify(suffix);
  }

  // The generation also distinguishes sign-out and re-login by the same
  // operator, even when the actor and tenant end up identical.
  private sessionGuard(): () => boolean {
    const epoch = this.sessionEpoch;
    const actor = this.opts.actorId();
    const tenant = this.opts.tenantId();
    const origin = this.origin();
    return () => epoch === this.sessionEpoch &&
      (!this.opts.origin || (!!origin && this.origin()?.project === origin.project && this.origin()?.device === origin.device)) &&
      actor === this.opts.actorId() && tenant === this.opts.tenantId();
  }

  private origin() {
    try { return this.opts.origin?.(); } catch { return undefined; }
  }

  private writeOrigin(mock: boolean) {
    const origin = this.origin();
    if (!mock && this.opts.origin && (!origin?.project || !origin.device || !this.storageReady ||
        this.store.isUsingFallback() || !isUuidString(this.opts.tenantId()) ||
        !this.opts.actorId() || this.opts.actorId() === "system")) {
      throw Error("Enregistrement hors ligne impossible. Vérifiez la session et le stockage.");
    }
    return origin;
  }

  private isEntryVisibleToCurrentSession(entry: SyncQueueEntry): boolean {
    // Keep legacy jobs for recovery. Never silently retarget to a new backend.
    if (this.opts.origin || entry.origin) {
      const here = this.origin();
      return !!here?.project && !!here.device && entry.origin?.project === here.project &&
        entry.origin.device === here.device && isUuidString(entry.tenantId) &&
        entry.tenantId === this.opts.tenantId() && !!entry.actorId && entry.actorId !== "system" &&
        entry.actorId === this.opts.actorId();
    }
    const tenant = this.opts.tenantId();
    return !!entry.actorId && entry.actorId === this.opts.actorId() &&
      !!entry.tenantId && (entry.tenantId === tenant ||
        (entry.tenantId === "default" && isUuidString(tenant)));
  }

  private scheduleDebouncedDrain(): void {
    if (this.drainTimer) clearTimeout(this.drainTimer);
    this.drainTimer = setTimeout(() => {
      this.drainTimer = null;
      void this.drain();
    }, DEBOUNCE_MS);
  }

  private schedulePoll(): void {
    const interval = this.snapshot.online
      ? this.opts.pollIntervalMs
      : this.opts.offlinePollIntervalMs;
    if (this.pollTimer) this.pollTimer();
    this.pollTimer = heartbeat(() => {
      void this.drain();
    }, interval);
  }

  private async handleOnlineChange(): Promise<void> {
    await this.refreshSnapshot();
    // Online transition → trigger an immediate drain.
    if (this.snapshot.online && this.snapshot.pendingCount > 0) {
      void this.drain();
    }
    // Re-schedule the poller with the right interval.
    this.schedulePoll();
  }

  private async refreshSnapshot(): Promise<void> {
    const onlineState = this.detector.getState();
    const isCurrent = this.sessionGuard();
    const origin = this.origin();
    const tenant = this.opts.tenantId();
    const actor = this.opts.actorId();
    let counts = this.opts.origin && origin?.project && origin.device && isUuidString(tenant) && actor && actor !== "system"
      ? await this.store.scopedCounts(origin.project, origin.device, tenant, actor)
      : null;
    if (!counts) {
      // Legacy originless queues and non-persistent stores use the same visibility rules as Settings.
      counts = { pending: 0, synced: 0, failed: 0, skipped_mock: 0, conflict: 0 };
      for (const entry of await this.listEntries()) counts[entry.status]++;
    }
    if (!isCurrent()) return;
    const supabaseConfigured = this.opts.isSupabaseConfigured();
    this.snapshot = {
      online: onlineState.online,
      supabaseConfigured,
      syncing: this.draining,
      pendingCount: counts.pending,
      syncedCount: counts.synced,
      failedCount: counts.failed,
      skippedMockCount: counts.skipped_mock,
      conflictCount: counts.conflict,
      queueUsingFallback: this.store.isUsingFallback(),
      lastSyncAt: this.snapshot.lastSyncAt,
      lastAttemptAt: this.snapshot.lastAttemptAt,
      lastError: this.snapshot.lastError,
    };
    this.emit();
  }

  private emit(): void {
    for (const fn of this.listeners) fn(this.getSnapshot());
  }

  /**
   * Drain pending entries. Each entry is pushed via the registered
   * `push` handler. Failures increment `attempts` and apply exponential
   * backoff. After `maxAttempts`, the entry is marked `failed`.
   *
   * MOCK INVARIANT: even though `enqueue()` marks mock entries as
   * `skipped_mock` at queue time, we re-check here as defense in depth.
   * If somehow a mock entry ended up with status `pending`, the drain
   * will skip it (and mark it `skipped_mock`) without calling `push`.
   */
  private async drain(opts: { force?: boolean } = {}): Promise<{ pushed: number; failed: number; skippedMock: number }> {
    if (this.draining || (!opts.force && Date.now() < this.restrictedUntil)) return { pushed: 0, failed: 0, skippedMock: 0 };
    const onlineState = this.detector.getState();
    const supabaseReady = this.opts.isSupabaseConfigured();
    if (!opts.force && (!onlineState.online || !supabaseReady)) {
      return { pushed: 0, failed: 0, skippedMock: 0 };
    }
    if (!onlineState.online || !supabaseReady) {
      // Even force=true can't drain when offline or unconfigured.
      return { pushed: 0, failed: 0, skippedMock: 0 };
    }

    const isCurrent = this.sessionGuard();
    const currentActor = this.opts.actorId();
    const currentTenant = this.opts.tenantId();
    if (!currentActor || currentActor === "system" || !currentTenant) {
      return { pushed: 0, failed: 0, skippedMock: 0 };
    }
    this.draining = true;
    let pushed = 0;
    let failed = 0;
    let skippedMock = 0;

    try {
      await this.refreshSnapshot();
      if (!isCurrent()) return { pushed, failed, skippedMock };
      const pending = await this.store.listByStatus("pending");
      // T-593 (E7A-4): the entries that pass EVERY per-entry gate (the
      // tenant re-scope / the foreign-tenant + actor + mock skips / the
      // backoff window / the conflict guard with its merged payload) are
      // collected here — the push stage below sends them through the
      // transactional batch seam when wired, or per-entry otherwise.
      const ready: Array<{ entry: SyncQueueEntry; merged: Record<string, unknown> | null }> = [];
      for (const entry of pending) {
        if (!isCurrent()) return { pushed, failed, skippedMock };
        let entryToPush = entry;
        // T-662: establish the owner BEFORE any durable legacy migration.
        // Unknown owners and unrelated schools stay untouched on disk.
        if (!entryToPush.actorId || entryToPush.actorId !== currentActor) continue;
        if (!this.isEntryVisibleToCurrentSession(entryToPush)) continue;
        if (entryToPush.tenantId === "default" && isUuidString(currentTenant)) {
          entryToPush = { ...entry, tenantId: currentTenant };
          await this.store.update(entryToPush);
          if (!isCurrent()) return { pushed, failed, skippedMock };
        }

        // DEFENSE IN DEPTH: never push mock data, even if it ended up
        // in pending status (e.g. due to a bug in enqueue).
        if (entryToPush.isMock) {
          const patched: SyncQueueEntry = { ...entryToPush, status: "skipped_mock" };
          await this.store.update(patched);
          skippedMock++;
          continue;
        }

        // Skip entries that are still in backoff window.
        if (entryToPush.lastAttemptAt) {
          const backoffMs = BACKOFF_BASE_MS * Math.pow(2, entryToPush.attempts);
          const nextAllowedAt = new Date(entryToPush.lastAttemptAt).getTime() + backoffMs;
          if (Date.now() < nextAllowedAt) continue;
        }

        // T-298 (OFFLINE-400) — THE NO-SILENT-OVERWRITE GUARD: for an
        // UPDATE entry that carries a base snapshot, run the 3-way check
        // BEFORE pushing. When the current server row and the queued edit
        // diverge on fields BOTH sides changed, the entry parks in
        // `conflict` status (pushed NEVER — the other operator's edit is
        // never silently overwritten), the record is persisted ON the entry
        // (IndexedDB survives restarts; no parallel store), and
        // onConflictDetected fires (audit + notification in the wiring).
        //
        // T-415 (SYNC-108): the guard may answer with a VERDICT — no
        // conflict, but a mergedPayload carrying the remote's non-conflicting
        // changes. The drain then pushes the MERGED payload; pushing the
        // bare local payload would silently revert the remote operator's
        // edits on every field the local edit never touched. Legacy guard
        // shapes (a bare record / null) normalize to conflict-only.
        let mergedPayloadOverride: Record<string, unknown> | null = null;
        if (
          entryToPush.operation === "update" &&
          entryToPush.basePayload &&
          this.opts.conflictGuard
        ) {
          // An unavailable comparison cannot authorize an overwrite.
          const outcome = await this.opts.conflictGuard(entryToPush);
          if (!isCurrent()) return { pushed, failed, skippedMock };
          const isVerdict =
            !!outcome &&
            typeof outcome === "object" &&
            "conflict" in (outcome as unknown as Record<string, unknown>);
          const record: SyncConflictRecord | null = isVerdict
            ? (outcome as unknown as { conflict: SyncConflictRecord | null }).conflict
            : (outcome as SyncConflictRecord | null);
          if (isVerdict) {
            const merged = (outcome as unknown as { mergedPayload?: Record<string, unknown> | null })
              .mergedPayload;
            mergedPayloadOverride = merged && typeof merged === "object" ? merged : null;
          }
          if (record) {
            const parked: SyncQueueEntry = {
              ...entryToPush,
              status: "conflict",
              conflict: record,
              lastAttemptAt: new Date().toISOString(),
              lastError: null,
            };
            await this.store.update(parked);
            if (isCurrent() && this.opts.onConflictDetected) {
              try {
                await this.opts.onConflictDetected(parked, record);
              } catch {
                // The audit/notification side-effect must never block the queue.
              }
            }
            continue; // Parked — the resolver decides; the drain moves on.
          }
        }

        // T-593 (E7A-4): the gates passed — the entry joins the READY set.
        // The push stage after the loop sends the ready set through the
        // transactional batch seam when wired (ONE round trip per bounded
        // chunk), with the per-item handler as the soak-period fallback.
        ready.push({ entry: entryToPush, merged: mergedPayloadOverride });
      }

      // T-593/T-662: commit each acknowledged transaction locally before
      // sending the next. A failure in a later chunk must never replay an
      // earlier one. A local write failure is not a server rollback.
      for (let i = 0; i < ready.length; i += SYNC_APPLY_BATCH_SIZE) {
        if (!isCurrent()) return { pushed, failed, skippedMock };
        const chunk = ready.slice(i, i + SYNC_APPLY_BATCH_SIZE);
        if (this.opts.pushBatch) {
          let acknowledged = false;
          try {
            await this.opts.pushBatch(
              chunk.map(({ entry, merged }) => merged ? { ...entry, payload: merged } : entry),
              isCurrent,
            );
            acknowledged = true;
          } catch (err) {
            if (!isCurrent() || isBackendRestricted(err)) throw err;
            // Only this chunk enters the per-item compatibility fallback.
          }
          if (acknowledged) {
            const lastAttemptAt = new Date().toISOString();
            await this.store.addBatch(chunk.map(({ entry }) => ({
              ...entry, status: "synced", lastAttemptAt, lastError: null,
            })));
            pushed += chunk.length;
            continue;
          }
        }
        for (const { entry, merged } of chunk) {
          if (!isCurrent()) return { pushed, failed, skippedMock };
          const outcome = await this.pushAndRecord(entry, merged, isCurrent);
          if (outcome === "pushed") pushed++;
          else if (outcome === "failed_permanent") failed++;
        }
      }
      if (!isCurrent()) return { pushed, failed, skippedMock };
      // T-171 (SYNC-200): a completed ONLINE drain is a successful sync even
      // when it pushed 0 rows (the queue was already consistent — the daily
      // no-op pass). The pre-T-171 code set lastSyncAt only when pushed > 0,
      // so the settings page could show "Jamais" forever. Persisted so it
      // survives restarts.
      const completedAt = new Date().toISOString();
      this.restrictedUntil = 0;
      this.snapshot.lastSyncAt = completedAt;
      persistLastSyncAt(this.lastSyncKey(), completedAt);
      this.snapshot.lastAttemptAt = completedAt;
      this.snapshot.lastError = null;
    } catch (err) {
      if (!isCurrent()) return { pushed, failed, skippedMock };
      this.snapshot.lastAttemptAt = new Date().toISOString();
      if (isBackendRestricted(err)) {
        // Slow automatic probes for this service. A manual retry can resume immediately.
        this.restrictedUntil = Date.now() + 15 * 60_000;
        this.snapshot.lastError = "Synchronisation suspendue. Les modifications restent en attente.";
      } else {
        this.snapshot.lastError = err instanceof Error ? err.message : String(err);
      }
    } finally {
      this.draining = false;
      await this.refreshSnapshot();
    }
    return { pushed, failed, skippedMock };
  }

  /**
   * T-593 (E7A-4): the per-entry push + bookkeeping — the ORIGINAL drain
   * body, extracted so the batch path's soak-period fallback and the
   * per-item pipeline share ONE implementation (the attempts/backoff/
   * maxAttempts semantics are byte-identical to the pre-batch drain).
   * T-415 (SYNC-108): the MERGED payload is pushed when the guard supplied
   * one (the stored queue entry keeps the operator's local edit — every
   * attempt re-merges against the CURRENT remote row).
   */
  private async pushAndRecord(
    entry: SyncQueueEntry,
    mergedPayloadOverride: Record<string, unknown> | null,
    isCurrent: () => boolean,
  ): Promise<"pushed" | "pending" | "failed_permanent"> {
    try {
      await this.opts.push(
        mergedPayloadOverride
          ? { ...entry, payload: mergedPayloadOverride }
          : entry,
        isCurrent,
      );
    } catch (err) {
      if (!isCurrent() || isBackendRestricted(err)) throw err;
      const attempts = entry.attempts + 1;
      const failed_permanently = attempts >= this.opts.maxAttempts;
      const patched: SyncQueueEntry = {
        ...entry,
        status: failed_permanently ? "failed" : "pending",
        attempts,
        lastAttemptAt: new Date().toISOString(),
        lastError: err instanceof Error ? err.message : String(err),
      };
      await this.store.update(patched);
      return failed_permanently ? "failed_permanent" : "pending";
    }
    await this.store.update({
      ...entry, status: "synced", lastAttemptAt: new Date().toISOString(), lastError: null,
    });
    return "pushed";
  }
}

/** Generate a sortable unique ID for queue entries. */
function generateId(): string {
  return `sync_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * T-171: minimal UUID shape check (8-4-4-4-12 hex). Used ONLY to detect the
 * real session tenant for a legacy "default" entry so the drain can
 * re-scope legacy entries to the real session tenant. NOT a security check —
 * RLS on the server remains the authority for tenant isolation.
 */
function isUuidString(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

/** Singleton instance — lazily constructed on first use. */
let _instance: SyncService | null = null;

export function getSyncService(opts?: SyncServiceOptions): SyncService {
  if (!_instance) {
    if (!opts) {
      throw new Error("SyncService must be initialised with options on first call.");
    }
    _instance = new SyncService(opts);
  }
  return _instance;
}

export function initialiseSyncService(opts: SyncServiceOptions): SyncService {
  if (_instance) {
    console.warn("[SyncService] Already initialised — returning existing instance.");
    return _instance;
  }
  _instance = new SyncService(opts);
  return _instance;
}

/** Test-only: reset the singleton. */
export function _resetSyncServiceForTests(): void {
  if (_instance) _instance.stop();
  _instance = null;
}
