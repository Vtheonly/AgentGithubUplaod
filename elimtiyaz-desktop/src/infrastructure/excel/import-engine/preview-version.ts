import { fileChecksum } from "./utils/checksum";

/** An optimistic check only. Other clients can still write after this read. */
export async function previewVersion(
  scope: readonly string[],
  ...collections: ReadonlyArray<readonly { readonly id: string }[]>
): Promise<string> {
  const ordered = collections.map(rows => [...rows].sort((a, b) => a.id.localeCompare(b.id)));
  return fileChecksum(new TextEncoder().encode(JSON.stringify([scope, ...ordered])));
}
