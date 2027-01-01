// Offline directory only. A transfer carries data and proposed edits, never
// a Supabase session, role grant or an authorization to write to the server.
import { z } from "zod";
import { generateKey, encrypt, decrypt, encodeUtf8, decodeUtf8, toHex, fromHex } from "../backup/aes-256";

const id = z.string().uuid();
const text = z.string().max(1024);
export const fields = ["occupation", "address"] as const;
export type Field = typeof fields[number];
const family = z.object({
  id, name: text, phone: text, occupation: text, address: text,
  students: z.array(text).max(1000),
}).strict();
const edit = z.object({
  id, family: id, field: z.enum(fields), base: text, value: text,
  replaces: z.array(id).max(1000),
}).strict();
const schema = z.object({
  version: z.literal(1), project: z.string().min(1).max(255), tenant: id,
  captured: z.string().datetime(), families: z.array(family).min(1).max(50000),
  edits: z.array(edit).max(50000),
}).strict();
export type Directory = z.infer<typeof schema>;
export type Family = z.infer<typeof family>;
export type Edit = z.infer<typeof edit>;

export function validateDirectory(input: unknown): Directory {
  const data = schema.parse(input);
  const families = new Set(data.families.map(f => f.id));
  if (families.size !== data.families.length) throw Error("Doublon dans le dossier.");
  const seen = new Map<string, Edit>();
  for (const e of data.edits) {
    if (!families.has(e.family) || seen.has(e.id) || e.replaces.some(k => {
      const prior = seen.get(k);
      return !prior || prior.family !== e.family || prior.field !== e.field;
    })) throw Error("Historique incohérent.");
    seen.set(e.id, e);
  }
  return data;
}

export function heads(data: Directory): Edit[] {
  const replaced = new Set(data.edits.flatMap(e => e.replaces));
  return data.edits.filter(e => !replaced.has(e.id));
}

export function revise(data: Directory, family: Family, field: Field, value: string): Directory {
  const previous = heads(data).filter(e => e.family === family.id && e.field === field);
  const next = { id: crypto.randomUUID(), family: family.id, field, value: value.trim(),
    base: family[field], replaces: previous.map(e => e.id) };
  return { ...data, edits: [...data.edits, next] };
}

// A file can propose changes but cannot replace the local reference roster.
export function exchange(local: Directory, incoming: Directory): Directory {
  if (local.tenant !== incoming.tenant || local.project !== incoming.project)
    throw Error("Ce fichier appartient à un autre établissement ou projet.");
  const known = new Map(local.edits.map(e => [e.id, e]));
  const added = incoming.edits.filter(e => {
    const previous = known.get(e.id);
    if (previous && JSON.stringify(edit.parse(previous)) !== JSON.stringify(edit.parse(e))) throw Error("Modification incohérente.");
    return !previous;
  });
  return validateDirectory({ ...local, edits: [...local.edits, ...added] });
}

export const maxBytes = 24 * 1024 * 1024;
export async function seal(data: Directory, password: string): Promise<string> {
  if (password.trim().length < 14) throw Error("Utilisez au moins 14 caractères.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await generateKey(password, salt);
  const bytes = encodeUtf8(JSON.stringify(validateDirectory(data)));
  if (bytes.length * 2 + 256 > maxBytes) throw Error("Dossier trop volumineux.");
  const { iv, ciphertext } = await encrypt(bytes, key);
  return ["EI1", toHex(salt), toHex(iv), toHex(ciphertext)].join(".");
}

export async function openDirectory(file: string, password: string): Promise<Directory> {
  if (file.length > maxBytes || !/^EI1\.[a-f0-9]{32}\.[a-f0-9]{24}\.[a-f0-9]+$/.test(file))
    throw Error("Fichier incompatible.");
  const [, salt, iv, content] = file.split(".");
  const key = await generateKey(password, fromHex(salt));
  const bytes = await decrypt(fromHex(content), fromHex(iv), key);
  return validateDirectory(JSON.parse(decodeUtf8(bytes)));
}

// No localStorage or in-memory fallback. A save is acknowledged only after
// the encrypted document and its revision commit in the same transaction.
type Stored = { revision: string; file: string; checkpoint?: string };
type Write = { expected: string | null; file: string; journalRevision?: string };
function openVault() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("ei-offline-directory", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("vault");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

// Probe a key range only. No names or encrypted school contents leave storage.
export async function hasSchoolCopy(): Promise<boolean> {
  const db = await openVault();
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction("vault", "readonly");
      const key = tx.objectStore("vault").getKey(IDBKeyRange.bound("school-v2:", "school-v2;", true, true));
      tx.oncomplete = () => resolve(key.result !== undefined);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

export async function vault(slot: string, write?: Write): Promise<Stored | null> {
  const db = await openVault();
  try {
    return await new Promise<Stored | null>((resolve, reject) => {
      const tx = db.transaction("vault", write ? "readwrite" : "readonly", { durability: "strict" });
      const store = tx.objectStore("vault");
      const read = store.get(slot);
      let result: Stored | null = null;
      tx.onabort = () => reject(tx.error ?? Error("Dossier modifié ailleurs. Rouvrez-le."));
      tx.oncomplete = () => resolve(result);
      read.onsuccess = () => {
        result = read.result ?? null;
        // The checkpoint and journal head are read/written atomically.
        // Array keys cannot collide with legacy string aliases.
        const key = [slot, "checkpoint"];
        const journal = result?.file.startsWith("EI2J.");
        if (!write) {
          if (journal) {
            const checkpoint = store.get(key);
            checkpoint.onsuccess = () => {
              if (typeof checkpoint.result !== "string" || !result) return tx.abort();
              result.checkpoint = checkpoint.result;
            };
          }
          return;
        }
        if ((result?.revision ?? null) !== write.expected) return tx.abort();
        if (write.journalRevision) {
          if (!result || !write.file.startsWith("EI2J.")) return tx.abort();
          if (!journal) store.put(result.file, key);
          else {
            const exists = store.getKey(key);
            exists.onsuccess = () => { if (!exists.result) tx.abort(); };
          }
        } else if (journal) {
          store.delete(key);
        }
        result = { revision: write.journalRevision ?? crypto.randomUUID(), file: write.file };
        store.put(result, slot);
      };
    });
  } finally {
    db.close();
  }
}
