/**
 * T-638 / FIN-115 / ADR-038 — the review lifecycle (leg 5).
 *
 * Pins the owner's mandate for the investigation/resolution workflow:
 *  - the evidence fingerprint is deterministic and changes when ANY
 *    compared value changes (amount, refs, evidence lines);
 *  - a review suppresses its finding ONLY while the evidence still
 *    matches — changed financial data re-opens it for re-evaluation;
 *  - the mock repository upserts one row per (tenant, finding);
 *  - the card renders the decision workflow on conflict findings, hides
 *    suppressed findings behind the toggle, and flags re-evaluation;
 *  - saving a decision NEVER modifies a financial record (the payments
 *    arrays are untouched — the never-auto-modify contract).
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "../../../i18n/i18n";
import {
  MockPaymentConflictReviewRepository,
} from "../../../infrastructure/mock/repositories/payment-conflict-review-repository";
import {
  applyFindingReview,
  paymentConflictEvidenceHash,
  type PaymentConflictResolution,
  type PaymentConflictReview,
  type ReviewableFindingProjection,
} from "../../../domain/repository/payment-conflict-review-repository";
import { WebhookDiagnosticsCard } from "../../../features/financials/webhook-diagnostics-card";
import {
  runWebhookDiagnostics,
  type WebhookDiagnosticFinding,
} from "../../../domain/calc/payment/webhook-diagnostics";
import type { Payment } from "../../../domain/model/payment";
import type { Parent } from "../../../domain/model/parent";
import type { Student } from "../../../domain/model/student";

/* ============================================================ */
/*  Fixtures                                                     */
/* ============================================================ */

function makeParent(): Parent {
  return {
    id: "p-1",
    tenantId: "t-1",
    code: "PAR-1",
    firstName: "Alice",
    lastName: "Probe",
    phone: "0550000000",
    isActive: true,
    createdAt: "2025-01-01",
    updatedAt: "2025-01-01",
  } as unknown as Parent;
}

function makeStudent(): Student {
  return {
    id: "s-1",
    tenantId: "t-1",
    parentId: "p-1",
    firstName: "Kid",
    lastName: "Probe",
    displayName: "PROBE KID",
    gender: "male",
    birthDate: "2015-01-01",
    enrollmentDate: "2025-09-01",
    level: "primaire",
    gradeYear: 1,
    gradeLevel: "1ap",
    isActive: true,
  } as unknown as Student;
}

function makePayment(overrides: Partial<Payment> = {}): Payment {
  const base: Payment = {
    id: "pay-1",
    tenantId: "t-1",
    receiptNumber: "REC-2026-000001",
    parentId: "p-1",
    studentId: "s-1",
    amount: 50_000,
    method: "cash",
    status: "paid",
    category: "tuition",
    installmentId: null,
    proofUrl: null,
    notes: null,
    collectedBy: "usr-1",
    collectedAt: "2026-09-15T00:00:00.000Z",
    createdAt: "2026-09-15",
    updatedAt: "2026-09-15",
  };
  return { ...base, ...overrides };
}

function findingProjection(overrides: Partial<ReviewableFindingProjection> = {}): ReviewableFindingProjection {
  return {
    id: "conflict:possible_duplicate:pay-a:pay-b",
    amount: 50_000,
    sourceRefs: ["payments:pay-a", "payments:pay-b"],
    evidence: [
      { label: "Montants", value: "Montants identiques (50000 DZD)" },
      { label: "Dates", value: "Dates proches (2026-09-10 vs 2026-09-13 — 3 jour(s) d'écart)" },
    ],
    ...overrides,
  };
}

/* ============================================================ */
/*  A. The evidence fingerprint                                  */
/* ============================================================ */
describe("T-638 review lifecycle — the evidence fingerprint", () => {
  it("is deterministic (same evidence → same hash, any run order)", () => {
    const f = findingProjection();
    expect(paymentConflictEvidenceHash(f)).toBe(paymentConflictEvidenceHash(findingProjection()));
    // The evidence lines' ORDER does not matter (sorted canonicalization):
    const reordered = findingProjection({
      evidence: [...f.evidence].reverse(),
    });
    expect(paymentConflictEvidenceHash(reordered)).toBe(paymentConflictEvidenceHash(f));
  });

  it("changes when the AMOUNT changes (a corrected payment re-opens the finding)", () => {
    const f = findingProjection();
    const changed = findingProjection({ amount: 40_000 });
    expect(paymentConflictEvidenceHash(changed)).not.toBe(paymentConflictEvidenceHash(f));
  });

  it("changes when the implicated records change (a payment deleted/merged)", () => {
    const f = findingProjection();
    const changed = findingProjection({ sourceRefs: ["payments:pay-a", "payments:pay-c"] });
    expect(paymentConflictEvidenceHash(changed)).not.toBe(paymentConflictEvidenceHash(f));
  });

  it("changes when any compared evidence value changes (a re-dated payment)", () => {
    const f = findingProjection();
    const changed = findingProjection({
      evidence: [
        f.evidence[0],
        { label: "Dates", value: "Dates proches (2026-09-10 vs 2026-09-14 — 4 jour(s) d'écart)" },
      ],
    });
    expect(paymentConflictEvidenceHash(changed)).not.toBe(paymentConflictEvidenceHash(f));
  });
});

/* ============================================================ */
/*  B. The suppression predicate                                 */
/* ============================================================ */
describe("T-638 review lifecycle — the suppression semantics", () => {
  const review = (overrides: Partial<PaymentConflictReview> = {}): PaymentConflictReview => ({
    id: "pcr-1",
    tenantId: "t-1",
    findingKey: "conflict:possible_duplicate:pay-a:pay-b",
    origin: "auditor",
    conflictClass: "duplicate_event",
    resolution: "confirmed_distinct",
    evidenceHash: paymentConflictEvidenceHash(findingProjection()),
    paymentIds: ["pay-a", "pay-b"],
    note: null,
    resolvedBy: "usr-1",
    resolvedByName: "Clerk",
    resolvedAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  });

  it("no review → the finding stays visible", () => {
    const status = applyFindingReview(findingProjection(), []);
    expect(status.suppressed).toBe(false);
    expect(status.changedSinceReview).toBe(false);
    expect(status.review).toBeNull();
  });

  it("a review with a MATCHING fingerprint → suppressed", () => {
    const status = applyFindingReview(findingProjection(), [review()]);
    expect(status.suppressed).toBe(true);
    expect(status.changedSinceReview).toBe(false);
    expect(status.review?.resolution).toBe("confirmed_distinct");
  });

  it("a review whose evidence CHANGED → re-evaluation eligible (visible again)", () => {
    const status = applyFindingReview(
      findingProjection({ amount: 40_000 }), // the payment was corrected
      [review()],
    );
    expect(status.suppressed).toBe(false);
    expect(status.changedSinceReview).toBe(true);
    expect(status.review).not.toBeNull();
  });

  it("reviews for OTHER findings never suppress this one", () => {
    const other = review({ findingKey: "conflict:possible_duplicate:pay-x:pay-y" });
    const status = applyFindingReview(findingProjection(), [other]);
    expect(status.suppressed).toBe(false);
  });
});

/* ============================================================ */
/*  C. The mock repository                                       */
/* ============================================================ */
describe("T-638 review lifecycle — the mock repository", () => {
  it("saveReview upserts ONE row per (tenant, finding) — a re-decision replaces", async () => {
    const repo = new MockPaymentConflictReviewRepository();
    const first = await repo.saveReview({
      tenantId: "t-1",
      findingKey: "conflict:possible_duplicate:pay-a:pay-b",
      origin: "auditor",
      conflictClass: "duplicate_event",
      resolution: "deferred",
      evidenceHash: "hash-1",
      paymentIds: ["pay-a"],
      note: null,
      resolvedBy: "usr-1",
      resolvedByName: "Clerk",
    });
    expect(first.ok).toBe(true);
    const second = await repo.saveReview({
      tenantId: "t-1",
      findingKey: "conflict:possible_duplicate:pay-a:pay-b",
      origin: "auditor",
      conflictClass: "duplicate_event",
      resolution: "confirmed_distinct",
      evidenceHash: "hash-2",
      paymentIds: ["pay-a", "pay-b"],
      note: "vérifié",
      resolvedBy: "usr-1",
      resolvedByName: "Clerk",
    });
    expect(second.ok).toBe(true);
    const rows = repo.observe().get();
    expect(rows).toHaveLength(1);
    expect(rows[0].resolution).toBe("confirmed_distinct");
    expect(rows[0].id).toBe(first.ok ? first.value.id : ""); // the row identity is stable
  });

  it("a missing finding key fails loud (the validation contract)", async () => {
    const repo = new MockPaymentConflictReviewRepository();
    const res = await repo.saveReview({
      tenantId: "t-1",
      findingKey: "",
      origin: "auditor",
      conflictClass: "duplicate_event",
      resolution: "reviewed",
      evidenceHash: "h",
      paymentIds: [],
      note: null,
      resolvedBy: null,
      resolvedByName: null,
    });
    expect(res.ok).toBe(false);
  });

  it("the store is reactive (subscribers see the upsert)", async () => {
    const repo = new MockPaymentConflictReviewRepository();
    const seen: number[] = [];
    repo.observe().subscribe((rows) => seen.push(rows.length));
    await repo.saveReview({
      tenantId: "t-1",
      findingKey: "f-1",
      origin: "auditor",
      conflictClass: "duplicate_event",
      resolution: "reviewed",
      evidenceHash: "h",
      paymentIds: [],
      note: null,
      resolvedBy: null,
      resolvedByName: null,
    });
    expect(seen[seen.length - 1]).toBe(1);
  });
});

/* ============================================================ */
/*  D. The card's review workflow                                */
/* ============================================================ */

/** The minimal near-miss pair that produces ONE reviewable conflict finding. */
function conflictFixturePayments(): Payment[] {
  return [
    makePayment({ id: "pay-a", amount: 50_000, collectedAt: "2026-09-10T00:00:00.000Z", receiptNumber: "REC-A" }),
    makePayment({ id: "pay-b", amount: 50_000, collectedAt: "2026-09-13T00:00:00.000Z", receiptNumber: "REC-B" }),
  ];
}

function renderCard(overrides: {
  payments?: readonly Payment[];
  conflictReviews?: readonly PaymentConflictReview[];
  onResolveConflictFinding?: (f: WebhookDiagnosticFinding, r: PaymentConflictResolution, note: string) => Promise<boolean>;
} = {}) {
  const payments = overrides.payments ?? conflictFixturePayments();
  const onOpenParent = vi.fn();
  const utils = render(
    <WebhookDiagnosticsCard
      payments={payments}
      installments={[]}
      ledgerEntries={[]}
      paymentAllocations={[]}
      debtSummaries={[]}
      parents={[makeParent()]}
      students={[makeStudent()]}
      onOpenParent={onOpenParent}
      conflictReviews={overrides.conflictReviews}
      onResolveConflictFinding={overrides.onResolveConflictFinding}
    />,
  );
  return utils;
}

// The auditor's finding id = `<category>:conflict:<class>:<a>:<b>`.
const CONFLICT_ID = "duplicate_event:conflict:possible_duplicate:pay-a:pay-b";

function openConflictEvidence() {
  // The conflict finding's OWN evidence button (other lanes' findings —
  // e.g. pay-no-ledger — sort first; never rely on positional order).
  fireEvent.click(screen.getByTestId(`webhook-finding-evidence-${CONFLICT_ID}`));
}

describe("T-638 review lifecycle — the card's decision workflow", () => {
  it("a conflict finding WITHOUT a handler shows NO decision row (never broken)", () => {
    renderCard();
    openConflictEvidence();
    // The evidence panel exists, the decision row does not.
    expect(screen.queryAllByTestId(/^webhook-finding-review-/)).toHaveLength(0);
  });

  it("a conflict finding WITH a handler shows the decision row + the safety wording", () => {
    const onResolve = vi.fn(async () => true);
    renderCard({ onResolveConflictFinding: onResolve });
    openConflictEvidence();
    const row = screen.getAllByTestId(/^webhook-finding-review-/);
    expect(row).toHaveLength(1);
    expect(row[0].textContent).toContain("sans modifier les paiements");
  });

  it("selecting a decision and saving delegates to the handler with the finding + note", async () => {
    const onResolve = vi.fn(
      async (f: WebhookDiagnosticFinding, r: PaymentConflictResolution, n: string) => {
        void f;
        void r;
        void n;
        return true;
      },
    );
    renderCard({ onResolveConflictFinding: onResolve });
    openConflictEvidence();
    const findingId = screen
      .getAllByTestId(/^webhook-finding-review-/)[0]
      .getAttribute("data-testid")!
      .replace("webhook-finding-review-", "");
    fireEvent.change(screen.getByTestId(`webhook-finding-resolution-${findingId}`), {
      target: { value: "confirmed_distinct" },
    });
    fireEvent.change(screen.getByTestId(`webhook-finding-note-${findingId}`), {
      target: { value: "vérifié avec le relevé" },
    });
    fireEvent.click(screen.getByTestId(`webhook-finding-save-${findingId}`));
    await waitFor(() => {
      expect(onResolve).toHaveBeenCalledTimes(1);
    });
    const [finding, resolution, note] = onResolve.mock.calls[0];
    expect(finding.id).toBe(findingId);
    expect(resolution).toBe("confirmed_distinct");
    expect(note).toBe("vérifié avec le relevé");
  });

  it("a SUPPRESSED finding is hidden until the toggle reveals it (with its decision badge)", () => {
    const findingId = CONFLICT_ID;
    // Derive the evidence hash from the ENGINE's actual finding over the
    // SAME fixture — the fingerprint is exact by construction (never a
    // hand-built approximation that could drift from the engine).
    const engineReport = runWebhookDiagnostics({
      payments: conflictFixturePayments(),
      installments: [],
      ledgerEntries: [],
      allocations: [],
      debtSummaries: [],
      parents: [makeParent()],
      students: [makeStudent()],
    });
    const engineFinding = engineReport.findings.find((f) => f.id === findingId);
    expect(engineFinding).toBeDefined();
    const evidenceHash = paymentConflictEvidenceHash({
      id: engineFinding!.id,
      amount: engineFinding!.amount,
      sourceRefs: engineFinding!.sourceRefs,
      evidence: engineFinding!.evidence.map((e) => ({ label: e.label, value: e.value })),
    });
    const reviews: PaymentConflictReview[] = [
      {
        id: "pcr-1",
        tenantId: "t-1",
        findingKey: findingId,
        origin: "auditor",
        conflictClass: "duplicate_event",
        resolution: "confirmed_distinct",
        evidenceHash,
        paymentIds: ["pay-a", "pay-b"],
        note: null,
        resolvedBy: "usr-1",
        resolvedByName: "Clerk",
        resolvedAt: "2026-11-01T00:00:00.000Z",
        updatedAt: "2026-11-01T00:00:00.000Z",
      },
    ];
    renderCard({ conflictReviews: reviews });
    // Hidden by default…
    expect(screen.queryByTestId(`webhook-finding-${findingId}`)).toBeNull();
    // …revealed by the toggle with the decision badge:
    fireEvent.click(screen.getByTestId("webhook-diagnostics-show-reviewed"));
    expect(screen.getByTestId(`webhook-finding-${findingId}`)).toBeTruthy();
    expect(screen.getByTestId(`webhook-finding-${findingId}`).textContent).toContain(
      "Confirmé distinct",
    );
    // The actionable count reflects the suppression: 3 actionable findings
    // (2 pay-no-ledger warnings + the conflict) minus the 1 suppressed
    // conflict = 2 remaining.
    expect(
      screen.getByTestId("webhook-diagnostics-actionable-count").textContent,
    ).toContain("2 constat(s) à examiner");
  });

  it("a review whose evidence CHANGED re-opens the finding with the re-evaluation badge", () => {
    const findingId = CONFLICT_ID;
    const reviews: PaymentConflictReview[] = [
      {
        id: "pcr-1",
        tenantId: "t-1",
        findingKey: findingId,
        origin: "auditor",
        conflictClass: "duplicate_event",
        resolution: "confirmed_distinct",
        evidenceHash: "a-stale-hash", // the payment was corrected after the review
        paymentIds: ["pay-a", "pay-b"],
        note: null,
        resolvedBy: "usr-1",
        resolvedByName: "Clerk",
        resolvedAt: "2026-11-01T00:00:00.000Z",
        updatedAt: "2026-11-01T00:00:00.000Z",
      },
    ];
    renderCard({ conflictReviews: reviews });
    const row = screen.getByTestId(`webhook-finding-${findingId}`);
    expect(row.textContent).toContain("Données modifiées depuis l'examen");
  });

  it("the never-modify contract: rendering and deciding mutate NO payment record", async () => {
    const payments = conflictFixturePayments().map((p) => JSON.parse(JSON.stringify(p)) as Payment);
    const onResolve = vi.fn(async () => true);
    renderCard({ payments, onResolveConflictFinding: onResolve });
    openConflictEvidence();
    const findingId = screen
      .getAllByTestId(/^webhook-finding-review-/)[0]
      .getAttribute("data-testid")!
      .replace("webhook-finding-review-", "");
    fireEvent.change(screen.getByTestId(`webhook-finding-resolution-${findingId}`), {
      target: { value: "confirmed_duplicate" },
    });
    fireEvent.click(screen.getByTestId(`webhook-finding-save-${findingId}`));
    await waitFor(() => expect(onResolve).toHaveBeenCalled());
    // The payments are byte-identical — the DECISION touched nothing:
    expect(payments[0]).toEqual(conflictFixturePayments()[0]);
    expect(payments[1]).toEqual(conflictFixturePayments()[1]);
  });
});
