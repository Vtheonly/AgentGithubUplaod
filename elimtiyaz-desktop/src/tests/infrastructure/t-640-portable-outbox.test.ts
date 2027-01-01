// @vitest-environment node
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Role } from "../../core/rbac/roles";
import type { Session } from "../../core/rbac/session";
import { includeQueue } from "../../infrastructure/offline/school-cloud";
import { account, mergeSchool, recordCash, validateDatabase } from "../../infrastructure/offline/school-database";
import { exportSchool, importSchool, openSchool, saveSchool, stationCode, stationKeys } from "../../infrastructure/offline/school-file";
import { getSyncQueueStore, _resetSyncQueueStoreForTests } from "../../infrastructure/sync/sync-queue-store";
import { SyncService } from "../../infrastructure/sync/sync-service";
import fixture from "../_helpers/synthetic-school.json";

// Exercise actual queue commits, vault writes and file encryption. Only the
// network, signed-in identity and the machine identifier are simulated.
const station = vi.hoisted(() => ({ id: crypto.randomUUID() }));
vi.mock("../../infrastructure/offline/workstation", () => ({ deviceId: () => station.id }));
vi.mock("../../infrastructure/supabase/backend-access", () => ({
  describeSupabaseConnection: () => ({ url: fixture.project }), useSupabase: true,
  getSupabaseClient: () => { throw new Error("unexpected network access"); },
}));

const initial = validateDatabase(fixture);
const { base, project } = initial;
const admin: Session = {
  userId: base.actor, role: Role.SuperAdmin, tenantId: base.school, permissions: new Set(),
  email: "operator@example.invalid", displayName: "Test", avatarUrl: null, accessToken: "",
  refreshToken: null, expiresAt: Date.now() + 3600000, locale: "fr",
};
const offline = {
  start: () => undefined, stop: () => undefined, subscribe: () => () => undefined,
  getState: () => ({ navigatorOnline: false, probeOk: false, online: false, changedAt: base.captured }),
  probe: async () => false,
} as unknown as ConstructorParameters<typeof SyncService>[0]["onlineDetector"];

beforeEach(_resetSyncQueueStoreForTests);
afterEach(async () => {
  vi.restoreAllMocks();
  await _resetSyncQueueStoreForTests();
});

describe("T-640 · protected transfer with a newer workstation queue", () => {
  it("preserves five workbook streams, revisions, a deletion and local cash without replaying a stale insert", async () => {
    const push = vi.fn(async () => undefined);
    const service = new SyncService({
      tenantId: () => base.school, actorId: () => base.actor, origin: () => ({ project, device: station.id }),
      autoStart: false, isSupabaseConfigured: () => true, isMockMode: () => false, onlineDetector: offline, push,
    });
    const store = getSyncQueueStore();
    const run = crypto.randomUUID();
    const kinds = ["parent", "student", "payment", "ledger_entry", "installment"] as const;
    await service.start();
    try {
      await service.enqueueBatch(kinds.map(entity => ({
        entity, operation: "insert", isMock: false, sourceFile: "synthetic.xlsx", importRunId: run,
        payload: { id: crypto.randomUUID(), ...(entity === "installment" ? { amountPaid: 40000 } : {}) },
      })));
    } finally { service.stop(); }
    const rows = await store.listAll();
    expect(rows).toHaveLength(5);
    const previous = await includeQueue(initial, admin, () => true);
    expect(previous.held.map(r => JSON.parse(r.original))).toEqual(rows.map(row => JSON.parse(JSON.stringify(row))));
    const sender = await stationKeys();
    const receiver = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
    const file = await exportSchool(previous, { keys: sender, peer: await stationCode(receiver) });
    expect(file).not.toContain(run);
    const old = rows.find(r => r.entity === "installment")!;
    const newer = { ...old, payload: { ...old.payload, amountPaid: 80000 }, status: "failed" as const, attempts: 2 };
    const tombstone = { ...old, id: crypto.randomUUID(), operation: "delete" as const,
      payload: { id: crypto.randomUUID() }, status: "conflict" as const };
    const foreign = [
      { actorId: crypto.randomUUID() }, { tenantId: crypto.randomUUID() }, { origin: undefined },
      { origin: { device: station.id, project: "https://other.invalid" } },
      { origin: { project, device: crypto.randomUUID() } }, { isMock: true }, { status: "synced" as const },
    ].map(scope => ({ ...old, id: crypto.randomUUID(), ...scope }));
    await store.addBatch([newer, tombstone, ...foreign]);
    const before = await store.listAll();
    const family = base.families[0].id;
    const current = await includeQueue(recordCash(initial, family, 50, "Test", station.id), admin, () => true);
    expect(current.held).toHaveLength(6);
    const alias = crypto.randomUUID();
    const password = "synthetic portable test";
    await saveSchool(alias, password, null, current);
    await store.close();
    await store.init();
    const reopened = await openSchool(alias, password);
    const restored = await importSchool(file, { keys: receiver, peer: await stationCode(sender) });
    const combined = mergeSchool(reopened.data, restored);
    await saveSchool(alias, password, reopened.revision, combined);
    const result = (await openSchool(alias, password)).data;
    expect(mergeSchool(result, restored)).toEqual(result);
    expect(result.held).toHaveLength(7);
    expect(result.held.filter(r => r.id === old.id).map(r => JSON.parse(r.original).payload.amountPaid).sort())
      .toEqual([40000, 80000]);
    expect(result.held.some(r => r.operation === "delete" && r.status === "conflict")).toBe(true);
    expect(account(result, family)).toMatchObject({ confirmed: 200, provisional: 150 });
    expect(await store.listAll()).toEqual(before);
    expect(await store.get(old.id)).toEqual(newer);
    expect(push).not.toHaveBeenCalled();
  });

  it("refuses a revoked viewer, identity changes during a read and memory fallback", async () => {
    const store = getSyncQueueStore();
    await store.init();
    for (const user of [null, { ...admin, role: Role.SupportStaff }, { ...admin, userId: crypto.randomUUID() },
      { ...admin, tenantId: crypto.randomUUID() }]) {
      await expect(includeQueue(initial, user, () => true)).rejects.toThrow();
    }
    let allowed = true;
    vi.spyOn(store, "recoveryEntries").mockImplementationOnce(async () => { allowed = false; return []; });
    await expect(includeQueue(initial, admin, () => allowed)).rejects.toThrow();
    vi.spyOn(store, "isUsingFallback").mockReturnValueOnce(true);
    await expect(includeQueue(initial, admin, () => true)).rejects.toThrow();
  });
});
