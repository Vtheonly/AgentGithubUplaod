/** Shared clerk-facing text; source values remain intact in support detail. */
export function clerkDetail(value: string): string {
  // Keep the full source text in the support sheet. Import-run/UUID tokens
  // do not help a clerk understand a prestation or a tranche.
  return value
    .replace(/\bimport Excel run\s+run_[a-z0-9_-]+/gi, "Import Excel")
    .replace(/\brun_[a-z0-9_-]+/gi, "")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "")
    .replace(/[ \t]{2,}/g, " ").trim();
}

export function humanReference(value: string): string {
  // Raw UUIDs are support details, not a clerk-facing receipt number.
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? "" : value;
}

