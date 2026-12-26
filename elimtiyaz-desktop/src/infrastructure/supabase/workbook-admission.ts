import { getSupabaseClient } from "./supabase-client";

import {
  SupabaseInstallmentRepository, SupabaseLedgerRepository, SupabasePaymentRepository,
} from "./repositories/supabase-shared-repositories";

// Never seed the normal finance caches from an unfinished workbook.
function isolatedFinance(client: ReturnType<typeof getSupabaseClient>) {
  const health = new Map<string, boolean>();
  return {
    payments: new SupabasePaymentRepository(client, health),
    installments: new SupabaseInstallmentRepository(client, health),
    ledger: new SupabaseLedgerRepository(client, health),
    snapshotReady: () => health.get("payments") === true && health.get("installments") === true,
  };
}

export function workbookReviewFinance(review: WorkbookCheckpoint | null) {
  if (!review?.incomplete || !review.generation) return null;
  const client = getSupabaseClient();
  const rest = client.schema("public");
  rest.headers.set("x-workbook-review", review.generation);
  return isolatedFinance(Object.create(client, { rest: { value: rest } }));
}

// The SDK's schema() creates a request builder with independent Headers.
// Use the singleton's authenticated fetch and the repositories' existing caches.
// Never tag the singleton itself: unrelated edits and sync must stay untagged.
export async function reserveWorkbook() {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("begin_workbook_import");
  if (error || (data !== null && typeof data !== "string")) throw new Error("Vérification impossible");
  if (!data) return null;
  const rest = client.schema("public");
  rest.headers.set("x-workbook-attempt", data);
  // A request already admitted can have committed before its response
  // arrives. Let it settle, then stop at the next transport boundary.
  const send = rest.fetch;
  let cancelled = false;
  rest.fetch = async (input, init) => {
    if (cancelled) throw new DOMException("Import arrêté", "AbortError");
    if (!send) throw new Error("Connexion indisponible");
    return send(input, init);
  };
  const scoped = Object.create(client, { rest: { value: rest } });
  return {
    finance: () => isolatedFinance(scoped),
    cancel() { cancelled = true; },
    get cancelled() { return cancelled; },
    bind<T extends object>(repo: T): T {
      return Object.create(repo, { client: { value: scoped } });
    },
    async track(review: WorkbookCheckpoint) {
      const result = await client.rpc("track_workbook", {
        p_attempt: data, p_digest: review.digest, p_generation: review.generation,
      });
      if (result.error || result.data !== true) throw new Error("Rechargez le fichier et vérifiez le nouvel aperçu.");
    },
    async complete() {
      if (cancelled) throw new Error("Import arrêté");
      const result = await client.rpc("complete_workbook", { p_attempt: data });
      if (result.error || result.data !== true) throw new Error("Import non confirmé. Vérifiez les opérations enregistrées.");
    },
    async release() {
      const result = await client.rpc("end_workbook_import", { p_attempt: data });
      if (result.error || result.data !== true) throw new Error("Fermeture de l’import non confirmée");
    },
  };
}
export type WorkbookReservation = NonNullable<Awaited<ReturnType<typeof reserveWorkbook>>>;

export interface WorkbookCheckpoint {
  digest: string;
  generation: string | null;
  incomplete: boolean;
  otherPending: boolean;
}

export async function readWorkbookCheckpoint(digest: string | null): Promise<WorkbookCheckpoint> {
  const message = "Comparaison impossible. Rechargez le fichier après vérification de la connexion.";
  if (!digest || !/^[a-f0-9]{64}$/.test(digest)) throw new Error(message);
  const { data, error } = await getSupabaseClient().rpc("workbook_checkpoint", { p_digest: digest });
  if (error || !data || typeof data.incomplete !== "boolean" || typeof data.other_pending !== "boolean" ||
      !(data.generation === null || typeof data.generation === "string") ||
      (data.incomplete && !data.generation)) throw new Error(message);
  return { digest, generation: data.generation, incomplete: data.incomplete, otherPending: data.other_pending };
}
