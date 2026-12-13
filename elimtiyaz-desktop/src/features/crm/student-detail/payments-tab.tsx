/**
 * Tab 4 — Paiements (individual share + family balance + payment breakdown).
 *
 * Extracted from `student-detail-drawer.tsx` (iteration 6-a). Behavior
 * preserved exactly — only file location + import paths changed.
 *
 * BULK IMPORT FIX (round 2): Now uses the PaymentBreakdownCard component
 * to show what each payment covers (Education: 250,000, Transport: 50,000,
 * etc.) and any overpayment with remark. The old single-line display
 * showed only the amount without explanation.
 *
 * Epic 6.3 (this revision): added "Enregistrer un paiement pour l’élève" button that opens
 * `UnifiedPaymentModal` in `installment_tranche` mode scoped to this student.
 */
import { displayParentCredit } from "../../../domain/calc/ledger/balance";
import { useState } from "react";
import { ArrowRight, Wallet } from "lucide-react";
import { useRepositories } from "../../../app/providers/repository-provider";
import { useObservable } from "../../../shared/hooks/use-observable";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "../../../shared/ui/card";
import { Button } from "../../../shared/ui/button";
import { StatusChip } from "../../../shared/ui/status-chip";
import { formatDzdPlain } from "../../../core/format/currency";
import { formatRelative } from "../../../core/format/date";
import {
  PAYMENT_METHOD_LABELS_FR,
  PAYMENT_STATUS_LABELS_FR,
  PAYMENT_CATEGORY_LABELS_FR,
  // TIER 4 FIX (bypass #1) — canonical helpers from `domain/calc/payment`
  // (re-exported via `domain/model/payment` for backward compat).
  // T-103: `installmentRemaining` — INV-4-family per-tranche remaining
  // (due − paid − pending); the inline `Math.max(0, amountDue - amountPaid)`
  // diverged from the canonical rule (DATA-008).
  sumPaidPaymentsAsOf,
  sumFutureRecordedPaidPayments,
  installmentRemaining,
  isInstallmentOverdue,
  totalOutstanding,
  type PaymentNavigationContext,
  buildFamilyCollectContext,
} from "../../../domain/model/payment";
import { parentDisplayName } from "../../../domain/model/parent";
import { UnifiedPaymentModal } from "../../financials/unified-payment-modal";
import { PaymentBreakdownCard } from "../../financials/payment-breakdown-card";
import { TooltipHint } from "../../../shared/ui/tooltip";

export function PaymentsTab({
  studentId,
  onOpenParent,
}: {
  studentId: string;
  onOpenParent?: (parentId: string) => void;
}) {
  const repos = useRepositories();
  const student = useObservable(() => repos.students.observeById(studentId), [studentId]);
  const parents = useObservable(() => repos.parents.observe(), []);
  const payments = useObservable(() => repos.payments.observeByStudent(studentId), [studentId]);
  const installments = useObservable(() => repos.installments.observeByStudent(studentId), [studentId]);
  const familyProfile = useObservable(
    () => repos.debt.observeParentProfile(student?.parentId ?? ""),
    [student?.parentId],
  );
  // === Epic 6.3 — UnifiedPaymentModal trigger ===
  const [collectOpen, setCollectOpen] = useState(false);

  if (!student) return null;

  // TIER 4 FIX (bypass #1) — delegate to canonical helpers from
  // `domain/calc/payment` instead of inline `filter + reduce` over raw
  // payment / installment rows. The canonical `sumPaidPaymentsAsOf` filters
  // by `status === "paid"` AND applies the canonical ledger replay's OWN
  // date cutoff (T-517/BUSINESS-111, T-523): the dossier displays this
  // figure BESIDE the family's as-of outstanding (familyProfile), so both
  // must read the SAME payment population — the all-dates sum counted the
  // T-502 future-anchored import payments while the as-of replay did not
  // (the same contradiction class as the Family Account modal).
  // `individualFutureRecorded` carries the future-period split — surfaced
  // as its own labelled note, never counted as collected-to-date (§15.95a).
  const individualPaid = sumPaidPaymentsAsOf(payments);
  const individualFutureRecorded = sumFutureRecordedPaidPayments(payments);
  // `individualPending` is a UI-only metric: the sum of uncleared
  // checks / transfers awaiting compensation. There is no canonical
  // helper for it because the canonical rule only defines
  // "revenue = Σ cleared payments". The reconciler's
  // `crossCheckClearedBalance` already verifies this sum equals the
  // ledger's pending-payment credits, so the inline sum is acceptable.
  const individualPending = payments.filter((p) => p.status === "pending").reduce((s, p) => s + p.amount, 0);
  const unpaidInstallments = installments.filter((i) => i.status !== "paid");
  const individualOutstanding = totalOutstanding(unpaidInstallments);
  const familyOutstanding = familyProfile?.totalOutstanding ?? 0;
  const familyOverdue = familyProfile?.overdueAmount ?? 0;

  // Build the navigation context for "Enregistrer un paiement pour l’élève" — scoped to
  // this student's unpaid installments only. T-578 (BUG-046): the ONE
  // builder — the modal derives the strip from the REAL installments
  // stream, student-scoped through context.studentId.
  const parent = parents.find((p) => p.id === student.parentId);
  const collectContext = unpaidInstallments.length > 0
    ? buildFamilyCollectContext(student.parentId, {
        parentName: parent ? parentDisplayName(parent) : undefined,
        parentCode: parent?.code,
        studentId: student.id,
        studentName: `${student.firstName} ${student.lastName}`,
        presetAmount: individualOutstanding,
        allowPartial: true,
        originRoute: "crm.student_drawer.payments",
      })
    : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Part individuelle</p>
            <p className="text-xl font-mono font-bold text-status-success mt-1">{formatDzdPlain(individualPaid)}</p>
            <p className="text-[10px] text-muted-foreground mt-1">Encaissé à ce jour (payé)</p>
            {individualFutureRecorded > 0 && (
              <TooltipHint content="Paiements importés du classeur et datés à la période officielle de leur tranche. Ils ne sont pas comptés comme encaissés à ce jour ; ils entreront dans l'encaissé au fil de leurs échéances."><p
                className="text-[10px] text-primary mt-1"
                data-testid="individual-future-recorded-note"
              >
                + {formatDzdPlain(individualFutureRecorded)} enregistrés à échéance future (non encaissés à ce jour)
              </p></TooltipHint>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">En attente</p>
            <p className="text-xl font-mono font-bold text-status-warning mt-1">{formatDzdPlain(individualPending)}</p>
            <p className="text-[10px] text-muted-foreground mt-1">Chèques / virements à compenser</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Reste à payer de l’élève</p>
            <p className="text-xl font-mono font-bold text-status-danger mt-1">{formatDzdPlain(individualOutstanding)}</p>
            <p className="text-[10px] text-muted-foreground mt-1">Sur les tranches affectées à cet élève</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              {familyOutstanding < 0 ? "Crédit parent" : "Reste à payer de la famille"}
            </p>
            <p className="text-xl font-mono font-bold text-foreground mt-1">{familyProfile ? formatDzdPlain(familyOutstanding < 0
              ? displayParentCredit(familyOutstanding, familyProfile.totalUnallocatedCredit ?? 0)
              : familyOutstanding) : "—"}</p>
            <p className="text-[10px] text-muted-foreground mt-1">
              En retard : {formatDzdPlain(familyOverdue)} — voir le parent
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-sm">Historique des paiements</CardTitle>
            <CardDescription>
              {payments.length} paiement(s) · cliquez pour voir le détail de ce que couvre chaque paiement
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {/* Epic 6.3 — Enregistrer un paiement pour l’élève → UnifiedPaymentModal (installment_tranche) */}
            <Button
              size="sm"
              variant="default"
              onClick={() => setCollectOpen(true)}
              disabled={individualOutstanding <= 0}
            >
              <Wallet className="h-3.5 w-3.5" /> Enregistrer un paiement pour l’élève
            </Button>
            {student && onOpenParent && (
              <Button size="sm" variant="outline" onClick={() => onOpenParent(student.parentId)}>
                Profil financier famille <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {payments.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">
              Aucun paiement affecté à cet élève.
            </p>
          ) : (
            /* PAYMENT BREAKDOWN: Show each payment with its breakdown card
               instead of the old single-line display. This makes it clear
               what each payment covers (Education, Transport, etc.) and
               any overpayment with remark. */
            <div className="space-y-3">
              {payments.slice(0, 20).map((p) => (
                <PaymentBreakdownCard key={p.id} payment={p} />
              ))}
              {payments.length > 20 && (
                <p className="text-xs text-muted-foreground text-center pt-2">
                  + {payments.length - 20} paiement(s) précédent(s)…
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Epic 6.3 — UnifiedPaymentModal scoped to this student's installments */}
      <UnifiedPaymentModal
        open={collectOpen}
        onOpenChange={setCollectOpen}
        context={collectContext}
      />
    </div>
  );
}
