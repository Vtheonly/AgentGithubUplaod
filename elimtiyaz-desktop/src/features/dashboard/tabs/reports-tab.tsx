// ============================================================================
// FILE: elimtiyaz-desktop/src/features/dashboard/tabs/reports-tab.tsx
// ============================================================================

import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FileSpreadsheet, FileText, Loader2, ArrowRight } from "lucide-react";
import { useRepositories } from "../../../app/providers/repository-provider";
import { useToast } from "../../../app/providers/toast-provider";
import { useAuth } from "../../../app/providers/auth-provider";
import { useObservable } from "../../../shared/hooks/use-observable";
import { AuditActions } from "../../../core/audit-actions";
import { Role } from "../../../core/rbac/roles";
import { Permission } from "../../../core/rbac/permissions";
import { selectRevenuePayments } from "../../../domain/calc/payment/revenue-report";
import { expenseSummary } from "../../../domain/calc/expense-summary";
import { Button } from "../../../shared/ui/button";
import type { SheetSpec } from "../../../infrastructure/excel/export-engine";

const canceled = Symbol("export canceled");
const excelMime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
type Format = "XLSX" | "PDF";
type Report = {
  code: string;
  title: string;
  description: string;
  count: number;
  allowed: boolean;
  generate: (format: Format) => Promise<void>;
};

export function ReportsTab() {
  const repos = useRepositories();
  const toast = useToast();
  const { session } = useAuth();
  const navigate = useNavigate();
  const [exporting, setExporting] = useState<string | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const invalid = !!(from && to && from > to);
  const can = (permission: Permission) => !!session?.permissions.has(permission);
  const finance = can(Permission.ViewFinancials);
  const salary = can(Permission.ViewSalary);

  const payments = useObservable(() => repos.payments.observe(), []);
  const debtSummaries = useObservable(() => repos.debt.observeSummary(), []);
  const students = useObservable(() => repos.students.observe(), []);
  const personnel = useObservable(() => repos.personnel.observe(), []);
  const expenses = useObservable(() => repos.expenses.observe(), []);
  const parents = useObservable(() => repos.parents.observe(), []);
  const installments = useObservable(() => repos.installments.observe(), []);
  const classes = useObservable(() => repos.classes.observe(), []);
  const attendanceSource = useMemo(() => repos.attendance.observeAll("0001-01-01", "9999-12-31"), [repos]);
  const attendance = useObservable(() => attendanceSource, [attendanceSource]);

  const period = useMemo(() => ({ from: from || "0001-01-01", to: to || "9999-12-31" }), [from, to]);
  const label = from || to ? `${from || "Début"} au ${to || "dernier enregistrement"}` : "Tout l'historique";
  const paid = useMemo(() => selectRevenuePayments(payments, period), [payments, period]);
  const filtered = useMemo(() => {
    const within = (date: string | null) => {
      if (!from && !to) return true;
      const day = date?.slice(0, 10);
      return !!day && day >= period.from && day <= period.to;
    };
    return {
      tickets: expenses.filter(e => within(e.submittedAt)),
      schedule: installments.filter(i => within(i.dueDate)),
      sessions: attendance.filter(r => within(r.date)),
    };
  }, [expenses, installments, attendance, period, from, to]);
  const debts = useMemo(() => {
    const families = new Map(parents.map(p => [p.id, p]));
    return debtSummaries.filter(d => d.outstandingAmount > 0).map(d => ({
      parentCode: families.get(d.parentId)?.code ?? "",
      parentName: d.parentName,
      parentPhone: d.parentPhone || families.get(d.parentId)?.phone || "",
      bucket: d.bucket,
      daysOverdue: d.daysOverdue,
      outstandingAmount: d.outstandingAmount,
    })).sort((a,b) => b.outstandingAmount - a.outstandingAmount);
  }, [parents, debtSummaries]);

  const stamp = new Date().toISOString().slice(0, 10);
  async function save(bytes: Uint8Array, filename: string, mime: string) {
    const { saveExportWithPicker } = await import("../../../infrastructure/export/export-target");
    const result = await saveExportWithPicker(bytes, filename, mime);
    if (result.canceled) throw canceled;
    if (!result.saved) throw new Error("Le fichier n’a pas été enregistré.");
    if (result.path) toast.showSuccess("Fichier enregistré", result.path);
    else toast.showSuccess("Téléchargement lancé", filename);
  }
  async function pdf(name: string, bytes: Promise<Uint8Array>) {
    await save(await bytes, `el-imtiyaz-${name}-${stamp}.pdf`, "application/pdf");
  }
  async function writeExcel(sheets: SheetSpec[], filename: string) {
    const { buildXlsxBuffer } = await import("../../../infrastructure/excel/export-engine");
    await save(await buildXlsxBuffer(sheets), filename, excelMime);
  }
  function excel(name: string, sheets: SheetSpec[]) {
    return writeExcel(sheets, `el-imtiyaz-${name}-${stamp}.xlsx`);
  }

  // Use the same register rows for both formats. The printed version shows
  // the columns needed on paper, while Excel retains all detail columns.
  async function register(format: Format, sheet: SheetSpec, columns: string[], dateField: string) {
    if (format === "XLSX") return excel(sheet.name, [sheet, {
      name: "Période", columns: [{ header: dateField, key: "period", width: 36 }], rows: [{ period: label }],
    }]);
    const { generateRegisterPdf } = await import("../../../infrastructure/receipt-pdf/global-reports");
    const selected = columns.map(key => sheet.columns.find(c => c.key === key)!);
    await pdf(sheet.name, generateRegisterPdf({
      title: sheet.name.toUpperCase(),
      meta: [[dateField, label], ["Enregistrements", String(sheet.rows.length)]],
      sections: [{ heading: sheet.name, table: {
        columns: selected.map(c => c.header),
        widths: selected.map(c => c.width ?? 16),
        rows: sheet.rows.map(row => columns.map(key => String(row[key] ?? ""))),
      } }],
    }));
  }

  const dated: Report[] = [
    {
      code: "revenu-mensuel", title: "Encaissements", count: paid.length, allowed: finance,
      description: "Paiements encaissés par mois, moyen de paiement et service, avec le détail des reçus.",
      generate: async format => {
        // Use the actual outer days for open bounds in the printed heading.
        const bounds = paid.reduce((range, p) => {
          const day = p.collectedAt.slice(0, 10);
          if (!from && day < range.from) range.from = day;
          if (!to && day > range.to) range.to = day;
          return range;
        }, { from: from || "9999-12-31", to: to || "0001-01-01" });
        if (format === "PDF") {
          const { generateRevenueReportPdf } = await import("../../../infrastructure/receipt-pdf/global-reports");
          return pdf("revenu", generateRevenueReportPdf(paid, bounds));
        }
        const { exportRevenueReport } = await import("../../../infrastructure/excel/reports");
        await exportRevenueReport(paid, bounds, writeExcel);
      },
    },
    {
      code: "tranches", title: "Échéancier des familles", count: filtered.schedule.length, allowed: finance,
      description: "Par date d’échéance, famille et élève. Montants dus, réglés et en attente.",
      generate: async format => {
        const { buildInstallmentsSheet } = await import("../../../infrastructure/excel/full-export");
        const sheet = buildInstallmentsSheet({ installments: filtered.schedule, parents, students });
        sheet.rows.sort((a,b) => String(a.dueDate).localeCompare(String(b.dueDate)));
        await register(format, sheet, ["dueDate", "parent", "student", "label", "due", "paid", "pending"], "Échéance");
      },
    },
    {
      code: "depenses-categorie", title: "Dépenses", count: filtered.tickets.length, allowed: finance,
      description: "Par date de soumission. Demandes et décaissements par catégorie, bénéficiaire et statut.",
      generate: async format => {
        if (format === "PDF") {
          const { generateExpensesByCategoryPdf } = await import("../../../infrastructure/receipt-pdf/global-reports");
          return pdf("depenses", generateExpensesByCategoryPdf(filtered.tickets, label));
        }
        const { buildExpensesSheet } = await import("../../../infrastructure/excel/full-export");
        await excel("depenses", [{
          name: "Par catégorie",
          columns: [
            { header: "Soumission", key: "period", width: 32 },
            { header: "Catégorie", key: "category", width: 26 },
            { header: "Demandes", key: "count", width: 14 },
            { header: "Demandé (DZD)", key: "requested", width: 20 },
            { header: "Décaissé (DZD)", key: "paid", width: 20 },
          ],
          rows: expenseSummary(filtered.tickets).map(g => ({ ...g, period: label })),
        }, buildExpensesSheet({ expenses: filtered.tickets })]);
      },
    },
    {
      code: "presences", title: "Présences et absences", count: filtered.sessions.length, allowed: can(Permission.ViewAcademics),
      description: "Par jour et séance, avec classe, élève, statut de présence et heure d’arrivée.",
      generate: async format => {
        const { buildAttendanceSheet } = await import("../../../infrastructure/excel/full-export");
        await register(format, buildAttendanceSheet({ attendance: filtered.sessions, students, classes }),
          ["date", "classId", "student", "studentCode", "session", "status", "arrival"], "Date de séance");
      },
    },
  ];

  const current: Report[] = [
    {
      code: "creances-agees", title: "Reste à payer", count: debts.length, allowed: can(Permission.ViewDebt),
      description: "Soldes positifs par famille, téléphone, ancienneté et jours de retard.",
      generate: async format => {
        if (format === "PDF") {
          const { generateOutstandingDebtReportPdf } = await import("../../../infrastructure/receipt-pdf/global-reports");
          return pdf("creances", generateOutstandingDebtReportPdf(debts));
        }
        const { exportOutstandingDebtReport } = await import("../../../infrastructure/excel/reports");
        await exportOutstandingDebtReport(debts, "xlsx", writeExcel);
      },
    },
    {
      code: "effectifs-niveau", title: "Registre des élèves", count: students.length, allowed: can(Permission.ViewRoster),
      description: "Tous les dossiers, avec niveau, année, classe actuelle, inscription et statut.",
      generate: async format => {
        const names = new Map(classes.map(c => [c.id, c.name]));
        if (format === "PDF") {
          const { generateStudentRosterPdf } = await import("../../../infrastructure/receipt-pdf/global-reports");
          return pdf("effectifs", generateStudentRosterPdf(students, names));
        }
        const { exportStudentRoster } = await import("../../../infrastructure/excel/reports");
        await exportStudentRoster(students, names, writeExcel);
      },
    },
    {
      code: "annuaire-personnel", title: "Annuaire du personnel", count: personnel.length, allowed: can(Permission.ViewPersonnel),
      description: "Postes, coordonnées et statuts. Excel inclut les heures" + (salary ? " et les salaires de base." : "."),
      generate: async format => {
        if (format === "PDF") {
          const { generatePersonnelDirectoryPdf } = await import("../../../infrastructure/receipt-pdf/global-reports");
          return pdf("personnel", generatePersonnelDirectoryPdf(personnel));
        }
        const { buildPersonnelSheet } = await import("../../../infrastructure/excel/full-export");
        const sheet = buildPersonnelSheet({ personnel });
        if (!salary) sheet.columns = sheet.columns.filter(c => c.key !== "salary");
        await excel("personnel", [sheet]);
      },
    },
  ];

  async function run(code: string, format: Format, generate: () => Promise<number>, ranged: boolean) {
    if (exporting) return;
    setExporting(code + format);
    try {
      const rows = await generate();
      void repos.audit.log({
        action: AuditActions.SystemExport, entityType: "report", entityId: code,
        actorId: session?.userId ?? "system", actorName: session?.displayName ?? "Session courante",
        tenantId: session?.tenantId ?? "mock",
        diff: { before: null, after: { report: code, format, rows, ...(ranged ? { from, to } : {}) } },
        note: `Export ${format} — ${code} (${rows} lignes)`,
      });
    } catch (error) {
      if (error === canceled) return;
      toast.showError("Échec de l’export", error instanceof Error ? error.message : String(error));
    } finally {
      setExporting(null);
    }
  }

  async function workbook() {
    const { collectWarmedExportData, describeWarmupReport } = await import("../../../infrastructure/export/export-warmup");
    const { data, warmup } = await collectWarmedExportData(repos);
    if (warmup.some(w => w.status === "degraded")) {
      throw new Error(`Classeur incomplet, export interrompu. ${describeWarmupReport(warmup)}. Réessayez.`);
    }
    const { buildFullExportSheets } = await import("../../../infrastructure/excel/full-export");
    const sheets = buildFullExportSheets(salary ? data : {
      ...data, personnel: data.personnel.map(p => ({ ...p, salary: null })),
    });
    // The first worksheet contains derived metrics, not source records.
    const rows = sheets.slice(1).reduce((sum, sheet) => sum + sheet.rows.length, 0);
    if (!rows) throw new Error("Aucune donnée disponible pour le classeur.");
    await excel("export-complet", sheets);
    return rows;
  }

  function group(reports: Report[], ranged: boolean) {
    const visible = reports.filter(r => r.allowed);
    if (!visible.length) return null;
    return (
      <section className="rounded-xl bg-surface-panel px-4 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2 py-1">
          <h3 className="font-semibold text-sm">{ranged ? "Rapports par période" : "Situation actuelle"}</h3>
          {ranged ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {(["Du", "Au"] as const).map((caption, i) => (
                <label key={caption} className="flex items-center gap-1.5">
                  {caption}
                  <input type="date" disabled={!!exporting} value={i ? to : from}
                    className="rounded-md bg-background border border-border px-2 py-1"
                    onChange={e => (i ? setTo : setFrom)(e.target.value)} />
                </label>
              ))}
              <Button variant="ghost" size="sm" disabled={!!exporting || (!from && !to)}
                onClick={() => { setFrom(""); setTo(""); }}>Tout l’historique</Button>
            </div>
          ) : <span className="text-xs text-muted-foreground">Indépendant des dates sélectionnées</span>}
        </div>
        {ranged && invalid && <p role="alert" className="text-sm text-destructive">La date de fin précède le début.</p>}
        <div className="divide-y divide-border/50">
          {visible.map(r => (
            <div key={r.code} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5">
              <div className="min-w-0 flex-auto basis-72">
                <h4 className="text-sm font-medium">{r.title}</h4>
                <p className="text-xs text-muted-foreground leading-relaxed">{r.description}</p>
              </div>
              <div className="flex items-center flex-wrap gap-2">
                <span className="mr-1 text-xs text-muted-foreground tabular-nums" aria-live="polite">
                  {ranged && invalid ? "—" : r.count ? `${r.count.toLocaleString("fr-FR")} ligne${r.count > 1 ? "s" : ""}` : "Aucune donnée"}
                </span>
                {(["XLSX", "PDF"] as const).map(format => {
                  const Icon = format === "PDF" ? FileText : FileSpreadsheet;
                  const busy = exporting === r.code + format;
                  return (
                    <Button key={format} size="sm" variant="outline" className="h-8 gap-1.5 text-xs"
                      disabled={!r.count || !!exporting || (ranged && invalid)}
                      aria-label={`${r.title} — ${format}`}
                      onClick={() => run(r.code, format, async () => { await r.generate(format); return r.count; }, ranged)}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> :
                        <Icon className={`h-4 w-4 ${format === "PDF" ? "text-red-500" : "text-emerald-600"}`} />}
                      {format === "PDF" ? "PDF" : "Excel"}
                    </Button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-3" data-testid="reports-tab">
      {group(dated, true)}
      {group(current, false)}
      {[...dated, ...current].every(r => r.allowed) && (
        <section className="flex flex-wrap justify-between items-center gap-3 bg-surface-panel px-4 py-3 rounded-xl">
          <div>
            <h3 className="text-sm font-semibold">Classeur de l’établissement</h3>
            <p className="text-xs text-muted-foreground">13 feuilles · Tout l’historique, y compris notes, grand livre et tarifs.</p>
          </div>
          <Button size="sm" className="gap-2" disabled={!!exporting}
            onClick={() => run("export-complet", "XLSX", workbook, false)}>
            {exporting === "export-completXLSX" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
            Exporter le classeur
          </Button>
        </section>
      )}
      {(session?.role === Role.SuperAdmin || session?.role === Role.FinancialOfficer) &&
        <Button variant="ghost" size="sm" onClick={() => navigate("/settings?tab=audit")}>
          Journal d’audit <ArrowRight className="ml-2 h-4 w-4" />
        </Button>}
    </div>
  );
}
