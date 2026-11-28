/**
 * PaymentConflictReviewRepository — T-638 / FIN-115 / ADR-038 (leg 5).
 *
 * The persisted review lifecycle behind the financial auditor's findings:
 * a worker's decision (examined / deferred / confirmed-distinct /
 * confirmed-partial / confirmed-correction / confirmed-duplicate) about a
 * CONFLICT FINDING, stored per (tenant, finding key) with a fingerprint of
 * the EXACT evidence that was decided on.
 *
 * THE MANDATE'S RULES (binding on every implementation):
 *   - Resolving a finding NEVER modifies a financial record — the actual
 *     correction (refund, void, re-attribution) rides the EXISTING payment
 *     drawer's authorized workflows; this store records the DECISION and
 *     its provenance only.
 *   - A resolved finding does not reappear — UNLESS the underlying
 *     financial evidence changed (the evidence hash no longer matches:
 *     amounts, dates, statuses, implicated records), in which case it is
 *     eligible for re-evaluation (the `applyFindingReview` predicate).
 *   - Every decision is auditable: actor, timestamp, note, the finding's
 *     class and the implicated payment ids are all preserved (and the
 *     caller writes the matching audit-log entry).
 *
 * Implementations: mock (device-local store) + Supabase (migration 0009
 * `payment_conflict_reviews`, RLS: staff read, financial roles write).
 */
import type { Result } from "../../core/result";
import type { Observable } from "./repository";

/** The worker's decision about a conflict finding. */
export type PaymentConflictResolution =
  /** Examined — nothing to correct, no classification confirmed yet. */
  | "reviewed"
  /** Deferred — insufficient evidence right now; re-evaluate on data change. */
  | "deferred"
  /** Confirmed: two legitimately separate payments. */
  | "confirmed_distinct"
  /** Confirmed: partial installments toward one obligation. */
  | "confirmed_partial"
  /** Confirmed: a mis-keyed amount completed by a second entry. */
  | "confirmed_correction"
  /** Confirmed duplicate — regularize via the existing audited workflow. */
  | "confirmed_duplicate";

export const PAYMENT_CONFLICT_RESOLUTION_LABELS_FR: Readonly<
  Record<PaymentConflictResolution, string>
> = {
  reviewed: "Examiné",
  deferred: "Différé (preuves insuffisantes)",
  confirmed_distinct: "Confirmé distinct — deux paiements légitimes",
  confirmed_partial: "Confirmé partiel — versements échelonnés",
  confirmed_correction: "Confirmé correction — montant complété",
  confirmed_duplicate: "Doublon confirmé — à régulariser",
};

/** One persisted review decision (the DB row's shape). */
export interface PaymentConflictReview {
  readonly id: string;
  readonly tenantId: string;
  /** The STABLE finding identity (the finding's `id`). */
  readonly findingKey: string;
  /** Where the finding was produced — the auditor (or a future import lane). */
  readonly origin: "auditor" | "import";
  /** The engine class at decision time (provenance). */
  readonly conflictClass: string;
  readonly resolution: PaymentConflictResolution;
  /** The fingerprint of the evidence the decision was made on. */
  readonly evidenceHash: string;
  /** The implicated payment ids (provenance). */
  readonly paymentIds: readonly string[];
  readonly note: string | null;
  readonly resolvedBy: string | null;
  readonly resolvedByName: string | null;
  readonly resolvedAt: string;
  readonly updatedAt: string;
}

export interface SavePaymentConflictReviewInput {
  readonly tenantId: string;
  readonly findingKey: string;
  readonly origin: "auditor" | "import";
  readonly conflictClass: string;
  readonly resolution: PaymentConflictResolution;
  readonly evidenceHash: string;
  readonly paymentIds: readonly string[];
  readonly note: string | null;
  readonly resolvedBy: string | null;
  readonly resolvedByName: string | null;
}

export interface PaymentConflictReviewRepository {
  /** The tenant's review decisions (the suppression input). */
  observe(): Observable<readonly PaymentConflictReview[]>;
  /**
   * Upsert the decision for a finding key (the CURRENT state — one row per
   * (tenant, findingKey); the decision HISTORY lives in the audit log the
   * caller writes alongside). Fail-loud: Err on any failure.
   */
  saveReview(input: SavePaymentConflictReviewInput): Promise<Result<PaymentConflictReview>>;
}

/* ================================================================== */
/*  The evidence fingerprint (pure)                                    */
/* ================================================================== */

/**
 * The minimal finding projection the fingerprint covers: the finding's
 * identity, the money at stake and every compared evidence value. If ANY
 * of these changes (a payment was corrected, re-dated, re-attributed…),
 * the hash changes and the reviewed finding becomes eligible for
 * re-evaluation.
 */
export interface ReviewableFindingProjection {
  readonly id: string;
  readonly amount: number | null;
  readonly sourceRefs: readonly string[];
  readonly evidence: ReadonlyArray<{ readonly label: string; readonly value: string }>;
}

/**
 * FNV-1a over a canonical serialization of the finding's compared values.
 * Deterministic, dependency-free, stable across runs and platforms — a
 * FINGERPRINT for change detection, never a security primitive.
 */
export function paymentConflictEvidenceHash(
  finding: ReviewableFindingProjection,
): string {
  const canonical = JSON.stringify({
    id: finding.id,
    amount: finding.amount ?? null,
    sourceRefs: [...finding.sourceRefs].sort(),
    evidence: [...finding.evidence]
      .map((e) => `${e.label}=${e.value}`)
      .sort(),
  });
  // FNV-1a 32-bit ×4 lanes over the canonical string (djb2-style widening:
  // simple, total, deterministic).
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  let h3 = 0xdeadbeef;
  let h4 = 0x41c64257;
  for (let i = 0; i < canonical.length; i++) {
    const c = canonical.charCodeAt(i);
    h1 = (h1 ^ c) * 0x01000193 >>> 0;
    h2 = (h2 + c * 31 + i) >>> 0;
    h3 = (h3 ^ (c << (i % 7))) >>> 0;
    h4 = (h4 * 33 + c) >>> 0;
  }
  return (
    h1.toString(16).padStart(8, "0") +
    h2.toString(16).padStart(8, "0") +
    h3.toString(16).padStart(8, "0") +
    h4.toString(16).padStart(8, "0")
  );
}

/* ================================================================== */
/*  The suppression predicate (pure)                                   */
/* ================================================================== */

/** A finding's review status for the UI. */
export interface FindingReviewStatus {
  /** A review exists and its evidence hash matches → suppressed. */
  readonly suppressed: boolean;
  /** A review exists but the evidence changed → re-evaluation eligible. */
  readonly changedSinceReview: boolean;
  readonly review: PaymentConflictReview | null;
}

/**
 * Apply the persisted reviews to a finding: a review suppresses the
 * finding ONLY while the evidence it was decided on still matches the
 * current finding's evidence. When the underlying financial information
 * changed, the finding reappears (flagged `changedSinceReview`) — the
 * mandate's re-evaluation rule. PURE and total.
 */
export function applyFindingReview(
  finding: ReviewableFindingProjection,
  reviews: readonly PaymentConflictReview[],
): FindingReviewStatus {
  const review =
    reviews.find((r) => r.findingKey === finding.id) ?? null;
  if (review === null) {
    return { suppressed: false, changedSinceReview: false, review: null };
  }
  const currentHash = paymentConflictEvidenceHash(finding);
  if (review.evidenceHash === currentHash) {
    return { suppressed: true, changedSinceReview: false, review };
  }
  return { suppressed: false, changedSinceReview: true, review };
}
