/**
 * Commit-time import reconciliation — T-640 (the T-625/T-626 follow-up).
 *
 * THE DEFECT THIS MODULE CLOSES: the import flush preflight
 * (`RepositoryStorageAdapter.flushPendingBatches`) filtered every pending
 * financial row whose canonical identity already existed in the database
 * — SILENTLY. A workbook version carrying a CORRECTED amount (or an
 * additional partial payment) for an already-imported tranche was dropped
 * with no warning, no report line and no review record: the books kept the
 * old amount while the workbook said another, and the operator saw
 * « import réussi ». That is exactly the "blindly reject" class the
 * owner's 2026-12-01 mandate forbids:
 *
 *   "The system must not blindly overwrite, aggregate, reject, or
 *    duplicate records. […] Flagged for human review when the system
 *    cannot confidently determine the correct action."
 *
 * THE CONTRACT (mirrors ADR-038's design rules — the same discipline the
 * T-638 conflict engine already binds itself to):
 *   1. Classification is PURE and deterministic — an incoming amount plus
 *      the registered amount (when known) produce a verdict and, for
 *      conflicts, a plain-French explanation. No clock, no randomness.
 *   2. `existing_same` (identical amounts) stays the documented idempotent
 *      no-op — never a warning, never a finding.
 *   3. `existing_conflict` (different amounts) NEVER auto-overwrites the
 *      books: corrections ride the EXISTING authorized workflows (the
 *      payment drawer). The finding is EXPLAINABLE — family, student,
 *      tranche label, both amounts in DZD — and carries the evidence the
 *      reviewer needs to distinguish a correction from a legitimate
 *      additional payment (the two readings the data alone cannot tell
 *      apart).
 *   4. When the registered amount is UNKNOWN (a repository without the
 *      amount twin — the legacy pre-T-640 contract), the verdict is
 *      `existing_same`: the legacy behavior, byte-identical (the identity
 *      exists, the row is dropped, nothing surfaces). Degrading loudly
 *      here would fabricate conflicts the evidence cannot support.
 *   5. Clerk-facing text is NATURAL FRENCH with real names and DZD
 *      amounts — no raw ids, no source keys, no cryptic codes. The
 *      internal identity key rides a separate field for support use.
 */
import { formatDzdPlain } from "../../../../core/format/currency";

/** Integer DZD with fr-FR grouping for the reason strings. */
function dzd(n: number): string {
  return `${formatDzdPlain(Math.round(Math.abs(n)))} DZD`;
}

/* ================================================================== */
/*  The verdicts                                                       */
/* ================================================================== */

/**
 * What the commit path decided for one pending financial row whose
 * canonical identity already exists in the database.
 *
 *  - `insert`           — the identity is absent: the row lands (the
 *                          first-import semantics; not produced by the
 *                          classifier itself, listed for completeness).
 *  - `existing_same`    — the identity exists with the SAME amount: the
 *                          documented idempotent no-op (IMPORT-107).
 *                          Expected, silent.
 *  - `existing_conflict`— the identity exists with a DIFFERENT amount:
 *                          the correction / additional-payment candidate.
 *                          The books are NOT touched; the finding must be
 *                          surfaced (warning + review record).
 */
export type ReconciliationVerdict = "insert" | "existing_same" | "existing_conflict";

/**
 * DZD has no sub-unit; the import pipeline lands whole dinars. A
 * difference within this tolerance is the SAME amount (guards the
 * float-arithmetic class without inventing precision).
 */
export const RECONCILIATION_AMOUNT_TOLERANCE_DZD = 1;

/**
 * Classify one pending amount against the registered amount for the same
 * canonical identity.
 *
 * `registered === undefined` means "the repository could not tell" (the
 * legacy identity-only contract) — the verdict degrades to
 * `existing_same` (see the module contract, rule 4).
 */
export function classifyReconciliationAmount(
  incoming: number,
  registered: number | undefined,
  tolerance: number = RECONCILIATION_AMOUNT_TOLERANCE_DZD,
): ReconciliationVerdict {
  if (registered === undefined) return "existing_same";
  return Math.abs(Math.abs(incoming) - Math.abs(registered)) <= tolerance
    ? "existing_same"
    : "existing_conflict";
}

/* ================================================================== */
/*  The finding                                                        */
/* ================================================================== */

/** Which financial stream the conflicting row belongs to. */
export type ReconciliationStream = "ledger" | "payment" | "installment";

/**
 * One surfaced conflict between an incoming workbook row and the
 * registered books.
 *
 * All amount fields are ABSOLUTE DZD values (the ledger stores payment
 * entries signed; the finding speaks in money, not accounting direction).
 */
export interface ReconciliationFinding {
  /** The stream the row was destined for. */
  readonly stream: ReconciliationStream;
  /**
   * The INTERNAL identity (support/debug only — never shown as-is in
   * clerk-facing text): the ledger `sourceType|sourceId`, the payment
   * receipt number or the tranche identity key.
   */
  readonly identityKey: string;
  /** The French tranche/service label, e.g. « Tranche 1 — Scolarité (V1) ». */
  readonly label: string;
  /** The French family label, e.g. « Famille AMRANI — 0550112233 ». */
  readonly parentLabel: string;
  /** The French student label (the workbook NOM), when known. */
  readonly studentLabel: string | null;
  /** The amount the incoming workbook version carries. */
  readonly incomingAmount: number;
  /** The amount currently registered in the books. */
  readonly registeredAmount: number;
  /** The full plain-French sentence for the import report. */
  readonly message: string;
}

/**
 * Build the plain-French message for one conflict — the exact text that
 * lands in the import warnings, the JSON/Excel reports and the review
 * note. Names first, amounts second, the action to take last; no raw
 * identities, no codes.
 */
export function buildReconciliationMessage(finding: {
  label: string;
  parentLabel: string;
  studentLabel: string | null;
  incomingAmount: number;
  registeredAmount: number;
}): string {
  const who = finding.studentLabel
    ? `${finding.parentLabel} — élève ${finding.studentLabel}`
    : finding.parentLabel;
  const diff = Math.abs(finding.incomingAmount) - Math.abs(finding.registeredAmount);
  const direction =
    diff > 0
      ? `un versement complémentaire de ${dzd(diff)}`
      : `une baisse de ${dzd(-diff)}`;
  return (
    `Montant différent entre le classeur et le registre pour « ${finding.label} » ` +
    `de ${who} : le classeur indique ${dzd(finding.incomingAmount)}, le registre conserve ` +
    `${dzd(finding.registeredAmount)} (${direction}). ` +
    `Le montant enregistré a été conservé — aucune écriture n'a été modifiée automatiquement. ` +
    `Vérifiez s'il s'agit d'une correction ou d'un paiement supplémentaire, puis régularisez ` +
    `depuis le paiement concerné si besoin.`
  );
}

/** Assemble one finding (message included) from its parts. */
export function makeReconciliationFinding(parts: {
  stream: ReconciliationStream;
  identityKey: string;
  label: string;
  parentLabel: string;
  studentLabel: string | null;
  incomingAmount: number;
  registeredAmount: number;
}): ReconciliationFinding {
  return {
    stream: parts.stream,
    identityKey: parts.identityKey,
    label: parts.label,
    parentLabel: parts.parentLabel,
    studentLabel: parts.studentLabel,
    incomingAmount: Math.abs(parts.incomingAmount),
    registeredAmount: Math.abs(parts.registeredAmount),
    message: buildReconciliationMessage(parts),
  };
}

/* ================================================================== */
/*  The review-record projection (T-638's payment_conflict_reviews)     */
/* ================================================================== */

/**
 * The stable finding key for the review store: deterministic per
 * identity so the same recurring conflict maps to the same review row
 * (the 0009 (tenant, finding_key) uniqueness).
 */
export function reconciliationFindingKey(finding: ReconciliationFinding): string {
  return `import:reconcile:${finding.stream}:${finding.identityKey}`;
}

/**
 * The evidence fingerprint — changes when either compared amount changes,
 * so a reviewed conflict reappears for re-evaluation when the books or
 * the workbook evolve (the 0009 `evidence_hash` discipline).
 */
export function reconciliationEvidenceHash(finding: ReconciliationFinding): string {
  const raw = `${finding.stream}|${finding.identityKey}|${Math.round(finding.incomingAmount)}|${Math.round(finding.registeredAmount)}`;
  // FNV-1a 32-bit — the same family as the deterministic id generators
  // (core/format/id); stable across runs and processes, no dependency.
  let h = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `r${h.toString(16).padStart(8, "0")}`;
}
