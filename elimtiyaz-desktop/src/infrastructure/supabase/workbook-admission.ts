import { getSupabaseClient } from "./supabase-client";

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
  const scoped = Object.create(client, { rest: { value: rest } });
  return {
    bind<T extends object>(repo: T): T {
      return Object.create(repo, { client: { value: scoped } });
    },
    async release() {
      const result = await client.rpc("end_workbook_import", { p_attempt: data });
      if (result.error || result.data !== true) throw new Error("Fermeture de l’import non confirmée");
    },
  };
}
export type WorkbookReservation = NonNullable<Awaited<ReturnType<typeof reserveWorkbook>>>;
