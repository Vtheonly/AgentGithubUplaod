import { background } from "../../shared/background";
import { decrypt, encrypt, encodeUtf8, decodeUtf8, generateKey, sha256 } from "../backup/aes-256";
import { encode, decode, maxFileBytes } from "./school-codec";
import { vault } from "./directory";
import { appendedTo, freezeSchool, validateDatabase, type SchoolDatabase } from "./school-database";
import { packSchool, exportSchool as seal, importSchool as open, invalid, type Access } from "./school-codec";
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

// EI2L is still the standalone local document. EI2J is a bounded local
// journal over one EI2L checkpoint. Transfer files always use full EI2.
const checkpointEvery = 32;
type Anchor = {
  slot: string; revision: string; digest: string; size: number; start: number;
  password: string; salt: Uint8Array; key?: CryptoKey;
};
const anchors = new WeakMap<SchoolDatabase, Anchor>();

function remember(data: SchoolDatabase, anchor: Anchor) {
  freezeSchool(data);
  anchors.set(data, anchor);
  return { revision: anchor.revision, data };
}

export async function saveSchool(alias: string, passphrase: string, expected: string | null, data: SchoolDatabase) {
  const name = slot(alias);
  const previous = appendedTo(data);
  const base = previous && anchors.get(previous);
  if (base && base.slot === name && base.revision === expected && base.password === passphrase &&
      data.events.length - base.start < checkpointEvery) {
    const revision = crypto.randomUUID();
    const events = data.events.slice(base.start);
    const bytes = encodeUtf8(JSON.stringify({ slot: name, revision, digest: base.digest, events }));
    // Leave room for base64 overhead and the standalone export envelope.
    if (base.size + bytes.length * 4 / 3 + 256 <= maxFileBytes) {
      const key = base.key ?? await generateKey(passphrase, base.salt);
      const { iv, ciphertext } = await encrypt(bytes, key);
      const file = ["EI2J", encode(base.salt), encode(iv), encode(ciphertext)].join(".");
      const saved = await vault(name, { expected, file, journalRevision: revision });
      if (!saved) throw invalid();
      return remember(data, { ...base, revision, key });
    }
  }

  // Capture, merge, new passphrase and periodic compaction write a complete
  // checkpoint. Never acknowledge a save before the strict transaction commits.
  const { data: snapshot, file } = await background(
    () => new Worker(new URL("./school.worker.ts", import.meta.url), { type: "module" }),
    { data, access: { passphrase }, snapshot: true },
    () => packSchool(data, { passphrase }),
  );
  const digest = await sha256(encodeUtf8(file));
  const saved = await vault(name, { expected, file });
  if (!saved) throw invalid();
  return remember(snapshot, {
    slot: name, revision: saved.revision, digest, size: file.length, start: snapshot.events.length,
    password: passphrase, salt: crypto.getRandomValues(new Uint8Array(16)),
  });
}

export class MissingSchoolError extends Error {}

export async function openSchool(alias: string, passphrase: string) {
  const name = slot(alias);
  const saved = await vault(name);
  if (!saved) throw new MissingSchoolError();
  const checkpoint = saved.checkpoint ?? saved.file;
  const data = await importSchool(checkpoint, { passphrase });
  const digest = await sha256(encodeUtf8(checkpoint));
  const anchor: Anchor = {
    slot: name, revision: saved.revision, digest, size: checkpoint.length,
    start: data.events.length, password: passphrase, salt: crypto.getRandomValues(new Uint8Array(16)),
  };
  if (!saved.checkpoint) return remember(data, anchor);
  const [tag, salt, iv, body, extra] = saved.file.split(".", 5);
  if (tag !== "EI2J" || saved.file.length > maxFileBytes || salt?.length !== 24 ||
      iv?.length !== 16 || !body || extra !== undefined) throw invalid();
  anchor.salt = decode(salt);
  if (anchor.salt.length !== 16) throw invalid();
  anchor.key = await generateKey(passphrase, anchor.salt);
  const journal = JSON.parse(decodeUtf8(await decrypt(decode(body), decode(iv), anchor.key)));
  if (journal.slot !== name || journal.revision !== saved.revision || journal.digest !== digest ||
      !Array.isArray(journal.events) || !journal.events.length || journal.events.length >= checkpointEvery) throw invalid();
  return remember(validateDatabase({ ...data, events: [...data.events, ...journal.events] }), anchor);
}
