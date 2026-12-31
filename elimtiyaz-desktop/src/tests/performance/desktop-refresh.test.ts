// @vitest-environment node
import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { heartbeat } from "../../shared/heartbeat";
import { getSyncQueueStore } from "../../infrastructure/sync/sync-queue-store";
import type { SyncQueueEntry } from "../../infrastructure/sync/sync-types";
import { resolveAllocationsForPayments, type CoverageRepositories } from "../../domain/calc/payment/payment-coverage";
import type { Payment } from "../../domain/model/payment";

it("upgrades an existing queue and counts only the specified workstation and actor", async () => {
  const legacy = indexedDB.open("el-imtiyaz-sync", 1);
  const owner = { origin: { project: "p", device: "d" }, tenantId: "t", actorId: "a" };
  legacy.onupgradeneeded = () => {
    const os = legacy.result.createObjectStore("queue", { keyPath: "id" });
    os.createIndex("status", "status");
    os.put({ id: "old", ...owner, status: "synced" });
    os.put({ id: "noOrigin", status: "pending" });
  };
  await new Promise<void>((resolve, reject) => {
    legacy.onsuccess = () => { legacy.result.close(); resolve(); };
    legacy.onerror = () => reject(legacy.error);
  });
  const store = getSyncQueueStore();
  await store.init();
  await store.addBatch([{}, { actorId: "b" }, { tenantId: "other" },
    { origin: { project: "other", device: "d" } }, { origin: { project: "p", device: "other" } }]
    .map((overrides, i) => ({ id: String(i), ...owner, status: "pending", ...overrides } as SyncQueueEntry)));
  expect(await store.scopedCounts("p","d","t","a")).toEqual({
    pending: 1, synced: 1, failed: 0, conflict: 0, skipped_mock: 0,
  });
  expect(await store.listAll()).toHaveLength(7);
});

it("shares wakeups but removes subscriptions independently", () => {
  vi.useFakeTimers();
  try {
    const tick = vi.fn();
    const first = heartbeat(tick, 30000);
    const second = heartbeat(tick, 30000);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(30000);
    first();
    vi.advanceTimersByTime(30000);
    second();
    expect(tick).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});

it("batches missing allocations and falls back to the matching family ledger", async () => {
  const batch = vi.fn(async () => ({ ok: true, value: [{ paymentId: "a", id: "server" }] }));
  const single = vi.fn();
  const repos = {
    payments: { allocationsForPayments: batch, allocationsForPayment: single },
    ledger: { observeByParent: () => ({ get: () => [{ id: "line", receiptNumber: "r", amount: -7, type: "payment" }] }) },
  } as unknown as CoverageRepositories;
  const rows = await resolveAllocationsForPayments(repos, [{ id: "a" }, { id: "b", receiptNumber: "r" }] as Payment[]);
  expect(batch).toHaveBeenCalledWith(["a", "b"]);
  expect(single).not.toHaveBeenCalled();
  expect(rows.get("a")?.[0].id).toBe("server");
  expect(rows.get("b")?.[0].allocatedAmount).toBe(7);
});

it("validates multiple families without mixing cash allocations or accepting a changed schedule", async () => {
  const { account, validateDatabase, recordCash } = await import("../../infrastructure/offline/school-database");
  const { default: fixture } = await import("../_helpers/synthetic-school.json");
  const data = validateDatabase(fixture);
  const first = data.base.families[0].id;
  const second = crypto.randomUUID();
  const pupil = crypto.randomUUID();
  data.base.families.push({ ...data.base.families[0], id: second });
  data.base.students.push({ ...data.base.students[0], id: pupil, parent_id: second });
  data.base.ledger.push({ ...data.base.ledger[0], id: crypto.randomUUID(), parent_id: second, student_id: pupil });
  data.base.installments.push(...data.base.installments.map(row => ({
    ...row, id: crypto.randomUUID(), parent_id: second, student_id: pupil,
  })));
  const device = crypto.randomUUID();
  const one = recordCash(data, first, 30, "Alpha", device);
  const both = recordCash(one, second, 60, "Beta", device);
  expect(account(both, first).provisional).toBe(170);
  expect(account(both, second).provisional).toBe(140);
  both.base.installments[0].amount_due = 1;
  expect(() => validateDatabase(both)).toThrow();
});
