import { encrypt, encodeUtf8, sha256 } from "./aes-256";

async function gzipCompress(data: Uint8Array): Promise<Uint8Array> {
  if (
    typeof CompressionStream === "undefined" ||
    typeof Blob === "undefined" ||
    typeof Blob.prototype.stream !== "function"
  ) {
    return data;
  }
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

export async function pack({ snapshot, key }: { snapshot: unknown; key: CryptoKey }) {
  const compressed = await gzipCompress(encodeUtf8(JSON.stringify(snapshot)));
  const { ciphertext, iv } = await encrypt(compressed, key);
  return { ciphertext, iv, checksum: await sha256(ciphertext) };
}
