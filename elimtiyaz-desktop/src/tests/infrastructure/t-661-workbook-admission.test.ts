import { expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { readWorkbookCheckpoint, reserveWorkbook, workbookReviewFinance } from "../../infrastructure/supabase/workbook-admission";

const { getClient } = vi.hoisted(() => ({ getClient: vi.fn() }));
vi.mock("../../infrastructure/supabase/supabase-client", () => ({ getSupabaseClient: getClient }));

it("isolates workbook RPC and direct writes from ordinary same-session writes", async () => {
  const requests: Array<string | null> = [];
  const client = createClient("http://127.0.0.1:54321", "local", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (url, init) => {
      requests.push(new Headers(init?.headers).get("x-workbook-attempt"));
      return Response.json(String(url).endsWith("begin_workbook_import") ? "attempt" : true);
    } },
  });
  getClient.mockReturnValue(client);
  const reservation = await reserveWorkbook();
  if (!reservation) throw new Error("expected admission");
  const repo = { client, cache: new Map() };
  const bound = reservation.bind(repo);
  expect(bound.cache).toBe(repo.cache);
  await bound.client.rpc("upsert_parent_from_import");
  await bound.client.from("payments").insert({ amount: 10 });
  await repo.client.from("payments").insert({ amount: 10 });
  await reservation.release();
  expect(requests).toEqual([null, "attempt", "attempt", null, null]);
});

it("binds the reviewed generation to the lease and never equates release with completion", async () => {
  const digest = "a".repeat(64);
  const rpc = vi.fn()
    .mockResolvedValueOnce({ data: { generation: "reviewed", incomplete: true, other_pending: false } })
    .mockResolvedValueOnce({ data: "lease" })
    .mockResolvedValueOnce({ data: false })
    .mockResolvedValueOnce({ data: true });
  getClient.mockReturnValue({ rpc, schema: () => ({ headers: new Headers() }) });
  const review = await readWorkbookCheckpoint(digest);
  expect(review.incomplete).toBe(true);
  const reservation = await reserveWorkbook();
  if (!reservation) throw new Error("expected admission");
  await expect(reservation.track(review)).rejects.toThrow(/Rechargez/);
  await reservation.release();
  expect(rpc.mock.calls).toEqual([
    ["workbook_checkpoint", { p_digest: digest }],
    ["begin_workbook_import"],
    ["track_workbook", { p_attempt: "lease", p_digest: digest, p_generation: "reviewed" }],
    ["end_workbook_import", { p_attempt: "lease" }],
  ]);
});

it("fails closed for missing file identity, invalid status and denied completion", async () => {
  const rpc = vi.fn()
    .mockResolvedValueOnce({ data: { incomplete: true, generation: null, other_pending: false } })
    .mockResolvedValueOnce({ data: "lease" })
    .mockResolvedValueOnce({ data: false });
  getClient.mockReturnValue({ rpc, schema: () => ({ headers: new Headers() }) });
  await expect(readWorkbookCheckpoint(null)).rejects.toThrow(/Comparaison/);
  expect(rpc).not.toHaveBeenCalled();
  await expect(readWorkbookCheckpoint("0".repeat(64))).rejects.toThrow(/Comparaison/);
  const reservation = await reserveWorkbook();
  if (!reservation) throw new Error("expected admission");
  await expect(reservation.complete()).rejects.toThrow(/non confirmé/);
});

it("lets the current batch settle but refuses later workbook calls and completion after a stop", async () => {
  const paths: string[] = [];
  let finish!: () => void;
  let started!: () => void;
  const first = new Promise<void>(resolve => { started = resolve; });
  const hold = new Promise<void>(resolve => { finish = resolve; });
  const client = createClient("http://127.0.0.1:54321", "local", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (url, init) => {
      const path = String(url).split("/").pop()!;
      paths.push(path);
      if (new Headers(init?.headers).has("x-workbook-attempt")) {
        started();
        await hold;
      }
      return Response.json(path === "begin_workbook_import" ? "attempt" : true);
    } },
  });
  getClient.mockReturnValue(client);
  const lease = await reserveWorkbook();
  if (!lease) throw new Error("expected admission");
  const bound = lease.bind({ client });
  const batch = Promise.resolve(bound.client.from("payments").insert({ amount: 1 }));
  await first;
  lease.cancel();
  finish();
  expect((await batch).error).toBeNull();
  expect((await bound.client.from("payments").insert({ amount: 2 })).error).toBeTruthy();
  expect((await bound.client.rpc("upsert_parent_from_import")).error).toBeTruthy();
  await expect(lease.complete()).rejects.toThrow(/arrêté/);
  await lease.release();
  expect((await client.from("payments").insert({ amount: 3 })).error).toBeNull();
  expect(paths).toEqual(["begin_workbook_import", "payments", "end_workbook_import", "payments"]);
});

it("keeps review credentials and financial caches separate from ordinary reads", async () => {
  const requests: Array<string | null> = [];
  const client = createClient("http://127.0.0.1:54321", "local", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (_, init) => {
      requests.push(new Headers(init?.headers).get("x-workbook-review"));
      return Response.json([]);
    } },
  });
  getClient.mockReturnValue(client);
  const state = { digest: "a".repeat(64), generation: "reviewed", incomplete: true, otherPending: false };
  expect(workbookReviewFinance({ ...state, incomplete: false })).toBeNull();
  const review = workbookReviewFinance(state);
  if (!review) throw new Error("expected review");
  expect(review.payments).not.toBe(workbookReviewFinance(state)?.payments);
  // Inspect the SDK request on the repository's actual transport.
  const transport = Reflect.get(review.payments, "client") as typeof client;
  await transport.rpc("read_payments_collection");
  await transport.from("ledger_entries").select("amount");
  await client.from("payments").select("amount");
  expect(requests).toEqual(["reviewed", "reviewed", null]);
});

it("never lets a successful review clear a blocked ordinary finance read or vice versa", async () => {
  const {
    SupabasePaymentRepository, SupabaseInstallmentRepository, getSeedHealth, getSeedDiagnostics,
    __resetSeedHealthForTests, __resetSeedDiagnosticsForTests, __setSeedRetryBackoffForTests,
  } = await import("../../infrastructure/supabase/repositories/supabase-shared-repositories");
  const key = "el-imtiyaz.session";
  const prior = localStorage.getItem(key);
  localStorage.setItem(key, JSON.stringify({ tenantId: "school", userId: "staff" }));
  __setSeedRetryBackoffForTests([]);
  __resetSeedHealthForTests();
  __resetSeedDiagnosticsForTests();
  try {
    let denied = "ordinary";
    const client = createClient("http://127.0.0.1:54321", "local", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: async (_, init) => {
        const scope = new Headers(init?.headers).get("x-workbook-review") ?? "ordinary";
        return scope === denied
          ? Response.json({ code: "55000", message: "unavailable" }, { status: 400 })
          : Response.json([]);
      } },
    });
    getClient.mockReturnValue(client);
    const review = workbookReviewFinance({
      digest: "a".repeat(64), generation: "review", incomplete: true, otherPending: false,
    })!;
    const normal = [new SupabasePaymentRepository(client), new SupabaseInstallmentRepository(client)];
    const refreshNormal = () => Promise.all(normal.map(r => r.refresh()));
    const refreshReview = () => Promise.all([review.payments.refresh(), review.installments.refresh()]);
    const health = () => ["payments", "installments"].map(source => getSeedHealth(source)?.state);

    await refreshNormal();
    expect(health()).toEqual(["degraded", "degraded"]);
    await refreshReview();
    expect(health()).toEqual(["degraded", "degraded"]);
    expect(review.snapshotReady()).toBe(true);
    await refreshNormal();
    expect(review.snapshotReady()).toBe(true);

    denied = "review";
    await refreshNormal();
    expect(health()).toEqual(["ok", "ok"]);
    const before = getSeedDiagnostics().length;
    await refreshReview();
    expect(review.snapshotReady()).toBe(false);
    expect(health()).toEqual(["ok", "ok"]);
    expect(getSeedDiagnostics()).toHaveLength(before);
    await refreshNormal();
    expect(review.snapshotReady()).toBe(false);
  } finally {
    if (prior === null) localStorage.removeItem(key);
    else localStorage.setItem(key, prior);
    __setSeedRetryBackoffForTests([1000, 3000]);
    __resetSeedHealthForTests();
    __resetSeedDiagnosticsForTests();
  }
});
