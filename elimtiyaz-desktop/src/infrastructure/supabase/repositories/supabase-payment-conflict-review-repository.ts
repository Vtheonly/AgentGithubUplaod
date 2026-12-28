/**
 * SupabasePaymentConflictReviewRepository — the T-638 review lifecycle's
 * tenant twin (migration 0009 `payment_conflict_reviews`).
 *
 * ACCESS MODEL:
 *   - `observe` — a SubjectBehavior cache seeded in ordered pages (the
 *     staff-read RLS policy returns ONLY the caller's tenant rows — no
 *     client-side tenant filter needed or trusted) and refreshed after
 *     every save. No realtime subscription: review decisions are rare.
 *   - `saveReview` — an upsert on (tenant_id, finding_key) through the
 *     table's INSERT/UPDATE policies (finance-role-gated). The tenant is
 *     taken from the CALLER's session input and pinned by the RLS check
 *     `current_tenant_id()` — a forged tenant row cannot pass.
 *
 * ERROR MODEL: every failure propagates as an Err (fail-loud, the
 * BUSINESS-002 lesson); the CALLER decides the degradation (the card shows
 * the finding unreviewed rather than silently suppressing it).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  PaymentConflictReview,
  PaymentConflictReviewRepository,
  SavePaymentConflictReviewInput,
} from "../../../domain/repository/payment-conflict-review-repository";
import type { Result } from "../../../core/result";
import { Err, Ok } from "../../../core/result";
import { supabaseErrorToAppError } from "../supabase-client";
import { SubjectBehavior } from "../../mock/subject-behavior";

/** The payment_conflict_reviews row shape (migration 0009). */
interface ReviewRow {
  id: string;
  tenant_id: string;
  finding_key: string;
  origin: "auditor" | "import";
  conflict_class: string;
  resolution: PaymentConflictReview["resolution"];
  evidence_hash: string;
  payment_ids: string[] | null;
  note: string | null;
  resolved_by: string | null;
  resolved_by_name: string | null;
  resolved_at: string;
  updated_at: string;
}

function mapRow(row: ReviewRow): PaymentConflictReview {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    findingKey: row.finding_key,
    origin: row.origin,
    conflictClass: row.conflict_class,
    resolution: row.resolution,
    evidenceHash: row.evidence_hash,
    paymentIds: row.payment_ids ?? [],
    note: row.note,
    resolvedBy: row.resolved_by,
    resolvedByName: row.resolved_by_name,
    resolvedAt: row.resolved_at,
    updatedAt: row.updated_at,
  };
}

export class SupabasePaymentConflictReviewRepository implements PaymentConflictReviewRepository {
  private readonly cache = new SubjectBehavior<readonly PaymentConflictReview[]>([]);
  private seeded = false;
  private revision = 0;

  constructor(private readonly client: SupabaseClient) {}

  observe() {
    void this.seed();
    return this.cache;
  }

  private async seed(): Promise<void> {
    try {
      // Read through the server row cap before replacing the cache.
      // A newer save or refresh takes precedence over an older request.
      const version = ++this.revision;
      const rows: PaymentConflictReview[] = [];
      for (;;) {
        let query = this.client.from("payment_conflict_reviews").select("*").order("id").limit(500);
        if (rows.length) query = query.gt("id", rows[rows.length - 1].id);
        const { data, error } = await query;
        if (error || version !== this.revision || !data) return;
        if (!data.length) break;
        rows.push(...data.map(r => mapRow(r as unknown as ReviewRow)));
      }
      this.cache.set(rows);
      this.seeded = true;
    } catch {
      // The honest degradation: no reviews loaded ⇒ findings stay visible.
    }
  }

  async saveReview(input: SavePaymentConflictReviewInput): Promise<Result<PaymentConflictReview>> {
    try {
      const row = {
        tenant_id: input.tenantId,
        finding_key: input.findingKey,
        origin: input.origin,
        conflict_class: input.conflictClass,
        resolution: input.resolution,
        evidence_hash: input.evidenceHash,
        payment_ids: [...input.paymentIds],
        note: input.note,
        resolved_by: input.resolvedBy,
        resolved_by_name: input.resolvedByName,
      };
      // Upsert on the (tenant, finding) unique constraint — the current
      // decision replaces the previous one; the history is the audit log.
      const { data, error } = await this.client
        .from("payment_conflict_reviews")
        .upsert(row, { onConflict: "tenant_id,finding_key" })
        .select("*")
        .maybeSingle();

      if (error) return Err(supabaseErrorToAppError(error));
      if (!data) return Err(supabaseErrorToAppError({ message: "saveReview: aucune ligne renvoyée." }));
      const review = mapRow(data as unknown as ReviewRow);
      this.revision++;
      this.cache.update((rows) => [
        ...rows.filter((r) => r.findingKey !== review.findingKey),
        review,
      ]);
      if (!this.seeded) await this.seed();
      return Ok(review);
    } catch (err) {
      return Err(
        supabaseErrorToAppError({
          message: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  }
}
