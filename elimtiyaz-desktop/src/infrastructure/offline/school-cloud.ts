import { isSuperAdmin, type Session } from "../../core/rbac/session";
import { describeSupabaseConnection, getSupabaseClient, useSupabase } from "../supabase/backend-access";
import { getSyncQueueStore } from "../sync/sync-queue-store";
import { deviceId } from "./workstation";
import { type SchoolDatabase, validateDatabase, mergeSchool } from "./school-database";

export function mayCapture(session: Session | null) {
  return !!session?.tenantId && isSuperAdmin(session) && useSupabase;
}

const denied = () => new Error("Accès ou stockage indisponible.");

export async function includeQueue(data: SchoolDatabase, session: Session | null, current: () => boolean) {
  if (!mayCapture(session) || !current() || data.project !== describeSupabaseConnection().url ||
    data.base.actor !== session?.userId || data.base.school !== session.tenantId) throw denied();
  const device = deviceId();
  const store = getSyncQueueStore();
  await store.init();
  if (store.isUsingFallback() || !current()) throw denied();
  const entries = await store.recoveryEntries(data.project, device, data.base.school, data.base.actor);
  if (!current() || deviceId() !== device || data.project !== describeSupabaseConnection().url) throw denied();
  const held: SchoolDatabase["held"] = [];
  for (const entry of entries) {
    if (entry.actorId !== session.userId || entry.tenantId !== session.tenantId || entry.isMock ||
        entry.origin?.project !== data.project || entry.origin.device !== device ||
        entry.status === "synced" || entry.status === "skipped_mock") continue;
    held.push({ id: entry.id, device, project: data.project, actor: entry.actorId, tenant: entry.tenantId,
      status: entry.status, entity: entry.entity, operation: entry.operation, original: JSON.stringify(entry) });
  }
  // On first sync the queue is normally empty. Avoid parsing and comparing
  // two identical full school snapshots when there is nothing to merge.
  return held.length ? mergeSchool(data, { ...data, held }) : data;
}

export async function captureSchool(session: Session | null, current: () => boolean) {
  const project = describeSupabaseConnection().url;
  if (!project || !mayCapture(session) || !current()) throw denied();
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("workstation_snapshot");
  if (error || !current() || getSupabaseClient() !== client || !data || data.actor !== session?.userId ||
      data.school !== session?.tenantId || !data.families?.length) throw denied();
  const db = validateDatabase({ version: 2, project, base: data, events: [], held: [] });
  return includeQueue(db, session, current);
}
