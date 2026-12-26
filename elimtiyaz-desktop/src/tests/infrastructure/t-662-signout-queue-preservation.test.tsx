/**
 * T-662 — sign-out queue preservation regression suite (SYNC-102
 * supersession).
 *
 * The assignment (docs/recovery/OFFLINE-WORK.md work item 2): reproduce
 * enqueue → network loss → sign-out → restart → same user. The pre-T-662
 * auth-provider called getSyncQueueStore().clear() on sign-out — every
 * operator's outstanding offline work was destroyed at the logout click.
 * Removing the clear alone would resurrect the original SYNC-102 defect
 * (user A's entries surfaced and pushed under user B's session), so the
 * fix pairs preservation with owner-scoped visibility:
 *
 *   1. sign-out does NOT touch the durable queue (the visible session
 *      state is cleared; the storage survives for the authorized owner).
 *   2. The snapshot counts, the conflict list, the retry/discard actions
 *      and the drain's pushes are scoped to the CURRENT session's actor +
 *      tenant (only an owned "default" placeholder may be
 *      re-scoped, unattributed entries remain quarantined).
 *   3. A signed-out ("system") session neither sees nor pushes another
 *      operator's entries.
 *   4. After a restart, the SAME user's preserved work drains exactly once.
 *
 * Harness notes: fake-indexeddb/auto gives the store a REAL IndexedDB so
 * the restart leg exercises the durable path (close → reopen the same
 * database, never a wipe). The service-level harness mirrors
 * t-171-sync-recovery.test.ts (structural OnlineDetector stub).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import "fake-indexeddb/auto";
import { renderHook, act } from "@testing-library/react";
import type { ReactNode } from "react";
import { AuthProvider, useAuth } from "../../app/providers/auth-provider";
import {
  RepositoryProvider,
  mockRepositories,
  type Repositories,
} from "../../app/providers/repository-provider";
import {
  SyncService,
  _resetSyncServiceForTests,
} from "../../infrastructure/sync/sync-service";
import {
  getSyncQueueStore,
  _resetSyncQueueStoreForTests,
} from "../../infrastructure/sync/sync-queue-store";
import type { SyncQueueEntry } from "../../infrastructure/sync/sync-types";
import type { AuthRepository } from "../../domain/repository/repository";
import type { Result } from "../../core/result";
import { Ok, Err } from "../../core/result";
import { Errors } from "../../core/app-error";
import type { Session } from "../../core/rbac/session";
import { Role } from "../../core/rbac/roles";
import type { Permission } from "../../core/rbac/permissions";

const TENANT_A = "00000000-0000-0000-0000-000000000001";
const TENANT_B = "00000000-0000-0000-0000-000000000002";
const EMAIL = "clerk@el-imtiyaz.test";
const PASSWORD = "Passw0rd1";
const SESSION_KEY = "el-imtiyaz.session";

function makeSession(userId: string, tenantId: string): Session {
  return {
    userId,
    tenantId,
    email: EMAIL,
    displayName: "Clerk Test",
    avatarUrl: null,
    role: Role.SupportStaff,
    permissions: new Set<Permission>([]),
    accessToken: "test-access-token",
    refreshToken: null,
    expiresAt: Date.now() + 3600_000,
    locale: "fr",
  };
}

/**
 * Minimal auth repository — the sign-out path needs signIn (to establish the
 * visible session) and signOut (to exercise the provider's queue policy).
 */
class InMemoryAuthRepository implements AuthRepository {
  async signIn(email: string, password: string): Promise<Result<Session>> {
    if (email !== EMAIL || password !== PASSWORD) {
      return Err(Errors.unauthorized("Invalid credentials"));
    }
    return Ok(makeSession("user-1", TENANT_A));
  }
  async signOut(): Promise<Result<void>> {
    return Ok(undefined);
  }
  async refreshSession(): Promise<Result<Session | null>> {
    return Ok(null);
  }
  async changePassword(): Promise<Result<void>> {
    return Err(Errors.validation("not used"));
  }
}

function renderAuthHarness() {
  const auth = new InMemoryAuthRepository();
  const repositories = { ...mockRepositories, auth } as Repositories;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <RepositoryProvider repositories={repositories}>
      <AuthProvider>{children}</AuthProvider>
    </RepositoryProvider>
  );
  const hook = renderHook(() => useAuth(), { wrapper });
  return { hook };
}

function makeEntry(overrides: Partial<SyncQueueEntry> = {}): SyncQueueEntry {
  return {
    id: `sync_t662_${Math.random().toString(36).slice(2, 10)}`,
    queuedAt: new Date().toISOString(),
    lastAttemptAt: null,
    entity: "payment",
    operation: "insert",
    tenantId: TENANT_A,
    actorId: "user-1",
    payload: { parentId: "p-1", amount: 33000 },
    isMock: false,
    status: "pending",
    attempts: 0,
    lastError: null,
    ...overrides,
  };
}

/** Same stub shape as t-171-sync-recovery.test.ts (structural OnlineDetector). */
function makeStubDetector(online: boolean) {
  return {
    start() { /* no timers in the stub */ },
    stop() { /* no timers in the stub */ },
    subscribe() {
      return () => undefined;
    },
    getState: () => ({
      navigatorOnline: online,
      probeOk: online,
      online,
      changedAt: new Date().toISOString(),
    }),
    probe: async () => online,
  };
}

interface MakeServiceOpts {
  origin?: () => { project: string; device: string };
  tenant?: string;
  actor?: string;
  online?: boolean;
  push?: (entry: SyncQueueEntry) => Promise<void>;
  pushBatch?: (batch: SyncQueueEntry[]) => Promise<void>;
  conflictGuard?: () => Promise<null>;
}

/** Service whose session identity is MUTABLE — the sign-in/sign-out switch. */
function makeService(opts: MakeServiceOpts = {}) {
  const identity = {
    tenant: opts.tenant ?? TENANT_A,
    actor: opts.actor ?? "user-1",
  };
  const pushCalls: SyncQueueEntry[] = [];
  const service = new SyncService({
    origin: opts.origin,
    tenantId: () => identity.tenant,
    actorId: () => identity.actor,
    isSupabaseConfigured: () => true,
    isMockMode: () => false,
    push:
      opts.push ??
      (async (entry: SyncQueueEntry) => {
        pushCalls.push(entry);
      }),
    pushBatch: opts.pushBatch,
    conflictGuard: opts.conflictGuard,
    autoStart: false,
    onlineDetector: makeStubDetector(opts.online ?? true) as unknown as ConstructorParameters<
      typeof SyncService
    >[0]["onlineDetector"],
  });
  return { service, pushCalls, identity };
}

beforeEach(async () => {
  _resetSyncServiceForTests();
  await _resetSyncQueueStoreForTests();
  localStorage.clear();
});

afterEach(async () => {
  vi.restoreAllMocks();
  _resetSyncServiceForTests();
  await _resetSyncQueueStoreForTests();
  localStorage.clear();
});

// ─────────────────────────────────────────────────────────────────────────────
// 1. The AuthProvider-level regression — the exact reported defect.
// ─────────────────────────────────────────────────────────────────────────────
describe("T-662 — AuthProvider.signOut preserves the durable queue", () => {
  it("sign-out clears the VISIBLE session but does NOT destroy outstanding queue entries", async () => {
    const { hook } = renderAuthHarness();

    // Sign in — the visible session belongs to user-1 / tenant A.
    await act(async () => {
      const res = await hook.result.current.signIn(EMAIL, PASSWORD);
      expect(res.ok).toBe(true);
    });
    expect(hook.result.current.session?.userId).toBe("user-1");

    // Outstanding offline work: two pending entries owned by user-1.
    const store = getSyncQueueStore();
    await store.init();
    await store.add(makeEntry({ id: "sync_t662_a" }));
    await store.add(makeEntry({ id: "sync_t662_b" }));
    expect((await store.listAll()).length).toBe(2);

    // Sign out.
    await act(async () => {
      await hook.result.current.signOut();
    });

    // The VISIBLE session state is cleared…
    expect(hook.result.current.session).toBeNull();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    // …but the durable outstanding work SURVIVES the sign-out
    // (pre-T-662: getSyncQueueStore().clear() destroyed it here).
    const survivors = await store.listAll();
    expect(survivors.map((e) => e.id).sort()).toEqual(["sync_t662_a", "sync_t662_b"]);
    expect(survivors.every((e) => e.status === "pending")).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. The assignment's end-to-end scenario at the service level.
// ─────────────────────────────────────────────────────────────────────────────
describe("T-662 — enqueue → network loss → sign-out → restart → same user", () => {
  it("preserved work is invisible while signed out and drains exactly once after the same user returns", async () => {
    // User A works offline: three payment inserts are enqueued and stay
    // pending (the network is down — no drain can push them).
    const offline = makeService({ online: false });
    await offline.service.start();
    await offline.service.enqueue({
      entity: "payment",
      operation: "insert",
      payload: { parentId: "p-1", amount: 33000 },
      isMock: false,
    });
    await offline.service.enqueue({
      entity: "payment",
      operation: "insert",
      payload: { parentId: "p-1", amount: 34000 },
      isMock: false,
    });
    await offline.service.enqueue({
      entity: "payment",
      operation: "insert",
      payload: { parentId: "p-2", amount: 35000 },
      isMock: false,
    });
    await offline.service.syncNow(); // offline → nothing pushed
    expect(offline.pushCalls).toHaveLength(0);
    expect(offline.service.getSnapshot().pendingCount).toBe(3);

    // The network RETURNS, but the operator signs OUT before a drain runs.
    // Signed-out identity: actor "system", placeholder tenant "default".
    offline.identity.actor = "system";
    offline.identity.tenant = "default";
    await offline.service.onSessionChanged();

    // The visible snapshot re-scopes to the signed-out session: the
    // operator's entries do not surface (clear visible state), and a
    // drain under the system actor pushes NOTHING (no confused-deputy
    // pushes under an unattributed session).
    expect(offline.service.getSnapshot().pendingCount).toBe(0);
    await offline.service.syncNow();
    expect(offline.pushCalls).toHaveLength(0);
    // The durable storage still holds all three entries.
    const store = getSyncQueueStore();
    expect((await store.listAll()).filter((e) => e.status === "pending")).toHaveLength(3);

    // RESTART: the service is torn down and reconstructed over the SAME
    // durable store (close → reopen the same database, never a wipe). A
    // real restart boots to the login screen — sessionRef is null, so the
    // service identity is the signed-out ("system" / placeholder tenant)
    // one, exactly as the production provider constructs it.
    _resetSyncServiceForTests();
    await store.close();

    const restarted = makeService({ actor: "system", tenant: "default", online: true });
    await restarted.service.start(); // reopens the persistent queue database
    // Still signed out — the queue is empty from this session's view.
    expect(restarted.service.getSnapshot().pendingCount).toBe(0);

    // The SAME user signs back in.
    restarted.identity.actor = "user-1";
    restarted.identity.tenant = TENANT_A;
    await restarted.service.onSessionChanged();

    // The preserved work is visible again…
    expect(restarted.service.getSnapshot().pendingCount).toBe(3);
    // …and drains exactly once for its authorized owner.
    await restarted.service.syncNow();
    expect(restarted.pushCalls).toHaveLength(3);
    expect(restarted.pushCalls.every((e) => e.actorId === "user-1")).toBe(true);
    const finalSnap = restarted.service.getSnapshot();
    expect(finalSnap.pendingCount).toBe(0);
    expect(finalSnap.syncedCount).toBe(3);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Cross-operator isolation — "removing clear alone risks exposing
//    another operator's records"; the scoping closes that.
// ─────────────────────────────────────────────────────────────────────────────
describe("T-662 — owner-scoped view and actions across operators", () => {
  it("user B's snapshot counts, conflict list, recovery actions and pushes exclude user A's entries", async () => {
    const store = getSyncQueueStore();
    await store.init();

    // A's outstanding work: 2 pending, 1 terminal-failed, 1 parked conflict.
    await store.add(makeEntry({ id: "a-pending-1", actorId: "user-A", tenantId: TENANT_A }));
    await store.add(makeEntry({ id: "a-pending-2", actorId: "user-A", tenantId: TENANT_A }));
    await store.add(
      makeEntry({
        id: "a-failed",
        actorId: "user-A",
        tenantId: TENANT_A,
        status: "failed",
        attempts: 5,
        lastError: "row-level security policy",
      }),
    );
    await store.add(
      makeEntry({
        id: "a-conflict",
        actorId: "user-A",
        tenantId: TENANT_A,
        status: "conflict",
        conflict: {
          detectedAt: new Date().toISOString(),
          remotePayload: { amount: 1 },
          conflictPaths: ["amount"],
          conflictPreviews: [],
        },
      }),
    );
    // B's own work: 1 pending, 1 failed, 1 parked conflict.
    await store.add(makeEntry({ id: "b-pending", actorId: "user-B", tenantId: TENANT_B }));
    await store.add(
      makeEntry({
        id: "b-failed",
        actorId: "user-B",
        tenantId: TENANT_B,
        status: "failed",
        attempts: 5,
        lastError: "row-level security policy",
      }),
    );
    await store.add(
      makeEntry({
        id: "b-conflict",
        actorId: "user-B",
        tenantId: TENANT_B,
        status: "conflict",
        conflict: {
          detectedAt: new Date().toISOString(),
          remotePayload: { amount: 2 },
          conflictPaths: ["amount"],
          conflictPreviews: [],
        },
      }),
    );

    // User B signs in (a different account AND a different school/tenant).
    const b = makeService({ actor: "user-B", tenant: TENANT_B, online: true });
    await b.service.start();

    // Snapshot counts are OWNER-SCOPED — A's entries never surface.
    const snap = b.service.getSnapshot();
    expect(snap.pendingCount).toBe(1);
    expect(snap.failedCount).toBe(1);
    expect(snap.conflictCount).toBe(1);
    expect(snap.syncedCount).toBe(0);

    // The conflict work list carries base/local/remote payloads — only B's
    // own conflict is listed to B.
    const conflicts = await b.service.listConflicts();
    expect(conflicts.map((e) => e.id)).toEqual(["b-conflict"]);

    // Recovery actions are owner-scoped: B's discard removes ONLY B's
    // terminal failure; A's failed entry stays durable for A.
    expect(await b.service.discardFailed()).toBe(1);
    const storeAfterDiscard = await store.listAll();
    expect(storeAfterDiscard.some((e) => e.id === "b-failed")).toBe(false);
    expect(storeAfterDiscard.some((e) => e.id === "a-failed" && e.status === "failed")).toBe(true);

    // retryFailed() is equally owner-scoped (A's failure is untouched).
    expect(await b.service.retryFailed()).toBe(0);
    const aFailed = (await store.listAll()).find((e) => e.id === "a-failed");
    expect(aFailed?.status).toBe("failed");
    expect(aFailed?.attempts).toBe(5);

    // The drain pushes ONLY B's pending entry — A's entries stay pending.
    await b.service.syncNow();
    expect(b.pushCalls.map((e) => e.id)).toEqual(["b-pending"]);
    const aPending = (await store.listAll()).filter((e) => e.id.startsWith("a-pending"));
    expect(aPending).toHaveLength(2);
    expect(aPending.every((e) => e.status === "pending")).toBe(true);
  });

  it("resolveConflict refuses a foreign operator's conflict entry (no cross-account adjudication)", async () => {
    const store = getSyncQueueStore();
    await store.init();
    await store.add(
      makeEntry({
        id: "a-conflict-2",
        actorId: "user-A",
        tenantId: TENANT_A,
        status: "conflict",
        conflict: {
          detectedAt: new Date().toISOString(),
          remotePayload: { amount: 2 },
          conflictPaths: ["amount"],
          conflictPreviews: [],
        },
      }),
    );

    const b = makeService({ actor: "user-B", tenant: TENANT_B });
    await b.service.start();

    // B knows the entry's id (e.g. from a stale log) — resolution must be
    // refused: the entry belongs to A.
    const resolved = await b.service.resolveConflict("a-conflict-2", {});
    expect(resolved).toBeNull();
    const untouched = await store.get("a-conflict-2");
    expect(untouched?.status).toBe("conflict");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. The legacy placeholder-tenant and system-actor branches (explicitly
//    required by the assignment's work item 2).
// ─────────────────────────────────────────────────────────────────────────────
describe("T-662 — legacy placeholder-tenant and system-actor branches", () => {
  it("a legacy 'default'-tenant entry stays in its owner's view and in the T-171 re-scope class", async () => {
    const store = getSyncQueueStore();
    await store.init();
    await store.add(makeEntry({ id: "legacy-default", actorId: "user-1", tenantId: "default" }));

    // Owner (user-1) sees the legacy entry…
    const a = makeService({ actor: "user-1", tenant: TENANT_A });
    await a.service.start();
    expect(a.service.getSnapshot().pendingCount).toBe(1);

    // …another operator does not.
    const b = makeService({ actor: "user-B", tenant: TENANT_B });
    await b.service.start();
    expect(b.service.getSnapshot().pendingCount).toBe(0);

    // The drain keeps the T-171 semantics for the OWNER: the placeholder
    // tenant is re-scoped to the owner's current session tenant and pushed.
    await a.service.syncNow();
    expect(a.pushCalls).toHaveLength(1);
    expect(a.pushCalls[0]!.tenantId).toBe(TENANT_A);
  });

  it("a system-actor entry is visible only to the system session and never to another operator", async () => {
    const store = getSyncQueueStore();
    await store.init();
    await store.add(makeEntry({ id: "system-entry", actorId: "system", tenantId: "default" }));

    // The signed-out ("system") session sees system-owned entries…
    const signedOut = makeService({ actor: "system", tenant: "default" });
    await signedOut.service.start();
    expect(signedOut.service.getSnapshot().pendingCount).toBe(1);
    await signedOut.service.syncNow();
    expect(signedOut.pushCalls).toHaveLength(0);

    // …a signed-in operator does not (foreign actor, foreign tenant).
    const b = makeService({ actor: "user-B", tenant: TENANT_B });
    await b.service.start();
    expect(b.service.getSnapshot().pendingCount).toBe(0);
    await b.service.syncNow();
    expect(b.pushCalls).toHaveLength(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. The SyncProvider wiring — the snapshot re-scopes on every session change.
// ─────────────────────────────────────────────────────────────────────────────
describe("T-662 — sync-provider session-change wiring (source-scan)", () => {
  it("calls onSessionChanged when the session changes (sign-in / sign-out / tenant switch)", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const src = fs.readFileSync(
      path.join(__dirname, "../../app/providers/sync-provider.tsx"),
      "utf8",
    );
    expect(src).toContain("service.onSessionChanged()");
    // The effect keys on the session object itself.
    expect(src).toMatch(/useEffect\(\(\) => \{\s*void service\.onSessionChanged\(\);\s*\}, \[service, session\]/);
  });

  it("auth-provider no longer clears the queue at sign-out (source-scan)", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const src = fs.readFileSync(
      path.join(__dirname, "../../app/providers/auth-provider.tsx"),
      "utf8",
    );
    expect(src).not.toContain("getSyncQueueStore().clear()");
  });
});

describe("T-662 — account changes while work is in flight", () => {
  it("filters the settings table and clears only this owner's entries", async () => {
    const { service } = makeService();
    await service.start();
    const store = service.getStore();
    await store.addBatch([
      makeEntry({ id: "mine" }), makeEntry({ id: "different-user", actorId: "other" }),
      makeEntry({ id: "different-school", tenantId: TENANT_B }),
      makeEntry({ id: "unknown-owner", actorId: "" }),
    ]);
    expect((await service.listEntries()).map(e => e.id)).toEqual(["mine"]);
    await service.clearQueue();
    expect((await store.listAll()).map(e => e.id).sort()).toEqual(["different-school", "different-user", "unknown-owner"]);
  });

  it("does not claim another owner's placeholder or push an unattributed record", async () => {
    const { service, pushCalls } = makeService({ actor: "other", tenant: TENANT_B });
    await service.start();
    const store = service.getStore();
    await store.addBatch([
      makeEntry({ id: "legacy", tenantId: "default" }),
      makeEntry({ id: "unknown", actorId: "", tenantId: TENANT_B }),
    ]);
    await service.syncNow();
    expect((await store.get("legacy"))?.tenantId).toBe("default");
    expect(pushCalls).toHaveLength(0);
    expect((await store.listByStatus("pending"))).toHaveLength(2);
  });

  it.each(["actor", "tenant", "sign out and back"])("abandons a late comparison on %s switch", async kind => {
    const { service, identity, pushCalls } = makeService({
      conflictGuard: async () => {
        if (kind === "tenant") identity.tenant = TENANT_B;
        else identity.actor = "other";
        await service.onSessionChanged();
        if (kind === "sign out and back") {
          identity.actor = "user-1";
          await service.onSessionChanged();
        }
        return null;
      },
    });
    await service.start();
    await service.getStore().add(makeEntry({ operation: "update", basePayload: { amount: 10 } }));
    await service.syncNow();
    expect(pushCalls).toEqual([]);
    expect(await service.getStore().listByStatus("pending")).toHaveLength(1);
  });

  it("leaves the next chunk untouched when the account changes during an acknowledged request", async () => {
    const { service, identity, pushCalls } = makeService({
      pushBatch: async () => { identity.actor = "other"; },
    });
    await service.start();
    await service.getStore().addBatch(Array.from({ length: 51 }, () => makeEntry()));
    expect((await service.syncNow()).pushed).toBe(50);
    expect(pushCalls).toHaveLength(0);
    expect(await service.getStore().listByStatus("pending")).toHaveLength(1);
    expect(await service.getStore().listByStatus("synced")).toHaveLength(50);
    expect(service.getSnapshot().lastSyncAt).toBeNull();
  });

  it("only falls back for the rolled-back chunk and never replays acknowledged work", async () => {
    const pushBatch = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(Error("rollback"));
    const { service, pushCalls } = makeService({ pushBatch });
    await service.start();
    await service.getStore().addBatch(Array.from({ length: 61 }, () => makeEntry()));
    expect((await service.syncNow()).pushed).toBe(61);
    expect(pushBatch.mock.calls.map(([rows]) => rows.length)).toEqual([50, 11]);
    expect(pushCalls.map(e => e.id)).toEqual(pushBatch.mock.calls[1][0].map((e: SyncQueueEntry) => e.id));
  });

  it("keeps failed local acknowledgements out of per-item fallback", async () => {
    const { service, pushCalls } = makeService({ pushBatch: async () => undefined });
    await service.start();
    const store = service.getStore();
    await store.add(makeEntry());
    vi.spyOn(store, "addBatch").mockRejectedValueOnce(Error("disk full"));
    await service.syncNow();
    expect(pushCalls).toHaveLength(0);
    expect(await store.listByStatus("pending")).toHaveLength(1);
    expect(service.getSnapshot().lastError).toBeTruthy();
  });

  it("does not acknowledge a write whose transaction aborts after request success", async () => {
    const store = getSyncQueueStore();
    await store.init();
    const original = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(function (this: IDBObjectStore, row) {
      const req = original.call(this, row);
      req.addEventListener("success", () => this.transaction.abort());
      return req;
    });
    await expect(store.addBatch([makeEntry()])).rejects.toThrow();
    expect(await store.listAll()).toHaveLength(0);
  });

  it("shows a last sync time only to the account and school that completed it", async () => {
    const { service, identity } = makeService();
    await service.start();
    await service.syncNow();
    const stamp = service.getSnapshot().lastSyncAt;
    expect(stamp).toBeTruthy();
    identity.actor = "other";
    await service.onSessionChanged();
    expect(service.getSnapshot().lastSyncAt).toBeNull();
    identity.actor = "user-1";
    identity.tenant = TENANT_B;
    await service.onSessionChanged();
    expect(service.getSnapshot().lastSyncAt).toBeNull();
    identity.tenant = TENANT_A;
    await service.onSessionChanged();
    expect(service.getSnapshot().lastSyncAt).toBe(stamp);
  });

  it("never deletes either queue when the operator changes during a clear", async () => {
    const { service, identity } = makeService();
    await service.start();
    const store = service.getStore();
    await store.addBatch([makeEntry(), makeEntry({ actorId: "other" })]);
    const clear = service.clearQueue();
    identity.actor = "other";
    await expect(clear).rejects.toThrow();
    expect(await store.listAll()).toHaveLength(2);
  });

  it("refuses to retry a different operator's rows after an asynchronous read", async () => {
    const { service, identity } = makeService();
    await service.start();
    await service.getStore().addBatch([
      makeEntry({ status: "failed" }), makeEntry({ actorId: "other", status: "failed" }),
    ]);
    const retry = service.retryFailed();
    identity.actor = "other";
    expect(await retry).toBe(0);
    expect(await service.getStore().listByStatus("failed")).toHaveLength(2);
  });

  it("stops per-item fallback if a failed batch crosses sign-out", async () => {
    const { service, pushCalls, identity } = makeService({
      pushBatch: async () => {
        identity.actor = "system";
        throw new Error("abandoned request");
      },
    });
    await service.start();
    await service.getStore().add(makeEntry());
    await service.syncNow();
    expect(pushCalls).toHaveLength(0);
    expect(service.getSnapshot().lastError).toBeNull();
    expect((await service.getStore().listAll())[0]).toMatchObject({ attempts: 0, status: "pending" });
  });

  it("rolls back earlier puts if a later value cannot be cloned", async () => {
    const store = getSyncQueueStore();
    await store.init();
    await expect(store.addBatch([
      makeEntry(), makeEntry({ payload: { invalid: () => 42 } }),
    ])).rejects.toThrow();
    expect(await store.listAll()).toHaveLength(0);
  });
});

describe("production outbox ownership", () => {
  it("keeps jobs from different devices, projects and unknown origins isolated", async () => {
    const origin = { project: "school.example", device: "A" };
    const { service, pushCalls } = makeService({ origin: () => ({ ...origin }) });
    await service.start();
    try {
      const store = getSyncQueueStore();
      await store.add(makeEntry({ id: "legacy" }));
      const mine = await service.enqueue({ entity: "parent", operation: "insert", payload: { name: "Test" }, isMock: false });
      origin.device = "B";
      await service.syncNow();
      expect(await service.listEntries()).toHaveLength(0);
      origin.device = "A";
      origin.project = "other.example";
      await service.syncNow();
      expect(pushCalls).toHaveLength(0);
      origin.project = "school.example";
      await service.syncNow();
      expect(pushCalls.map(e => e.id)).toEqual([mine]);
      expect((await store.get("legacy"))?.status).toBe("pending");
    } finally { service.stop(); }
  });

  it("refuses unscoped or non-durable real writes", async () => {
    const { service, identity } = makeService({ origin: () => ({ project: "school.example", device: "C" }) });
    const enqueue = () => service.enqueue({ entity: "parent", operation: "insert", payload: {}, isMock: false });
    await expect(enqueue()).rejects.toThrow();
    await service.start();
    try {
      identity.actor = "system";
      await expect(enqueue()).rejects.toThrow();
      identity.actor = "user-1";
      identity.tenant = "default";
      await expect(enqueue()).rejects.toThrow();
      identity.tenant = TENANT_A;
      vi.spyOn(getSyncQueueStore(), "isUsingFallback").mockReturnValue(true);
      await expect(enqueue()).rejects.toThrow();
      expect(await getSyncQueueStore().listAll()).toHaveLength(0);
    } finally { service.stop(); }
  });
});
