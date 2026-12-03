/**
 * The canonical two-form charge→installment resolution — ONE shared module
 * (Session-71 / §16.1.6 — the dual-reconciler unification, T-612).
 *
 * A charge entry stamped `source_type='installment'` may carry EITHER
 * canonical identity in its `source_id`:
 *   (A) the installments table PK — the bulk-import path writes charges
 *       whose source_id IS installments.id;
 *   (B) the registration path's deterministic BUSINESS identity
 *       `reg-<studentCodeOrUuid>[-transport]-t<n>` (tuition wave n),
 *       `reg-<studentCodeOrUuid>-transport-t<n>` (transport wave n) or
 *       `reg-…-fi` (the registration fee, wave 0) — migrations 0102/0103/
 *       0128 (register_family_batch + the re-enrollment flow). This
 *       identity NEVER equals the installments PK: the installments rows
 *       carry UUID PKs plus their OWN `<code>:<category>:T<n>` source
 *       identity — three DIFFERENT identity spaces for the same business
 *       relationship.
 *
 * Resolving through ONE space only (the pre-T-528 behavior in the
 * diagnostics engine; TODAY's behavior in `crossCheckInstallments`) turns
 * every form-B charge — i.e. every legitimate charge on a newly
 * registered account — into a false « échéance introuvable » /
 * `INSTALLMENT_WITHOUT_LEDGER_ENTRY` (AUDIT-507).
 *
 * Consumers (BOTH — one algorithm, two callers):
 *   - the diagnostics engine (`webhook-diagnostics.ts` — delegation; its
 *     t-528/t-529 suites pin the behavior byte-stable);
 *   - `crossCheckInstallments` (the repository-level reconciliation —
 *     mock AND Supabase run the same mode).
 *
 * PURE: reads the caller-provided index, mutates nothing, never guesses.
 */
import type { LedgerEntry } from "@/domain/model/ledger";

/** The installment shape the resolution needs (structural — no import of the full model). */
export interface ChargeResolutionInstallment {
  readonly id: string;
  readonly parentId: string;
  readonly studentId: string | null;
  readonly category: string;
  /** The wave (0 = FI, 1..3 = tuition/transport); undefined = unrecorded. */
  readonly trancheNumber?: number | null | undefined;
}

/** The charge shape the resolution needs (structural). */
export interface ChargeResolutionCharge {
  readonly sourceId: string;
  readonly studentId: string | null;
  readonly category: string | null;
  readonly parentId: string;
}

/** The identity form that resolved a charge to its backing installment. */
export type ChargeInstallmentResolutionForm =
  | "installment-pk" // form A — the bulk-import identity
  | "reg-identity"; // form B — the registration business identity

export interface ChargeInstallmentResolution {
  readonly installment: ChargeResolutionInstallment;
  readonly form: ChargeInstallmentResolutionForm;
}

/**
 * The registration identity token: `reg-<token>[-transport]-t<n>` or
 * `reg-<token>-fi`. The token is the student CODE or UUID (the 0103
 * substitution keeps either form); `-transport-` marks the transport
 * category; `t<n>` the wave (0..3); `fi` the registration fee (wave 0).
 */
const REG_IDENTITY_RE = /^reg-(?<token>.+?)-(?:transport-)?(?<wave>fi|t[0-9]+)$/;

/** Parse a registration business identity (null when not one). PURE. */
export function parseRegIdentity(
  sourceId: string,
): { token: string; trancheNumber: 0 | 1 | 2 | 3; transport: boolean } | null {
  const m = REG_IDENTITY_RE.exec(sourceId);
  if (!m || !m.groups) return null;
  const waveRaw = m.groups.wave === "fi" ? 0 : Number(m.groups.wave.slice(1));
  if (!Number.isInteger(waveRaw) || waveRaw < 0 || waveRaw > 3) return null;
  return {
    token: m.groups.token,
    trancheNumber: waveRaw as 0 | 1 | 2 | 3,
    transport: sourceId.includes("-transport-"),
  };
}

/**
 * Students by identity CODE — the duplicate-guarded resolvable space: a
 * code carried by MORE than one student is AMBIGUOUS and resolves NOBODY
 * (the silent last-wins pick cross-wired the resolution to whichever
 * student iterated last — the IMPORT-109 BELGRIMAT class; the guard is
 * the Session-70 task-3 semantics, shared here).
 */
export function buildStudentIdByCode(
  students: readonly { id: string; code: string }[],
): Map<string, string> {
  const byCode = new Map<string, string[]>();
  for (const s of students) {
    if (!s.code) continue;
    const list = byCode.get(s.code) ?? [];
    list.push(s.id);
    byCode.set(s.code, list);
  }
  const out = new Map<string, string>();
  for (const [code, ids] of byCode) {
    if (ids.length === 1) out.set(code, ids[0]);
  }
  return out;
}

/** The resolution index — built by EACH caller from ITS OWN streams. */
export interface ChargeResolutionIndex {
  /** Form A: installments by PK. */
  readonly byId: ReadonlyMap<string, ChargeResolutionInstallment>;
  /** Form B: installments grouped by studentId. */
  readonly byStudent: ReadonlyMap<string, readonly ChargeResolutionInstallment[]>;
  /** Form B: student id by identity code (duplicate-guarded; may be empty). */
  readonly studentIdByCode: ReadonlyMap<string, string>;
}

/**
 * Build the index from the caller's own streams. `students` is OPTIONAL:
 * absent (the reconcile lane's historical contract), form B still resolves
 * through the charge's OWN stamped studentId — the registration always
 * stamps the subject; only unstamped charges need the code space.
 */
export function buildChargeResolutionIndex(
  installments: readonly ChargeResolutionInstallment[],
  students?: readonly { id: string; code: string }[],
): ChargeResolutionIndex {
  const byId = new Map<string, ChargeResolutionInstallment>();
  const byStudent = new Map<string, ChargeResolutionInstallment[]>();
  for (const i of installments) {
    byId.set(i.id, i);
    if (i.studentId) {
      const list = byStudent.get(i.studentId) ?? [];
      list.push(i);
      byStudent.set(i.studentId, list);
    }
  }
  return {
    byId,
    byStudent,
    studentIdByCode: buildStudentIdByCode(students ?? []),
  };
}

/**
 * Resolve a `source_type='installment'` charge to its backing installment
 * through the canonical identity forms, in order. Returns null when NO
 * form resolves — the genuine dangling-reference class. PURE.
 */
export function resolveChargeInstallment(
  index: ChargeResolutionIndex,
  charge: ChargeResolutionCharge,
): ChargeInstallmentResolution | null {
  const candidates = chargeInstallmentCandidates(index, charge);
  return candidates.length === 1 ? candidates[0] : null;
}

/** Evidence candidates, shared with the Auditor's ambiguity explanation.
 * Multiple years/waves are never resolved by iteration order or by amount.
 * Missing identity attributes are tolerated; known contradictions are not.
 */
export function chargeInstallmentCandidates(
  index: ChargeResolutionIndex,
  charge: ChargeResolutionCharge,
): ChargeInstallmentResolution[] {
  const compatible = (i: ChargeResolutionInstallment) =>
    i.parentId === charge.parentId &&
    (!charge.studentId || !i.studentId || i.studentId === charge.studentId) &&
    (!charge.category || i.category === charge.category);
  // Form A — the direct PK (the bulk-import identity).
  const byPk = index.byId.get(charge.sourceId);
  if (byPk) return compatible(byPk) ? [{ installment: byPk, form: "installment-pk" }] : [];

  // Form B — the registration business identity.
  const identity = parseRegIdentity(charge.sourceId);
  if (!identity) return [];
  const trancheNumber = identity.trancheNumber;

  // The SUBJECT: the charge's own studentId (the registration always
  // stamps it), then the token against the students stream by code.
  let studentId = charge.studentId;
  if (!studentId) {
    const byCode = index.studentIdByCode.get(identity.token);
    if (byCode) studentId = byCode;
  }
  if (!studentId) return [];

  // The CATEGORY: the charge's own category is authoritative; when the
  // entry predates per-category stamping, the token's transport marker
  // decides (the registration's two categories are tuition + transport).
  const category = charge.category ?? (identity.transport ? "transport" : "tuition");

  const rows = index.byStudent.get(studentId) ?? [];
  // Exact wave match, inside the SAME family (never cross accounts).
  const exact = rows.filter(
    (i) =>
      i.category === category &&
      i.trancheNumber === trancheNumber &&
      i.parentId === charge.parentId,
  );
  if (exact.length > 0) return exact.map((installment) => ({ installment, form: "reg-identity" }));

  // Guarded fallback: a student with EXACTLY ONE installment of the
  // charge's category (in the same family) resolves unambiguously even
  // when the wave number drifts (the full-annual « Année complète » row
  // may carry no wave).
  const sameCategory = rows.filter(
    (i) => i.category === category && i.parentId === charge.parentId,
  );
  if (sameCategory.length === 1) return [{ installment: sameCategory[0], form: "reg-identity" }];

  return [];
}

/**
 * Active charges grouped by the resolved obligation, through BOTH identity
 * forms. A group with more than one entry is a duplicate even when the
 * writers used different aliases. Reversed originals are not active bills.
 */
export function groupChargesByInstallment(
  ledgerEntries: readonly LedgerEntry[],
  index: ChargeResolutionIndex,
): Map<string, LedgerEntry[]> {
  const groups = new Map<string, LedgerEntry[]>();
  const reversedIds = new Set(ledgerEntries.flatMap((e) => e.reversesId ? [e.reversesId] : []));
  for (const e of ledgerEntries) {
    if (e.type !== "charge" || e.sourceType !== "installment") continue;
    if (e.reversesId || reversedIds.has(e.id)) continue;
    const resolved = resolveChargeInstallment(index, {
      sourceId: e.sourceId,
      studentId: e.studentId,
      category: e.category,
      parentId: e.parentId,
    });
    if (!resolved) continue; // the genuine dangling class — not this walk's finding
    const list = groups.get(resolved.installment.id) ?? [];
    list.push(e);
    groups.set(resolved.installment.id, list);
  }
  return groups;
}
