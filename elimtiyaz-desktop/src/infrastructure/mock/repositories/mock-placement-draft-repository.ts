/**
 * MockPlacementDraftRepository — the T-639 seam's in-memory twin.
 *
 * The mock mode IS the offline mode (C-25 boundary rule 4): the twin
 * mirrors the 0010 RPC semantics in memory — compare-and-swap writes
 * (0 creates revision 1; N updates only on stored = N; a mismatch
 * returns the typed conflict outcome carrying the stored revision +
 * owner), revision/ownership metadata, and the idempotent absent-clear.
 *
 * The DEVICE-LOCAL cache stays in the feature layer (the studio hook
 * writes it first on every save — work is never lost, ADR-039 rule 7 —
 * and restores from it when this twin's memory is empty, the offline
 * restart path). This twin holds no storage and imports nothing from
 * the feature layer: it is the pure in-memory CAS mirror.
 *
 * The actor resolver lets tests name the saving clerk (the Supabase
 * twin resolves identity server-side; the mock twin has no server, so
 * ownership falls back to the resolver — null actor when no session is
 * known, the honest offline default).
 */
import type {
  PlacementDraftClearOutcome,
  PlacementDraftPayload,
  PlacementDraftRecord,
  PlacementDraftRepository,
  PlacementDraftUpsertOutcome,
} from "../../../domain/repository/placement-draft-repository";
import type { GradeLevel } from "../../../domain/model/student";
import { Ok, type Result } from "../../../core/result";

export interface PlacementDraftActor {
  readonly profileId: string | null;
  readonly displayName: string | null;
}

interface StoredMockDraft {
  revision: number;
  ownerProfileId: string | null;
  ownerName: string | null;
  savedAt: string;
  payload: PlacementDraftPayload;
}

export class MockPlacementDraftRepository implements PlacementDraftRepository {
  private readonly drafts = new Map<string, StoredMockDraft>();

  constructor(
    private readonly resolveActor: () => PlacementDraftActor = () => ({
      profileId: null,
      displayName: null,
    }),
  ) {}

  private key(yearCode: string, gradeLevel: GradeLevel): string {
    return `${yearCode}:${gradeLevel}`;
  }

  async read(
    yearCode: string,
    gradeLevel: GradeLevel,
  ): Promise<Result<PlacementDraftRecord | null>> {
    const stored = this.drafts.get(this.key(yearCode, gradeLevel));
    if (!stored) return Ok(null);
    return Ok({
      revision: stored.revision,
      ownerProfileId: stored.ownerProfileId,
      ownerName: stored.ownerName,
      savedAt: stored.savedAt,
      payload: stored.payload,
    });
  }

  async upsert(
    yearCode: string,
    gradeLevel: GradeLevel,
    expectedRevision: number,
    payload: PlacementDraftPayload,
  ): Promise<Result<PlacementDraftUpsertOutcome>> {
    const k = this.key(yearCode, gradeLevel);
    const stored = this.drafts.get(k);
    const actor = this.resolveActor();
    const now = new Date().toISOString();

    if (!stored) {
      if (expectedRevision !== 0) {
        // The stale-knowledge write on an absent context (another clerk
        // finalized/cleared it) — the conflict, never a resurrection.
        return Ok({
          kind: "conflict",
          conflict: { storedRevision: 0, ownerName: null, savedAt: null },
        });
      }
      this.drafts.set(k, {
        revision: 1,
        ownerProfileId: actor.profileId,
        ownerName: actor.displayName,
        savedAt: now,
        payload,
      });
      return Ok({ kind: "saved", revision: 1, created: true });
    }

    if (expectedRevision === 0 || expectedRevision !== stored.revision) {
      return Ok({
        kind: "conflict",
        conflict: {
          storedRevision: stored.revision,
          ownerName: stored.ownerName,
          savedAt: stored.savedAt,
        },
      });
    }

    stored.revision += 1;
    stored.ownerProfileId = actor.profileId;
    stored.ownerName = actor.displayName;
    stored.savedAt = now;
    stored.payload = payload;
    return Ok({ kind: "saved", revision: stored.revision, created: false });
  }

  async clear(
    yearCode: string,
    gradeLevel: GradeLevel,
    expectedRevision: number,
  ): Promise<Result<PlacementDraftClearOutcome>> {
    const k = this.key(yearCode, gradeLevel);
    const stored = this.drafts.get(k);
    if (!stored) {
      // The idempotent success the finalize path needs.
      return Ok({ kind: "cleared", absent: true });
    }
    if (expectedRevision !== stored.revision) {
      return Ok({
        kind: "conflict",
        conflict: {
          storedRevision: stored.revision,
          ownerName: stored.ownerName,
          savedAt: stored.savedAt,
        },
      });
    }
    this.drafts.delete(k);
    return Ok({ kind: "cleared", absent: false });
  }
}

/** Singleton — exported for the composite (the default null actor; tests
 * construct their own instances with real actors). */
export const mockPlacementDraftRepository: PlacementDraftRepository =
  new MockPlacementDraftRepository();
