import { heartbeat } from "../../shared/heartbeat";
/**
 * Desktop financial freshness + realtime bridge.
 *
 * The financial UI consumes repository Observables, but Supabase repositories
 * intentionally keep their data in SubjectBehavior caches. Before this bridge
 * existed, those caches had only TTL/focus freshness and no event source that
 * refreshed them while the window stayed open. The result was stale payments,
 * stale tranches, stale expenses, and a debt summary that could disagree with
 * the canonical ledger replay.
 *
 * This module is deliberately an infrastructure seam, not a second financial
 * engine:
 *   - realtime events only INVALIDATE/REFRESH caches;
 *   - debt is computed through the canonical desktop ledger engine;
 *   - the existing Supabase repositories remain the mutation owners;
 *   - the existing audit_logs realtime stream is used as a fallback event bus
 *     because financial mutations are required to emit audit entries;
 *   - a low-frequency polling fallback makes freshness deterministic even when
 *     a table is not currently a member of the Supabase Realtime publication.
 *
 * No service_role/secret key is used here. The renderer uses the same public
 * Supabase client as the rest of the application.
 */

import type {
  RealtimeChannel,
  Session as SupabaseSession,
  SupabaseClient,
} from "@supabase/supabase-js";
import type { Repositories } from "../../app/providers/repository-provider";
import type { DebtRepository, Observable } from "../../domain/repository/repository";
import type { DebtSummary } from "../../domain/model/payment";
import type { LedgerEntry } from "../../domain/model/ledger";
import type { Parent } from "../../domain/model/parent";
import type { Student } from "../../domain/model/student";
import { parentDisplayName } from "../../domain/model/parent";
import { computeParentSummary } from "../../domain/calc/ledger/balance";
import { buildOverdueDueDateMap, maxDaysOverdueFromLedger } from "../../domain/calc/ledger/overdue";
// T-405 (financial-rules §15) — the aging record type for the delegating facade.
import type { DebtAgingAnalysis, DebtAgingThresholds } from "../../domain/calc/ledger/debt-aging";
import { agingBucketFromDays } from "../../domain/calc/payment/queries";
import { SubjectBehavior } from "../mock/subject-behavior";
import { getSupabaseRepositories } from "./supabase-repositories";
import {
  callCollectionRpc,
  errorMessage,
  getTenantId,
  readWithSeedRetry,
} from "./repositories/supabase-shared-repositories";
import {
  getSupabaseClient,
  isSupabaseConfigured,
  useSupabase,
} from "./supabase-client";
import type { LedgerEntryRow } from "./types";

/** Tables whose changes can invalidate the Finance hub. */
export const FINANCE_REALTIME_TABLES = [
  "payments",
  "installments",
  "ledger_entries",
  "expense_tickets",
  "parents",
  "students",
] as const;

const FINANCE_AUDIT_ACTION_PREFIXES = [
  "payment.",
  "installment.",
  "ledger.",
  "expense.",
  "debt.",
  "parent.",
  "student.",
] as const;

const FINANCE_AUDIT_ENTITY_TYPES = new Set([
  "payment",
  "installment",
  "ledger_entry",
  "expense",
  "parent",
  "student",
]);

const REFRESH_DEBOUNCE_MS = 75;
const FALLBACK_POLL_MS = 30_000;
const PAGE_SIZE = 1_000;

type DebtParent = Pick<Parent, "id" | "firstName" | "lastName" | "displayName" | "phone">;
type DebtStudent = Pick<Student, "parentId">;

/**
 * Pure canonical debt projection used by the realtime facade and its tests.
 *
 * IMPORTANT: this function does not calculate debt by summing installments.
 * It replays the canonical ledger summary for each parent, exactly like the
 * existing mock DebtRepository and the Supabase parent-financial-profile path.
 */
export function buildCanonicalDebtSummary(
  parents: readonly DebtParent[],
  students: readonly DebtStudent[],
  ledgerEntries: readonly LedgerEntry[],
): DebtSummary[] {
  const byParent = new Map<string, LedgerEntry[]>();
  for (const entry of ledgerEntries) {
    const entries = byParent.get(entry.parentId);
    if (entries) entries.push(entry);
    else byParent.set(entry.parentId, [entry]);
  }
  const counts = new Map<string, number>();
  for (const { parentId } of students) counts.set(parentId, (counts.get(parentId) ?? 0) + 1);
  return parents
    .map((parent) => {
      const parentEntries = byParent.get(parent.id) ?? [];
      const dueDateMap = buildOverdueDueDateMap(parentEntries);
      const summary = computeParentSummary(
        parentEntries,
        parent.id,
        parentDisplayName(parent),
        dueDateMap,
      );
      const daysOverdue = maxDaysOverdueFromLedger(parentEntries);
      return {
        parentId: parent.id,
        parentName: parentDisplayName(parent),
        parentPhone: parent.phone,
        studentCount: counts.get(parent.id) ?? 0,
        outstandingAmount: summary.totalOutstanding,
        daysOverdue,
        bucket: agingBucketFromDays(daysOverdue),
      } satisfies DebtSummary;
    })
    .filter((summary) => summary.outstandingAmount > 0.001)
    .sort((a, b) => b.outstandingAmount - a.outstandingAmount);
}

/** Whether an audit event can affect a Finance surface. */
export function isFinanceAuditEvent(event: {
  action?: string | null;
  entityType?: string | null;
}): boolean {
  const action = event.action ?? "";
  const entityType = event.entityType ?? "";
  return (
    FINANCE_AUDIT_ENTITY_TYPES.has(entityType) ||
    FINANCE_AUDIT_ACTION_PREFIXES.some((prefix) => action.startsWith(prefix))
  );
}

function mapLedgerRowForCanonicalDebt(row: LedgerEntryRow): LedgerEntry {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    accountId: row.account_id,
    parentId: row.parent_id,
    studentId: row.student_id,
    category: row.category as LedgerEntry["category"],
    amount: Number(row.amount ?? 0),
    type: (row.entry_type ?? "charge") as LedgerEntry["type"],
    sourceType: (row.source_type ?? "manual_entry") as LedgerEntry["sourceType"],
    sourceId: row.source_id ?? row.id,
    method: (row.method ?? null) as LedgerEntry["method"],
    receiptNumber: row.receipt_number ?? null,
    paymentStatus: (row.payment_status ?? null) as LedgerEntry["paymentStatus"],
    reversesId: row.reverses_id ?? row.reverses_entry_id ?? null,
    description: row.description ?? "",
    actorId: row.actor_id ?? "system",
    actorName: row.actor_name ?? "System",
    at: row.at ?? row.entry_date ?? row.created_at,
    metadata: (row.metadata as LedgerEntry["metadata"]) ?? {},
  };
}

type QueryResult<T> = PromiseLike<{
  data: T[] | null;
  error: { message: string } | null;
}>;

/**
 * PERF-508 (T-430): the KEYSET walk — every page an index scan on the
 * primary key (`id > lastId`), never a growing OFFSET window. Used for the
 * debt refresh's parents/students reads (no collection RPC exists for
 * them); the ledger goes RPC-first below.
 */
async function fetchAllPagesKeyset<T>(
  build: (lastId: string) => QueryResult<T>,
): Promise<T[]> {
  const rows: T[] = [];
  let lastId = "";
  for (;;) {
    const response = await build(lastId);
    if (response.error) throw new Error(response.error.message);
    const page = response.data ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
    const last = page[page.length - 1] as { id?: string } | undefined;
    if (!last?.id) break;
    lastId = last.id;
  }
  return rows;
}

/**
 * PERF-508 (T-430): the ledger collection — RPC FIRST
 * (`read_ledger_entries_collection`, migration 0123: one immune jsonb
 * round trip — SECURITY DEFINER, no per-row RLS policy chain, no
 * 1,000-row cap) with the direct KEYSET read as the version-skew fallback
 * (§15.62c). The display order (entry_date ascending) is restored
 * in-memory on the fallback path.
 */
async function fetchLedgerCollection(
  client: SupabaseClient,
  tenantId: string,
): Promise<LedgerEntryRow[]> {
  const rpcRows = await callCollectionRpc<LedgerEntryRow>(client, "read_ledger_entries_collection");
  if (rpcRows) return rpcRows;
  return fetchAllPagesKeyset<LedgerEntryRow>(async (lastId) => {
    const base = client
      .from("ledger_entries")
      .select("*")
      .eq("tenant_id", tenantId);
    const { data, error } = await (lastId ? base.gt("id", lastId) : base)
      .order("id", { ascending: true })
      .limit(PAGE_SIZE);
    return { data: (data ?? []) as LedgerEntryRow[], error: error as { message: string } | null };
  });
}

/**
 * Finance-specific DebtRepository facade.
 *
 * Existing mutation methods intentionally delegate unchanged. Only the debt
 * summary read is replaced because the original Supabase implementation was
 * a one-shot installment aggregation, while the canonical debt contract is a
 * ledger replay and must remain reactive.
 */
export class RealtimeFinancialDebtRepository implements DebtRepository {
  private readonly summary = new SubjectBehavior<DebtSummary[]>([]);
  private refreshInFlight: Promise<void> | null = null;

  constructor(
    private readonly base: DebtRepository,
    private readonly client: SupabaseClient,
  ) {}

  observeSummary(): Observable<DebtSummary[]> {
    void this.refreshSummary();
    return this.summary;
  }

  async refreshSummary(): Promise<void> {
    if (this.refreshInFlight) return this.refreshInFlight;
    this.refreshInFlight = this.performRefresh().finally(() => {
      this.refreshInFlight = null;
    });
    return this.refreshInFlight;
  }

  private async performRefresh(): Promise<void> {
    const tenantId = getTenantId();
    if (!tenantId) {
      this.summary.set([]);
      return;
    }

    // T-504 (PERF-510, the 2026-10-12 recurrence): the WHOLE refresh is now
    // ONE retry unit. The owner's console showed the exact prior failure
    // shape: a transient 500 on `read_ledger_entries_collection` (inside the
    // Promise.all below) propagated straight to this method's catch — ONE
    // degraded boot round lost the WHOLE canonical debt refresh, parents and
    // students included, with no retry until the next bridge trigger. The
    // readWithSeedRetry ladder (the same one the finance seeds climb — the
    // callCollectionRpc contract "the seed's retry ladder handles transient
    // failures" finally true HERE too) retries the whole unit with the
    // documented backoff; a FINAL failure keeps the last known summary
    // (the seedAging convention) and logs the readable cause (the previous
    // `(e as Error).message` printed "[object Object]" for PostgREST
    // errors, hiding the 500).
    const outcome = await readWithSeedRetry(async () => {
      // PERF-508 (T-430, issues #24/#25 Track 3 item 4): the ledger read is
      // RPC FIRST (`read_ledger_entries_collection`, migration 0123 — the
      // SECURITY DEFINER one-round-trip path immune to the per-row RLS
      // policy chain and the 1,000-row cap; the SAME convention the T-423
      // financial seeds use) with the direct KEYSET read as the
      // version-skew fallback (§15.62c). Parents/students (no collection
      // RPC exists for them) walk the primary key instead of OFFSET
      // windows.
      const [parents, students, ledgerRows] = await Promise.all([
        fetchAllPagesKeyset(async (lastId) => {
          const base = this.client
            .from("parents")
            .select("id, first_name, last_name, display_name, primary_phone")
            .eq("tenant_id", tenantId)
            .is("deleted_at", null);
          const { data, error } = await (lastId ? base.gt("id", lastId) : base)
            .order("id", { ascending: true })
            .limit(PAGE_SIZE);
          return { data: (data ?? []) as Array<{ id: string; first_name?: string | null; last_name?: string | null; display_name?: string | null; primary_phone?: string | null }>, error: error as { message: string } | null };
        }),
        fetchAllPagesKeyset(async (lastId) => {
          const base = this.client
            .from("students")
            .select("id, parent_id")
            .eq("tenant_id", tenantId)
            .is("deleted_at", null);
          const { data, error } = await (lastId ? base.gt("id", lastId) : base)
            .order("id", { ascending: true })
            .limit(PAGE_SIZE);
          return { data: (data ?? []) as Array<{ id: string; parent_id: string }>, error: error as { message: string } | null };
        }),
        fetchLedgerCollection(this.client, tenantId),
      ]);

      const parentDirectory: DebtParent[] = parents.map((row) => ({
        id: String((row as { id: string }).id),
        firstName: (row as { first_name?: string | null }).first_name ?? "",
        lastName: (row as { last_name?: string | null }).last_name ?? "",
        displayName: (row as { display_name?: string | null }).display_name ?? null,
        phone: (row as { primary_phone?: string | null }).primary_phone ?? "",
      }));
      const studentDirectory: DebtStudent[] = students.map((row) => ({
        parentId: String((row as { parent_id: string }).parent_id),
      }));
      const ledgerEntries = (ledgerRows as LedgerEntryRow[]).map(mapLedgerRowForCanonicalDebt);

      this.summary.set(
        buildCanonicalDebtSummary(parentDirectory, studentDirectory, ledgerEntries),
      );
    });
    if (!outcome.ok) {
      // Keep the last known truthful summary on a transient refresh failure
      // (the seedAging convention — the retry ladder above already exhausted
      // its attempts).
      console.warn(
        "[FinancialRealtime] canonical debt refresh failed:",
        errorMessage(outcome.error),
      );
    }
  }

  observeParentProfile(parentId: string) {
    return this.base.observeParentProfile(parentId);
  }

  // T-405 — the aging surface delegates to the base repository (the
  // 0111 canonical RPC); the realtime bridge's refreshAll() forces its
  // re-query via refreshAging().
  observeAging(): Observable<DebtAgingAnalysis[]> {
    return this.base.observeAging();
  }

  // T-443 (DEBT-101) — the ACTIVE-thresholds surface delegates to the base
  // repository (the 0133 light reader + the aging seed's applied values);
  // the bridge's refreshAll() re-seeds it via refreshAging().
  observeThresholds(): Observable<DebtAgingThresholds> {
    return this.base.observeThresholds();
  }

  async refreshAging(): Promise<void> {
    return this.base.refreshAging();
  }

  sendReminder(parentId: string) {
    return this.base.sendReminder(parentId);
  }

  broadcastReminders(minDaysOverdue?: number, actorId?: string) {
    return this.base.broadcastReminders(minDaysOverdue, actorId);
  }

  lockDelinquentAccounts(minDaysOverdue?: number, actorId?: string) {
    return this.base.lockDelinquentAccounts(minDaysOverdue, actorId);
  }
}

const installedDebtFacades = new WeakMap<Repositories, RealtimeFinancialDebtRepository>();

function installDebtFacade(
  repositories: Repositories,
  client: SupabaseClient,
): RealtimeFinancialDebtRepository {
  const existing = installedDebtFacades.get(repositories);
  if (existing) return existing;

  const facade = new RealtimeFinancialDebtRepository(repositories.debt, client);
  Object.defineProperty(repositories, "debt", {
    configurable: true,
    enumerable: true,
    writable: true,
    value: facade,
  });
  installedDebtFacades.set(repositories, facade);
  return facade;
}

let runtimeStarted = false;

/**
 * PERF-504 (T-420, 2026-09-27): the bulk-import pause seam.
 *
 * THE DEFECT (live evidence, issue #20): the bridge refreshes EIGHT full
 * collections (parents + students + payments + installments + ledger +
 * expenses + debt summary + debt aging — unlimited SELECTs on the growing
 * tables) with a 75 ms debounce. A bulk Excel import emits ~1,400 realtime
 * INSERT events over its lifetime, so the debounce fires refreshAll()
 * essentially back-to-back for the WHOLE import — the UI's own re-seed
 * storm competes with the import's writes for the transaction pooler and
 * exhausts it (159 statement timeouts + 166 gateway 504s in the owner's
 * logs), which is what killed the import's financial flush mid-flight
 * (IMPORT-112/113).
 *
 * The seam: `pauseFinancialRealtime()` suppresses every refresh trigger
 * (realtime events, the audit fallback, the 30 s fallback poll — and any
 * already-scheduled debounce); `resumeFinancialRealtime()` performs
 * exactly ONE refreshAll from a healthy pool and re-arms the bridge.
 * Interactive freshness outside imports is UNCHANGED (a single payment
 * still refreshes after 75 ms).
 */
let realtimePaused = false;
let refreshPendingWhilePaused = false;
let triggerFinancialRefresh: (() => Promise<void>) | null = null;

/**
 * Pause the financial realtime refresh bridge (bulk-import mode).
 *
 * Idempotent and safe when the bridge never started (mock mode, or Supabase
 * not configured) — the flag is simply never read.
 */
export function pauseFinancialRealtime(): void {
  realtimePaused = true;
  refreshPendingWhilePaused = false;
}

/**
 * Resume the bridge after a bulk import: ONE refreshAll (the import's
 * thousands of events collapse into a single re-seed from a healthy pool),
 * then normal debounced operation resumes.
 */
export async function resumeFinancialRealtime(): Promise<void> {
  if (!realtimePaused) return;
  realtimePaused = false;
  if (!refreshPendingWhilePaused) return;
  refreshPendingWhilePaused = false;
  if (triggerFinancialRefresh) {
    try {
      await triggerFinancialRefresh();
    } catch {
      // The bridge is an enhancement — a failed refresh never propagates.
    }
  }
}

/**
 * Start the desktop Finance realtime bridge once for the process.
 *
 * The bridge waits for an authenticated Supabase session before arming the
 * channel, so realtime does not accidentally subscribe anonymously at app
 * boot and stay there after login.
 */
export async function startFinancialRealtime(): Promise<void> {
  if (runtimeStarted || !useSupabase || !isSupabaseConfigured()) return;
  runtimeStarted = true;

  try {
    const client = getSupabaseClient();
    const repositories = getSupabaseRepositories();
    const debt = installDebtFacade(repositories, client);

    let channel: RealtimeChannel | null = null;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackTimer: (() => void) | null = null;
    let auditUnsubscribe: (() => void) | null = null;
    let armed = false;

    let healthy = false;
    let lastEvent = -Infinity;
    let current: Promise<void> | undefined;
    let dirty = false;
    const refreshAll = (): Promise<void> => {
      if (current) {
        dirty = true;
        return current;
      }
      current = (async () => {
        do {
          dirty = false;
          await refreshOnce();
        } while (dirty && armed);
      })().finally(() => { current = undefined; });
      return current;
    };
    const refreshOnce = async () => {
      if (realtimePaused) {
        // PERF-504: a bulk import owns the pool — collapse this trigger
        // into the single post-import refresh (resumeFinancialRealtime).
        refreshPendingWhilePaused = true;
        return;
      }
      if (!getTenantId()) return;
      // Reuse the existing repository freshness contract. Every financial
      // repository already listens for window focus; this forces its NEXT
      // observe() call to hit Supabase rather than its old cache timestamp.
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("focus"));
      }

      // Calling observe() is intentional: useObservable subscribes once and
      // does not know about the cache freshness TTL, so the invalidation event
      // must explicitly kick each repository's seed path.
      repositories.parents.observe();
      repositories.students.observe();
      repositories.payments.observe();
      repositories.installments.observe();
      repositories.ledger.observe();
      repositories.expenses.observe();
      await debt.refreshSummary();
      // T-405 — the cross-year debt-aging analysis recomputes on every
      // financial mutation (§15: recalculate when payments/allocations/
      // due dates change).
      await debt.refreshAging();
    };

    // PERF-504 (T-420): expose this runtime's refreshAll to the module-level
    // pause/resume seam (resumeFinancialRealtime performs the ONE deferred
    // refresh after a bulk import).
    triggerFinancialRefresh = refreshAll;

    const scheduleRefresh = () => {
      if (realtimePaused) {
        // PERF-504: no debounce while paused — the events are recorded and
        // satisfied by ONE refresh at resume time.
        refreshPendingWhilePaused = true;
        return;
      }
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        if (typeof window !== "undefined") window.dispatchEvent(new Event("workbook-refresh"));
        void refreshAll();
      }, REFRESH_DEBOUNCE_MS);
    };

    const disarm = () => {
      armed = false;
      healthy = false;
      lastEvent = -Infinity;
      if (channel) {
        void client.removeChannel(channel);
        channel = null;
      }
      auditUnsubscribe?.();
      auditUnsubscribe = null;
      if (fallbackTimer) fallbackTimer();
      fallbackTimer = null;
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = null;
    };

    const arm = async (sessionFromEvent?: SupabaseSession | null) => {
      if (armed) return;
      const session =
        sessionFromEvent ?? (await client.auth.getSession()).data.session;
      if (!session || !getTenantId()) return;
      armed = true;

      channel = client.channel(`desktop-finance-realtime-${Date.now()}`);
      for (const table of FINANCE_REALTIME_TABLES) {
        channel = channel.on(
          "postgres_changes",
          { event: "*", schema: "public", table } as never,
          () => { lastEvent = Date.now(); scheduleRefresh(); },
        );
      }

      const subscription = channel;
      let connected = false;
      channel.subscribe((status) => {
        if (channel !== subscription) return;
        healthy = status === "SUBSCRIBED";
        if (healthy && connected) scheduleRefresh();
        if (healthy) connected = true;
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.warn(`[FinancialRealtime] finance channel status: ${status}`);
        }
      });

      // The audit log publication is already known to be live in this project.
      // It is a safe fallback when a future table has not yet joined the
      // supabase_realtime publication: financial writes are required to audit.
      auditUnsubscribe = repositories.audit.observeActivity().subscribe((event) => {
        if (isFinanceAuditEvent(event)) scheduleRefresh();
      });

      fallbackTimer = heartbeat(() => {
        // A subscription alone doesn't prove publication coverage. Keep a
        // watchdog whenever no real change arrived during this interval.
        if (!healthy || Date.now() - lastEvent >= FALLBACK_POLL_MS) void refreshAll();
      }, FALLBACK_POLL_MS);
      await refreshAll();
    };

    client.auth.onAuthStateChange((_event, session) => {
      if (session) {
        void arm(session);
      } else {
        disarm();
      }
    });

    try {
      const { data } = await client.auth.getSession();
      if (data.session) await arm(data.session);
    } catch {
      // Auth state listener remains installed and will arm after login.
    }
  } catch (error) {
    // A realtime enhancement must never prevent the desktop from starting.
    console.warn(
      "[FinancialRealtime] failed to initialize:",
      error instanceof Error ? error.message : String(error),
    );
  }
}
