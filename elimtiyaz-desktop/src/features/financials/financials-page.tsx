import { receiptLabel } from "./receipt-label";
// ============================================================================
// FILE: elimtiyaz-desktop/src/features/financials/financials-page.tsx
// ============================================================================
/**
 * Financials hub — Hub 4. Plan §07.
 *
 * Tabs: Paiements / Tranches / Reste à payer / Dépenses / Reçus / Diagnostic.
 *
 * Fully integrated with the global Person Navigation System:
 *   - Parent and student names are interactive across all financial tables.
 *   - Contextual three-dot menus (ParentActionsMenu & StudentActionsMenu)
 *     allow immediate cross-module jumps without manual re-searching.
 *   - Full drawer support for payments, expenses, and family accounts.
 */

import { fr } from "@/i18n/fr";
import { useState, useMemo, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import {
  Plus,
  Wallet,
  TrendingUp,
  AlertTriangle,
  Receipt,
  FileText,
  CreditCard,
  CalendarClock,
  AlertCircle,
  Send,
  FileCheck,
  Bell,
  Lock,
  Brain,
  Hourglass,
} from "lucide-react";
import { useRepositories } from "../../app/providers/repository-provider";
import { useAuth } from "../../app/providers/auth-provider";
import { useToast } from "../../app/providers/toast-provider";
import { useObservable } from "../../shared/hooks/use-observable";
import {
  observeSeedHealth,
  type SeedHealthEntry,
} from "../../infrastructure/supabase/repositories/supabase-shared-repositories";
import { formatDzd } from "../../core/format/currency";
import { formatRelative, formatDateTime } from "../../core/format/date";
import type { Student } from "../../domain/model/student";
import { type Parent, parentDisplayName } from "../../domain/model/parent";

import {
  PAYMENT_METHOD_LABELS_FR,
  PAYMENT_STATUS_LABELS_FR,
  PAYMENT_CATEGORY_LABELS_FR,
  paymentCategoryLabelFr,
  AGING_BUCKET_LABELS_FR,
  sumPaidPayments,
  monthlyRevenue,
  buildFamilyCollectContext,
  type Payment,
} from "../../domain/model/payment";
import {
  EXPENSE_STATUS_LABELS_FR,
  EXPENSE_CATEGORY_LABELS_FR,
  type Expense,
} from "../../domain/model/expense";
import { Permission } from "../../core/rbac/permissions";
import { PageHeader } from "../../shared/layout/page-header";
import { KpiCard } from "../../shared/ui/kpi-card";
import { StatusChip } from "../../shared/ui/status-chip";
import { Card, CardContent } from "../../shared/ui/card";
import { PageTabs, PageTabList, PageTab, PageTabContent } from "../../shared/layout/page-tabs";
import { Button } from "../../shared/ui/button";
import { ConfirmModal } from "../../shared/ui/unified-modal/confirm-modal";
import { DataTable, type DataTableColumn, type DataTableAction } from "../../shared/ui/data-table";
import { CounterPaymentModal } from "./counter-payment-modal";
import { UnifiedPaymentModal } from "./unified-payment-modal";
// T-466 (DEBT-102): the manual-debt creation modal (the Créances tab's
// global entry point — the family-picker flow).
import { ManualDebtModal } from "./manual-debt-modal";
import { ExpenseSubmitModal } from "./expense-submit-modal";
import { ExpenseDetailDrawer } from "./expense-detail-drawer";
import { InstallmentScheduleTab } from "./installment-schedule-tab";
import { ReceiptsTab } from "./receipts-tab";
import { PaymentDetailDrawer } from "./payment-detail-drawer";
import { DebtAgingTab } from "./debt-aging-tab";
import {
  evaluateFamilyFinancialDiagnoses,
  computeCrossServicePerformance,
  computeTreasuryHealth,
} from "../../domain/calc/payment/financial-query-engine";
import { FinancialQueryConsole } from "./financial-query-console";
// T-511 (AUDIT-506, issue #30): the read-only Webhook & Ledger Traceability
// audit — a §15.53a analytical consumer over the page's existing streams.
import { WebhookDiagnosticsCard } from "./webhook-diagnostics-card";
// T-638 (FIN-115 / ADR-038): the conflict-findings review lifecycle —
// the page owns the repository/auth/toast wiring (the card stays a pure
// props consumer per the T-511 census pin).
import {
  PAYMENT_CONFLICT_RESOLUTION_LABELS_FR,
  paymentConflictEvidenceHash,
  type PaymentConflictResolution,
} from "../../domain/repository/payment-conflict-review-repository";
import type {
  WebhookDiagnosticFinding,
  WebhookDiagnosticsPricingConfig,
} from "../../domain/calc/payment/webhook-diagnostics";
import { CrossServiceMatrix } from "./cross-service-matrix";
import { CashFlowRadar } from "./cash-flow-radar";
import { PayrollFundingCard } from "./payroll-funding-card";
import { computePayrollForecast } from "../../domain/calc/payroll/payroll-forecast";
import { overdueAmount } from "../../domain/calc/payment/queries";
import { usePersonNavigation } from "../../shared/navigation/person-navigation-context";
import { ParentActionsMenu } from "../../shared/ui/parent-actions-menu";
// E2.5 / S-U5: the no-phone WhatsApp share builder.
import { buildWhatsAppShareUrl } from "../../shared/utils/contact-actions";
import { StudentActionsMenu } from "../../shared/ui/student-actions-menu";
import { TooltipHint } from "../../shared/ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../shared/ui/select";

type FinanceTab =
  | "payments"
  | "installments"
  | "debt"
  | "debt-aging"
  | "expenses"
  | "receipts"
  | "diagnostic";

const FINANCIAL_SEED_SOURCES = [
  "payments",
  "installments",
  "ledger",
  "debtSummary",
  "allocations",
] as const;

const SEED_SOURCE_LABELS_FR: Record<string, string> = {
  payments: "paiements",
  installments: "tranches",
  ledger: "grand livre",
  debtSummary: "reste à payer",
  allocations: "ventilations",
};

export function FinancialsPage() {
  const { t } = useTranslation();
  const repos = useRepositories();
  const { session } = useAuth();
  // T-638: the review-decision feedback (the handler below).
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const { openParent, openStudent } = usePersonNavigation();

  const payments = useObservable(() => repos.payments.observe(), []);
  // T-638: the persisted conflict-review decisions (the card's suppression input).
  const conflictReviews = useObservable(() => repos.paymentConflictReviews.observe(), []);

  /**
   * T-638: persist a conflict-finding review decision. The decision NEVER
   * touches a financial record — it records the worker's judgment (with
   * its evidence fingerprint) and writes the matching audit-log entry; the
   * actual correction, when one is needed, rides the payment drawer's
   * existing authorized workflows (refund/void — never a delete).
   */
  const handleResolveConflictFinding = useCallback(
    async (
      finding: WebhookDiagnosticFinding,
      resolution: PaymentConflictResolution,
      note: string,
    ) => {
      if (!session) return false;
      const paymentIds = finding.sourceRefs
        .map((r) => /^payments:(.+)$/.exec(r)?.[1] ?? null)
        .filter((x): x is string => x !== null);
      const evidenceHash = paymentConflictEvidenceHash({
        id: finding.id,
        amount: finding.amount,
        sourceRefs: finding.sourceRefs,
        evidence: finding.evidence.map((e) => ({ label: e.label, value: e.value })),
      });
      const saved = await repos.paymentConflictReviews.saveReview({
        tenantId: session.tenantId ?? "default",
        findingKey: finding.id,
        origin: "auditor",
        conflictClass: finding.category,
        resolution,
        evidenceHash,
        paymentIds,
        note: note.trim() || null,
        resolvedBy: session.userId,
        resolvedByName: session.displayName,
      });
      if (!saved.ok) {
        toast.showError(
          "Décision non enregistrée",
          "Vos choix sont conservés. Réessayez dans un instant.",
        );
        return false;
      }
      try {
        await repos.audit.log({
          action: "payment.conflict_review",
          entityType: "payment_conflict_finding",
          entityId: finding.id,
          actorId: session.userId,
          actorName: session.displayName,
          tenantId: session.tenantId ?? "default",
          diff: {
            after: {
              resolution,
              note: note.trim() || null,
              paymentIds,
              evidenceHash: saved.value.evidenceHash,
            },
          },
          note: `${PAYMENT_CONFLICT_RESOLUTION_LABELS_FR[resolution]} — ${finding.title}`,
        });
      } catch (auditErr) {
        console.warn("[FinancialsPage] conflict-review audit log failed:", auditErr);
      }
      toast.showSuccess(
        "Décision enregistrée",
        PAYMENT_CONFLICT_RESOLUTION_LABELS_FR[resolution],
      );
      return true;
    },
    [repos, session, toast],
  );
  const expenses = useObservable(() => repos.expenses.observe(), []);
  const debtSummary = useObservable(() => repos.debt.observeSummary(), []);
  const parents = useObservable(() => repos.parents.observe(), []);
  const students = useObservable(() => repos.students.observe(), []);
  const installments = useObservable(() => repos.installments.observe(), []);
  const ledgerEntries = useObservable(() => repos.ledger.observe(), []);
  const paymentAllocations = useObservable(
    () =>
      repos.payments.observeAllocations?.() ?? {
        subscribe: () => () => {},
        get: () => [],
      },
    [],
  );
  // T-529 (AUDIT-510): the ACTIVE configured price catalog — feeds the
  // « Diagnostic Webhooks » card's configured-price compliance checks
  // (repos.pricing.observe() is the ACTIVE config per ADR-025; the engine
  // degrades honestly to ONE unverified coverage finding when absent).
  const pricingConfig = useObservable(() => repos.pricing.observe(), []);
  // T-587 (§16.1.2): the academic-year windows (the INV-18a attribution
  // input) + the PER-YEAR price catalogs — each year's rows are audited
  // against THAT year's own configuration (listConfigs + readForYear, the
  // same one-fetch pattern the debt-aging year history applies; failures
  // degrade to the documented matrix fallback, never a fabricated config).
  const academicYearsRaw = useObservable(() => repos.academicYears.observeAll(), []);
  const academicYears = useMemo(
    () =>
      (academicYearsRaw ?? []).map((y) => ({
        code: y.code,
        startDate: y.startDate,
        endDate: y.endDate,
        id: y.id,
      })),
    [academicYearsRaw],
  );
  const [yearPricingConfigs, setYearPricingConfigs] = useState<
    Record<string, WebhookDiagnosticsPricingConfig>
  >({});
  useEffect(() => {
    let cancelled = false;
    repos.pricing
      .listConfigs()
      .then((result) => {
        if (!result.ok || cancelled) return;
        return Promise.all(
          result.value.map((summary) =>
            repos.pricing
              .readForYear(summary.academicYearId)
              .then((yearResult) =>
                yearResult.ok ? { code: summary.academicYearCode, config: yearResult.value } : null,
              )
              .catch(() => null),
          ),
        );
      })
      .then((pairs) => {
        if (cancelled || !pairs) return;
        const map: Record<string, WebhookDiagnosticsPricingConfig> = {};
        for (const pair of pairs) {
          if (pair) map[pair.code] = pair.config;
        }
        setYearPricingConfigs(map);
      })
      .catch(() => {
        /* honest degradation: the documented matrix fallback per year */
      });
    return () => {
      cancelled = true;
    };
  }, [repos.pricing]);
  const payrollPersonnel = useObservable(
    () =>
      repos.personnel?.observe?.() ?? {
        subscribe: () => () => {},
        get: () => [],
      },
    [],
  );
  // Reuse the loaded staff directory; preserve historical/inactive attribution.
  const collectorNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const person of payrollPersonnel) {
      const name = `${person.firstName} ${person.lastName}`.trim();
      if (name) {
        names.set(person.id, name);
        if (person.userId) names.set(person.userId, name);
      }
    }
    if (session?.displayName) names.set(session.userId, session.displayName);
    return names;
  }, [payrollPersonnel, session?.userId, session?.displayName]);
  const salaryPayments = useObservable(
    () =>
      repos.personnel?.observeSalaryPayments?.() ?? {
        subscribe: () => () => {},
        get: () => [],
      },
    [],
  );

  // A diagnostic jump is a view of the existing payments table. Any
  // ordinary tab selection clears the exact-ID filter.
  const [view, setTab] = useState<FinanceTab | { paymentId: string }>("payments");
  const tab = typeof view === "string" ? view : "payments";
  const auditPaymentId = typeof view === "string" ? null : view.paymentId;
  const [paymentOpen, setPaymentOpen] = useState(false);
  const seedHealth = useObservable(() => observeSeedHealth(), []);
  const degradedFinancialSeeds = seedHealth.filter(
    (h: SeedHealthEntry) =>
      h.state === "degraded" &&
      (FINANCIAL_SEED_SOURCES as readonly string[]).includes(h.source),
  );
  const isSeedDegraded = (source: string): boolean =>
    seedHealth.some((h: SeedHealthEntry) => h.source === source && h.state === "degraded");
  const paymentsKnown = !isSeedDegraded("payments") || payments.length > 0;
  const debtSummaryKnown = !isSeedDegraded("debtSummary") || debtSummary.length > 0;
  const [retryingSeeds, setRetryingSeeds] = useState(false);

  const retryDegradedSeeds = async () => {
    setRetryingSeeds(true);
    try {
      await Promise.all([
        repos.payments.refresh?.(),
        repos.installments.refresh?.(),
        repos.ledger.refresh?.(),
        repos.debt.refreshSummary?.(),
      ]);
    } finally {
      setRetryingSeeds(false);
    }
  };

  const [diagnosticCollect, setDiagnosticCollect] = useState<{ parentId: string; amount: number } | null>(null);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [expenseDetailId, setExpenseDetailId] = useState<string | null>(null);
  const [paymentDetailId, setPaymentDetailId] = useState<string | null>(null);
  const [installmentCategoryFilter, setInstallmentCategoryFilter] = useState<string | null>(null);
  const [installmentFamilyFilter, setInstallmentFamilyFilter] = useState<string | null>(null);

  useEffect(() => {
    const paymentId = searchParams.get("paymentId");
    const expenseId = searchParams.get("expenseId");
    const installmentId = searchParams.get("installmentId");
    const tabParam = searchParams.get("tab");
    const familyId = searchParams.get("familyId");

    if (paymentId) {
      setTab("payments");
      setPaymentDetailId(paymentId);
    }
    if (expenseId) {
      setTab("expenses");
      setExpenseDetailId(expenseId);
    }
    if (installmentId) {
      setTab("installments");
    }
    if (familyId) {
      setTab("installments");
      setInstallmentFamilyFilter(familyId);
    }
    if (
      tabParam === "payments" ||
      tabParam === "installments" ||
      tabParam === "debt" ||
      tabParam === "debt-aging" ||
      tabParam === "expenses" ||
      tabParam === "receipts" ||
      tabParam === "diagnostic"
    ) {
      setTab(tabParam);
    }
    if (paymentId || expenseId || installmentId || tabParam || familyId) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete("paymentId");
          next.delete("expenseId");
          next.delete("installmentId");
          next.delete("familyId");
          next.delete("tab");
          return next;
        },
        { replace: true },
      );
    }
  }, [searchParams, setSearchParams]);

  const validatedPaymentsTotal = sumPaidPayments(payments);
  const pendingExpenses = expenses.filter((e) => e.status === "submitted").length;
  const outstandingTotal = debtSummary.reduce((s, d) => s + d.outstandingAmount, 0);
  // T-498 (DATA-025 family): "Dont en retard" is the PAST-DUE
  // amount — the canonical per-row basis (overdueAmount: Σ INV-4 remaining
  // over isInstallmentOverdue rows — due date strictly past), NOT the
  // family-level outstanding of families whose oldest row is late (the
  // previous basis reported a family's not-yet-due T2/T3 tranches as
  // "échues"). The installments stream is the same canonical §15 basis
  // the wave/triage cards consume — one formula, every surface.
  const pastDueDebt = overdueAmount(installments);
  const monthlyRev = monthlyRevenue(payments);

  const financialDiagnoses = useMemo(() => {
    return evaluateFamilyFinancialDiagnoses({
      parents,
      students,
      installments,
      payments,
      ledgerEntries,
      debtSummaries: debtSummary,
    });
  }, [parents, students, installments, payments, ledgerEntries, debtSummary]);

  // A diagnostic drill-down keeps its hidden panel alive during payment review.
  const diagnosticsMounted = tab === "diagnostic" || auditPaymentId !== null;
  const servicePerformance = useMemo(() => {
    if (!diagnosticsMounted) return [];
    return computeCrossServicePerformance({
      installments,
      payments,
      allocations: paymentAllocations,
    });
  }, [diagnosticsMounted, installments, payments, paymentAllocations]);

  const payrollForecast = useMemo(
    () => diagnosticsMounted ? computePayrollForecast({
        personnel: payrollPersonnel,
        salaryPayments,
        now: new Date(),
      }) : null,
    [diagnosticsMounted, payrollPersonnel, salaryPayments],
  );

  const treasuryHealth = useMemo(() => {
    if (!payrollForecast) return null;
    return computeTreasuryHealth({
      payments,
      installments,
      expenses,
      debtSummaries: debtSummary,
      payroll: payrollForecast,
    });
  }, [payments, installments, expenses, debtSummary, payrollForecast]);

  const diagnosticAlertCount = useMemo(
    () =>
      financialDiagnoses.filter(
        (d) => d.anomalies.length > 0 && !d.anomalies.includes("healthy"),
      ).length,
    [financialDiagnoses],
  );

  const canCollect = !!session && session.permissions.has(Permission.CollectPayment);
  const canSubmitExpense = !!session && session.permissions.has(Permission.SubmitExpense);

  function openExpense(id: string) {
    setExpenseDetailId(id);
  }

  const descriptionFor = (active: FinanceTab): string => {
    switch (active) {
      case "payments":
        return "Paiements, échéances et situation des familles";
      case "installments":
        return "Échéancier par famille et par tranche.";
      case "debt":
        return "Soldes nets des familles, toutes années confondues.";
      case "debt-aging":
        return "Tranches non soldées et historique des paiements par famille.";
      case "expenses":
        return "Approbation, décaissement et justificatifs.";
      case "receipts":
        return "Reçus générés — téléchargement PDF et régénération à la demande.";
      case "diagnostic":
        return "Contrôles financiers et dossiers à examiner";
    }
  };

  return (
    <div className="flex flex-col h-full">
      <PageHeader
        title={t("nav.financials")}
        className="flex-wrap"
        description={descriptionFor(tab)}
        actions={
          <TabActions
            tab={tab}
            canCollect={canCollect}
            canSubmitExpense={canSubmitExpense}
            onCollect={() => setPaymentOpen(true)}
            onExpense={() => setExpenseOpen(true)}
          />
        }
      />

      {degradedFinancialSeeds.length > 0 && (
        <div
          role="alert"
          data-testid="finance-seed-degraded-banner"
          className="mx-[var(--page-gutter)] mb-3 flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          <AlertTriangle className="size-4 shrink-0" />
          <span className="font-medium">Échec du chargement des données financières</span>
          <span className="text-destructive/80">
            (
            {degradedFinancialSeeds
              .map((h: SeedHealthEntry) => SEED_SOURCE_LABELS_FR[h.source] ?? h.source)
              .join(", ")}
            ) — les dernières valeurs connues sont conservées.
          </span>
          <button
            type="button"
            onClick={() => void retryDegradedSeeds()}
            disabled={retryingSeeds}
            className="ml-auto rounded-md border border-destructive/50 px-2.5 py-1 text-xs font-medium uppercase tracking-wide hover:bg-destructive/20 disabled:opacity-50"
          >
            {retryingSeeds ? "Chargement…" : "Réessayer"}
          </button>
        </div>
      )}

      <div className="px-[var(--page-gutter)] pb-3">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4 [&_button>div]:h-full">
          <TooltipHint content={`Total du registre, toutes dates : ${formatDzd(validatedPaymentsTotal)}. Distinct du Payé à ce jour.`}><button
            type="button"
            onClick={() => setTab("payments")}
            className="text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer transition-transform hover:-translate-y-0.5"
          >
            <KpiCard
              label="Paiements validés"
              value={paymentsKnown ? formatDzd(validatedPaymentsTotal, { compact: true }) : "—"}
              icon={<Wallet className="h-5 w-5" />}
              tone="success"
              hint="Toutes dates"
            />
          </button></TooltipHint>
          <TooltipHint content="Voir le journal des paiements"><button
            type="button"
            onClick={() => setTab("payments")}
            className="text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer transition-transform hover:-translate-y-0.5"
          >
            <KpiCard
              label="Revenu mensuel"
              value={paymentsKnown ? formatDzd(monthlyRev, { compact: true }) : "—"}
              icon={<TrendingUp className="h-5 w-5" />}
              tone="info"
            />
          </button></TooltipHint>
          <TooltipHint content={`Soldes des familles après paiements et ajustements. Tranches en retard : ${formatDzd(pastDueDebt)}.`}><button
            type="button"
            onClick={() => setTab("debt")}
            className="text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer transition-transform hover:-translate-y-0.5"
          >
            <KpiCard
              label="Reste à payer des familles"
              value={debtSummaryKnown ? formatDzd(outstandingTotal, { compact: true }) : "—"}
              hint={
                debtSummaryKnown
                  ? `Tranches en retard : ${formatDzd(pastDueDebt, { compact: true })}`
                  : undefined
              }
              icon={<AlertTriangle className="h-5 w-5" />}
              tone="danger"
            />
          </button></TooltipHint>
          <TooltipHint content="Voir les dépenses en attente"><button
            type="button"
            onClick={() => setTab("expenses")}
            className="text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer transition-transform hover:-translate-y-0.5"
          >
            <KpiCard
              label="Dépenses en attente"
              value={pendingExpenses}
              icon={<Receipt className="h-5 w-5" />}
              tone="warning"
            />
          </button></TooltipHint>
        </div>
      </div>

      <PageTabs
        value={tab === "debt-aging" ? "debt" : tab}
        onValueChange={(v) => setTab(v as FinanceTab)}
        className="flex-1 flex flex-col px-[var(--page-gutter)] pb-3 min-h-0"
      >
        <PageTabList scrollable className="min-w-0 max-w-full shrink-0">
          <PageTab value="payments" label="Paiements" icon={CreditCard} />
          <PageTab value="installments" label="Tranches" icon={CalendarClock} />
          <PageTab
            value="debt"
            label={fr.dashboard.sections.debt}
            icon={AlertCircle}
            count={debtSummary.length}
            countTone={outstandingTotal > 0 ? "danger" : "default"}
          />
          <PageTab
            value="expenses"
            label="Dépenses"
            icon={Send}
            count={pendingExpenses}
            countTone={pendingExpenses > 0 ? "warning" : "default"}
          />
          <PageTab value="receipts" label="Reçus" icon={FileCheck} />
          <PageTab
            value="diagnostic"
            label="Diagnostic & Requêtes"
            icon={Brain}
            count={diagnosticAlertCount}
            countTone={diagnosticAlertCount > 0 ? "warning" : "default"}
          />
        </PageTabList>

        <PageTabContent value="payments">
          <PaymentsTab
            key={auditPaymentId ?? "all"}
            auditPaymentId={auditPaymentId}
            onReturnToAudit={() => setTab("diagnostic")}
            onShowAll={() => setTab("payments")}
            payments={payments}
            parents={parents}
            students={students}
            collectorNames={collectorNames}
            onOpenPayment={setPaymentDetailId}
            onOpenParent={openParent}
            onOpenStudent={openStudent}
          />
        </PageTabContent>
        <PageTabContent value="installments">
          <InstallmentScheduleTab
            initialCategory={installmentCategoryFilter}
            initialFamilyId={installmentFamilyFilter}
          />
        </PageTabContent>
        <PageTabContent value="debt">
          <div role="group" aria-label="Vues du reste à payer" className="mb-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" aria-pressed={tab === "debt"}
              variant={tab === "debt" ? "default" : "outline"} onClick={() => setTab("debt")}>
              Vue d’ensemble
            </Button>
            <Button type="button" size="sm" aria-pressed={tab === "debt-aging"}
              variant={tab === "debt-aging" ? "default" : "outline"} onClick={() => setTab("debt-aging")}>
              <Hourglass className="size-4" /> Suivi par famille
            </Button>
          </div>
          {tab === "debt-aging" ? <DebtAgingTab /> : <DebtTab onOpenParent={openParent} />}
        </PageTabContent>
        <PageTabContent value="expenses">
          <ExpensesTab expenses={expenses} personnel={payrollPersonnel} onOpenExpense={openExpense} />
        </PageTabContent>
        <PageTabContent value="receipts">
          <ReceiptsTab />
        </PageTabContent>
        {/* Keep the expanded finding, search and unsaved review during a round trip. */}
        <PageTabContent value="diagnostic" forceMount={auditPaymentId ? true : undefined}>
          <div className="space-y-4">
            {/* T-511 (AUDIT-506, issue #30): the read-only traceability audit —
                FIRST on the tab; the existing family-analytics console, the
                cross-service matrix and the treasury radar follow below. */}
            <WebhookDiagnosticsCard
              payments={payments}
              installments={installments}
              ledgerEntries={ledgerEntries}
              paymentAllocations={paymentAllocations}
              debtSummaries={debtSummary}
              parents={parents}
              students={students}
              pricingConfig={pricingConfig}
              academicYears={academicYears}
              yearPricingConfigs={yearPricingConfigs}
              onOpenParent={(parentId) => openParent(parentId)}
              onOpenPayment={(paymentId) => setTab({ paymentId })}
              conflictReviews={conflictReviews}
              onResolveConflictFinding={handleResolveConflictFinding}
            />

            <FinancialQueryConsole
              diagnoses={financialDiagnoses}
              onOpenParent={(parentId) => {
                openParent(parentId);
              }}
              onCollectPayment={(parentId, amount) => {
                setDiagnosticCollect({ parentId, amount });
                setPaymentOpen(true);
              }}
            />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7">
                <CrossServiceMatrix
                  services={servicePerformance}
                  onFilterService={(category) => {
                    setInstallmentCategoryFilter(category);
                    setTab("installments");
                  }}
                />
              </div>
              {treasuryHealth && <div className="lg:col-span-5 space-y-4">
                <CashFlowRadar treasury={treasuryHealth} />
                <PayrollFundingCard treasury={treasuryHealth} />
              </div>}
            </div>
          </div>
        </PageTabContent>
      </PageTabs>

      {paymentOpen && (
        <CounterPaymentModal
          open={paymentOpen}
          onOpenChange={(o) => {
            setPaymentOpen(o);
            if (!o) setDiagnosticCollect(null);
          }}
          presetParentId={diagnosticCollect?.parentId ?? null}
          presetAmount={diagnosticCollect?.amount ?? null}
        />
      )}
      {paymentDetailId !== null && (
        <PaymentDetailDrawer
          collectorNames={collectorNames}
          paymentId={paymentDetailId}
          open={paymentDetailId !== null}
          onOpenChange={(o) => !o && setPaymentDetailId(null)}
        />
      )}
      {expenseOpen && (
        <ExpenseSubmitModal
          open={expenseOpen}
          onOpenChange={setExpenseOpen}
          onSubmitted={(id) => openExpense(id)}
        />
      )}
      {expenseDetailId !== null && (
        <ExpenseDetailDrawer
          expenseId={expenseDetailId}
          open={expenseDetailId !== null}
          onOpenChange={(o) => !o && setExpenseDetailId(null)}
        />
      )}
    </div>
  );
}

function TabActions({
  tab,
  canCollect,
  canSubmitExpense,
  onCollect,
  onExpense,
}: {
  tab: FinanceTab;
  canCollect: boolean;
  canSubmitExpense: boolean;
  onCollect: () => void;
  onExpense: () => void;
}) {
  switch (tab) {
    case "installments":
    case "diagnostic":
    case "payments":
    case "debt":
    case "debt-aging":
      return canCollect ? (
        <Button size="sm" onClick={onCollect}>
          <Plus className="h-4 w-4" /> {fr.financials.counterPayment}
        </Button>
      ) : null;
    case "expenses":
      return canSubmitExpense ? (
        <Button variant="outline" size="sm" onClick={onExpense}>
          <FileText className="h-4 w-4" /> Nouvelle dépense
        </Button>
      ) : null;
    case "receipts":
      return null;
    default:
      return null;
  }
}

const PAYMENT_STATUS_TONE: Record<string, "success" | "warning" | "danger" | "neutral" | "info"> = {
  paid: "success",
  pending: "warning",
  overdue: "danger",
  refunded: "neutral",
  partial: "info",
};

interface EnrichedPaymentRow extends Payment {
  readonly parentName: string;
  readonly parentCode: string;
  readonly studentName: string;
  /** T-444/UI-324: the linked student's canonical classId — feeds the
   * StudentActionsMenu's "Ouvrir la classe" deep link. */
  readonly studentClassId: string | null;
  readonly collectorName: string;
}

function PaymentsTab({
  auditPaymentId,
  onReturnToAudit,
  onShowAll,
  payments,
  parents,
  students,
  collectorNames,
  onOpenPayment,
  onOpenParent,
  onOpenStudent,
}: {
  auditPaymentId: string | null;
  onReturnToAudit: () => void;
  onShowAll: () => void;
  payments: readonly Payment[];
  parents: readonly Parent[];
  students: readonly Student[];
  collectorNames: ReadonlyMap<string, string>;
  onOpenPayment: (id: string) => void;
  onOpenParent: (id: string) => void;
  onOpenStudent: (id: string) => void;
}) {
  const [statusFilter, setStatusFilter] = useState("all");
  const [methodFilter, setMethodFilter] = useState("all");

  const rows: readonly EnrichedPaymentRow[] = useMemo(() => {
    const parentMap = new Map(parents.map((p) => [p.id, p]));
    const studentMap = new Map(students.map((s) => [s.id, s]));
    const visible = auditPaymentId ? payments.filter(p => p.id === auditPaymentId) : payments;
    return visible.map((p) => {
      const par = parentMap.get(p.parentId);
      const stu = p.studentId ? studentMap.get(p.studentId) : undefined;
      const parentName = par ? parentDisplayName(par) : "Parent non répertorié";
      const studentName = stu ? `${stu.firstName} ${stu.lastName}`.trim() : "";
      return {
        ...p,
        parentName,
        parentCode: par?.code ?? "",
        studentName,
        studentClassId: stu?.classId ?? null,
        collectorName: collectorNames.get(p.collectedBy) ?? "Agent non répertorié",
      };
    });
  }, [payments, parents, students, collectorNames, auditPaymentId]);

  const filteredRows = useMemo(() => {
    if (statusFilter === "all" && methodFilter === "all") return rows;
    return rows.filter(row =>
      (statusFilter === "all" || row.status === statusFilter) &&
      (methodFilter === "all" || row.method === methodFilter),
    );
  }, [rows, statusFilter, methodFilter]);

  const columns: readonly DataTableColumn<EnrichedPaymentRow>[] = [
    {
      header: "Émetteur (Payeur)",
      accessor: "parentName",
      cell: (p) => (
        <div className="min-w-[13rem] max-w-[20rem]">
          <div className="grid grid-cols-1 gap-0.5">
            <div className="flex items-center justify-between gap-2">
              <TooltipHint content={p.parentName}><button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenParent(p.parentId);
                }}
                className="text-sm font-semibold text-foreground hover:text-primary hover:underline truncate text-left"
              >
                {p.parentName}
              </button></TooltipHint>
              <ParentActionsMenu
                parent={{
                  id: p.parentId,
                  displayName: p.parentName,
                  code: p.parentCode,
                }}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground min-w-0">

              {p.studentName && (
                <>

                  <TooltipHint content={p.studentName}><button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (p.studentId) onOpenStudent(p.studentId);
                    }}
                    className="hover:text-primary hover:underline truncate"
                  >
                    {p.studentName}
                  </button></TooltipHint>
                  {p.studentId && (
                    <StudentActionsMenu
                      student={{
                        id: p.studentId,
                        firstName: p.studentName.split(" ")[0] ?? p.studentName,
                        lastName: p.studentName.split(" ").slice(1).join(" ") ?? "",
                        parentId: p.parentId,
                        // T-444/UI-324: the menu's Student contract requires
                        // the canonical classId (the "Ouvrir la classe" link).
                        classId: p.studentClassId,
                      }}
                      parentName={p.parentName}
                    />
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      ),
    },
    {
      header: "Montant",
      className: "text-right whitespace-nowrap",
      accessor: "amount",
      cell: (p) => <span className="tabular-nums font-semibold">{formatDzd(p.amount)}</span>,
    },
    {
      header: "Statut",
      accessor: "status",
      cell: (p) => (
        <StatusChip
          label={PAYMENT_STATUS_LABELS_FR[p.status]}
          tone={PAYMENT_STATUS_TONE[p.status] ?? "neutral"}
        />
      ),
    },
    {
      header: "Reçu / Encaissé par",
      accessor: "receiptNumber",
      cell: (p) => (
        <div className="flex flex-col max-w-[170px]">
          <TooltipHint content={p.receiptNumber}><span
            className="text-xs font-medium text-foreground truncate"
          >
            {receiptLabel(p.receiptNumber)}
          </span></TooltipHint>
          {p.collectedBy && (
            <TooltipHint content={`Référence de l’agent : ${p.collectedBy}`}><span tabIndex={0} className="text-[11px] text-muted-foreground truncate">
              Par : {p.collectorName}
            </span></TooltipHint>
          )}
        </div>
      ),
    },
    {
      header: "Date & Heure",
      accessor: "collectedAt",
      cell: (p) => (
        <div className="flex flex-col whitespace-nowrap">
          <span className="text-xs font-medium text-foreground">{formatDateTime(p.collectedAt)}</span>
          <span className="text-[11px] text-muted-foreground">{formatRelative(p.collectedAt)}</span>
        </div>
      ),
    },
    {
      header: "Méthode",
      accessor: "method",
      cell: (p) => (
        <div className="flex flex-col min-w-0">
          <span className="text-xs font-medium text-foreground">{PAYMENT_METHOD_LABELS_FR[p.method]}</span>
          {p.checkNumber && (
            <TooltipHint content={p.checkNumber}><span className="font-mono text-[10px] text-muted-foreground truncate">
              N° {p.checkNumber}
            </span></TooltipHint>
          )}
          {p.transferReference && (
            <TooltipHint content={p.transferReference}><span className="font-mono text-[10px] text-muted-foreground truncate">
              Réf : {p.transferReference}
            </span></TooltipHint>
          )}
        </div>
      ),
    },
    {
      header: "Catégorie",
      accessor: "category",
      cell: (p) => (
        <span className="text-xs text-muted-foreground">{paymentCategoryLabelFr(p.category)}</span>
      ),
    },
  ];

  return (
    <DataTable<EnrichedPaymentRow>
      title={auditPaymentId ? "Paiement signalé" : undefined}
      hideSearch={!!auditPaymentId}
      emptyMessage={auditPaymentId ? "Ce paiement n’est plus disponible." : undefined}
      data={filteredRows}
      columns={columns}
      onRowClick={(p) => onOpenPayment(p.id)}
      getRowId={(p) => p.id}
      searchFields={["parentName", "studentName", "parentCode", "receiptNumber", "method", "category"]}
      searchPlaceholder="Famille, élève, reçu…"
      toolbar={auditPaymentId ? (
        <>
          <Button size="sm" variant="outline" onClick={onReturnToAudit}>Retour au diagnostic</Button>
          <Button size="sm" variant="ghost" onClick={onShowAll}>Tous les paiements</Button>
        </>
      ) : (
        <>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger aria-label="Filtrer les paiements par statut" className="h-8 w-40 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les statuts</SelectItem>
              {Object.entries(PAYMENT_STATUS_LABELS_FR).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={methodFilter} onValueChange={setMethodFilter}>
            <SelectTrigger aria-label="Filtrer les paiements par méthode" className="h-8 w-36 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les modes</SelectItem>
              {Object.entries(PAYMENT_METHOD_LABELS_FR).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </>
      )}
      pageSize={15}
    />
  );
}

const EXPENSE_STATUS_TONE: Record<string, "success" | "info" | "warning" | "danger" | "neutral"> = {
  draft: "neutral",
  submitted: "warning",
  approved: "info",
  rejected: "danger",
  disbursed: "warning",
  settled: "success",
};

function ExpensesTab({
  expenses,
  personnel,
  onOpenExpense,
}: {
  expenses: readonly Expense[];
  /** T-521 (WORKFORCE-520): the directory used to resolve the responsible
   *  person's display name (the bound user_profiles id is the join key). */
  personnel: readonly {
    userId: string | null;
    firstName: string;
    lastName: string;
  }[];
  onOpenExpense: (id: string) => void;
}) {
  const columns: readonly DataTableColumn<Expense>[] = [
    {
      header: "Réf.",
      accessor: "requestCode",
      cell: (e) => <span className="font-mono">{e.requestCode}</span>,
    },
    {
      header: "Intitulé",
      accessor: "title",
      cell: (e) => <span className="font-medium">{e.title}</span>,
    },
    {
      header: "Catégorie",
      accessor: "category",
      cell: (e) => EXPENSE_CATEGORY_LABELS_FR[e.category],
    },
    { header: "Bénéficiaire", accessor: "payee" },
    {
      // T-521 (WORKFORCE-520): the distinct accountable person — the
      // missing-assignment flag (never a fabricated name).
      header: "Responsable",
      accessor: "responsibleProfileId",
      cell: (e) => {
        const person = personnel.find(
          (p) => p.userId && p.userId === e.responsibleProfileId,
        );
        return e.responsibleProfileId ? (
          <span>{person ? `${person.firstName} ${person.lastName}` : "Membre du personnel"}</span>
        ) : (
          <TooltipHint content="Aucun responsable renseigné — à compléter"><span className="text-status-warning">
            À renseigner
          </span></TooltipHint>
        );
      },
    },
    {
      header: "Montant",
      accessor: "amount",
      cell: (e) => <span className="font-mono font-semibold">{formatDzd(e.amount)}</span>,
    },
    {
      header: "Statut",
      accessor: "status",
      cell: (e) => (
        <div className="flex flex-col items-start gap-1">
          <StatusChip label={EXPENSE_STATUS_LABELS_FR[e.status]} tone={EXPENSE_STATUS_TONE[e.status] ?? "neutral"} />
          {e.anomalyScore != null && e.anomalyScore > 0.7 && (
            <StatusChip label="Anomalie" tone="danger" />
          )}
        </div>
      ),
    },
  ];

  const actions: readonly DataTableAction<Expense>[] = [
    {
      label: "Détails",
      variant: "outline",
      onClick: (e) => onOpenExpense(e.id),
    },
  ];

  return (
    <DataTable<Expense>
      data={expenses}
      columns={columns}
      actions={actions}
      searchFields={["title", "requestCode", "payee"]}
      searchPlaceholder="Rechercher une dépense…"
      pageSize={15}
      onRowClick={(e) => onOpenExpense(e.id)}
    />
  );
}

interface DebtSummaryRow {
  readonly parentId: string;
  readonly parentName: string;
  readonly parentPhone: string;
  readonly studentCount: number;
  readonly bucket: string;
  readonly daysOverdue: number;
  readonly outstandingAmount: number;
}

function DebtTab({ onOpenParent }: { onOpenParent?: (id: string) => void }) {
  const repos = useRepositories();
  const toast = useToast();
  const { session } = useAuth();
  const { openParent } = usePersonNavigation();
  const debt = useObservable(() => repos.debt.observeSummary(), []);
  // T-498 (DATA-025 family): the tab header's "Dont en retard" is
  // the canonical past-due amount (overdueAmount — Σ INV-4 remaining over
  // dynamically-overdue rows), consistent with the page-level KPI hint and
  // the aging chart's basis. The previous family-level filter summed a
  // late family's FULL outstanding — reporting not-yet-due tranches as
  // "échues" (live: 10 past-due vs 41 future-due of 51 unpaid families).
  const installments = useObservable(() => repos.installments.observe(), []);
  const pastDueDebt = overdueAmount(installments);
  const students = useObservable(() => repos.students.observe(), []);
  const ledgerEntries = useObservable(() => repos.ledger.observe(), []);
  const [reminding, setReminding] = useState<string | null>(null);
  const [collectFor, setCollectFor] = useState<{ parentId: string; parentName: string; amount: number } | null>(null);
  const [confirmBroadcast, setConfirmBroadcast] = useState(false);
  const [confirmLock, setConfirmLock] = useState(false);
  const [confirmReminderFor, setConfirmReminderFor] = useState<DebtSummaryRow | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  // T-466 (DEBT-102): the manual-debt creation entry point (the global
  // family-picker flow — a family with NO existing debt stays reachable).
  const [manualDebtOpen, setManualDebtOpen] = useState(false);

  const { debtNow, debtPrevMonth, debtTrend } = useMemo(() => {
    const now = debt.reduce((acc, d) => acc + d.outstandingAmount, 0);
    const cutoff = Date.now() - 30 * 86_400_000;
    const byParent = new Map<string, number>();
    for (const e of ledgerEntries) {
      const at = new Date(e.at).getTime();
      if (at > cutoff) continue;
      byParent.set(e.parentId, (byParent.get(e.parentId) ?? 0) + e.amount);
    }
    let prev = 0;
    for (const balance of byParent.values()) {
      if (balance > 0) prev += balance;
    }
    const delta = now - prev;
    return {
      debtNow: now,
      debtPrevMonth: prev,
      debtTrend: Math.abs(delta) < 0.005 ? null : delta > 0 ? "up" : "down",
    };
  }, [debt, ledgerEntries]);

  async function sendReminder(parentId: string, name: string) {
    setReminding(parentId);
    try {
      const r = await repos.debt.sendReminder(parentId);
      if (r.ok) {
        const debtor = debt.find((d) => d.parentId === parentId);
        if (debtor) {
          const msg = `Bonjour ${name}, il vous reste à payer ${formatDzd(debtor.outstandingAmount)}. Merci de régulariser dans les meilleurs délais.`;
          // E2.5 / S-U5: the no-phone WhatsApp share form — the canonical
          // builder (was a hand-rolled share construction).
          window.open(buildWhatsAppShareUrl(msg));
        }
      }
    } finally {
      setReminding(null);
    }
  }

  async function broadcastReminders() {
    setBulkBusy(true);
    try {
      const r = await repos.debt.broadcastReminders(0, session?.userId);
      if (r.ok) {
        toast.showSuccess(
          "Rappels diffusés",
          `${r.value} rappel(s) envoyé(s) aux familles sur le portail.`,
        );
      } else {
        toast.showError("Échec de la diffusion", r.error.userMessage);
      }
    } finally {
      setBulkBusy(false);
      setConfirmBroadcast(false);
    }
  }

  async function lockDelinquent() {
    setBulkBusy(true);
    try {
      const r = await repos.debt.lockDelinquentAccounts(90, session?.userId);
      if (r.ok) {
        toast.showWarning(
          "Accès restreints",
          `${r.value} compte(s) à accès restreint (> 90 jours de retard). Chaque restriction est journalisée.`,
        );
      } else {
        toast.showError("Échec du verrouillage", r.error.userMessage);
      }
    } finally {
      setBulkBusy(false);
      setConfirmLock(false);
    }
  }

  const top20Debtors = useMemo(
    () =>
      [...debt]
        .filter((d) => d.outstandingAmount > 0)
        .sort((a, b) => b.outstandingAmount - a.outstandingAmount)
        .slice(0, 20),
    [debt],
  );

  const perGradeBreakdown = useMemo(() => {
    const totals = new Map<string, number>();
    const byParent = new Map<string, (typeof students)[number][]>();
    for (const student of students) {
      const family = byParent.get(student.parentId);
      if (family) family.push(student);
      else byParent.set(student.parentId, [student]);
    }
    for (const d of debt) {
      if (d.outstandingAmount <= 0) continue;
      const familyStudents = byParent.get(d.parentId) ?? [];
      if (familyStudents.length === 0) {
        totals.set("Inconnu", (totals.get("Inconnu") ?? 0) + d.outstandingAmount);
        continue;
      }
      const sharePerStudent = d.outstandingAmount / familyStudents.length;
      for (const s of familyStudents) {
        const gradeKey = `${s.level} — A${s.gradeYear}`;
        totals.set(gradeKey, (totals.get(gradeKey) ?? 0) + sharePerStudent);
      }
    }
    return Array.from(totals.entries())
      .map(([grade, amount]) => ({ grade, amount }))
      .sort((a, b) => b.amount - a.amount);
  }, [debt, students]);

  const maxGradeAmount = perGradeBreakdown.length > 0 ? perGradeBreakdown[0].amount : 1;

  const handleOpenParentDirect = (id: string) => {
    if (onOpenParent) {
      onOpenParent(id);
    } else {
      openParent(id);
    }
  };

  const columns: readonly DataTableColumn<DebtSummaryRow>[] = [
    {
      header: "#",
      accessor: "parentId",
      cell: (_d, idx) => (
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-status-danger/10 text-xs font-mono font-semibold text-status-danger">
          {idx + 1}
        </span>
      ),
      sortable: false,
    },
    {
      header: "Parent",
      accessor: "parentName",
      cell: (d) => (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleOpenParentDirect(d.parentId)}
              className="text-sm font-semibold text-foreground hover:text-primary hover:underline truncate text-left"
            >
              {d.parentName}
            </button>
            <ParentActionsMenu
              parent={{
                id: d.parentId,
                displayName: d.parentName,
                phone: d.parentPhone,
              }}
            />
          </div>
          <p className="text-xs text-muted-foreground font-mono">{d.parentPhone}</p>
        </div>
      ),
    },
    { header: "Élèves", accessor: "studentCount", cell: (d) => `${d.studentCount} enfant(s)` },
    {
      header: "Ancienneté",
      accessor: "bucket",
      cell: (d) => (
        <StatusChip
          label={AGING_BUCKET_LABELS_FR[d.bucket as keyof typeof AGING_BUCKET_LABELS_FR] ?? d.bucket}
          tone={d.bucket === "0_30" ? "success" : d.bucket === "31_60" ? "warning" : "danger"}
        />
      ),
    },
    { header: "Retard", accessor: "daysOverdue", cell: (d) => `${d.daysOverdue} j` },
    {
      header: fr.dashboard.sections.debt,
      accessor: "outstandingAmount",
      cell: (d) => <span className="font-mono font-bold text-status-danger">{formatDzd(d.outstandingAmount)}</span>,
    },
  ];

  const actions: readonly DataTableAction<DebtSummaryRow>[] = [
    {
      label: "Rappel",
      variant: "outline",
      onClick: (d) => setConfirmReminderFor(d),
    },
    {
      label: fr.financials.counterPayment,
      variant: "default",
      icon: <Wallet className="size-3.5" />,
      onClick: (d) =>
        setCollectFor({
          parentId: d.parentId,
          parentName: d.parentName,
          amount: d.outstandingAmount,
        }),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Card>
          <CardContent className="pt-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs uppercase text-muted-foreground">Reste à payer des familles</p>
                <p className="break-words text-2xl font-mono font-bold text-status-danger">
                  {formatDzd(debtNow)}
                </p>
                <p className="text-xs text-muted-foreground">
                  Tranches en retard : {formatDzd(pastDueDebt)} · Il y a 30 jours : {formatDzd(debtPrevMonth)}
                </p>
              </div>
              {debtTrend && (
                <div
                  className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
                    debtTrend === "up"
                      ? "bg-status-danger/10 text-status-danger"
                      : "bg-status-success/10 text-status-success"
                  }`}
                >
                  <TrendingUp
                    className={`h-3.5 w-3.5 ${debtTrend === "down" ? "rotate-180" : ""}`}
                  />
                  {debtTrend === "up" ? "En hausse" : "En baisse"} vs mois dernier
                </div>
              )}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-3">
            <p className="text-xs uppercase text-muted-foreground mb-2">Actions groupées</p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={bulkBusy || top20Debtors.length === 0}
                onClick={() => setConfirmBroadcast(true)}
              >
                <Bell className="h-4 w-4" /> Diffuser les rappels
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={bulkBusy || top20Debtors.length === 0}
                onClick={() => setConfirmLock(true)}
              >
                <Lock className="h-4 w-4" /> Restreindre les accès
              </Button>
              {/* T-466 (DEBT-102): the explicit manual-debt write path — the
                  owner's "manually assign a pre-existing debt" mandate. */}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setManualDebtOpen(true)}
                data-testid="manual-debt-tab-open-button"
              >
                <Plus className="h-4 w-4" /> Ajouter un montant dû
              </Button>
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              Les familles reçoivent les rappels sur le portail. La restriction concerne les retards de plus de 90 jours.
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="pt-3">
          <h3 className="text-sm font-medium text-foreground flex items-center gap-2 mb-3">
            <AlertCircle className="h-4 w-4 text-status-danger" />
            Les 20 familles avec le plus à payer
            <span className="text-[10px] text-muted-foreground font-normal">
              (cliquez un parent pour ouvrir son dossier)
            </span>
          </h3>
          <DataTable<DebtSummaryRow>
            data={top20Debtors as unknown as DebtSummaryRow[]}
            columns={columns}
            actions={actions}
            pageSize={20}
            hideSearch
          />
        </CardContent>
      </Card>

      {perGradeBreakdown.length > 0 && (
        <Card>
          <CardContent className="pt-3">
            <h3 className="text-sm font-medium text-foreground flex items-center gap-2 mb-3">
              <TrendingUp className="h-4 w-4 text-primary" />
              Répartition par niveau scolaire
              <span className="text-[10px] text-muted-foreground font-normal">
                (part proportionnelle par élève de la famille)
              </span>
            </h3>
            <div className="space-y-2">
              {perGradeBreakdown.map((g) => {
                const pct = maxGradeAmount > 0 ? (g.amount / maxGradeAmount) * 100 : 0;
                return (
                  <div key={g.grade} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">{g.grade}</span>
                      <span className="font-mono text-foreground">{formatDzd(g.amount)}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full rounded-full bg-status-danger/70 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {collectFor && (
        <UnifiedPaymentModal
          open={!!collectFor}
          onOpenChange={(o) => !o && setCollectFor(null)}
          context={buildFamilyCollectContext(collectFor.parentId, {
            parentName: collectFor.parentName,
            presetAmount: collectFor.amount,
            originRoute: "financials.debt_dashboard",
          })}
        />
      )}

      <ConfirmModal
        open={confirmBroadcast}
        onOpenChange={setConfirmBroadcast}
        title="Diffuser les rappels de paiement"
        description={
          <>
            Un rappel sera envoyé à <b>chaque famille concernée</b> de la liste (notification portail +
            journal d'audit). Cette action groupée s'applique aux {top20Debtors.length} famille(s)
            endettées affichées.
          </>
        }
        confirmLabel="Diffuser maintenant"
        onConfirm={broadcastReminders}
      />
      <ConfirmModal
        open={confirmLock}
        onOpenChange={setConfirmLock}
        destructive
        title="Restreindre les accès"
        description={
          <>
            L’accès aux comptes ayant plus de <b>90 jours</b> de retard sera restreint. Chaque restriction est journalisée.
          </>
        }
        confirmLabel="Verrouiller"
        onConfirm={lockDelinquent}
      />
      <ConfirmModal
        open={!!confirmReminderFor}
        onOpenChange={(o) => !o && setConfirmReminderFor(null)}
        title={`Envoyer un rappel à ${confirmReminderFor?.parentName ?? ""}`}
        description={
          <>
            Un rappel WhatsApp sera préparé et un événement d'audit sera enregistré pour le
            reste à payer de <b>{confirmReminderFor ? formatDzd(confirmReminderFor.outstandingAmount) : ""}</b>
            (retard : {confirmReminderFor?.daysOverdue ?? 0} jours).
          </>
        }
        confirmLabel="Envoyer le rappel"
        onConfirm={() => {
          if (!confirmReminderFor) return;
          void sendReminder(confirmReminderFor.parentId, confirmReminderFor.parentName);
          setConfirmReminderFor(null);
        }}
      />
      {/* T-466 (DEBT-102): the manual-debt creation — the global flow (no
          pre-selected family: the modal opens on its family picker). */}
      <ManualDebtModal
        open={manualDebtOpen}
        onOpenChange={setManualDebtOpen}
      />
    </div>
  );
}
