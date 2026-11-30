/**
 * SupabasePlacementDraftRepository — the T-639 seam's server twin over the
 * 0010 RPC trio (migration `0010_placement_drafts.sql`):
 *
 *   - `read_placement_draft(p_year, p_grade)` — the staff-gated reader
 *     returning { revision, ownerProfileId, ownerName, savedAt, payload }
 *     or NULL when absent.
 *   - `upsert_placement_draft(p_year, p_grade, p_expected_revision, p_payload)`
 *     — the compare-and-swap write. A revision mismatch raises SQLSTATE
 *     P0401 with the stored revision + owner + savedAt in DETAIL; this
 *     twin parses that into the typed `conflict` outcome (never an Err —
 *     the conflict is the CONTRACT, not a failure).
 *   - `clear_placement_draft(p_year, p_grade, p_expected_revision)` — the
 *     finalize/reset clear (same CAS; absent = idempotent success).
 *
 * Identity is resolved SERVER-SIDE on every path (the client sends only
 * the context + payload — no user/tenant columns, the §15.18 discipline).
 *
 * ERROR MODEL: fail-loud — transport/auth failures propagate as Err
 * (supabaseErrorToAppError); the caller (the studio hook) falls back to
 * its device-local offline cache.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  PlacementDraftClearOutcome,
  PlacementDraftRecord,
  PlacementDraftRepository,
  PlacementDraftUpsertOutcome,
} from "../../../domain/repository/placement-draft-repository";
import type { GradeLevel } from "../../../domain/model/student";
import { Ok, Err, type Result } from "../../../core/result";
import { supabaseErrorToAppError } from "../supabase-client";

/** The typed CAS-conflict SQLSTATE (migration 0010's dedicated code). */
const PLACEMENT_DRAFT_CONFLICT_CODE = "P0401";

/** The reader payload contract (migration 0010's jsonb_build_object). */
interface ReadPlacementDraftPayload {
  revision: number;
  ownerProfileId: string | null;
  ownerName: string | null;
  savedAt: string;
  payload: Record<string, unknown>;
}

/** The minimal shape a restored payload must carry to be trusted here
 * (the studio hook re-validates the FULL T-628 shape + live pool). */
function isPayloadLike(v: unknown): v is ReadPlacementDraftPayload["payload"] {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.version === "number" &&
    typeof o.targetYearCode === "string" &&
    typeof o.targetGradeLevel === "string" &&
    Array.isArray(o.assignedMap) &&
    Array.isArray(o.customClassDrafts) &&
    Array.isArray(o.modifiedClassPatches)
  );
}

/** Parse the P0401 DETAIL (the stored revision + owner + savedAt). */
function parseConflictDetail(detail: unknown): {
  storedRevision: number;
  ownerName: string | null;
  savedAt: string | null;
} {
  if (typeof detail === "string" && detail.length > 0) {
    try {
      const parsed = JSON.parse(detail) as Record<string, unknown>;
      return {
        storedRevision: Number(parsed.storedRevision) || 0,
        ownerName: typeof parsed.ownerName === "string" ? parsed.ownerName : null,
        savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : null,
      };
    } catch {
      // fall through to the honest unknowns
    }
  }
  return { storedRevision: 0, ownerName: null, savedAt: null };
}

export class SupabasePlacementDraftRepository implements PlacementDraftRepository {
  constructor(private readonly client: SupabaseClient) {}

  async read(
    yearCode: string,
    gradeLevel: GradeLevel,
  ): Promise<Result<PlacementDraftRecord | null>> {
    try {
      const { data, error } = await this.client.rpc("read_placement_draft", {
        p_year: yearCode,
        p_grade: gradeLevel,
      });
      if (error) return Err(supabaseErrorToAppError(error));
      if (data === null || data === undefined) return Ok(null);
      if (typeof data !== "object" || !isPayloadLike((data as { payload?: unknown }).payload)) {
        return Err(
          supabaseErrorToAppError({
            message: "read_placement_draft: réponse invalide",
          }),
        );
      }
      const raw = data as ReadPlacementDraftPayload;
      return Ok({
        revision: raw.revision,
        ownerProfileId: raw.ownerProfileId ?? null,
        ownerName: raw.ownerName ?? null,
        savedAt: raw.savedAt,
        payload: raw.payload as unknown as PlacementDraftRecord["payload"],
      });
    } catch (err) {
      return Err(
        supabaseErrorToAppError({
          message: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  }

  async upsert(
    yearCode: string,
    gradeLevel: GradeLevel,
    expectedRevision: number,
    payload: PlacementDraftRecord["payload"],
  ): Promise<Result<PlacementDraftUpsertOutcome>> {
    try {
      const { data, error } = await this.client.rpc("upsert_placement_draft", {
        p_year: yearCode,
        p_grade: gradeLevel,
        p_expected_revision: expectedRevision,
        p_payload: payload,
      });
      if (error) {
        // The typed CAS conflict is the CONTRACT, not a failure: surface
        // it as the conflict outcome the Garder/Recharger modal feeds on.
        const code = (error as { code?: string }).code;
        if (code === PLACEMENT_DRAFT_CONFLICT_CODE) {
          const detail = parseConflictDetail((error as { details?: unknown }).details);
          return Ok({
            kind: "conflict",
            conflict: {
              storedRevision: detail.storedRevision,
              ownerName: detail.ownerName,
              savedAt: detail.savedAt,
            },
          });
        }
        return Err(supabaseErrorToAppError(error));
      }
      const raw = (data ?? {}) as { revision?: number; created?: boolean };
      return Ok({
        kind: "saved",
        revision: Number(raw.revision) || 0,
        created: raw.created === true,
      });
    } catch (err) {
      return Err(
        supabaseErrorToAppError({
          message: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  }

  async clear(
    yearCode: string,
    gradeLevel: GradeLevel,
    expectedRevision: number,
  ): Promise<Result<PlacementDraftClearOutcome>> {
    try {
      const { data, error } = await this.client.rpc("clear_placement_draft", {
        p_year: yearCode,
        p_grade: gradeLevel,
        p_expected_revision: expectedRevision,
      });
      if (error) {
        const code = (error as { code?: string }).code;
        if (code === PLACEMENT_DRAFT_CONFLICT_CODE) {
          const detail = parseConflictDetail((error as { details?: unknown }).details);
          return Ok({
            kind: "conflict",
            conflict: {
              storedRevision: detail.storedRevision,
              ownerName: detail.ownerName,
              savedAt: detail.savedAt,
            },
          });
        }
        return Err(supabaseErrorToAppError(error));
      }
      const raw = (data ?? {}) as { cleared?: boolean; absent?: boolean };
      return Ok({
        kind: "cleared",
        absent: raw.absent === true,
      });
    } catch (err) {
      return Err(
        supabaseErrorToAppError({
          message: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  }
}
