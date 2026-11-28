/**
 * MockPaymentConflictReviewRepository — the T-638 review lifecycle's
 * device-local twin (the mock mode IS the offline mode).
 *
 * An in-memory SubjectBehavior store keyed by (tenantId, findingKey):
 * saveReview upserts the CURRENT decision, observe exposes the live list.
 * No persistence beyond the session — matching the mock layer's semantics
 * for every other repository (the Supabase twin is the tenant truth).
 */
import type {
  PaymentConflictReview,
  PaymentConflictReviewRepository,
  SavePaymentConflictReviewInput,
} from "../../../domain/repository/payment-conflict-review-repository";
import type { Result } from "../../../core/result";
import { Err, Ok } from "../../../core/result";
import { SubjectBehavior } from "../subject-behavior";

function makeId(): string {
  return `pcr-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

export class MockPaymentConflictReviewRepository implements PaymentConflictReviewRepository {
  private readonly store = new SubjectBehavior<readonly PaymentConflictReview[]>([]);

  observe() {
    return this.store;
  }

  async saveReview(input: SavePaymentConflictReviewInput): Promise<Result<PaymentConflictReview>> {
    if (!input.findingKey) {
      return Err({
        code: "validation_error",
        message: "saveReview: la clé du constat est obligatoire.",
        userMessage: "Impossible d'enregistrer la décision : constat introuvable.",
      });
    }
    const now = new Date().toISOString();
    const existing = this.store.get().find(
      (r) => r.tenantId === input.tenantId && r.findingKey === input.findingKey,
    );
    const review: PaymentConflictReview = {
      id: existing?.id ?? makeId(),
      tenantId: input.tenantId,
      findingKey: input.findingKey,
      origin: input.origin,
      conflictClass: input.conflictClass,
      resolution: input.resolution,
      evidenceHash: input.evidenceHash,
      paymentIds: [...input.paymentIds],
      note: input.note,
      resolvedBy: input.resolvedBy,
      resolvedByName: input.resolvedByName,
      resolvedAt: now,
      updatedAt: now,
    };
    this.store.update((rows) => [
      ...rows.filter(
        (r) => !(r.tenantId === input.tenantId && r.findingKey === input.findingKey),
      ),
      review,
    ]);
    return Ok(review);
  }
}

/** The singleton wired into the mock composite. */
export const mockPaymentConflictReviewRepository = new MockPaymentConflictReviewRepository();
