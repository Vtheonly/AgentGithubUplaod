import { generateKey, encrypt, decrypt, encodeUtf8, decodeUtf8 } from "../backup/aes-256";
import { type SchoolDatabase, validateDatabase } from "./school-database";

export const maxFileBytes = 64 * 1024 * 1024;
export const invalid = () => new Error("Base ou code de poste incompatible.");
export function encode(bytes: Uint8Array) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
}
export function decode(value: string) {
  const bytes = Uint8Array.from(atob(value), ch => ch.charCodeAt(0));
  if (encode(bytes) !== value) throw invalid();
  return bytes;
}

export async function stationCode(keys: CryptoKeyPair): Promise<string> {
  return encode(new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey)));
}

export type Access = { passphrase: string } | { keys: CryptoKeyPair; peer: string };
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
  return (await packSchool(data, access)).file;
}

export async function packSchool(input: SchoolDatabase, access: Access) {
  const data = validateDatabase(input);
  const bytes = encodeUtf8(JSON.stringify(data));
  if (bytes.length * 4 / 3 + 256 > maxFileBytes) throw invalid();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const { iv, ciphertext } = await encrypt(bytes, await key(access, salt, true));
  const file = ["peer" in access ? "EI2" : "EI2L", encode(salt), encode(iv), encode(ciphertext)].join(".");
  return { data, file };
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
