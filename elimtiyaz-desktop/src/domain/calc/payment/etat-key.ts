/** Stored ETAT identifiers keep the field suffix used by the payment/ledger
 * resolver. A legacy key is projected only with independent period evidence. */
export function etatKey(key: string, yearId?: string | null): string {
  if (!yearId || !key.startsWith("IMP-") && !key.startsWith("bulk_import|")) return key;
  const separator = key.startsWith("IMP-") ? "-" : ":";
  const i = key.lastIndexOf(separator);
  if (i <= 3 || key.slice(0, i).includes("@")) return key;
  // Preserve all 128 bits while keeping exported receipts on one line.
  const token = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(yearId)
    ? yearId.replaceAll("-", "").toLowerCase()
    : "~" + encodeURIComponent(yearId).replaceAll("-", "%2D");
  return key.slice(0, i) + "@" + token + key.slice(i);
}

export function legacyEtatKey(key: string): string {
  return key.replace(/@[^:@-]+(?=[:-][A-Z0-9_]+$)/, "");
}

export function etatSource(studentId: string, field: string, yearId?: string | null): string {
  return etatKey(`bulk_import|${studentId}:${field}`, yearId).slice("bulk_import|".length);
}

export function etatReceipt(studentId: string, field: string, yearId?: string | null): string {
  return etatKey(`IMP-${studentId}-${field}`, yearId);
}
