// Supabase can report an organization restriction in the HTTP status or body.
export function isBackendRestricted(error: unknown, status?: number): boolean {
  if (status === 402) return true;
  if (!error || typeof error !== "object") return false;
  const e = error as { status?: unknown; code?: unknown; message?: unknown };
  return e.status === 402 || String(e.code) === "402" || e.code === "ERR_BACKEND_RESTRICTED" ||
    /exceed_(?:cached_)?egress_quota|Service for this project is restricted/i.test(
      String(e.code ?? "") + " " + String(e.message ?? ""),
    );
}

export function checkBackendRestriction(error: unknown, status?: number): void {
  if (isBackendRestricted(error, status)) {
    throw Object.assign(new Error("Synchronisation suspendue. Les modifications restent en attente."), { status: 402 });
  }
}
