// ============================================================================
// FILE: src/features/financials/webhook-diagnostics-card.tsx
// ============================================================================
/**
 * « Diagnostic Webhooks » — the read-only Webhook & Ledger Traceability
 * audit section under Finance → Diagnostics (T-511 / AUDIT-506, issue #30).
 *
 * THE CONTRACT:
 *   - READ-ONLY BY CONSTRUCTION: the card receives the page's ALREADY-LOADED
 *     observable arrays and runs the PURE engine (`runWebhookDiagnostics`)
 *     inside a useMemo. No repository write method exists on any path here —
 *     the audit can never mutate a webhook record, transaction, payment,
 *     ledger entry, installment, allocation or balance (issue #30's hard
 *     constraint). The only interactions are navigation (open the parent
 *     dossier / the payment drawer) and view filters.
 *   - REAL DATA PATH: wired to the FinancialsPage's own observables
 *     (payments / installments / ledger / allocations / debt summaries /
 *     parents / students) — never a standalone demo corpus (§15.16).
 *   - FINDINGS DISPLAY: category chips with counts, search, severity-ordered
 *     paginated table, and the expandable evidence panel (explanation, the
 *     exact compared values with their source references, the arithmetic,
 *     the suggested investigation steps) — the issue's "show the source
 *     evidence, calculation, conflicting values, severity, and why the
 *     record is flagged".
 *   - NO SILENT OMISSION: the engine audits every row; the UI paginates
 *     (8 rows/page) and always shows the true total.
 *
 * T-638 (FIN-115 / ADR-038) — the ACTIONABLE review lifecycle: every
 * financial-conflict finding (the near-miss conflict lanes + the legacy
 * duplicate lanes) carries a decision workflow inside its evidence panel:
 * examined / deferred / confirmed-distinct / confirmed-partial /
 * confirmed-correction / confirmed-duplicate, each with an optional note.
 * The decision is PERSISTED by the PAGE (migration 0009, finance-role-
 * gated) and AUDITED (the audit log's payment.conflict_review entry), it
 * NEVER modifies a financial record (the correction itself rides the
 * payment drawer's existing authorized workflows), and the reviewed
 * finding is suppressed ONLY while its evidence fingerprint still
 * matches — changed financial data re-opens it for re-evaluation. The
 * card stays a PURE props consumer (the T-511 census pin): the page
 * passes the observed review stream and the save handler down.
 */
import { tableLabel } from "../../shared/ui/table-label";
import { useMemo, useRef, useState } from "react";
import {
  Webhook,
  Search,
  ShieldCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  ExternalLink,
  Receipt,
  Eye,
  CheckCircle2,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../shared/ui/card";
// E6.7 (UI-U7a): the shared expandable primitive — the hand-rolled
// expandedId button + {expanded && <tr>} pattern collapses onto Radix
// (per-finding tbody: valid HTML, keeps the single-open semantics).
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "../../shared/ui/collapsible";
import { Button } from "../../shared/ui/button";
import { Input } from "../../shared/ui/input";
import { Badge } from "../../shared/ui/badge";
import { formatDzdPlain } from "../../core/format/currency";
import { formatDate } from "../../core/format/date";
import { PAYMENT_METHOD_LABELS_FR, PAYMENT_STATUS_LABELS_FR, PAYMENT_CATEGORY_LABELS_FR } from "../../domain/model/payment";
import { parentDisplayName } from "../../domain/model/parent";
import { studentDisplayName } from "../../domain/model/student";
import type {
  Payment,
  Installment,
  PaymentAllocation,
  DebtSummary,
} from "../../domain/model/payment";
import type { LedgerEntry } from "../../domain/model/ledger";
import type { Parent } from "../../domain/model/parent";
import type { Student } from "../../domain/model/student";
import {
  runWebhookDiagnostics,
  WEBHOOK_FINDING_CATEGORY_LABELS_FR,
  WEBHOOK_FINDING_SEVERITY_LABELS_FR,
  type WebhookFindingCategory,
  type WebhookDiagnosticFinding,
  type WebhookDiagnosticsPricingConfig,
} from "../../domain/calc/payment/webhook-diagnostics";
// T-587: the canonical academic-year window (the INV-18a attribution input).
import type { AcademicYearWindow } from "../../domain/calc/ledger/debt-aging";
// T-638: the review lifecycle — the persisted decisions + the evidence
// fingerprint + the suppression predicate (all pure, all tested).
import {
  PAYMENT_CONFLICT_RESOLUTION_LABELS_FR,
  applyFindingReview,
  type PaymentConflictReview,
  type PaymentConflictResolution,
} from "../../domain/repository/payment-conflict-review-repository";

const PAGE_SIZE = 8;

/** T-638: the stable empty review list (a fresh [] every render would
 * churn the suppression pass's memo dependencies). */
const EMPTY_REVIEWS: readonly PaymentConflictReview[] = [];

/** T-638: the financial-conflict findings that carry the review workflow —
 * the near-miss conflict lanes plus the legacy duplicate lanes. */
function isReviewableFinding(f: WebhookDiagnosticFinding): boolean {
  return f.id.includes(":conflict:") || f.id.startsWith("duplicate_event:dup-");
}

/** T-638: the finding's evidence projection for the fingerprint. */
function reviewProjection(f: WebhookDiagnosticFinding) {
  return {
    id: f.id,
    amount: f.amount,
    sourceRefs: f.sourceRefs,
    evidence: f.evidence.map((e) => ({ label: e.label, value: e.value })),
  };
}

/** Display order: the most severe first (deterministic within a severity by amount). */
const SEVERITY_ORDER: Record<WebhookDiagnosticFinding["severity"], number> = {
  critical: 0,
  warning: 1,
  info: 2,
  ok: 3,
};

const CATEGORY_TONES: Record<WebhookFindingCategory, string> = {
  confirmed_mismatch:
    "bg-status-danger/10 text-status-danger border-status-danger/30",
  duplicate_event:
    "bg-status-danger/10 text-status-danger border-status-danger/30",
  unjustified_amount:
    "bg-status-warning/10 text-status-warning border-status-warning/30",
  outlier_review:
    "bg-status-warning/10 text-status-warning border-status-warning/30",
  date_semantic_conflict: "bg-primary/10 text-primary border-primary/30",
  unverified: "bg-muted text-muted-foreground border-border",
  reconciled:
    "bg-status-success/10 text-status-success border-status-success/30",
};

const SEVERITY_TONES: Record<WebhookDiagnosticFinding["severity"], string> = {
  critical: "bg-status-danger text-white",
  warning: "bg-status-warning text-white",
  info: "bg-primary text-primary-foreground",
  ok: "bg-status-success text-white",
};

const ALL_CATEGORIES: readonly WebhookFindingCategory[] = [
  "confirmed_mismatch",
  "duplicate_event",
  "unjustified_amount",
  "outlier_review",
  "date_semantic_conflict",
  "unverified",
  "reconciled",
];

export interface WebhookDiagnosticsCardProps {
  readonly payments: readonly Payment[];
  readonly installments: readonly Installment[];
  readonly ledgerEntries: readonly LedgerEntry[];
  readonly paymentAllocations: readonly PaymentAllocation[];
  readonly debtSummaries: readonly DebtSummary[];
  readonly parents: readonly Parent[];
  readonly students: readonly Student[];
  /** T-529: the ACTIVE configured price catalog (the pricing repository's observe stream) — the configured-price compliance checks. */
  readonly pricingConfig?: WebhookDiagnosticsPricingConfig | null;
  /** T-587 (§16.1.2): the academic-year windows (the INV-18a attribution input). */
  readonly academicYears?: readonly AcademicYearWindow[];
  /** T-587 (§16.1.2): the per-year configured price catalogs, keyed by year code (listConfigs + readForYear). */
  readonly yearPricingConfigs?: Readonly<Record<string, WebhookDiagnosticsPricingConfig>>;
  /** Opens the family's financial dossier (the page's person navigation). */
  readonly onOpenParent: (parentId: string) => void;
  /** Opens the payment detail drawer when a finding implicates a payment. */
  readonly onOpenPayment?: (paymentId: string) => void;
  /**
   * T-638: the page's observed review decisions (the suppression input).
   * Absent/empty ⇒ every finding stays visible (the honest default).
   */
  readonly conflictReviews?: readonly PaymentConflictReview[];
  /**
   * T-638: the page's save handler for a review decision (repos/auth/toast
   * live in the page — the card stays a pure presentation component).
   * Returns true only after persistence succeeds; false preserves the draft.
   */
  readonly onResolveConflictFinding?: (
    finding: WebhookDiagnosticFinding,
    resolution: PaymentConflictResolution,
    note: string,
  ) => Promise<boolean>;
}

interface PaymentDisplayContext {
  readonly paymentById: ReadonlyMap<string, Payment>;
  readonly studentById: ReadonlyMap<string, Student>;
  readonly parentById: ReadonlyMap<string, Parent>;
}

interface PaymentInspectionTarget {
  readonly id: string;
  readonly available: boolean;
  readonly evidence: WebhookDiagnosticFinding["evidence"][number];
}

function paymentReferenceId(ref: string | null | undefined): string | null {
  return /^payments?:(.+)$/.exec(ref ?? "")?.[1] ?? null;
}

function paymentDisplayEvidence(
  ref: string,
  index: number,
  { paymentById, studentById, parentById }: PaymentDisplayContext,
): WebhookDiagnosticFinding["evidence"][number] {
  const payment = paymentById.get(paymentReferenceId(ref) ?? "");
  if (!payment) return {
    label: `Versement ${index + 1}`,
    value: "Les informations de ce versement ne sont plus disponibles.",
    sourceRef: ref,
  };
  const student = studentById.get(payment.studentId ?? "");
  const parent = parentById.get(payment.parentId);
  const name = student ? studentDisplayName(student) : "Élève non renseigné";
  const family = parent ? parentDisplayName(parent) : "Famille non renseignée";
  return {
    label: `Versement ${index + 1} — ${name} · ${family}`,
    value: [
      Number.isFinite(payment.amount) ? `${formatDzdPlain(payment.amount)} DA` : "Montant non renseigné",
      payment.category ? PAYMENT_CATEGORY_LABELS_FR[payment.category] ?? "Service non renseigné" : "Service non renseigné",
      PAYMENT_METHOD_LABELS_FR[payment.method] ?? "Mode non renseigné",
      formatDate(payment.collectedAt),
      PAYMENT_STATUS_LABELS_FR[payment.status] ?? "État non renseigné",
    ].join(" · "),
    sourceRef: ref,
  };
}

/** Explicit identity links only: never guess a payment from a receipt/name. */
function paymentInspectionTargets(
  finding: WebhookDiagnosticFinding,
  context: PaymentDisplayContext,
): readonly PaymentInspectionTarget[] {
  const refs = [...finding.sourceRefs, ...finding.evidence.map((e) => e.sourceRef)];
  const ids = new Set(refs.map(paymentReferenceId).filter((id): id is string => id !== null));
  if (finding.recordIds.payment) ids.add(finding.recordIds.payment);
  return [...ids].map((id, index) => ({
    id,
    available: context.paymentById.has(id),
    evidence: paymentDisplayEvidence(`payments:${id}`, index, context),
  }));
}

/** T-645: display ONLY. Never pass this projection to review hashing/saving.
 * The immutable engine finding remains the evidence/identity authority. */
function sharedReceiptPresentation(
  finding: WebhookDiagnosticFinding,
  context: PaymentDisplayContext,
): WebhookDiagnosticFinding {
  const refs = finding.sourceRefs.filter((ref) => ref.startsWith("payments:"));
  return {
    ...finding,
    title: `Référence de reçu partagée par ${refs.length} paiements`,
    explanation: "Ces paiements portent la même référence de reçu. Comparez les versements ci-dessous aux justificatifs avant de décider si une correction est nécessaire.",
    evidence: refs.map((ref, index) => paymentDisplayEvidence(ref, index, context)),
    calculation: finding.amount !== null && Number.isFinite(finding.amount)
      ? `Montant cumulé : ${formatDzdPlain(finding.amount)} DA` : null,
    suggestedSteps: [
      "Comparer les dates de saisie et les justificatifs des versements.",
      "Consulter le journal des opérations pour vérifier si un versement a été saisi plusieurs fois.",
      "Si un doublon est confirmé, ouvrir le paiement pour utiliser les actions de correction autorisées.",
    ],
  };
}

function PaymentInspectionButton({ target, findingId, onOpen }: {
  target: PaymentInspectionTarget;
  findingId: string;
  onOpen: (id: string) => void;
}) {
  return <Button
    type="button" size="sm" variant="outline" className="h-7 shrink-0 gap-1 text-xs"
    disabled={!target.available}
    aria-label={`Voir dans Paiements — ${target.evidence.label}`}
    title={target.available ? undefined : "Ce paiement n’est pas disponible dans les données chargées."}
    onClick={() => onOpen(target.id)}
    data-testid={`webhook-finding-open-${findingId}-${target.id}`}
  >Voir dans Paiements <ArrowRight className="h-3 w-3" /></Button>;
}

export function WebhookDiagnosticsCard({
  payments,
  installments,
  ledgerEntries,
  paymentAllocations,
  debtSummaries,
  parents,
  students,
  pricingConfig,
  academicYears,
  yearPricingConfigs,
  onOpenParent,
  onOpenPayment,
  conflictReviews,
  onResolveConflictFinding,
}: WebhookDiagnosticsCardProps) {
  // ── The pure, read-only audit over the page's real streams ──────────
  const report = useMemo(
    () =>
      runWebhookDiagnostics({
        payments,
        installments,
        ledgerEntries,
        allocations: paymentAllocations,
        debtSummaries,
        parents,
        students,
        pricingConfig,
        academicYears,
        yearPricingConfigs,
      }),
    [
      payments,
      installments,
      ledgerEntries,
      paymentAllocations,
      debtSummaries,
      parents,
      students,
      pricingConfig,
      academicYears,
      yearPricingConfigs,
    ],
  );

  const paymentDisplayContext = useMemo<PaymentDisplayContext>(() => ({
    paymentById: new Map(payments.map((payment) => [payment.id, payment])),
    studentById: new Map(students.map((student) => [student.id, student])),
    parentById: new Map(parents.map((parent) => [parent.id, parent])),
  }), [payments, students, parents]);
  const presentationById = useMemo(() => new Map(report.findings
    .filter((finding) => finding.id.startsWith("duplicate_event:dup-receipt:"))
    .map((finding) => [finding.id, sharedReceiptPresentation(finding, paymentDisplayContext)])),
  [report, paymentDisplayContext]);

  // T-638: the persisted review decisions (the page's observed stream —
  // absent ⇒ no suppression, every finding stays visible). Memoized so the
  // suppression pass's deps stay referentially stable.
  const reviews = useMemo(() => conflictReviews ?? EMPTY_REVIEWS, [conflictReviews]);

  const [activeCategories, setActiveCategories] = useState<
    ReadonlySet<WebhookFindingCategory>
  >(() => new Set(ALL_CATEGORIES.filter((c) => c !== "reconciled")));
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  /** T-638: show the already-reviewed findings (off by default). */
  const [showReviewed, setShowReviewed] = useState(false);
  /** T-638: the in-flight save (disables the decision buttons). */
  const [savingReviewFor, setSavingReviewFor] = useState<string | null>(null);
  const reviewSavePending = useRef(false);

  // T-638: the suppression pass — a review hides its finding ONLY while
  // the evidence it was decided on still matches (changed financial data
  // re-opens the finding, flagged for the worker).
  const reviewStatusById = useMemo(() => {
    const map = new Map<
      string,
      { suppressed: boolean; changedSinceReview: boolean; resolution: string | null }
    >();
    for (const f of report.findings) {
      if (!isReviewableFinding(f)) continue;
      const status = applyFindingReview(reviewProjection(f), reviews);
      map.set(f.id, {
        suppressed: status.suppressed,
        changedSinceReview: status.changedSinceReview,
        resolution: status.review?.resolution ?? null,
      });
    }
    return map;
  }, [report, reviews]);
  const suppressedCount = useMemo(
    () =>
      report.findings.filter((f) => reviewStatusById.get(f.id)?.suppressed === true).length,
    [report, reviewStatusById],
  );

  // Count the actual remaining findings. Subtracting ALL reviews from
  // actionable categories let an unverified review erase another alert.
  const actionableCount = report.findings.filter((f) =>
    f.category !== "unverified" && f.category !== "reconciled" &&
    !reviewStatusById.get(f.id)?.suppressed,
  ).length;
  const unverifiedCount = report.findings.filter((f) =>
    f.category === "unverified" && !reviewStatusById.get(f.id)?.suppressed,
  ).length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return report.findings
      .filter((f) => activeCategories.has(f.category))
      .filter((f) => {
        // T-638: suppressed findings stay hidden behind the toggle.
        const status = reviewStatusById.get(f.id);
        if (status?.suppressed && !showReviewed) return false;
        return true;
      })
      .filter((f) => {
        if (!q) return true;
        const presentation = presentationById.get(f.id);
        return (
          (presentation?.title ?? f.title).toLowerCase().includes(q) ||
          presentation?.evidence.some((e) => `${e.label} ${e.value}`.toLowerCase().includes(q)) ||
          (f.parentName ?? "").toLowerCase().includes(q) ||
          (f.parentId ?? "").toLowerCase().includes(q) ||
          (f.recordIds.receiptNumber ?? "").toLowerCase().includes(q) ||
          (f.recordIds.payment ?? "").toLowerCase().includes(q) ||
          (f.recordIds.ledgerEntry ?? "").toLowerCase().includes(q) ||
          f.sourceRefs.some((r) => r.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        const s = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
        if (s !== 0) return s;
        return (b.amount ?? 0) - (a.amount ?? 0);
      });
  }, [report, activeCategories, search, reviewStatusById, showReviewed, presentationById]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = filtered.slice(
    safePage * PAGE_SIZE,
    safePage * PAGE_SIZE + PAGE_SIZE,
  );

  const toggleCategory = (c: WebhookFindingCategory) => {
    setPage(0);
    setActiveCategories((prev) => {
      const next = new Set(prev);
      if (next.has(c)) next.delete(c);
      else next.add(c);
      return next;
    });
  };

  /**
   * T-638: delegate the decision to the page's handler (repos/auth/toast
   * live there — the card stays pure, the T-511 census pin). No handler ⇒
   * the decision row is never offered broken. The in-flight state stays
   * local for the disabled buttons' UX.
   */
  async function saveReviewDecision(
    finding: WebhookDiagnosticFinding,
    resolution: PaymentConflictResolution,
    note: string,
  ) {
    if (!onResolveConflictFinding || reviewSavePending.current) return false;
    reviewSavePending.current = true;
    setSavingReviewFor(finding.id);
    try {
      return await onResolveConflictFinding(finding, resolution, note);
    } finally {
      reviewSavePending.current = false;
      setSavingReviewFor(null);
    }
  }

  return (
    <Card
      className="border-border bg-surface-panel shadow-sm"
      data-testid="webhook-diagnostics-card"
    >
      <CardHeader className="py-3 px-4 border-b border-border/50">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Webhook className="h-4 w-4 text-primary" />
              Contrôle des paiements
              <Badge
                variant="outline"
                className="text-[10px] gap-1 py-0 px-1.5 font-normal text-status-success border-status-success/40"
              >
                <ShieldCheck className="h-3 w-3" /> Lecture seule
              </Badge>
            </CardTitle>
            <CardDescription className="text-xs text-muted-foreground">
              Paiements à vérifier, avec les éléments nécessaires pour décider.
            </CardDescription>
            {/* T-587 (§16.1.2): the price-basis banner — ONE plain-French line
                naming which year was priced against which basis (the year's
                own configured tariffs, or the official matrix when the year
                has no configuration). No jargon, no raw ids. */}
            {report.coverage.priceBasis.length > 0 && (
              <p
                className="mt-1 text-xs text-muted-foreground"
                data-testid="webhook-price-basis-banner"
              >
                Base tarifaire :{" "}
                {report.coverage.priceBasis
                  .map((y) =>
                    `${y.year} (${y.basis === "config" ? "tarifs de l'année" : "matrice officielle"})`,
                  )
                  .join(" · ")}
                {report.coverage.priceBasis.some((y) => y.autisteStudents > 0) &&
                  ` — ${report.coverage.priceBasis.reduce((s, y) => s + y.autisteStudents, 0)} élève(s) en programme d'intégration`}
              </p>
            )}
            <details className="mt-2 text-xs text-muted-foreground" data-testid="audit-coverage">
              <summary className="cursor-pointer w-fit rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Périmètre du contrôle</summary>
              <p className="mt-2 max-w-3xl leading-relaxed">
                Audit au {new Date(report.asOf).toLocaleDateString("fr-FR")} : {report.coverage.payments} paiements,
                {" "}{report.coverage.ledgerEntries} écritures, {report.coverage.installments} échéances,
                {" "}{report.coverage.allocations} ventilations · catalogue de prix {report.coverage.pricingConfig ? "chargé" : "non chargé"}.
                {" "}Import Excel, inscription et saisie manuelle : montants, tarifs, dates et justificatifs sont comparés.
              </p>
            </details>
          </div>
          <div
            className={`text-xs px-2.5 py-1 rounded-full border font-semibold ${
              actionableCount > 0
                ? "bg-status-danger/10 text-status-danger border-status-danger/40"
                : unverifiedCount > 0
                  ? "bg-status-warning/10 text-status-warning border-status-warning/40"
                : "bg-status-success/10 text-status-success border-status-success/40"
            }`}
            data-testid="webhook-diagnostics-actionable-count"
          >
            {actionableCount > 0
              ? `${actionableCount.toLocaleString("fr-FR")} constat(s) à examiner`
              : unverifiedCount > 0
                ? `${unverifiedCount.toLocaleString("fr-FR")} constat(s) non vérifiable(s)`
              : "Aucun constat actionnable"}
          </div>
        </div>

        {/* Category chips */}
        <div
          className="flex items-center gap-1.5 flex-wrap pt-2"
          data-testid="webhook-diagnostics-chips"
        >
          {ALL_CATEGORIES.map((c) => {
            const isActive = activeCategories.has(c);
            const n = report.counts[c];
            return (
              <button
                key={c}
                type="button"
                data-testid={`webhook-chip-${c}`}
                aria-pressed={isActive}
                onClick={() => toggleCategory(c)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                  isActive
                    ? CATEGORY_TONES[c]
                    : "bg-surface-elevated/40 text-muted-foreground border-border hover:border-primary/40"
                }`}
              >
                {WEBHOOK_FINDING_CATEGORY_LABELS_FR[c]}
                <span
                  className={`font-mono text-[10px] ${isActive ? "" : "text-muted-foreground/70"}`}
                >
                  {n.toLocaleString("fr-FR")}
                </span>
              </button>
            );
          })}
        </div>
      </CardHeader>

      <CardContent className="p-4 space-y-3">
        {/* Search + the T-638 reviewed-findings toggle */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative max-w-sm flex-1 min-w-[200px]">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              aria-label="Rechercher un constat financier"
              placeholder="Famille, reçu, paiement…"
              className="h-8 pl-8 text-xs bg-surface-elevated/40"
              data-testid="webhook-diagnostics-search"
            />
          </div>
          {suppressedCount > 0 && (
            <button
              type="button"
              aria-pressed={showReviewed}
              onClick={() => {
                setShowReviewed((v) => !v);
                setPage(0);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors bg-status-success/10 text-status-success border-status-success/40 hover:border-status-success"
              data-testid="webhook-diagnostics-show-reviewed"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {showReviewed
                ? `Masquer les ${suppressedCount.toLocaleString("fr-FR")} constat(s) traité(s)`
                : `${suppressedCount.toLocaleString("fr-FR")} constat(s) déjà traité(s) — afficher`}
            </button>
          )}
        </div>

        {/* Findings table */}
        <div
          className="rounded-md border border-border overflow-hidden"
          data-testid="webhook-diagnostics-table"
        >
          {pageRows.length === 0 ? (
            <div className="text-center py-10 text-muted-foreground text-xs">
              <ShieldCheck className="h-8 w-8 mx-auto mb-2 text-status-success/60" />
              Aucun constat ne correspond aux filtres. Modifiez la recherche ou les catégories pour élargir la sélection.
            </div>
          ) : (
            <div role="region" aria-label={tableLabel("checks")} tabIndex={0} className="max-h-[560px] overflow-auto focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <table className="w-full min-w-[36rem] tabular-nums text-xs [&_tbody+tbody>tr:first-child]:border-t [&_tbody+tbody>tr:first-child]:border-border/40">
                <thead className="bg-muted/30 text-muted-foreground sticky top-0 bg-surface-panel z-10">
                  <tr className="border-b border-border/60">
                    <th className="text-left font-medium py-2 px-3 w-24">
                      Gravité
                    </th>
                    <th className="text-left font-medium py-2 px-3">
                      Constat & Famille
                    </th>
                    <th className="text-right font-medium py-2 px-3 w-28">
                      Montant
                    </th>
                    <th className="text-right font-medium py-2 px-3 w-40">
                      Actions
                    </th>
                  </tr>
                </thead>
                {pageRows.map((f) => (
                  <WebhookFindingRow
                    key={f.id}
                    finding={f}
                    displayFinding={presentationById.get(f.id) ?? f}
                    paymentTargets={paymentInspectionTargets(f, paymentDisplayContext)}
                    expanded={expandedId === f.id}
                    onToggle={() =>
                      setExpandedId(expandedId === f.id ? null : f.id)
                    }
                    onOpenParent={onOpenParent}
                    onOpenPayment={onOpenPayment}
                    reviewStatus={reviewStatusById.get(f.id) ?? null}
                    onResolve={onResolveConflictFinding ? saveReviewDecision : undefined}
                    saving={savingReviewFor === f.id}
                    reviewBusy={savingReviewFor !== null}
                  />
                ))}
              </table>
            </div>
          )}
        </div>

        {/* Pagination */}
        <div
          className="flex items-center justify-between text-xs text-muted-foreground"
          data-testid="webhook-diagnostics-pagination"
        >
          <span>
            {filtered.length === 0
              ? "0 constat"
              : `${(safePage * PAGE_SIZE + 1).toLocaleString("fr-FR")}–${Math.min((safePage + 1) * PAGE_SIZE, filtered.length).toLocaleString("fr-FR")} sur ${filtered.length.toLocaleString("fr-FR")} constat(s)`}
          </span>
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2 text-xs"
              disabled={safePage === 0}
              onClick={() => setPage(safePage - 1)}
              data-testid="webhook-diagnostics-prev"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Précédent
            </Button>
            <span className="px-2 font-mono">
              {safePage + 1} / {pageCount}
            </span>
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2 text-xs"
              disabled={safePage >= pageCount - 1}
              onClick={() => setPage(safePage + 1)}
              data-testid="webhook-diagnostics-next"
            >
              Suivant <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/*  One finding row + its expandable evidence panel                    */
/* ------------------------------------------------------------------ */

function WebhookFindingRow({
  finding,
  displayFinding,
  paymentTargets,
  expanded,
  onToggle,
  onOpenParent,
  onOpenPayment,
  reviewStatus,
  onResolve,
  saving,
  reviewBusy,
}: {
  finding: WebhookDiagnosticFinding;
  displayFinding: WebhookDiagnosticFinding;
  paymentTargets: readonly PaymentInspectionTarget[];
  expanded: boolean;
  onToggle: () => void;
  onOpenParent: (parentId: string) => void;
  onOpenPayment?: (paymentId: string) => void;
  reviewStatus: { suppressed: boolean; changedSinceReview: boolean; resolution: string | null } | null;
  onResolve?: (
    finding: WebhookDiagnosticFinding,
    resolution: PaymentConflictResolution,
    note: string,
  ) => Promise<boolean>;
  saving: boolean;
  reviewBusy: boolean;
}) {
  const [resolution, setResolution] = useState<PaymentConflictResolution | "">("");
  const [note, setNote] = useState("");
  const [saveError, setSaveError] = useState(false);
  const reviewable = isReviewableFinding(finding) && onResolve !== undefined;
  const inlinePaymentIds = new Set(displayFinding.evidence.map((e) => paymentReferenceId(e.sourceRef)));
  const otherPaymentTargets = paymentTargets.filter((target) => !inlinePaymentIds.has(target.id));
  const primaryPayment = paymentTargets.find((target) => target.id === finding.recordIds.payment);
  async function submitReview() {
    if (resolution === "" || !onResolve || reviewBusy) return;
    setSaveError(false);
    try {
      if (await onResolve(finding, resolution, note)) {
        setResolution("");
        setNote("");
      } else {
        setSaveError(true);
      }
    } catch {
      setSaveError(true);
    }
  }

  return (
    <Collapsible asChild open={expanded} onOpenChange={() => onToggle()}>
      <tbody className="divide-y divide-border/40">
        <tr
          className="hover:bg-accent/5 transition-colors align-top"
          data-testid={`webhook-finding-${finding.id}`}
        >
          <td className="py-2.5 px-3">
            <span
              className={`inline-block px-1.5 py-0.5 rounded text-xs font-medium ${SEVERITY_TONES[finding.severity]}`}
            >
              {WEBHOOK_FINDING_SEVERITY_LABELS_FR[finding.severity]}
            </span>
          </td>
          <td className="py-2.5 px-3">
            <div className="font-semibold text-foreground leading-tight">
              {displayFinding.title}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-xs text-muted-foreground">
              <span
                className={`px-1.5 py-0.5 rounded border ${CATEGORY_TONES[finding.category]}`}
              >
                {WEBHOOK_FINDING_CATEGORY_LABELS_FR[finding.category]}
              </span>
              {reviewStatus?.suppressed && (
                <span className="px-1.5 py-0.5 rounded border bg-status-success/10 text-status-success border-status-success/40">
                  {reviewStatus.resolution
                    ? PAYMENT_CONFLICT_RESOLUTION_LABELS_FR[
                        reviewStatus.resolution as PaymentConflictResolution
                      ] ?? "Traité"
                    : "Traité"}
                </span>
              )}
              {reviewStatus?.changedSinceReview && (
                <span className="px-1.5 py-0.5 rounded border bg-status-warning/10 text-status-warning border-status-warning/40">
                  Données modifiées depuis l'examen — à réévaluer
                </span>
              )}
              {finding.parentId && (
                <button
                  type="button"
                  className="text-primary hover:underline inline-flex items-center gap-0.5"
                  onClick={() => onOpenParent(finding.parentId!)}
                  data-testid={`webhook-finding-parent-${finding.parentId}`}
                >
                  <ExternalLink className="h-3 w-3" />{" "}
                  {finding.parentName ?? "Famille non renseignée"}
                </button>
              )}
              {displayFinding === finding && finding.recordIds.receiptNumber && !finding.recordIds.receiptNumber.startsWith("IMP-") && (
                <span className="font-mono">
                  reçu {finding.recordIds.receiptNumber}
                </span>
              )}
            </div>
          </td>
          <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
            {finding.amount !== null
              ? `${formatDzdPlain(finding.amount)} DA`
              : "—"}
          </td>
          <td className="py-2.5 px-3 text-right">
            <div className="flex items-center justify-end gap-1">
              {primaryPayment?.available && onOpenPayment && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                  onClick={() => onOpenPayment(primaryPayment.id)}
                  aria-label="Ouvrir le paiement"
                  title="Voir dans Paiements"
                >
                  <Receipt className="h-3.5 w-3.5" />
                </Button>
              )}
              <CollapsibleTrigger asChild>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs gap-1 text-primary hover:bg-primary/10"
                  data-testid={`webhook-finding-evidence-${finding.id}`}
                >
                  <Eye className="h-3.5 w-3.5" /> Preuves
                  <ChevronDown
                    className={`h-3 w-3 transition-transform ${expanded ? "rotate-180" : ""}`}
                  />
                </Button>
              </CollapsibleTrigger>
            </div>
          </td>
        </tr>
        <CollapsibleContent asChild>
          <tr>
            <td
              colSpan={4}
              className="px-4 py-3 bg-muted/20 border-t border-border/30"
              data-testid={`webhook-finding-detail-${finding.id}`}
            >
              <div className="space-y-3 text-xs leading-relaxed">
                <p className="text-foreground">{displayFinding.explanation}</p>
                {onOpenPayment && otherPaymentTargets.length > 0 && (
                  <div data-testid={`webhook-finding-payment-links-${finding.id}`}>
                    <div className="font-semibold text-foreground mb-1">Paiements à comparer</div>
                    <ul className="space-y-2">
                      {otherPaymentTargets.map((target) => (
                        <li key={target.id} className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-foreground">{target.evidence.label}</p>
                            <p className="text-muted-foreground">{target.available ? target.evidence.value : "Paiement indisponible"}</p>
                          </div>
                          <PaymentInspectionButton target={target} findingId={finding.id} onOpen={onOpenPayment} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {displayFinding.calculation && (
                  <p className="font-mono text-[10px] text-primary bg-primary/5 border border-primary/20 rounded px-2 py-1 inline-block">
                    {displayFinding.calculation}
                  </p>
                )}
                <div>
                  <div className="font-semibold text-foreground mb-1">
                    Preuves comparées :
                  </div>
                  <ul className="space-y-0.5">
                    {displayFinding.evidence.map((e, idx) => {
                      const paymentId = paymentReferenceId(e.sourceRef);
                      const firstReference = displayFinding.evidence.findIndex((entry) => paymentReferenceId(entry.sourceRef) === paymentId) === idx;
                      const target = firstReference ? paymentTargets.find((p) => p.id === paymentId) : undefined;
                      return (
                      <li
                        key={idx}
                        className="flex flex-wrap items-baseline gap-x-2"
                      >
                        <span className="text-muted-foreground">
                          • {e.label} :
                        </span>
                        <span className="font-mono text-foreground">
                          {e.value}
                        </span>
                        {target && onOpenPayment && <>
                          {!target.available && <span className="text-muted-foreground">Paiement indisponible</span>}
                          <PaymentInspectionButton target={target} findingId={finding.id} onOpen={onOpenPayment} />
                        </>}
                      </li>
                    ); })}
                  </ul>
                </div>
                {displayFinding.suggestedSteps.length > 0 && (
                  <div>
                    <div className="font-semibold text-foreground mb-1">
                      Étapes d'investigation suggérées :
                    </div>
                    <ol className="list-decimal list-outside pl-4 space-y-0.5 text-muted-foreground">
                      {displayFinding.suggestedSteps.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ol>
                  </div>
                )}
                {(finding.possibleCauses?.length ?? 0) > 0 && (
                  <div data-testid={`webhook-finding-causes-${finding.id}`}>
                    <div className="font-semibold text-foreground mb-1">
                      Causes possibles (hypothèses à vérifier) :
                    </div>
                    <ul className="list-disc list-outside pl-4 space-y-0.5 text-muted-foreground">
                      {finding.possibleCauses!.map((c, idx) => (
                        <li key={idx}>{c}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <details className="text-xs text-muted-foreground" data-testid={`webhook-finding-support-${finding.id}`}>
                  <summary className="cursor-pointer w-fit rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Références techniques</summary>
                  <ul className="mt-2 space-y-1 font-mono break-all">
                    {displayFinding !== finding && <li>Diagnostic d’origine : {finding.explanation}</li>}
                    {finding.recordIds.receiptNumber && <li>Référence du reçu : {finding.recordIds.receiptNumber}</li>}
                    {finding.evidence.filter((e) => e.sourceRef).map((e, idx) => <li key={idx}>{e.label} : {displayFinding !== finding ? `${e.value} · ` : ""}{e.sourceRef}</li>)}
                    <li>Réf. source : {finding.sourceRefs.join(" · ")}</li>
                  </ul>
                </details>
                {reviewable && (
                  <div
                    className="rounded-md border border-border bg-background p-2 space-y-1.5"
                    data-testid={`webhook-finding-review-${finding.id}`}
                  >
                    <div className="font-semibold text-foreground">
                      Décision d'examen :
                    </div>
                    <p className="text-muted-foreground">
                      La décision conserve votre examen sans modifier les paiements.
                      Des données modifiées rouvrent le constat. Pour corriger un paiement, ouvrez son détail.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        className="h-7 rounded-md border border-border bg-surface-elevated/40 px-2 text-[11px]"
                        aria-label="Décision d'examen"
                        disabled={reviewBusy}
                        value={resolution}
                        onChange={(e) =>
                          setResolution(e.target.value as PaymentConflictResolution | "")
                        }
                        data-testid={`webhook-finding-resolution-${finding.id}`}
                      >
                        <option value="">Choisir une décision…</option>
                        {(
                          Object.keys(PAYMENT_CONFLICT_RESOLUTION_LABELS_FR) as PaymentConflictResolution[]
                        ).map((r) => (
                          <option key={r} value={r}>
                            {PAYMENT_CONFLICT_RESOLUTION_LABELS_FR[r]}
                          </option>
                        ))}
                      </select>
                      <Input
                        aria-label="Note d'examen"
                        disabled={reviewBusy}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Note (facultative) — ex. vérifié avec le relevé de caisse"
                        className="h-7 text-[11px] flex-1 min-w-[180px] bg-surface-elevated/40"
                        data-testid={`webhook-finding-note-${finding.id}`}
                      />
                      <Button
                        size="sm"
                        className="h-7 text-[11px]"
                        disabled={resolution === "" || reviewBusy}
                        onClick={() => { void submitReview(); }}
                        data-testid={`webhook-finding-save-${finding.id}`}
                      >
                        {saving ? "Enregistrement…" : "Enregistrer la décision"}
                      </Button>
                    </div>
                    {saveError && (
                      <p role="alert" className="text-status-danger">
                        Décision non enregistrée. Vos choix sont conservés ; réessayez.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </td>
          </tr>
        </CollapsibleContent>
      </tbody>
    </Collapsible>
  );
}
