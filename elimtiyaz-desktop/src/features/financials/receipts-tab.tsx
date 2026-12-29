import { HistoryExport } from "./history-export";
import { receiptLabel } from "./receipt-label";
/**
 * ReceiptsTab — re-downloadable payment receipts + account statement generator.
 *
 * Refactored to consume `<DataTable<Payment>>` for the receipts list (instead
 * of bespoke `<ul>/<li>` markup + hand-rolled search/filter state). The
 * account-statement generator stays as a small Card on top because it's a
 * form-style control, not a list.
 */
import { useMemo, useState } from "react";
import { FileText, Download, Loader2, FileBarChart } from "lucide-react";
import { useRepositories } from "../../app/providers/repository-provider";
import { useObservable } from "../../shared/hooks/use-observable";
import { useToast } from "../../app/providers/toast-provider";
import {
  Card, CardContent, CardHeader, CardTitle, CardDescription,
} from "../../shared/ui/card";
import { Button } from "../../shared/ui/button";
import { StatusChip } from "../../shared/ui/status-chip";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "../../shared/ui/select";
import {
  DataTable,
  type DataTableColumn,
  type DataTableAction,
} from "../../shared/ui/data-table";
import {
  PAYMENT_METHOD_LABELS_FR,
  PAYMENT_STATUS_LABELS_FR,
  PAYMENT_CATEGORY_LABELS_FR,
  paymentCategoryLabelFr,
  type Payment,
} from "../../domain/model/payment";
import { formatDzd } from "../../core/format/currency";
import { formatDateTime } from "../../core/format/date";
import {
  generatePaymentReceiptPdf,
  generateAccountStatementPdf,
  downloadPdf,
} from "../../infrastructure/receipt-pdf";
import {
  resolvePaymentAllocations,
  resolveAllocationsForPayments,
} from "../../domain/calc/payment/payment-coverage";
import type { Parent } from "../../domain/model";
import { parentDisplayName } from "../../domain/model/parent";

const PAYMENT_STATUS_TONE: Record<string, "success" | "warning" | "danger" | "neutral" | "info"> = {
  paid: "success",
  pending: "warning",
  overdue: "danger",
  refunded: "neutral",
  partial: "info",
};

export function ReceiptsTab() {
  const repos = useRepositories();
  const toast = useToast();
  const payments = useObservable(() => repos.payments.observe(), []);
  const parents = useObservable(() => repos.parents.observe(), []);

  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [statementParentId, setStatementParentId] = useState<string>("");
  const [downloadingStatement, setDownloadingStatement] = useState(false);

  async function downloadReceipt(payment: Payment) {
    if (downloadingId !== null) return;
    setDownloadingId(payment.id);
    try {
      const parent = parents.find((p) => p.id === payment.parentId) ?? null;
      // T-579 (the every-detail contract): the re-download carries the SAME
      // coverage as the fresh collect — allocations (canonical chain), the
      // family's installments/payments and the academic years via the shared
      // repositories' warm observables. Failure degrades to the pre-T-579
      // receipt layout (non-fatal).
      let coverage;
      try {
        const allocations = await resolvePaymentAllocations(repos, payment);
        const installments = repos.installments.observeByParent(payment.parentId).get() ?? [];
        const familyPayments = repos.payments.observeByParent(payment.parentId).get() ?? [];
        const academicYears = repos.academicYears.observeAll().get() ?? [];
        coverage = {
          allocations,
          installments: installments.length > 0 ? installments : undefined,
          familyPayments: familyPayments.length > 0 ? familyPayments : undefined,
          academicYears: academicYears.length > 0 ? academicYears : undefined,
        };
      } catch {
        coverage = undefined;
      }
      const bytes = await generatePaymentReceiptPdf(payment, parent, coverage);
      downloadPdf(bytes, `${payment.receiptNumber}.pdf`);
      toast.showSuccess("Reçu téléchargé", receiptLabel(payment.receiptNumber));
    } catch (e) {
      toast.showError("Échec", e instanceof Error ? e.message : String(e));
    } finally {
      setDownloadingId(null);
    }
  }

  async function downloadStatement() {
    if (!statementParentId) {
      toast.showWarning("Sélection requise", "Choisissez un parent.");
      return;
    }
    setDownloadingStatement(true);
    try {
      const parent = parents.find((p) => p.id === statementParentId);
      if (!parent) throw new Error("Parent introuvable.");
      const parentPayments = payments.filter((p) => p.parentId === statementParentId);
      if (parentPayments.length === 0) {
        toast.showInfo("Aucun paiement", "Ce parent n'a aucun paiement à inclure.");
        return;
      }
      // T-579: the every-detail statement — per-payment allocation sub-rows
      // + the Prix justifié / Reste dû synthèse. The `observeAllocations`
      // snapshot short-circuits the canonical chain for covered payments.
      // Failure degrades to the pre-T-579 statement (non-fatal).
      let coverage;
      try {
        const preloaded = repos.payments.observeAllocations?.().get() ?? [];
        const allocationsByPayment = await resolveAllocationsForPayments(
          repos,
          parentPayments,
          preloaded,
        );
        const installments = repos.installments.observeByParent(statementParentId).get() ?? [];
        const academicYears = repos.academicYears.observeAll().get() ?? [];
        coverage = {
          allocationsByPayment,
          installments: installments.length > 0 ? installments : undefined,
          academicYears: academicYears.length > 0 ? academicYears : undefined,
        };
      } catch {
        coverage = undefined;
      }
      const bytes = await generateAccountStatementPdf(parentPayments, parent, coverage);
      const stamp = new Date().toISOString().slice(0, 10);
      downloadPdf(bytes, `releve-${parent.code}-${stamp}.pdf`);
      toast.showSuccess("Relevé téléchargé", `${parentPayments.length} transactions incluses.`);
    } catch (e) {
      toast.showError("Échec", e instanceof Error ? e.message : String(e));
    } finally {
      setDownloadingStatement(false);
    }
  }

  const rows = useMemo(() => {
    const names = new Map(parents.map(parent => [parent.id, parentDisplayName(parent)]));
    return payments.map(payment => ({
      ...payment,
      parentName: names.get(payment.parentId) ?? "—",
      reference: receiptLabel(payment.receiptNumber),
    }));
  }, [payments, parents]);
  type ReceiptRow = (typeof rows)[number];

  const columns: readonly DataTableColumn<ReceiptRow>[] = [
    { header: "Parent", accessor: "parentName", className: "min-w-40 [overflow-wrap:anywhere]" },
    {
      header: "Reçu",
      accessor: "reference",
      cell: (p) => <span className="whitespace-nowrap text-xs font-medium">{p.reference}</span>,
    },
    {
      header: "Montant",
      accessor: "amount",
      className: "text-right whitespace-nowrap",
      cell: (p) => <span className="tabular-nums font-semibold">{formatDzd(p.amount)}</span>,
    },
    {
      header: "Date",
      className: "whitespace-nowrap text-xs",
      accessor: "collectedAt",
      cell: (p) => formatDateTime(p.collectedAt),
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
      header: "Méthode",
      accessor: "method",
      cell: (p) => PAYMENT_METHOD_LABELS_FR[p.method],
    },
    {
      header: "Catégorie",
      accessor: "category",
      cell: (p) => paymentCategoryLabelFr(p.category),
    },
  ];

  const actions: readonly DataTableAction<ReceiptRow>[] = [
    {
      label: "PDF",
      title: "Télécharger le reçu PDF",
      variant: "outline",
      disabled: () => downloadingId !== null,
      icon: <Download className="size-3.5" />,
      onClick: (p) => downloadReceipt(p),
    },
  ];

  return (
    <div className="min-w-0 max-w-full space-y-4">
      {/* Account statement generator */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm flex items-center gap-2">
            <FileBarChart className="h-4 w-4 text-primary" /> Relevé de compte complet
          </CardTitle>
          <CardDescription>
            Sélectionnez une famille pour personnaliser son historique PDF.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-[1_1_16rem] space-y-1.5">
            <label htmlFor="statement-parent" className="text-xs text-muted-foreground">Parent</label>
            <Select value={statementParentId} onValueChange={setStatementParentId}>
              <SelectTrigger id="statement-parent" className="min-w-0 [&>span]:truncate">
                <SelectValue placeholder="Sélectionner un parent…" />
              </SelectTrigger>
              <SelectContent>
                {parents.map((p: Parent) => (
                  <SelectItem key={p.id} value={p.id}>
                    {/* E2.5 / S-U1: the shared parent resolver. */}
                    {parentDisplayName(p)} · {p.code}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={downloadStatement} disabled={downloadingStatement || !statementParentId}>
            {downloadingStatement ? (
              <><Loader2 className="h-4 w-4 animate-spin" /> Génération…</>
            ) : (
              <><Download className="h-4 w-4" /> Relevé classique (sans filtres)</>
            )}
          </Button>
          {parents.filter(p => p.id === statementParentId).map(parent => <HistoryExport key={parent.id} parent={parent} />)}
        </CardContent>
      </Card>

      {/* Receipts list */}
      <Card>
        <CardHeader className="border-b border-border">
          <CardTitle className="text-sm flex items-center gap-2">
            <FileText className="h-4 w-4 text-primary" /> Reçus de paiement
          </CardTitle>
          <CardDescription>
            Cliquez sur une ligne ou sur l'action PDF pour télécharger le reçu.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          <DataTable<ReceiptRow>
            data={rows}
            columns={columns}
            actions={actions}
            searchFields={["parentName", "reference", "receiptNumber"]}
            searchPlaceholder="Famille ou numéro de reçu…"
            pageSize={15}
            onRowClick={(p) => downloadReceipt(p)}
          />
        </CardContent>
      </Card>

      {/* Loading indicator while a PDF is being generated (subtle visual hint) */}
      {downloadingId && (
        <div className="fixed bottom-4 right-4 rounded-md border border-border bg-popover px-4 py-2 text-xs text-muted-foreground shadow-lg">
          <Loader2 className="inline size-3.5 mr-1.5 animate-spin" />
          Génération du PDF…
        </div>
      )}
    </div>
  );
}
