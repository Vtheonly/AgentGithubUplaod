import { can, type Session } from "../../core/rbac/session";
import { Permission } from "../../core/rbac/permissions";
import { parentDisplayName } from "../../domain/model/parent";
import { studentDisplayName } from "../../domain/model/student";
import type { ParentRepository } from "../../domain/repository/repository";
import { describeSupabaseConnection, getSupabaseClient, useSupabase } from "../supabase/backend-access";
import { type Directory, type Family, type Edit, heads, validateDirectory } from "./directory";

export function authorized(session: Session | null): session is Session & { tenantId: string } {
  return Boolean(useSupabase && session?.tenantId && can(session, Permission.ViewRoster)
    && can(session, Permission.ManageBackups) && can(session, Permission.EditParent));
}

async function checkedClient(session: Session | null, directory?: Directory) {
  const project = describeSupabaseConnection().url;
  if (!authorized(session) || !project || (directory &&
    (directory.project !== project || directory.tenant !== session.tenantId))) throw Error("Accès refusé.");
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("workbook_checkpoint", { p_digest: null });
  if (error || data !== true) throw Error("Import en cours ou connexion indisponible.");
  return { client, project, tenant: session.tenantId };
}

// An explicit download only. Never poll the entire roster on launch.
export async function downloadDirectory(session: Session | null): Promise<Directory> {
  const { client, project, tenant } = await checkedClient(session);
  const families = new Map<string, Family>();
  const captured = new Date().toISOString();
  for (const table of ["parents", "students"] as const) {
    const seen = new Set<string>();
    let offset = 0;
    let expected: number | undefined;
    do {
      const query = table === "parents"
        ? client.from("parents").select("id,first_name,last_name,display_name,primary_phone,occupation,address", { count: "exact" })
        : client.from("students").select("id,parent_id,first_name,last_name,display_name", { count: "exact" });
      const { data, count, error } = await query
        .eq("tenant_id", tenant).is("deleted_at", null).order("id").range(offset, offset + 499);
      if (error || !data || count == null || (expected !== undefined && expected !== count)
        || (offset < count && !data.length)) throw Error("Téléchargement incomplet.");
      expected = count;
      for (const row of data) {
        if (seen.has(row.id)) throw Error("Liste modifiée pendant le téléchargement.");
        seen.add(row.id);
        const names = { firstName: row.first_name, lastName: row.last_name, displayName: row.display_name };
        if ("parent_id" in row) {
          const parent = families.get(row.parent_id);
          if (!parent) throw Error("Famille inaccessible.");
          parent.students.push(studentDisplayName(names));
        } else {
          families.set(row.id, { id: row.id, name: parentDisplayName(names), phone: row.primary_phone ?? "",
            occupation: row.occupation ?? "", address: row.address ?? "", students: [] });
        }
      }
      offset += data.length;
    } while (offset < expected);
    if (table === "parents" && families.size !== expected) throw Error("Liste incomplète.");
  }
  await checkedClient(session);
  return validateDirectory({ version: 1, project, tenant, captured, families: [...families.values()], edits: [] });
}

export async function publishEdit(session: Session | null, repo: ParentRepository, data: Directory, edit: Edit,
  confirmChange: (name: string, previous: string, proposed: string) => boolean | Promise<boolean>): Promise<Directory> {
  const matches = heads(data).filter(e => e.family === edit.family && e.field === edit.field);
  if (matches.length !== 1 || matches[0].id !== edit.id || matches[0].value !== edit.value) throw Error("Vérifiez les modifications.");
  const { client, tenant } = await checkedClient(session, data);
  const { data: row, error } = await client.from("parents")
    .select("id,first_name,last_name,display_name,address,occupation,updated_at")
    .eq("tenant_id", tenant).eq("id", edit.family).is("deleted_at", null).single();
  if (error || !row || !row.updated_at) throw Error("Fiche inaccessible.");
  const current = row[edit.field] ?? "";
  if (current !== edit.value) {
    const name = parentDisplayName({ firstName: row.first_name, lastName: row.last_name, displayName: row.display_name });
    if (!(await confirmChange(name, current, edit.value))) throw new DOMException("Annulé.", "AbortError");
    const result = await repo.updateParent(row.id, { [edit.field]: edit.value || null }, row.updated_at);
    if (!result.ok || (result.value[edit.field] ?? "") !== edit.value) throw Error("Enregistrement non confirmé.");
  }
  return { ...data, families: data.families.map(f => f.id === edit.family ? { ...f, [edit.field]: edit.value } : f) };
}
