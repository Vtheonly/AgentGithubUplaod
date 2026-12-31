import { background } from "../../shared/background";
import { vault } from "./directory";
import type { SchoolDatabase } from "./school-database";
import { exportSchool as seal, importSchool as open, invalid, type Access } from "./school-codec";
export { maxFileBytes, stationCode } from "./school-codec";

// Each PC retains its own non-exportable private key. Both operators must
// verify the OTHER PC's public code independently of the transported file.
export async function stationKeys(): Promise<CryptoKeyPair> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("ei-school-devices", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("keys");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
  try {
    const candidate = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
    return await new Promise<CryptoKeyPair>((resolve, reject) => {
      const tx = db.transaction("keys", "readwrite", { durability: "strict" });
      const store = tx.objectStore("keys");
      const read = store.get("current");
      let pair: CryptoKeyPair;
      read.onsuccess = () => {
        pair = read.result ?? candidate;
        if (!read.result) store.add(candidate, "current");
      };
      tx.oncomplete = () => resolve(pair);
      tx.onabort = () => reject(tx.error ?? invalid());
    });
  } finally { db.close(); }
}

export function exportSchool(data: SchoolDatabase, access: Access) {
  return background(() => new Worker(new URL("./school.worker.ts", import.meta.url), { type: "module" }),
    { data, access }, () => seal(data, access));
}

export function importSchool(file: string, access: Access) {
  return background(() => new Worker(new URL("./school.worker.ts", import.meta.url), { type: "module" }),
    { file, access }, () => open(file, access));
}

function slot(alias: string) {
  if (!alias.trim() || alias.length > 80) throw invalid();
  return "school-v2:" + alias.trim();
}

export async function hasSchool(alias: string) {
  return !!(await vault(slot(alias)));
}

export async function saveSchool(alias: string, passphrase: string, expected: string | null, data: SchoolDatabase) {
  const file = await exportSchool(data, { passphrase });
  const saved = await vault(slot(alias), { expected, file });
  if (!saved) throw invalid();
  return { revision: saved.revision, data };
}

export class MissingSchoolError extends Error {}

export async function openSchool(alias: string, passphrase: string) {
  const saved = await vault(slot(alias));
  if (!saved) throw new MissingSchoolError();
  return { revision: saved.revision, data: await importSchool(saved.file, { passphrase }) };
}
