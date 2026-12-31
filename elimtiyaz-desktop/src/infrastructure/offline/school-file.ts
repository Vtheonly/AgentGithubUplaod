import { generateKey, encrypt, decrypt, encodeUtf8, decodeUtf8 } from "../backup/aes-256";
import { vault } from "./directory";
import { type SchoolDatabase, validateDatabase } from "./school-database";

export const maxFileBytes = 64 * 1024 * 1024;
const invalid = () => new Error("Base ou code de poste incompatible.");
function encode(bytes: Uint8Array) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
}
function decode(value: string) {
  const bytes = Uint8Array.from(atob(value), ch => ch.charCodeAt(0));
  if (encode(bytes) !== value) throw invalid();
  return bytes;
}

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

export async function stationCode(keys: CryptoKeyPair): Promise<string> {
  return encode(new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey)));
}

type Access = { passphrase: string } | { keys: CryptoKeyPair; peer: string };
async function key(access: Access, salt: Uint8Array, sending: boolean) {
  if ("passphrase" in access) {
    if (access.passphrase.trim().length < 14) throw invalid();
    return generateKey(access.passphrase, salt);
  }
  const own = await stationCode(access.keys);
  const peer = access.peer.trim();
  if (peer === own || peer.length !== 88) throw invalid();
  const other = await crypto.subtle.importKey("raw", decode(peer), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const bits = await crypto.subtle.deriveBits({ name: "ECDH", public: other }, access.keys.privateKey, 256);
  const hkdf = await crypto.subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  const info = encodeUtf8(["EI2", ...(sending ? [own, peer] : [peer, own])].join("."));
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: info as BufferSource },
    hkdf, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function exportSchool(data: SchoolDatabase, access: Access): Promise<string> {
  const bytes = encodeUtf8(JSON.stringify(validateDatabase(data)));
  if (bytes.length * 4 / 3 + 256 > maxFileBytes) throw invalid();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const { iv, ciphertext } = await encrypt(bytes, await key(access, salt, true));
  return ["peer" in access ? "EI2" : "EI2L", encode(salt), encode(iv), encode(ciphertext)].join(".");
}

export async function importSchool(file: string, access: Access): Promise<SchoolDatabase> {
  if (file.length > maxFileBytes) throw invalid();
  const [tag, s, nonce, body, extra] = file.split(".", 5);
  if (tag !== ("peer" in access ? "EI2" : "EI2L") || s?.length !== 24 || nonce?.length !== 16 ||
    !body || extra !== undefined) throw invalid();
  const salt = decode(s);
  const iv = decode(nonce);
  if (salt.length !== 16 || iv.length !== 12) throw invalid();
  const bytes = await decrypt(decode(body), iv, await key(access, salt, false));
  return validateDatabase(JSON.parse(decodeUtf8(bytes)));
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
