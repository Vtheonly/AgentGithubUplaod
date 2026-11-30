/**
 * PlacementDraftRepository — the T-639 seam (executing ADR-039): the
 * server-persisted home of the Class Placement Studio's working state.
 *
 * ONE draft per (tenant, target academic year, target grade level) — the
 * T-628/T-532 key triple. Writes are COMPARE-AND-SWAP, never blind
 * overwrites: `upsert` succeeds only when `expectedRevision` matches the
 * stored revision (0 = create); a mismatch surfaces as the typed
 * `conflict` outcome carrying the stored revision + owner, which the
 * studio renders as the plain-French Garder/Recharger choice.
 *
 * The payload IS the T-628 validated version-1 draft shape (the same
 * zod parser validates it client-side on EVERY restore regardless of
 * source — a restored server draft is exactly as untrusted as a restored
 * local one). The authoritative placement remains `finalizePlacements`
 * (the atomic commit); `clear` is the finalize/reset clear — the SAME
 * CAS discipline.
 *
 * Implementations:
 *   - Supabase twin → the 0010 RPC trio (upsert/read/clear_placement_draft)
 *     with tenant + actor resolved SERVER-SIDE (the client sends no
 *     identity columns — the §15.18 discipline).
 *   - Mock twin → the in-memory CAS mirror (the same semantics; adopts a
 *     pre-existing device-local draft as revision 1 on first read — the
 *     mock mode IS the offline mode).
 */
import type { Result } from "../../core/result";
import type { GradeLevel } from "../model/student";
import type { ClassDraft } from "../calc/academics/class-placement";

/**
 * The version-1 draft wire shape (T-628) — the DOMAIN-side authoritative
 * type. `placement-draft-storage.ts` (the feature module) keeps the zod
 * validator and aliases this type; both sources deserialize through the
 * same parser (no second schema).
 */
export interface PlacementDraftPayload {
  readonly version: number;
  readonly targetYearCode: string;
  readonly targetGradeLevel: GradeLevel;
  readonly assignedMap: ReadonlyArray<readonly [string, string | null]>;
  readonly customClassDrafts: readonly ClassDraft[];
  readonly modifiedClassPatches: ReadonlyArray<
    readonly [string, Partial<ClassDraft>]
  >;
  readonly savedAt: string;
}

/** A stored draft as `read` returns it (revision + ownership metadata). */
export interface PlacementDraftRecord {
  /** The stored revision (starts at 1, monotonic). */
  readonly revision: number;
  /** The saving clerk's profile id (null = unknown/offline adoption). */
  readonly ownerProfileId: string | null;
  /** The saving clerk's DISPLAY NAME (the conflict wording's {nom}). */
  readonly ownerName: string | null;
  /** When this revision was saved (ISO timestamp). */
  readonly savedAt: string;
  readonly payload: PlacementDraftPayload;
}

/** The CAS mismatch evidence (ADR-039's fail-loud conflict detail). */
export interface PlacementDraftConflict {
  /** The revision currently stored server-side. */
  readonly storedRevision: number;
  /** The other clerk's display name (null when the draft vanished). */
  readonly ownerName: string | null;
  /** When the stored revision was saved (null when the draft vanished). */
  readonly savedAt: string | null;
}

/** The `upsert` outcome: an accepted save or the surfaced conflict. */
export type PlacementDraftUpsertOutcome =
  | { readonly kind: "saved"; readonly revision: number; readonly created: boolean }
  | { readonly kind: "conflict"; readonly conflict: PlacementDraftConflict };

/** The `clear` outcome: the clear (or idempotent absence) or the surfaced
 * conflict (a stale clear NEVER clobbers a newer draft). */
export type PlacementDraftClearOutcome =
  | { readonly kind: "cleared"; readonly absent: boolean }
  | { readonly kind: "conflict"; readonly conflict: PlacementDraftConflict };

export interface PlacementDraftRepository {
  /**
   * Read the draft for (year, grade) — `Ok(null)` when no draft exists.
   * Fail-loud: transport/auth failures surface as Err (the caller falls
   * back to its device-local offline cache).
   */
  read(
    yearCode: string,
    gradeLevel: GradeLevel,
  ): Promise<Result<PlacementDraftRecord | null>>;

  /**
   * The compare-and-swap write. `expectedRevision = 0` creates (must be
   * the FIRST draft for the context); `N` updates only when the stored
   * revision equals N. A mismatch NEVER writes — it returns the typed
   * `conflict` outcome (the stored revision + owner) for the
   * Garder/Recharger choice.
   */
  upsert(
    yearCode: string,
    gradeLevel: GradeLevel,
    expectedRevision: number,
    payload: PlacementDraftPayload,
  ): Promise<Result<PlacementDraftUpsertOutcome>>;

  /**
   * The finalize/reset clear — the SAME CAS discipline (a stale clear
   * cannot clobber a newer draft). Clearing an already-absent context is
   * the idempotent success (`kind: "cleared", absent: true`).
   */
  clear(
    yearCode: string,
    gradeLevel: GradeLevel,
    expectedRevision: number,
  ): Promise<Result<PlacementDraftClearOutcome>>;
}
