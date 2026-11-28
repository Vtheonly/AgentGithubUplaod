/**
 * UnifiedPaymentModal — the single canonical payment experience for the
 * entire platform (Epic 5.3).
 *
 * Accepts a `PaymentNavigationContext` (defined in `domain/model/payment.ts`)
 * that encodes everything the modal needs to render and validate:
 *   - mode: single_item | installment_tranche | consolidated_debt | account_adjustment
 *   - parent / student references
 *   - line items with their gross/discount/net/already-paid/remaining breakdown
 *   - preset amount, overdue context, due-window label
 *   - allowPartial flag (single-item mode requires full settlement)
 *
 * Stage 1 — Payment Parameters & Allocation (T-219 wide-form layout):
 *   Responsive two-column "≈16:9" split on the 2xl dialog stage
 *   (`lg:grid lg:grid-cols-12`, `gap-5`):
 *     - LEFT (7 cols): parent/student identification, line-item summary,
 *       adaptive PaymentSlider, waterfall allocation hint.
 *     - RIGHT (5 cols): category, payment method (cash/check/transfer),
 *       structured check/wire fields, proof upload (VAULT §12.07),
 *       DebtMeter, notes and status preview.
 *   The modal shell caps the dialog at `max-h-[88vh]` with a scroll-bounded
 *   body, so the footer ("Annuler" / "Encaisser") is ALWAYS visible and
 *   clickable regardless of screen resolution — the old single-column layout
 *   overflowed the form boundaries and cut the footer off.
 *
 * Stage 2 — Receipt Preview & Export:
 *   - Two-column success summary (issuer, receipt no., amount, method,
 *     category, date & time, collector, status)
 *   - PDF receipt preview (pdf-lib), Download PDF, WhatsApp share, Terminer
 *
 * Backward-compat: `CounterPaymentModal` is a thin wrapper that adapts
 * the legacy preset props (`presetParentId`, `presetCategory`, etc.) into
 * a `PaymentNavigationContext` and forwards to `UnifiedPaymentModal`.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Loader2, CheckCircle2, Share2, X, Upload, Wallet, FileDown, MessageCircle,
} from "lucide-react";
import { useRepositories } from "../../app/providers/repository-provider";
import { useToast } from "../../app/providers/toast-provider";
import { TooltipHint } from "../../shared/ui/tooltip";
import { useAuth } from "../../app/providers/auth-provider";
import { useObservable } from "../../shared/hooks/use-observable";
import { useDebounce } from "../../shared/hooks/use-debounce";
import { UnifiedModal, type UnifiedModalProps } from "../../shared/ui/unified-modal";
import { Button } from "../../shared/ui/button";
import { Input } from "../../shared/ui/input";
import { FormField } from "../../shared/ui/form-field";
import { StatusChip } from "../../shared/ui/status-chip";
import { Avatar, AvatarFallback } from "../../shared/ui/avatar";
import { formatDzd, formatDzdPlain } from "../../core/format/currency";
import { formatDateTime, formatDate } from "../../core/format/date";
import {
  PAYMENT_METHOD_LABELS_FR,
  PAYMENT_CATEGORY_LABELS_FR,
  PAYMENT_STATUS_LABELS_FR,
  paymentCategoryLabelFr,
  type PaymentMethod,
  type PaymentCategory,
  type Payment,
  type PaymentNavigationContext,
  type PaymentLineItem,
  proofRequiredFor,
} from "../../domain/model/payment";
import type { Parent } from "../../domain/model/parent";
import { parentDisplayName } from "../../domain/model/parent";
import { allocatePaymentToInstallments } from "../../domain/calc/payment/waterfall-allocator";
import { isInstallmentSettled } from "../../domain/calc/payment/queries";
import { currentTrancheLabel, installmentRemaining } from "../../domain/calc/payment/queries";
import { resolvePaymentAllocations } from "../../domain/calc/payment/payment-coverage";
import { displayParentCredit } from "../../domain/calc/ledger/balance";
import { PaymentSlider, type PaymentTrancheSpec, type PaymentSliderMode } from "./payment-slider";
import { DebtMeter } from "./debt-meter";
import { generatePaymentReceiptPdf, type ReceiptCoverageOptions } from "../../infrastructure/receipt-pdf/payment-receipt";
import { PaymentBreakdownCard } from "./payment-breakdown-card";
import { downloadPdf } from "../../infrastructure/receipt-pdf/download";
import { uploadPrivateMedia } from "../../infrastructure/storage/media-vault";
// E2.5 / S-U1 + S-U5: the shared person resolver + the canonical WhatsApp handoff.
import { personDisplayName } from "../../domain/model/person";
import { openWhatsApp } from "../../shared/utils/whatsapp";

type Stage = "form" | "success";
type Alert = NonNullable<UnifiedModalProps["alert"]>;

/** Compact date label for the slider's tranche strip (e.g. "15 déc."). */
function formatDateShort(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  } catch {
    return iso;
  }
}

/** Convert a `PaymentLineItem` to a `PaymentTrancheSpec` for the slider. */
function lineItemToTrancheSpec(item: PaymentLineItem): PaymentTrancheSpec {
  // T-498 (INV-4): quote line items carry no clearance lifecycle —
  // amountPending stays 0 so the spec's remaining is due − paid.
  return {
    id: item.itemId,
    label: item.label,
    dueWindowLabel: item.dueDate ? formatDateShort(item.dueDate) : item.isOverdue ? "En retard" : "—",
    amountDue: item.netAmount,
    amountPaid: item.alreadyPaidAmount,
    amountPending: 0,
  };
}

export interface UnifiedPaymentModalProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  context: PaymentNavigationContext | null;
  onPaymentCollected?: (payment: Payment) => void;
}

export function UnifiedPaymentModal({
  open,
  onOpenChange,
  context,
  onPaymentCollected,
}: UnifiedPaymentModalProps) {
  const repos = useRepositories();
  const toast = useToast();
  const { session } = useAuth();

  const [stage, setStage] = useState<Stage>("form");
  const [parentQuery, setParentQuery] = useState("");
  const debouncedQuery = useDebounce(parentQuery, 220);
  const [parentResults, setParentResults] = useState<Parent[]>([]);
  const [searching, setSearching] = useState(false);
  const [fallbackParentId, setFallbackParentId] = useState<string | null>(null);
  const [fallbackStudentId, setFallbackStudentId] = useState<string | null>(null);

  // === Form state ===
  const [amount, setAmount] = useState<number>(0);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  // ADR-023 (BUSINESS-106): the category state is NULLABLE — `null` is the
  // canonical cross-category scope ("the family's whole balance", financial-
  // rules §4). Consolidated-debt contexts pin it to null so `collect()` sends
  // `p_category = NULL` and the server waterfall allocates across every
  // category instead of locking into one and booking the rest as credit.
  const [category, setCategory] = useState<PaymentCategory | null>(null);
  const [proofFileName, setProofFileName] = useState<string | null>(null);
  // VAULT §12.07 — proof uploads go through the private media vault
  // (signed-URL flow); `proofVaultPath` is the persisted storage path.
  const [proofVaultPath, setProofVaultPath] = useState<string | null>(null);
  const [proofUploading, setProofUploading] = useState(false);
  const [notes, setNotes] = useState("");
  // VAULT §07.01 — structured non-cash payment fields (mirrors the backend
  // `payments` columns from migration 0007).
  const [checkNumber, setCheckNumber] = useState("");
  const [checkBankName, setCheckBankName] = useState("");
  const [checkIssueDate, setCheckIssueDate] = useState("");
  const [checkClearanceDate, setCheckClearanceDate] = useState("");
  const [transferReference, setTransferReference] = useState("");
  const [transferSourceBank, setTransferSourceBank] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [receiptPayment, setReceiptPayment] = useState<Payment | null>(null);
  // T-579: the coverage context resolved after collect() — feeds the receipt
  // PDF's AFFECTATION/COUVERTURE sections and the success-stage card.
  const [receiptCoverage, setReceiptCoverage] = useState<ReceiptCoverageOptions | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [alert, setAlert] = useState<Alert | null>(null);
  // T-249 (AI-review Screen 7) — cashier change-return calculator state:
  // the banknote amount handed by the parent (Espèces only). Reset on close.
  const [givenCash, setGivenCash] = useState(0);

  // === Derived from context (or fallback) ===
  const effectiveParentId = context?.parentId ?? fallbackParentId;
  const effectiveStudentId = context?.studentId ?? fallbackStudentId;
  const mode = context?.mode ?? "consolidated_debt";
  const allowPartial = context?.allowPartial ?? true;

  const parents = useObservable(() => repos.parents.observe(), []);
  const students = useObservable(
    () => repos.students.observeByParent(effectiveParentId ?? ""),
    [effectiveParentId],
  );
  const installments = useObservable(
    () => repos.installments.observeByParent(effectiveParentId ?? ""),
    [effectiveParentId],
  );
  // T-579: the family's payment history + the academic years — the receipt
  // PDF's coverage input and the success-stage card's family-situation block
  // (paid-to-date / Prix justifié / reste dû / année scolaire).
  const familyPayments = useObservable(
    () => repos.payments.observeByParent(effectiveParentId ?? ""),
    [effectiveParentId],
  );
  const academicYears = useObservable(() => repos.academicYears.observeAll(), []);
  // T-157 (ADR-010 residual): the debt meter's "Crédit parent disponible" row
  // was dormant — the `unallocatedCredit` prop was never passed at this call
  // site (ADR-010's implementation-map note). Wire it through the canonical
  // DISPLAY derivation: the raw ledger balance double-counts the credit for
  // canonical-path overpayments (DATA-009), so the value handed to the meter
  // MUST be `displayParentCredit(totalOutstanding, totalUnallocatedCredit)` —
  // never `-balance` or the raw unallocated Σ.
  const debtProfile = useObservable(
    () => repos.debt.observeParentProfile(effectiveParentId ?? ""),
    [effectiveParentId],
  );
  const bankedCredit = useMemo(
    () =>
      displayParentCredit(
        debtProfile?.totalOutstanding ?? 0,
        debtProfile?.totalUnallocatedCredit ?? 0,
      ),
    [debtProfile],
  );

  // === Reset on close ===
  useEffect(() => {
    if (!open) {
      const t = setTimeout(() => {
        setStage("form");
        setParentQuery("");
        setFallbackParentId(null);
        setFallbackStudentId(null);
        setAmount(0);
        setMethod("cash");
        setCategory(null);
        setProofFileName(null);
        setProofVaultPath(null);
        setNotes("");
        setCheckNumber("");
        setCheckBankName("");
        setCheckIssueDate("");
        setCheckClearanceDate("");
        setTransferReference("");
        setTransferSourceBank("");
        setReceiptPayment(null);
        setReceiptCoverage(null);
        setPdfBytes(null);
        setAlert(null);
        setGivenCash(0);
      }, 200);
      return () => clearTimeout(t);
    }
  }, [open]);

  // === Apply context preset when opening ===
  useEffect(() => {
    if (!open) return;
    if (context) {
      if (context.presetAmount && context.presetAmount > 0) {
        setAmount(context.presetAmount);
      }
      // T-578: the category scope is explicit, not line-item-derived.
      // - single_item quotes keep their line-item category;
      // - a caller-declared categoryScope (the counter preset) pins it;
      // - consolidated_debt is cross-category by definition (ADR-023);
      // - installment_tranche without a declared scope derives from the
      //   FIRST derived tranche once the stream loads (the derived-category
      //   effect below) — the same figure the old lineItems[0] carried.
      if (context.mode === "single_item" && context.lineItems.length > 0) {
        setCategory(context.lineItems[0].category);
      } else if (context.categoryScope !== undefined) {
        setCategory(context.categoryScope);
      } else if (context.mode === "consolidated_debt") {
        setCategory(null);
      }
    }
  }, [open, context]);

  // === Inline parent search (fallback mode only) ===
  useEffect(() => {
    if (!open || context) return;
    const q = debouncedQuery.trim();
    if (!q) {
      setParentResults([]);
      return;
    }
    setSearching(true);
    void (async () => {
      const r = await repos.parents.search(q);
      if (r.ok) setParentResults(r.value.slice(0, 8));
      setSearching(false);
    })();
  }, [debouncedQuery, open, context, repos.parents]);

  // === Auto-suggest oldest unpaid installment amount when no preset (tuition/transport) ===
  // DATA-028/FA-18 (T-411): the suggested amount now uses the canonical
  // INV-4 remaining (`installmentRemaining` = due − paid − pending) — the
  // old `amountDue − amountPaid` form over-collected when an uncleared
  // cheque sat on the oldest tranche. Cross-category (null) mode never
  // auto-suggests — the amount is the operator's choice against the whole
  // balance.
  useEffect(() => {
    if (!open) return;
    if (context?.presetAmount) return;
    if (category !== "tuition" && category !== "transport") return;
    const matching = installments
      .filter((i) => i.category === category && !isInstallmentSettled(i))
      .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
    if (matching.length > 0 && amount === 0) {
      setAmount(installmentRemaining(matching[0]));
    }
  }, [installments, category, amount, context, open]);

  // === Build the slider tranche specs ===
  // T-578 (BUG-046): family-debt modes ALWAYS derive from the REAL
  // installments stream the modal loads itself (:171-174) — the old
  // lineItems-take-precedence branch let callers fabricate a consolidated
  // item with `alreadyPaidAmount: 0`, erasing the family's payment history
  // (the DebtMeter showed "Déjà payé 0" and the tranche strip collapsed to
  // one segment). Only `single_item` quotes (club/therapy forfaits that
  // have no installment row) keep their explicit lineItems.
  const sliderTranches = useMemo<PaymentTrancheSpec[]>(() => {
    if (mode === "single_item" && context && context.lineItems.length > 0) {
      return context.lineItems.map(lineItemToTrancheSpec);
    }
    // Derived from the real stream: the targeted installment when given;
    // else the student's open tranches when the context is student-scoped;
    // else every open tranche of the family (consolidated).
    // ADR-023: the strip is NOT category-filtered — the category selector
    // (and the waterfall preview below) is the operator's scope control.
    const eligible = installments
      .filter((i) => !isInstallmentSettled(i))
      .filter((i) => {
        if (context?.targetItemId) return i.id === context.targetItemId;
        if (effectiveStudentId) return i.studentId === effectiveStudentId;
        return true;
      })
      .slice()
      .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
    return eligible.map((i) => ({
      id: i.id,
      label: i.label,
      dueWindowLabel: formatDateShort(i.dueDate),
      amountDue: i.amountDue,
      amountPaid: i.amountPaid,
      // T-498 (INV-4): the spec carries the uncleared-funds coverage so
      // every remaining computation in the modal and the slider is the
      // canonical `due − paid − pending` (the auto-suggest's formula).
      amountPending: i.amountPending,
    }));
  }, [mode, context, installments, effectiveStudentId]);

  // T-578: the derived category for installment_tranche contexts without a
  // declared scope — set ONCE per opening from the FIRST derived tranche's
  // real installment (the ref guard: the operator's manual selector choice
  // after opening is never clobbered).
  const derivedCategoryAppliedRef = useRef(false);
  useEffect(() => {
    if (!open) {
      derivedCategoryAppliedRef.current = false;
      return;
    }
    if (derivedCategoryAppliedRef.current) return;
    if (context?.mode !== "installment_tranche") return;
    if (context.categoryScope !== undefined) return;
    if (sliderTranches.length === 0) return;
    derivedCategoryAppliedRef.current = true;
    const derived = installments.find((i) => i.id === sliderTranches[0].id);
    setCategory(derived?.category ?? null);
  }, [open, context, sliderTranches, installments]);

  const sliderMode: PaymentSliderMode = useMemo(() => {
    if (mode === "single_item") return "single_item";
    if (mode === "consolidated_debt") return "consolidated_debt";
    return "installment_tranche";
  }, [mode]);

  const totalDue = useMemo(
    () => sliderTranches.reduce((s, t) => s + t.amountDue, 0),
    [sliderTranches],
  );
  const alreadyPaid = useMemo(
    () => sliderTranches.reduce((s, t) => s + Math.min(t.amountPaid, t.amountDue), 0),
    [sliderTranches],
  );
  // T-498 (INV-4): the modal's "Reste à payer" / "Soldé total" / chips now
  // use the canonical remaining (due − paid − pending, clamped) — the SAME
  // formula the auto-suggest effect uses. The previous due − paid form
  // overstated the amount by amountPending whenever an uncleared cheque
  // covered a tranche (the cashier was told to collect more than INV-4).
  const totalRemaining = useMemo(
    () => sliderTranches.reduce((s, t) => s + installmentRemaining(t), 0),
    [sliderTranches],
  );

  // === Live waterfall allocation preview ===
  // T-060 (BUSINESS-005): preview ≡ actual — the preview applies the SAME
  // category scope the collection will send. ADR-023 (BUSINESS-106): a
  // NULL category previews the CROSS-CATEGORY waterfall (every open
  // tranche, oldest first) exactly as `p_category = NULL` will allocate
  // server-side.
  const allocationPreview = useMemo(() => {
    if (!effectiveParentId) return null;
    const eligible = installments
      .filter((i) => !isInstallmentSettled(i))
      .filter((i) => (category ? i.category === category : true));
    return allocatePaymentToInstallments(eligible, amount, category);
  }, [installments, amount, category, effectiveParentId]);

  const overpayingNow = allocationPreview ? allocationPreview.unallocatedAmount > 0.5 : false;
  const focusedTrancheLabel = useMemo(() => {
    if (!effectiveParentId) return null;
    // T-060 + ADR-023: same category scope as the actual collection
    // (null = cross-category → every open tranche).
    const eligible = installments
      .filter((i) => !isInstallmentSettled(i))
      .filter((i) => (category ? i.category === category : true));
    return currentTrancheLabel(eligible, category);
  }, [installments, category, effectiveParentId]);

  const selectedParent = parents.find((p) => p.id === effectiveParentId);
  const proofRequired = proofRequiredFor(method);

  // === Pre-submission validation (Epic 5.3 §6.2) ===
  const singleItemViolation =
    mode === "single_item" && !allowPartial && sliderTranches.length === 1
      ? (() => {
          const netPrice = installmentRemaining(sliderTranches[0]);
          return amount > 0 && amount < netPrice - 0.5;
        })()
      : false;

  const canSubmit =
    !!effectiveParentId &&
    amount > 0 &&
    !singleItemViolation &&
    (!proofRequired || (!!proofFileName && !!proofVaultPath)) &&
    // VAULT §07.01 — structured fields required for non-cash methods.
    (method !== "check" || (!!checkNumber.trim() && !!checkBankName.trim())) &&
    (method !== "transfer" || !!transferReference.trim()) &&
    !!session;

  /** VAULT §12.07 — upload the proof to the PRIVATE media vault. */
  async function handleProofFileSelected(file: File | null) {
    setProofFileName(file?.name ?? null);
    setProofVaultPath(null);
    if (!file) return;
    // T-361 (UPLOAD-102): the vault path is TENANT-scoped — the payment_proofs
    // policies (0018) require folder[1] = current_tenant_id(). The previous
    // hardcoded `tenantId: "mock"` literal was RLS-rejected on EVERY
    // production upload (live RED proof, t-359 check B), which blocked
    // check/transfer collection entirely (both methods REQUIRE a proof).
    // Same guard as the homework-push modal (T-053 / TENANT-103).
    const workingTenantId = session?.tenantId;
    if (!workingTenantId) {
      toast.showError(
        "Aucun établissement actif — sélectionnez un établissement dans la barre supérieure (compte admin global) ou reconnectez-vous.",
      );
      setProofFileName(null);
      return;
    }
    setProofUploading(true);
    try {
      const uploaded = await uploadPrivateMedia({
        bucket: "payment-proofs",
        entityId: effectiveParentId ?? "unknown-parent",
        tenantId: workingTenantId,
        file,
      });
      setProofVaultPath(uploaded.path);
    } catch (e) {
      toast.showError("Échec du téléversement", e instanceof Error ? e.message : String(e));
      setProofFileName(null);
    } finally {
      setProofUploading(false);
    }
  }

  async function submit() {
    if (!session || !effectiveParentId) return;
    if (proofRequired && !proofFileName) {
      setAlert({
        tone: "warning",
        title: "Justificatif requis",
        description: "Chèque et virement nécessitent un justificatif.",
      });
      return;
    }
    // VAULT §07.01 — structured non-cash field validation (mirrors the
    // backend enforce_payment_proof trigger).
    if (method === "check" && (!checkNumber.trim() || !checkBankName.trim())) {
      setAlert({
        tone: "warning",
        title: "Champs chèque manquants",
        description: "Le numéro de chèque et le nom de la banque sont obligatoires (plan §07.01).",
      });
      return;
    }
    if (method === "transfer" && !transferReference.trim()) {
      setAlert({
        tone: "warning",
        title: "Référence manquante",
        description: "La référence de transaction est obligatoire pour un virement (plan §07.01).",
      });
      return;
    }
    if (singleItemViolation) {
      setAlert({
        tone: "warning",
        title: "Montant insuffisant",
        description: "Ce service nécessite un règlement complet — ajustez le montant au net dû.",
      });
      return;
    }
    setSubmitting(true);
    try {
      // NOTE (double-allocation fix): `collect()` is ATOMIC in both modes —
      // the mock runs the waterfall internally and the Supabase path calls
      // the `collect_and_allocate_payment` RPC. A second explicit
      // `allocatePayment()` call here previously re-allocated the same
      // amount against the NEXT unpaid tranches (mock) or overwrote correct
      // server-side allocations from a stale cache (Supabase), producing
      // ledger inconsistency. Allocation is now left entirely to collect().
      const result = await repos.payments.collect(
        {
          parentId: effectiveParentId,
          studentId: effectiveStudentId,
          amount,
          method,
          category,
          installmentId: context?.targetItemId ?? null,
          proofUrl: proofVaultPath ?? (proofFileName ? `mock://proof/${proofFileName}` : null),
          notes: notes.trim() || null,
          checkNumber: checkNumber.trim() || null,
          checkBankName: checkBankName.trim() || null,
          checkIssueDate: checkIssueDate || null,
          checkClearanceDate: checkClearanceDate || null,
          transferReference: transferReference.trim() || null,
          transferSourceBank: transferSourceBank.trim() || null,
        },
        session.userId,
      );
      if (!result.ok) {
        setAlert({
          tone: "error",
          title: "Échec de l'encaissement",
          description: result.error.userMessage,
        });
        return;
      }
      if (result.value.status === "paid") {
        toast.showSuccess(
          "Paiement encaissé",
          `${formatDzdPlain(result.value.amount)} DZD encaissés. Reçu ${result.value.receiptNumber}. Répartition automatique sur les échéances appliquée.`,
        );
      } else {
        toast.showWarning(
          "Paiement enregistré — en attente",
          `${formatDzdPlain(result.value.amount)} DZD (${PAYMENT_METHOD_LABELS_FR[result.value.method]}). Statut : En attente de compensation bancaire. Reçu ${result.value.receiptNumber}.`,
        );
      }
      // === Generate receipt (DB record + PDF bytes) ===
      const receipt = await repos.payments.generateReceipt(result.value.id, session.userId);
      if (!receipt.ok) {
        toast.showWarning("Paiement encaissé", "La génération du reçu a échoué.");
      }
      // T-579 (the every-detail contract): resolve the fresh payment's REAL
      // allocations through the canonical chain + the family context, then
      // hand them to the receipt PDF (AFFECTATION / COUVERTURE / MODALITÉS /
      // totals) and keep them for the success-stage breakdown card. Failure
      // is non-fatal — the receipt degrades to the pre-T-579 layout.
      let coverage: ReceiptCoverageOptions | undefined;
      try {
        const freshAllocations = await resolvePaymentAllocations(repos, result.value);
        const familyHistory = [
          ...familyPayments.filter((p) => p.id !== result.value.id),
          result.value,
        ];
        coverage = {
          allocations: freshAllocations,
          installments: installments.length > 0 ? installments : undefined,
          familyPayments: familyHistory,
          academicYears: academicYears.length > 0 ? academicYears : undefined,
        };
      } catch {
        coverage = undefined;
      }
      setReceiptCoverage(coverage ?? null);
      // Generate PDF bytes for the Stage 2 preview + download.
      setGeneratingPdf(true);
      try {
        const bytes = await generatePaymentReceiptPdf(
          result.value,
          selectedParent ?? undefined,
          coverage,
        );
        setPdfBytes(bytes);
      } catch (e) {
        // PDF generation failure is non-fatal — the receipt record exists.
        toast.showWarning("Reçu PDF", `Échec de génération PDF: ${String(e)}`);
      } finally {
        setGeneratingPdf(false);
      }
      setReceiptPayment(result.value);
      setStage("success");
      onPaymentCollected?.(result.value);
    } finally {
      setSubmitting(false);
    }
  }

  function downloadReceiptPdf() {
    if (!pdfBytes || !receiptPayment) return;
    downloadPdf(pdfBytes, `${receiptPayment.receiptNumber}.pdf`);
  }

  function shareViaWhatsApp() {
    if (!receiptPayment || !selectedParent) return;
    // E2.5 / S-U5: the canonical WhatsApp handoff — real newlines encode
    // through buildWhatsAppUrl (the hand-rolled %0A literal + the strip-
    // spaces-only phone cleaning kept the leading 0, a silent no-op
    // through the app.tsx interceptor).
    const msg = `Bonjour ${personDisplayName(selectedParent, "")},\n` +
      `Nous accusons réception de votre paiement de ${formatDzdPlain(receiptPayment.amount)} ` +
      `(reçu N° ${receiptPayment.receiptNumber}, ${PAYMENT_METHOD_LABELS_FR[receiptPayment.method]}).\n` +
      `Merci — EL-IMTIYAZ`;
    void openWhatsApp(selectedParent.phone, msg);
  }

  // === Custom footer per stage ===
  // T-219: the form footer now leads with the payer/amount recap (left) and
  // pins the actions (right) — inside the height-capped shell the footer row
  // is always on-screen.
  const footerNode = stage === "form" ? (
    <div className="flex w-full flex-wrap items-center gap-2 justify-between">
      <div className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex min-w-0">
        {selectedParent && (
          <span className="truncate">
            {parentDisplayName(selectedParent)} ·{" "}
            <strong className="text-foreground font-mono">{formatDzdPlain(amount)}</strong> à régler
          </span>
        )}
        {singleItemViolation && (
          <span className="text-status-danger font-medium">Montant incomplet</span>
        )}
      </div>
      <div className="flex items-center gap-2 ml-auto">
        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
          Annuler
        </Button>
        <Button onClick={submit} disabled={!canSubmit || submitting}>
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> Encaissement…
            </>
          ) : (
            <>Encaisser {formatDzd(amount)}</>
          )}
        </Button>
      </div>
    </div>
  ) : (
    <div className="flex w-full flex-wrap items-center gap-2 justify-end">
      <Button variant="outline" onClick={() => onOpenChange(false)}>
        Terminer
      </Button>
      <Button variant="outline" onClick={shareViaWhatsApp} disabled={!pdfBytes}>
        <MessageCircle className="h-4 w-4" /> WhatsApp
      </Button>
      <Button onClick={downloadReceiptPdf} disabled={!pdfBytes}>
        <FileDown className="h-4 w-4" /> Télécharger PDF
      </Button>
    </div>
  );

  // === Mode label for header ===
  const modeLabel =
    mode === "single_item"
      ? "Article / Service unique"
      : mode === "installment_tranche"
        ? "Tranche (engagement annuel)"
        : mode === "consolidated_debt"
          ? "Dette consolidée famille"
          : "Ajustement de compte";

  const itemTitle = context?.lineItems?.[0]?.label
    ?? (mode === "consolidated_debt" ? "Solde familial" : "Paiement comptoir");

  return (
    <UnifiedModal
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      variant="dialog"
      icon={Wallet}
      iconTone="success"
      title={stage === "form" ? `Encaissement — ${modeLabel}` : "Paiement encaissé"}
      description={
        stage === "form"
          ? `${itemTitle} · saisie en temps réel et affectation comptable (plan §07.05)`
          : "Reçu généré — prêt à partager."
      }
      alert={alert}
      onDismissAlert={() => setAlert(null)}
      footer={footerNode}
      hideFooter={false}
    >
      {/* ======================= STAGE 1 — FORM ======================= */}
      {stage === "form" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 lg:gap-5 items-start">
          {/* ============ LEFT COLUMN (7/12) — target, summary, slider ============ */}
          <div className="lg:col-span-7 space-y-4 min-w-0">
            {/* --- Parent & student identification --- */}
            {!selectedParent ? (
              <FormField label="Parent émetteur" required>
                <Input
                  autoFocus
                  value={parentQuery}
                  onChange={(e) => setParentQuery(e.target.value)}
                  placeholder="Rechercher par nom, téléphone, code…"
                />
                {searching && (
                  <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                    <Loader2 className="h-3 w-3 animate-spin" /> Recherche…
                  </p>
                )}
                {parentResults.length > 0 && (
                  <ul className="mt-2 rounded-md border border-border max-h-48 overflow-y-auto">
                    {parentResults.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setFallbackParentId(p.id);
                            setParentQuery("");
                            setParentResults([]);
                          }}
                          className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-accent/5"
                        >
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate">
                              {p.firstName} {p.lastName}
                            </p>
                            <p className="text-[11px] text-muted-foreground font-mono">{p.code}</p>
                          </div>
                          <span className="text-xs text-muted-foreground">{p.phone}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </FormField>
            ) : (
              <div className="rounded-lg border border-border bg-card p-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar className="h-9 w-9 shrink-0">
                    <AvatarFallback className="bg-primary/10 text-primary font-bold text-xs">
                      {selectedParent.firstName[0]}
                      {selectedParent.lastName[0]}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold truncate">
                        {parentDisplayName(selectedParent)}
                      </p>
                      <span className="text-xs font-mono text-muted-foreground bg-muted px-1.5 py-0.5 rounded shrink-0">
                        {selectedParent.code}
                      </span>
                    </div>
                    {context?.studentName ? (
                      <p className="text-xs text-muted-foreground truncate">
                        Élève : <strong>{context.studentName}</strong>
                      </p>
                    ) : effectiveStudentId ? (
                      <p className="text-xs text-muted-foreground truncate">
                        Élève :{" "}
                        {students.find((s) => s.id === effectiveStudentId)?.firstName}{" "}
                        {students.find((s) => s.id === effectiveStudentId)?.lastName}
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground truncate">
                        Tél : {selectedParent.phone ?? "—"}
                      </p>
                    )}
                    <p className="text-[11px] text-muted-foreground italic truncate">{itemTitle}</p>
                  </div>
                </div>
                {!context && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs text-muted-foreground shrink-0"
                    onClick={() => {
                      setFallbackParentId(null);
                      setFallbackStudentId(null);
                      setAmount(0);
                    }}
                  >
                    <X className="h-3.5 w-3.5" /> Changer
                  </Button>
                )}
              </div>
            )}

            {/* --- Optional student picker (fallback mode only) --- */}
            {!context && selectedParent && students.length > 0 && (
              <FormField label="Élève bénéficiaire (optionnel)">
                <select
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  value={effectiveStudentId ?? "__none__"}
                  onChange={(e) => setFallbackStudentId(e.target.value === "__none__" ? null : e.target.value)}
                >
                  <option value="__none__">— Famille complète (non restreint) —</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.firstName} {s.lastName} · {s.code}
                    </option>
                  ))}
                </select>
              </FormField>
            )}

            {/* --- Category (fallback mode only — context drives it otherwise) --- */}
            {!context && selectedParent && (
              <FormField label="Catégorie" required>
                <select
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  value={category ?? ""}
                  onChange={(e) =>
                    setCategory(e.target.value === "" ? null : (e.target.value as PaymentCategory))
                  }
                >
                  {/* ADR-023: the cross-category option — allocate across every
                      open tranche (the counter default). */}
                  <option value="">Multi-services (toutes catégories)</option>
                  {Object.entries(PAYMENT_CATEGORY_LABELS_FR).map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </select>
              </FormField>
            )}

            {/* --- Line-item / tranche summary --- */}
            {selectedParent && sliderTranches.length > 0 && (
              <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-1.5 text-xs">
                <div className="flex justify-between text-muted-foreground">
                  <span>Total brut engagé</span>
                  <span className="font-mono">{formatDzdPlain(totalDue)}</span>
                </div>
                {context?.lineItems?.[0]?.discountAmount ? (
                  <div className="flex justify-between text-status-success">
                    <span>Remises appliquées</span>
                    <span className="font-mono">
                      −{formatDzdPlain(context.lineItems[0].discountAmount)}
                    </span>
                  </div>
                ) : null}
                <div className="flex justify-between font-medium">
                  <span>Net dû</span>
                  <span className="font-mono">{formatDzdPlain(totalDue)}</span>
                </div>
                <div className="flex justify-between text-status-success">
                  <span>Déjà réglé (historique)</span>
                  <span className="font-mono">{formatDzdPlain(alreadyPaid)}</span>
                </div>
                <div className="flex justify-between border-t border-border/60 pt-1 text-sm font-semibold">
                  <span>Reste à payer</span>
                  <span className="font-mono text-status-danger">
                    {formatDzdPlain(totalRemaining)}
                  </span>
                </div>
                {context?.overdueDays ? (
                  <p className="text-[11px] text-status-danger pt-0.5">
                    En retard de {context.overdueDays} jour(s) — fenêtre :{" "}
                    {context.dueWindowLabel ?? "—"}
                  </p>
                ) : null}
              </div>
            )}

            {/* --- T-249: 1-click quick-pay shortcut chips (AI-review Screen 7) ---
                Snap the amount to the exact open tranche balance or the full
                remaining balance — the cashier desk's two most frequent
                actions. T-498 (INV-4): amounts use the canonical remaining
                (due − paid − pending, clamped) — the SAME convention as the
                auto-suggest effect, the single-item minimum and the slider
                snap points (the previous due − paid chips overstated by
                amountPending when an uncleared cheque covered a tranche). */}
            {selectedParent && sliderTranches.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[10px] uppercase font-semibold text-muted-foreground tracking-wider">
                  Raccourcis d'encaissement direct :
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {sliderTranches
                    .filter((t) => installmentRemaining(t) > 0)
                    .slice(0, 2)
                    .map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setAmount(installmentRemaining(t))}
                        className="px-2.5 py-1 text-xs rounded border border-border bg-surface-panel hover:border-primary hover:text-primary transition-colors font-mono"
                      >
                        Payer {t.label} ({formatDzdPlain(installmentRemaining(t))})
                      </button>
                    ))}
                  {totalRemaining > 0 && (
                    <button
                      type="button"
                      onClick={() => setAmount(totalRemaining)}
                      className="px-2.5 py-1 text-xs rounded border border-primary/40 bg-primary/10 text-primary font-semibold hover:bg-primary/20 transition-colors font-mono"
                    >
                      Soldé total ({formatDzdPlain(totalRemaining)})
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* --- Adaptive payment slider --- */}
            {selectedParent && sliderTranches.length > 0 ? (
              <div className="rounded-lg border border-border bg-card p-3.5">
                <PaymentSlider
                  tranches={sliderTranches}
                  value={amount}
                  onChange={setAmount}
                  disabled={submitting}
                  mode={sliderMode}
                  allowPartial={allowPartial}
                />
              </div>
            ) : selectedParent ? (
              <div className="rounded-md border border-status-success/40 bg-status-success/5 p-3 text-xs text-status-success">
                ✓ Aucune tranche impayée pour cette catégorie — le versement sera enregistré
                comme crédit parent (avance).
              </div>
            ) : null}

            {/* --- Waterfall allocation preview --- */}
            {selectedParent && allocationPreview && allocationPreview.allocations.length > 0 && (
              <div className="rounded-md border border-border p-3 space-y-1 text-xs">
                <p className="font-medium text-foreground">
                  Affectation waterfall — {allocationPreview.allocations.length} tranche(s)
                </p>
                <ul className="space-y-0.5">
                  {allocationPreview.allocations.slice(0, 6).map((a) => (
                    <li key={a.installmentId} className="flex justify-between text-muted-foreground">
                      <span className="truncate">
                        {installments.find((i) => i.id === a.installmentId)?.label ?? a.installmentId}
                      </span>
                      <span className="font-mono">{formatDzdPlain(a.allocatedAmount)}</span>
                    </li>
                  ))}
                </ul>
                {overpayingNow && (
                  <p className="text-status-warning pt-0.5">
                    Excédent de {formatDzdPlain(allocationPreview.unallocatedAmount)} — conservé
                    en crédit parent.
                  </p>
                )}
              </div>
            )}

            {/* --- Single-item full-settlement warning --- */}
            {singleItemViolation && sliderTranches[0] && (
              <div className="rounded-md border border-status-warning/40 bg-status-warning/5 p-3 text-xs text-status-warning">
                Ce service nécessite un règlement complet ({formatDzdPlain(
                  installmentRemaining(sliderTranches[0]),
                )}) — le montant sera ajusté.
              </div>
            )}
          </div>

          {/* ============ RIGHT COLUMN (5/12) — method, proof, debt ============ */}
          <div className="lg:col-span-5 space-y-4 min-w-0">
            {/* --- Payment method --- */}
            {selectedParent && (
              <div className="rounded-lg border border-border bg-card p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Mode de règlement *
                  </span>
                  <StatusChip
                    label={PAYMENT_STATUS_LABELS_FR[method === "cash" ? "paid" : "pending"]}
                    tone={method === "cash" ? "success" : "warning"}
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(["cash", "check", "transfer"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMethod(m)}
                      className={`h-9 rounded-md border text-xs font-medium transition-colors ${
                        method === m
                          ? "border-primary bg-primary/10 text-primary ring-1 ring-primary/40 font-semibold"
                          : "border-border hover:border-primary/40 bg-background text-muted-foreground"
                      }`}
                    >
                      {PAYMENT_METHOD_LABELS_FR[m]}
                    </button>
                  ))}
                </div>

                {/* --- T-249: cashier change-return calculator (Espèces only) ---
                    "Montant remis" → "Monnaie à rendre". Kills mental-math
                    errors at the counter; pure UI state, no contract change. */}
                {method === "cash" && amount > 0 && (
                  <div className="rounded-lg border border-border/80 bg-surface-elevated/40 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-foreground">Calculateur de monnaie</span>
                      <span className="text-[10px] text-muted-foreground">Comptoir Espèces</span>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <FormField label="Montant remis par le parent">
                        <Input
                          type="number"
                          min={0}
                          placeholder="Ex : 70000"
                          className="h-8 font-mono text-xs"
                          value={givenCash > 0 ? String(givenCash) : ""}
                          onChange={(e) => setGivenCash(Math.max(0, Number(e.target.value) || 0))}
                        />
                      </FormField>
                      <div>
                        <label className="text-[10px] uppercase text-muted-foreground block mb-1">
                          Monnaie à rendre
                        </label>
                        <div
                          className={
                            "h-8 px-2 rounded border flex items-center font-mono font-bold text-xs break-words " +
                            (givenCash > amount
                              ? "border-status-success/40 bg-status-success/10 text-status-success"
                              : givenCash > 0 && givenCash < amount
                                ? "border-status-warning/40 bg-status-warning/10 text-status-warning"
                                : "border-border bg-muted/20 text-muted-foreground")
                          }
                        >
                          {givenCash <= 0
                            ? "—"
                            : givenCash >= amount
                              ? `${formatDzdPlain(givenCash - amount)} DZD`
                              : `Manque ${formatDzdPlain(amount - givenCash)} DZD`}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* --- Structured check fields (vault §07.01) --- */}
                {method === "check" && (
                  <div className="space-y-2 pt-2 border-t border-border">
                    <p className="text-xs font-semibold text-foreground">
                      Détails du chèque <span className="text-status-danger">*</span>
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <FormField label="N° de chèque" required error={!checkNumber.trim() ? "Obligatoire" : undefined}>
                        <Input
                          value={checkNumber}
                          onChange={(e) => setCheckNumber(e.target.value)}
                          placeholder="ex. 004512"
                          className="h-8 text-xs font-mono"
                        />
                      </FormField>
                      <FormField label="Banque" required error={!checkBankName.trim() ? "Obligatoire" : undefined}>
                        <Input
                          value={checkBankName}
                          onChange={(e) => setCheckBankName(e.target.value)}
                          placeholder="ex. BNA, CPA, BDL"
                          className="h-8 text-xs"
                        />
                      </FormField>
                      <FormField label="Date d'émission">
                        <Input
                          type="date"
                          value={checkIssueDate}
                          onChange={(e) => setCheckIssueDate(e.target.value)}
                          className="h-8 text-xs"
                        />
                      </FormField>
                      <FormField label="Échéance / compensation">
                        <Input
                          type="date"
                          value={checkClearanceDate}
                          onChange={(e) => setCheckClearanceDate(e.target.value)}
                          className="h-8 text-xs"
                        />
                      </FormField>
                    </div>
                  </div>
                )}

                {/* --- Structured wire fields (vault §07.01) --- */}
                {method === "transfer" && (
                  <div className="space-y-2 pt-2 border-t border-border">
                    <p className="text-xs font-semibold text-foreground">
                      Coordonnées du virement <span className="text-status-danger">*</span>
                    </p>
                    <div className="grid grid-cols-1 gap-2">
                      <FormField label="Référence de transaction" required error={!transferReference.trim() ? "Obligatoire" : undefined}>
                        <Input
                          value={transferReference}
                          onChange={(e) => setTransferReference(e.target.value)}
                          placeholder="ex. VIR-2026-00871"
                          className="h-8 text-xs font-mono"
                        />
                      </FormField>
                      <FormField label="Banque émettrice">
                        <Input
                          value={transferSourceBank}
                          onChange={(e) => setTransferSourceBank(e.target.value)}
                          placeholder="ex. CPA"
                          className="h-8 text-xs"
                        />
                      </FormField>
                    </div>
                  </div>
                )}

                {/* --- Proof capture (mandatory for check/transfer) --- */}
                {proofRequired && (
                  <div className="pt-2 border-t border-border">
                    <FormField
                      label="Justificatif (scan)"
                      required
                      error={
                        !proofFileName
                          ? "Obligatoire pour chèque et virement"
                          : proofVaultPath
                            ? undefined
                            : "Téléversement en cours…"
                      }
                      hint="Coffre privé — URL signée (5 min)"
                    >
                      <label className="flex items-center gap-2 rounded-md border border-dashed border-border p-2.5 cursor-pointer hover:bg-accent/5">
                        <Upload className="h-4 w-4 text-muted-foreground shrink-0" />
                        <span className="text-xs text-muted-foreground truncate">
                          {proofUploading
                            ? "Téléversement vers le coffre privé…"
                            : proofFileName ?? "Téléverser un justificatif (image/PDF)"}
                        </span>
                        <input
                          type="file"
                          accept="image/*,.pdf"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            void handleProofFileSelected(f ?? null);
                          }}
                        />
                      </label>
                      {proofFileName && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="mt-1 text-xs"
                          onClick={() => {
                            setProofFileName(null);
                            setProofVaultPath(null);
                          }}
                        >
                          Retirer
                        </Button>
                      )}
                    </FormField>
                  </div>
                )}

                {/* --- Notes --- */}
                <FormField label="Notes / Remarques" hint="Obligatoires pour chèque/virement en attente">
                  <Input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={
                      method !== "cash"
                        ? "Chèque en attente de compensation"
                        : "Notes internes (optionnel)"
                    }
                    className="h-8 text-xs"
                  />
                </FormField>
              </div>
            )}

            {/* --- Unified debt meter --- */}
            {selectedParent && (
              <DebtMeter
                totalDue={totalDue}
                alreadyPaid={alreadyPaid}
                payingNow={amount}
                currentTrancheLabel={focusedTrancheLabel}
                unallocatedCredit={bankedCredit}
                statusNote={
                  allocationPreview && allocationPreview.allocations.length > 0
                    ? `Affectation automatique chronologique à ${allocationPreview.allocations.length} tranche(s).`
                    : overpayingNow
                      ? "Paiement supérieur aux échéances : excédent conservé en crédit parent (avance)."
                      : null
                }
              />
            )}

            {/* --- Status preview --- */}
            <div className="rounded-md border border-border p-3 space-y-1 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">Statut initial</span>
                <StatusChip
                  label={PAYMENT_STATUS_LABELS_FR[method === "cash" ? "paid" : "pending"]}
                  tone={method === "cash" ? "success" : "warning"}
                />
              </div>
              <p className="text-[11px] text-muted-foreground leading-snug">
                {method === "cash"
                  ? "Espèces → statut Payé immédiatement."
                  : "Chèque/Virement → statut En attente jusqu'à compensation bancaire."}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ======================= STAGE 2 — RECEIPT ======================= */}
      {stage === "success" && receiptPayment && (
        <div className="space-y-4">
          <div className="rounded-lg border border-status-success/40 bg-status-success/5 p-4 space-y-3">
            <div className="flex items-center gap-2 text-status-success font-medium text-base">
              <CheckCircle2 className="h-5 w-5" />
              Paiement encaissé avec succès
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2 text-sm">
              <div className="flex justify-between border-b border-border/40 pb-1">
                <span className="text-muted-foreground">Émetteur (famille)</span>
                <span className="font-semibold truncate ml-3">
                  {selectedParent ? parentDisplayName(selectedParent) : "—"}
                </span>
              </div>
              <div className="flex justify-between border-b border-border/40 pb-1">
                <span className="text-muted-foreground">Reçu</span>
                <span className="font-mono font-semibold">{receiptPayment.receiptNumber}</span>
              </div>
              <div className="flex justify-between border-b border-border/40 pb-1">
                <span className="text-muted-foreground">Montant</span>
                <span className="font-mono font-bold text-base text-status-success">
                  {formatDzd(receiptPayment.amount)}
                </span>
              </div>
              <div className="flex justify-between border-b border-border/40 pb-1">
                <span className="text-muted-foreground">Méthode</span>
                <span>{PAYMENT_METHOD_LABELS_FR[receiptPayment.method]}</span>
              </div>
              <div className="flex justify-between border-b border-border/40 pb-1">
                <span className="text-muted-foreground">Catégorie</span>
                <span>{paymentCategoryLabelFr(receiptPayment.category)}</span>
              </div>
              <div className="flex justify-between border-b border-border/40 pb-1">
                <span className="text-muted-foreground">Date &amp; heure</span>
                <span className="font-medium">{formatDateTime(receiptPayment.collectedAt)}</span>
              </div>
              {receiptPayment.collectedBy && (
                <div className="flex justify-between border-b border-border/40 pb-1">
                  <span className="text-muted-foreground">Encaissé par</span>
                  <TooltipHint content={`Référence de l’agent : ${receiptPayment.collectedBy}`}>
                    <span tabIndex={0} className="text-xs">{receiptPayment.collectedBy === session?.userId ? session.displayName : "Agent non répertorié"}</span>
                  </TooltipHint>
                </div>
              )}
              <div className="flex justify-between border-b border-border/40 pb-1">
                <span className="text-muted-foreground">Statut</span>
                <StatusChip
                  label={PAYMENT_STATUS_LABELS_FR[receiptPayment.status]}
                  tone={receiptPayment.status === "paid" ? "success" : "warning"}
                />
              </div>
            </div>
          </div>

          {/* T-579: the every-detail coverage card — the same lines the
              receipt PDF draws (ONE builder, every surface). The card fetches
              its allocations through the shared canonical chain; the family
              context enables the SITUATION DE LA FAMILLE totals. */}
          <PaymentBreakdownCard
            payment={receiptPayment}
            installments={receiptCoverage?.installments}
            familyPayments={receiptCoverage?.familyPayments}
            academicYears={receiptCoverage?.academicYears}
          />

          {/* PDF preview indicator */}
          <div className="rounded-lg border border-border p-3 flex items-center gap-3">
            {generatingPdf ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                <span className="text-sm text-muted-foreground">Génération du PDF…</span>
              </>
            ) : pdfBytes ? (
              <>
                <FileDown className="h-4 w-4 text-status-success" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">Reçu PDF prêt</p>
                  <p className="text-[11px] text-muted-foreground">
                    {receiptPayment.receiptNumber}.pdf · {Math.ceil(pdfBytes.length / 1024)} Ko
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={downloadReceiptPdf}>
                  <FileDown className="h-3.5 w-3.5 mr-1" /> Télécharger
                </Button>
              </>
            ) : (
              <>
                <Share2 className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm text-muted-foreground">
                  PDF non généré (utilisez WhatsApp pour partager)
                </span>
              </>
            )}
          </div>

          <p className="text-[11px] text-muted-foreground text-center">
            Le reçu PDF reste disponible dans l'onglet Reçus. Date d'émission :{" "}
            {formatDate(receiptPayment.collectedAt)}.
          </p>
        </div>
      )}
    </UnifiedModal>
  );
}
