# ADR-038 — Payment conflict detection is explainable and never automatic

Status: Accepted, 2026-11-29 (T-638 / FIN-115 / AUDIT-511 / UI-346).

The historical financial workbooks carry no unique payment identifiers or transaction references. Two similar payment records are therefore AMBIGUOUS between an accidentally duplicated payment, two legitimate separate payments, partial payments toward one obligation, payments for different children of one family, payments for different services or years, a correction of a mis-keyed amount, an already-registered payment, and a re-imported historical row. No amount of similarity can resolve that ambiguity alone.

## The decision

1. **ONE canonical engine** — `src/domain/calc/payment/payment-conflict.ts` (pure, total, deterministic). It compares ten attributes together (student id, student name identity, family, amount, date with proximity, category, academic year, installment link, receipt, import source cell, method), each yielding an explicit match/near/differ/missing verdict with a French detail line. Seven evidence dimensions carry weights summing to 1.00; the certainty is the weighted agreement — a MISSING attribute contributes zero, so missing information REDUCES certainty and can never establish identity. The `high_confidence` class requires 0.90, unreachable when any core attribute is missing.

2. **Nine explicit classes** with fixed precedence rules, every reason naming the rule, the matches, the differences AND the missing evidence: `confirmed_duplicate` (shared receipt/source cell — reliable identity evidence), `high_confidence_duplicate`, `possible_duplicate`, `possible_partial_split`, `possible_correction` (equal halves summing exactly to a known obligation — the 5,000+5,000-for-10,000 shape; BOTH readings stay named), `tranche_balance_discrepancy`, `conflicting_information` (same source, changed facts), `insufficient_information`, `distinct` (a known-different student/family/year/category, or dates too far apart).

3. **Two consumers, one implementation**: the financial auditor (`runWebhookDiagnostics` check 3b — the near-miss lanes the exact-tuple lane cannot see, manual payments included per the all-origins charter, skipping every pair the legacy lanes own) and the workbook-import dry run (`analyzeImportPaymentConflicts` — projects every row through the SAME shared ETAT derivations the commit path uses, so the preview never lies about what the commit will write).

4. **The import preview is review-gated**: new/existing/duplicate/conflict/missing/overpayment findings and the per-family current→incoming→projected obligation table are shown BEFORE the commit; when anything requires review, « Importer atomiquement » stays disabled until the explicit acknowledgment, and the acknowledgment itself is audited (`import.payment_conflicts_reviewed` with the summary and every finding key). The idempotent re-import (same source cell + same amount vs an EXISTING payment) is counted, never warned.

5. **The review lifecycle is persisted and traceable** (migration `0009_payment_conflict_reviews`, RLS staff-read/finance-write, no delete): one CURRENT decision per (tenant, finding) — reviewed / deferred / confirmed_distinct / confirmed_partial / confirmed_correction / confirmed_duplicate — with the actor, note, implicated payment ids and an evidence FINGERPRINT. A decision suppresses its finding ONLY while the fingerprint still matches; changed financial data re-opens it for re-evaluation. Every decision writes a `payment.conflict_review` audit-log entry.

6. **NEVER automatic**: no engine path, preview, auditor pass or review decision merges, deletes, overwrites or modifies a financial record. The actual correction rides the EXISTING payment drawer's authorized workflows (refund/void/re-attribution). The certainty is presented as an explanatory indicator, never as proof.

## Consequences

- The auditor's finding vocabulary extends without breaking it: the legacy exact-tuple and shared-receipt lanes keep their finding ids, severities and semantics byte-stable; the conflict lanes map onto the existing taxonomy (duplicate_event / outlier_review / confirmed_mismatch / unverified).
- Candidate generation is anchored (same amount, shared receipt, shared source cell, or shared known obligation within a family/student link) — a 1,200-payment single-family shape computes zero dead pairs instead of ~720,000 (T-511 scenario 20 stays fast).
- Sibling false positives are structurally defeated twice: known-different student ids, and the normalized student-NAME identity when one side carries no id (a new child's identical tranche payment is `distinct`, not a duplicate).
- The ETAT identity/payment-spec derivations now live in ONE module (`etat-identity.ts`) consumed by both the commit adapter and the preview — the adapter delegates, behavior byte-identical (real-workbook suites green).
- Resolving a warning never touches money: the suppression is a presentation concern backed by persisted, audited, fingerprinted decisions.

Verification: 90 new T-638 tests across four suites (engine 42, auditor 14, import preview 17, review lifecycle 17), the full payment/financials neighborhood 26 files / 387 passed, the t-511/t-528/t-529 regression suites byte-stable, census 57, append-only guard 9 files, tsc 0, lint 0 errors, vite build green — and the final full battery: 382 files (381 passed / 1 skipped), 6,130 passed / 0 failed / 5 skipped (baseline +90). Migration 0009 is locally designed, NOT remotely applied (the OPS-015 window with 0006/0007/0008). Packaged Electron and rendered-app checks remain pending — TESTED is the maximum status for this session.
