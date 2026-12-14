import { expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { reserveWorkbook } from "../../infrastructure/supabase/workbook-admission";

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
