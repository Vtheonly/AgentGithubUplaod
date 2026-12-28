import { it, expect, vi } from "vitest";
import { SupabasePaymentConflictReviewRepository } from "../../infrastructure/supabase/repositories/supabase-payment-conflict-review-repository";

vi.mock("../../infrastructure/supabase/supabase-client", () => ({supabaseErrorToAppError: vi.fn()}));

it("reads past the first 1000 findings and never publishes an incomplete refresh", async () => {
  const rows = Array.from({length:1253}, (_,i) => ({id: String(i).padStart(4,"0"), finding_key: "case-" + i, tenant_id:"t"}));
  let fail = false;
  let reads = 0;
  const client = {
    from: () => {
      let cursor = "";
      return {
        select(){ return this; }, order(){ return this; }, limit(){ return this; },
        gt(_:string, id:string){ cursor = id; return this; },
        then(done:(arg:unknown)=>void) {
          reads++;
          done(fail && cursor ? {error: "offline"} : {data: rows.filter(r => r.id > cursor).slice(0, 500)});
        },
      };
    },
  };
  const repository = new SupabasePaymentConflictReviewRepository(client as never);
  const observable = repository.observe();
  await vi.waitFor(() => expect(observable.get()).toHaveLength(1253));
  expect(observable.get()[1252].findingKey).toBe("case-1252");
  expect(reads).toBe(4);
  fail = true;
  repository.observe();
  await vi.waitFor(() => expect(reads).toBe(6));
  expect(observable.get()).toHaveLength(1253);
});
