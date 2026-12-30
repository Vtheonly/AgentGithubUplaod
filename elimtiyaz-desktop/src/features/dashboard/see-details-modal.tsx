// ============================================================================
// FILE: elimtiyaz-desktop/src/features/dashboard/see-details-modal.tsx
// T-536 (UI-350) restructure, 180th session: one number appears ONCE —
// totals live in table footers or the Pôles hero banner, never in
// duplicate tiles; ONE scroll surface (the modal body — no inner max-h
// caps); section cards carry icon titles (the 360° investigation-modal
// standard); the T-247 contracts (trio labels + real derivations + "—"
// degradation + unique donut total + "Garçons:" legend + "Relance"
// severity) and the T-355 DepartmentsTab contracts ("Total Encaissé
// (N versements)", unclaimed-category folding, "Aucun encaissement sur
// cette période.") are restored. Presentation only — every financial
// derivation is byte-identical to the pre-restructure implementation.
// ============================================================================

import { tableLabel } from "../../shared/ui/table-label";
import { useTranslation } from "react-i18next";
import { useMemo } from "react";
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Building2,
  CalendarDays,
  GraduationCap,
  Landmark,
  Receipt,
  Stethoscope,
  TrendingUp,
  Trophy,
  Users,
  Bus,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RTooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  ComposedChart,
  Line,
} from "recharts";
import type {
  RevenuePoint,
} from "../../domain/model/operations";
import type { Payment } from "../../domain/model/payment";
import { formatDzd, formatDzdPlain } from "../../core/format/currency";
import {
  AGING_BUCKET_LABELS_FR,
  paymentCategoryLabelFr,
  PAYMENT_CATEGORY_LABELS_FR,
  PAYMENT_STATUS_LABELS_FR,
  PAYMENT_METHOD_LABELS_FR,
  type PaymentCategory,
  type AgingBucket,
} from "../../domain/model/payment";
import { UnifiedModal } from "../../shared/ui/unified-modal";
import { Badge } from "../../shared/ui/badge";
import { StatusChip } from "../../shared/ui/status-chip";
import {
  PageTabs,
  PageTabList,
  PageTab,
  PageTabContent,
} from "../../shared/layout/page-tabs";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "../../shared/ui/card";
import { DASHBOARD_THEME, chartPalette } from "../../shared/ui/dashboard-theme";
import type { DashboardData } from "./tabs/overview-tab";
export type { DashboardData } from "./tabs/overview-tab";
import type { AnnualCoverage } from "./components/annual-coverage";
import { InfoTip } from "./components/analytics/info-tip";

const OPERATIONAL_UNITS: readonly {
  key: string;
  label: string;
  categories: readonly PaymentCategory[];
  color: string;
  icon: typeof GraduationCap;
}[] = [
  {
    key: "scolarite",
    label: "Scolarité & Pédagogie",
    categories: ["tuition", "books", "uniform", "second_apron"],
    // T-589: live getter — rides the ACTIVE palette (light-first), never a
    // module-load capture (the BUG-075 class).
    get color() {
      return chartPalette.primary;
    },
    icon: GraduationCap,
  },
  {
    key: "therapy",
    label: "Accompagnement & Thérapie",
    categories: ["therapy_psychology", "therapy_speech"],
    get color() {
      return chartPalette.gold;
    },
    icon: Stethoscope,
  },
  {
    key: "clubs",
    label: "Activités & Clubs",
    categories: ["extracurricular"],
    get color() {
      return chartPalette.coral;
    },
    icon: Trophy,
  },
  {
    key: "auxiliary",
    label: "Services de Vie Scolaire",
    categories: ["transport", "canteen"],
    get color() {
      return chartPalette.success;
    },
    icon: Bus,
  },
];

/**
 * The theoretical échéancier — 40% Sep (the registration tranche month),
 * 30% Déc, 30% Mar (the official 3-tranche calendar; ADR-017's price
 * matrix is the per-year source of truth, this only spreads the expected
 * total over the school year's milestone months for the comparison line).
 */
const TRANCHE_PROJECTION_MONTHS: ReadonlyArray<{
  label: string;
  share: number;
}> = [
  { label: "Sep", share: 0.4 },
  { label: "Déc", share: 0.3 },
  { label: "Mar", share: 0.3 },
];

function agingSeverity(bucket: AgingBucket): {
  label: string;
  className: string;
} {
  if (bucket === "0_30") {
    return {
      label: "Courant",
      className:
        "bg-status-success/15 text-status-success border-status-success/30",
    };
  }
  if (bucket === "31_60") {
    return {
      // T-247 contract label — "À surveiller" (b4a441e) broke the pin.
      label: "Relance",
      className:
        "bg-status-warning/15 text-status-warning border-status-warning/30",
    };
  }
  return {
    label: "Critique",
    className: "bg-status-danger/15 text-status-danger border-status-danger/30",
  };
}

function formatPaymentDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("fr-DZ", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function MetricSummaryTile({
  tip,
  label,
  value,
  subtext,
  tone = "default",
}: {
  label: string;
  value: string;
  tip?: string;
  subtext?: string;
  tone?: "default" | "primary" | "success" | "danger" | "warning";
}) {
  const toneClasses = {
    default: "text-foreground",
    primary: "text-primary",
    success: "text-status-success",
    danger: "text-status-danger",
    warning: "text-status-warning",
  };

  return (
    <div className="rounded-xl border border-border/70 bg-surface-elevated/40 p-3.5 space-y-1">
      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
        {label} {tip && <InfoTip tip={tip} />}
      </span>
      <p
        className={`text-xl font-mono font-bold ${toneClasses[tone]} tabular-nums [overflow-wrap:anywhere]`}
      >
        {value}
      </p>
      {subtext && (
        <p className="text-[11px] text-muted-foreground truncate">{subtext}</p>
      )}
    </div>
  );
}

export function medianAgeGroup(groups: DashboardData["demographics"]["age"]) {
  const known = groups.filter(g => !/non renseign|inconnu|unknown/i.test(g.label));
  const total = known.reduce((sum, g) => sum + g.count, 0);
  let cumulative = 0;
  for (const group of known) {
    cumulative += group.count;
    if (total && cumulative * 2 >= total) return group.label;
  }
  return "—";
}

/** Section card header with icon — the 360° investigation-modal standard. */
function SectionCardTitle({
  icon: Icon,
  children,
}: {
  icon: typeof TrendingUp;
  children: string;
}) {
  return (
    <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
      <Icon className="h-3.5 w-3.5 text-primary" />
      {children}
    </CardTitle>
  );
}

export function deriveTrancheProjection(
  revenue: readonly RevenuePoint[],
  totalExpected: number,
): Array<{ label: string; amount: number; targetProjection: number }> {
  return revenue.map((r) => {
    const rule = TRANCHE_PROJECTION_MONTHS.find((m) => m.label === r.label);
    return {
      label: r.label,
      amount: r.amount,
      targetProjection: rule ? Math.round(totalExpected * rule.share) : 0,
    };
  });
}

export function SeeDetailsModal({
  coverage,
  open,
  onOpenChange,
  initialTab = "revenue",
  data,
  payments = [],
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  initialTab?: "revenue" | "departments" | "demographics" | "debt";
  coverage?: AnnualCoverage;
  data: DashboardData;
  payments?: readonly Payment[];
}) {
  const { t } = useTranslation();

  const periodRevenue = useMemo(
    () => data.revenue.reduce((s, r) => s + r.amount, 0),
    [data.revenue],
  );
  const outstanding = data.kpis?.outstandingDebt ?? 0;
  const totalExpected = coverage?.billed ?? 0;
  const collectionRate = coverage?.rate;

  const projection = useMemo(
    () =>
      data.kpis
        ? deriveTrancheProjection(data.revenue, totalExpected)
        : data.revenue.map((r) => ({ ...r, targetProjection: 0 })),
    [data.revenue, data.kpis, totalExpected],
  );

  const genderTotal = useMemo(
    () => data.demographics.gender.reduce((s, g) => s + g.count, 0),
    [data.demographics.gender],
  );

  const recentPayments = useMemo(
    () =>
      [...payments]
        .sort(
          (a, b) =>
            new Date(b.collectedAt).getTime() -
            new Date(a.collectedAt).getTime(),
        )
        .slice(0, 15),
    [payments],
  );

  const totalDebt = useMemo(
    () => data.debtAging.reduce((s, b) => s + b.amount, 0),
    [data.debtAging],
  );
  const totalDebtFamilies = coverage?.overdueFamilies ?? "—";

  return (
    <UnifiedModal
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      variant="dialog"
      icon={BarChart3}
      iconTone="primary"
      title={t("dashboard.seeDetails")}
      description="Synthèse analytique globale — performances financières, effectifs et reste à payer"
      hideFooter
    >
      <PageTabs defaultValue={initialTab} variant="elevated">
        <PageTabList className="mb-4">
          <PageTab
            value="revenue"
            label={t("dashboard.sections.revenue")}
            icon={TrendingUp}
          />
          <PageTab
            value="departments"
            label={t("dashboard.sections.departments")}
            icon={Building2}
          />
          <PageTab
            value="demographics"
            label={t("dashboard.sections.demographics")}
            icon={Users}
          />
          <PageTab
            value="debt"
            label={t("dashboard.sections.debt")}
            icon={AlertCircle}
          />
        </PageTabList>

        {/* ────────── TAB 1: REVENUS ────────── */}
        <PageTabContent value="revenue">
          <div className="space-y-4">
            {/* The T-247 trio — real derivations, honest "—" without kpis.
                (T-536: "Budget Engagé Global" (tile1+tile2 arithmetic) and
                "Règlements Reçus" (the table badge already carries the
                count) removed — one number, one home.) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <MetricSummaryTile
                tip="overview.revenue" label="Paiements validés"
                value={formatDzd(periodRevenue)}
                subtext="Période sélectionnée"
                tone="success"
              />
              <MetricSummaryTile
                tip="overview.debt" label="Reste à payer annuel"
                value={data.kpis ? formatDzd(outstanding) : "—"}
                subtext="Toutes les familles"
                tone="danger"
              />
              <MetricSummaryTile
                tip="overview.coverage" label="Recouvrement annuel"
                value={collectionRate != null ? `${collectionRate}%` : "—"}
                subtext="Encaissé sur total attendu"
                tone="primary"
              />
            </div>

            <Card className="border-border/70 bg-surface-panel shadow-sm">
              <CardHeader className="border-b border-border/50 px-4 py-3">
                <SectionCardTitle icon={TrendingUp}>
                  Encaissements vs Échéancier Théorique (40% · 30% · 30%)
                </SectionCardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  Barres pleines : encaissements réels · Ligne pointillée :
                  jalons théoriques de rentrée
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4">
                <div className="h-[250px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={projection}
                      margin={{ top: 10, right: 10, bottom: 0, left: -10 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke={DASHBOARD_THEME.gridStroke}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        {...DASHBOARD_THEME.axisTick}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        {...DASHBOARD_THEME.axisTick}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`}
                      />
                      <RTooltip
                        contentStyle={DASHBOARD_THEME.tooltipStyle}
                        formatter={(v: number, name: string) => [
                          `${formatDzdPlain(v)} DZD`,
                          name === "amount" ? "Encaissé" : "Jalon cible",
                        ]}
                      />
                      <Bar isAnimationActive={false}
                        dataKey="amount"
                        name="amount"
                        fill={chartPalette.primary}
                        radius={[4, 4, 0, 0]}
                        barSize={24}
                      />
                      {data.kpis && (
                        <Line isAnimationActive={false}
                          type="monotone"
                          dataKey="targetProjection"
                          name="targetProjection"
                          stroke={chartPalette.gold}
                          strokeWidth={2}
                          strokeDasharray="4 4"
                          dot={{ r: 3, fill: chartPalette.gold }}
                        />
                      )}
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            <Card className="border-border/70 bg-surface-panel shadow-sm">
              <CardHeader className="border-b border-border/50 px-4 py-3 flex flex-row items-center justify-between">
                <div>
                  <SectionCardTitle icon={Receipt}>
                    Derniers Règlements Encaissés
                  </SectionCardTitle>
                  <CardDescription className="text-xs text-muted-foreground">
                    Journal chronologique des encaissements enregistrés
                  </CardDescription>
                </div>
                <Badge variant="outline" className="font-mono text-xs">
                  {payments.length} transactions
                </Badge>
              </CardHeader>
              <CardContent role="region" aria-label={tableLabel("recent")} tabIndex={0}
                className="overflow-x-auto min-w-0 max-w-full focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring p-0">
                {recentPayments.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                    Aucun versement n'a été enregistré pour cette période.
                  </div>
                ) : (
                  /* T-536: no inner max-h scroll cap — the table grows and
                     the modal body is the ONE scroll surface (88vh shell). */
                  <table className="w-full text-xs">
                    <thead className="bg-muted/30 text-left text-muted-foreground">
                      <tr className="border-b border-border/60">
                        <th className="px-4 py-2.5 font-medium">N° Reçu</th>
                        <th className="px-4 py-2.5 text-left font-medium">Date & Heure</th>
                        <th className="px-4 py-2.5 text-left font-medium">Prestation</th>
                        <th className="px-4 py-2.5 text-left font-medium">Mode</th>
                        <th className="px-4 py-2.5 text-left font-medium">Statut</th>
                        <th className="px-4 py-2.5 text-right font-medium">Montant</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40">
                      {recentPayments.map((payment) => (
                        <tr key={payment.id} className="hover:bg-accent/5">
                          <td className="px-4 py-2 font-mono font-medium text-foreground">
                            {payment.receiptNumber}
                          </td>
                          <td className="px-4 py-2 text-muted-foreground">
                            {formatPaymentDate(payment.collectedAt)}
                          </td>
                          <td className="px-4 py-2 text-foreground font-medium">
                            {paymentCategoryLabelFr(payment.category)}
                          </td>
                          <td className="px-4 py-2 text-muted-foreground">
                            {PAYMENT_METHOD_LABELS_FR[payment.method]}
                          </td>
                          <td className="px-4 py-2">
                            <StatusChip
                              label={PAYMENT_STATUS_LABELS_FR[payment.status]}
                              tone={payment.status === "paid" ? "success" : "warning"}
                            />
                          </td>
                          <td className="px-4 py-2 text-right font-mono font-bold">
                            {formatDzdPlain(payment.amount)} DA
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>
          </div>
        </PageTabContent>

        {/* ────────── TAB 2: PÔLES OPÉRATIONNELS ────────── */}
        <PageTabContent value="departments">
          <DepartmentsTab payments={payments} />
        </PageTabContent>

        {/* ────────── TAB 3: DÉMOGRAPHIE ────────── */}
        <PageTabContent value="demographics">
          <div className="space-y-4">
            {/* T-536: the total and the gender split live ONLY in the donut
                (center + legend) — the duplicate tiles are gone; what
                remains are the two numbers no chart below carries. */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <MetricSummaryTile
                label="Paliers Représentés"
                value={String(data.demographics.grade.filter(g => g.count > 0).length)}
                subtext="Niveaux pédagogiques actifs"
              />
              <MetricSummaryTile
                tip="overview.medianAge"
                label="Tranche d’âge médiane"
                value={medianAgeGroup(data.demographics.age)}
                subtext="Cohorte centrale des effectifs"
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7">
                <Card className="border-border/70 bg-surface-panel shadow-sm h-full">
                  <CardHeader className="border-b border-border/50 px-4 py-3">
                    <SectionCardTitle icon={GraduationCap}>
                      Distribution des Effectifs par Niveau
                    </SectionCardTitle>
                    <CardDescription className="text-xs text-muted-foreground">
                      Nombre d'élèves par niveau scolaire
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-4">
                    <div className="h-[260px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={data.demographics.grade}>
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke={DASHBOARD_THEME.gridStroke}
                            vertical={false}
                          />
                          <XAxis
                            dataKey="label"
                            {...DASHBOARD_THEME.axisTick}
                            axisLine={false}
                            tickLine={false}
                            angle={-25}
                            textAnchor="end"
                            height={45}
                          />
                          <YAxis
                            {...DASHBOARD_THEME.axisTick}
                            axisLine={false}
                            tickLine={false}
                            allowDecimals={false}
                          />
                          <RTooltip
                            contentStyle={DASHBOARD_THEME.tooltipStyle}
                            formatter={(v: number) => [`${v} élèves`, "Inscrits"]}
                          />
                          <Bar isAnimationActive={false}
                            dataKey="count"
                            fill={chartPalette.primary}
                            radius={[4, 4, 0, 0]}
                            barSize={20}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </CardContent>
                </Card>
              </div>

              <div className="lg:col-span-5 space-y-4">
                <Card className="border-border/70 bg-surface-panel shadow-sm">
                  <CardHeader className="border-b border-border/50 px-4 py-3">
                    <SectionCardTitle icon={Users}>
                      Répartition par Genre
                    </SectionCardTitle>
                  </CardHeader>
                  <CardContent className="p-4 flex items-center justify-between">
                    <div className="relative flex h-[130px] w-[130px] items-center justify-center shrink-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie isAnimationActive={false}
                            data={data.demographics.gender}
                            dataKey="count"
                            nameKey="label"
                            innerRadius={42}
                            outerRadius={58}
                            paddingAngle={3}
                            stroke="none"
                          >
                            {data.demographics.gender.map((_, i) => (
                              <Cell
                                key={i}
                                fill={
                                  [chartPalette.primary, chartPalette.gold, chartPalette.cyan][i % 3]
                                }
                              />
                            ))}
                          </Pie>
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-lg font-bold font-mono text-foreground">
                          {genderTotal}
                        </span>
                        <span className="text-[9px] uppercase text-muted-foreground">élèves</span>
                      </div>
                    </div>

                    <div className="space-y-2 text-xs flex-1 pl-4">
                      {data.demographics.gender.map((g, i) => (
                        <div key={g.label} className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5">
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{
                                backgroundColor: [chartPalette.primary, chartPalette.gold, chartPalette.cyan][i % 3],
                              }}
                            />
                            {/* T-247 contract: "Garçons:" / "Filles:" (colon). */}
                            <span className="text-muted-foreground">{g.label}:</span>
                          </span>
                          <span className="font-mono font-bold text-foreground">
                            {g.count} ({g.percent}%)
                          </span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                <Card className="border-border/70 bg-surface-panel shadow-sm">
                  <CardHeader className="border-b border-border/50 px-4 py-3">
                    <SectionCardTitle icon={CalendarDays}>
                      Pyramide des Âges
                    </SectionCardTitle>
                  </CardHeader>
                  <CardContent className="p-4">
                    <div className="h-[140px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={data.demographics.age} margin={{ top: 5, right: 0, bottom: 0, left: -20 }}>
                          <XAxis
                            dataKey="label"
                            {...DASHBOARD_THEME.axisTick}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            {...DASHBOARD_THEME.axisTick}
                            axisLine={false}
                            tickLine={false}
                            allowDecimals={false}
                          />
                          <RTooltip contentStyle={DASHBOARD_THEME.tooltipStyle} />
                          <Bar isAnimationActive={false}
                            dataKey="count"
                            fill={chartPalette.cyan}
                            radius={[3, 3, 0, 0]}
                            barSize={16}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>
          </div>
        </PageTabContent>

        {/* ────────── TAB 4: CRÉANCES ────────── */}
        <PageTabContent value="debt">
          <div className="space-y-4">
            {/* T-536: the encours and family totals live ONLY in the aging
                table's footer row below — the two tiles that restated them
                are gone. What remains: the two cross-bucket aggregates no
                table row carries directly. */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <MetricSummaryTile
                label="Retards de plus de 60 jours"
                tip="aging.card"
                value={String(coverage?.over60Families ?? "—")}
                subtext="Ancienneté des soldes"
                tone="danger"
              />
              <MetricSummaryTile
                label="Retard Moyen"
                value={
                  data.topDebtors.length > 0
                    ? `${Math.round(data.topDebtors.reduce((s, d) => s + d.daysOverdue, 0) / data.topDebtors.length)} jours`
                    : "—"
                }
                subtext="Dix soldes principaux · toutes années"
                tone="warning"
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5">
                <Card className="border-border/70 bg-surface-panel shadow-sm h-full">
                  <CardHeader className="border-b border-border/50 px-4 py-3">
                    <SectionCardTitle icon={AlertTriangle}>
                      Structure par Ancienneté
                    </SectionCardTitle>
                    <CardDescription className="text-xs text-muted-foreground">
                      Ventilation des impayés selon l'âge du retard
                    </CardDescription>
                  </CardHeader>
                  <CardContent role="region" aria-label={tableLabel("aging")} tabIndex={0}
                    className="overflow-x-auto min-w-0 max-w-full focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring p-0">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/30 text-left text-muted-foreground">
                        <tr className="border-b border-border/60">
                          <th className="px-3.5 py-2.5 font-medium">Tranche</th>
                          <th className="px-3 py-2.5 text-right font-medium">Reste à payer</th>
                          <th className="px-3 py-2.5 text-right font-medium">Familles</th>
                          <th className="px-3.5 py-2.5 text-right font-medium">Niveau</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/40">
                        {data.debtAging.map((b) => {
                          const sev = agingSeverity(b.bucket);
                          return (
                            <tr key={b.bucket} className="hover:bg-accent/5">
                              <td className="px-3.5 py-2.5 font-medium">
                                {AGING_BUCKET_LABELS_FR[b.bucket]}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono font-bold text-foreground">
                                {formatDzdPlain(b.amount)} DA
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono">{b.debtorCount}</td>
                              <td className="px-3.5 py-2.5 text-right">
                                <span
                                  className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${sev.className}`}
                                >
                                  {sev.label}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="border-t-2 border-border/60 bg-muted/20">
                        <tr className="font-semibold">
                          <td className="px-3.5 py-2.5 text-muted-foreground">Total</td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold text-foreground">
                            {formatDzdPlain(totalDebt)} DA
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold">
                            {totalDebtFamilies}
                          </td>
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </CardContent>
                </Card>
              </div>

              <div className="lg:col-span-7">
                <Card className="border-border/70 bg-surface-panel shadow-sm h-full">
                  <CardHeader className="border-b border-border/50 px-4 py-3">
                    <SectionCardTitle icon={Landmark}>
                      Dix soldes les plus élevés
                    </SectionCardTitle>
                    <CardDescription className="text-xs text-muted-foreground">
                      Toutes années confondues, échéances futures comprises
                    </CardDescription>
                  </CardHeader>
                  <CardContent role="region" aria-label={tableLabel("debtors")} tabIndex={0}
                    className="overflow-x-auto min-w-0 max-w-full focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring p-0">
                    {data.topDebtors.length === 0 ? (
                      <p className="py-8 text-center text-xs text-muted-foreground">
                        Aucun dossier débiteur enregistré.
                      </p>
                    ) : (
                      /* T-536: no inner max-h scroll cap — the table grows
                         and the modal body is the ONE scroll surface. */
                      <table className="w-full text-xs">
                        <thead className="bg-muted/30 text-left text-muted-foreground">
                          <tr className="border-b border-border/60">
                            <th className="px-3 py-2.5 font-medium w-10">#</th>
                            <th className="px-3 py-2.5 font-medium">Famille</th>
                            <th className="px-3 py-2.5 font-medium">Contact</th>
                            <th className="px-3 py-2.5 text-right font-medium">Retard</th>
                            <th className="px-3 py-2.5 text-right font-medium">Reste à payer</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/40">
                          {data.topDebtors.map((d, i) => (
                            <tr key={d.parentId} className="hover:bg-accent/5">
                              <td className="px-3 py-2 font-mono text-muted-foreground">
                                #{i + 1}
                              </td>
                              <td className="px-3 py-2 font-medium text-foreground truncate max-w-[150px]">
                                {d.parentName}
                              </td>
                              <td className="px-3 py-2 text-muted-foreground font-mono">
                                {d.parentPhone || "—"}
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-muted-foreground">
                                {d.daysOverdue} j
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-bold text-status-danger">
                                {formatDzdPlain(d.outstandingAmount)} DA
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>
          </div>
        </PageTabContent>
      </PageTabs>
    </UnifiedModal>
  );
}

function DepartmentsTab({ payments }: { payments: readonly Payment[] }) {
  const unitsWithTotals = OPERATIONAL_UNITS.map((u) => {
    const matchingPayments = payments.filter(
      (p) => p.category !== null && u.categories.includes(p.category),
    );
    const amount = matchingPayments.reduce((s, p) => s + p.amount, 0);
    const count = matchingPayments.length;
    return { ...u, amount, count };
  });

  const claimed = new Set(OPERATIONAL_UNITS.flatMap((u) => u.categories));
  const otherPayments = payments.filter(
    (p) => p.category === null || !claimed.has(p.category),
  );
  const otherAmount = otherPayments.reduce((s, p) => s + p.amount, 0);
  const grandTotal =
    unitsWithTotals.reduce((s, u) => s + u.amount, 0) + otherAmount;

  // T-355: the honest empty state — no fabricated zeros, no placeholder.
  if (payments.length === 0) {
    return (
      <Card className="border-border/70 bg-surface-panel shadow-sm">
        <CardContent className="py-12 text-center text-xs text-muted-foreground">
          Aucun encaissement sur cette période.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* T-355 hero banner — the ONE grand-total home ("Total Encaissé
          (N versements)"); the T-356 never-dropped contract surfaces the
          unclaimed-category residual here ("hors pôles"). */}
      <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Total Encaissé ({payments.length} versement{payments.length > 1 ? "s" : ""})
            </h3>
            <p className="mt-1 text-xl font-mono font-bold text-status-success tabular-nums">
              {formatDzdPlain(grandTotal)} DA
            </p>
            <p className="text-[11px] text-muted-foreground">
              {otherAmount > 0
                ? `Toutes unités — dont ${formatDzdPlain(otherAmount)} DA de prestations hors pôles identifiés`
                : "Toutes unités opérationnelles confondues"}
            </p>
          </div>
          <Badge variant="outline" className="font-mono text-xs">
            {payments.length} transactions
          </Badge>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {unitsWithTotals.map((u) => {
          const Icon = u.icon;
          const pct = grandTotal > 0 ? Math.round((u.amount / grandTotal) * 100) : 0;
          return (
            <Card key={u.key} className="border-border/70 bg-surface-panel shadow-sm">
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0"
                      style={{ backgroundColor: `${u.color}15`, color: u.color }}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-foreground">{u.label}</h4>
                      <span className="text-[10px] text-muted-foreground font-mono">
                        {u.count} versement{u.count > 1 ? "s" : ""}
                      </span>
                    </div>
                  </div>
                  <span
                    className="text-xs font-mono font-bold px-2 py-0.5 rounded-full border"
                    style={{
                      color: u.color,
                      borderColor: `${u.color}30`,
                      backgroundColor: `${u.color}10`,
                    }}
                  >
                    {pct}%
                  </span>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">Volume Encaissé</span>
                    <span className="font-mono font-bold text-foreground">
                      {formatDzdPlain(u.amount)} DA
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/60">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${pct}%`, backgroundColor: u.color }}
                    />
                  </div>
                </div>

                <div className="pt-2 border-t border-border/40 text-[11px] text-muted-foreground">
                  <span className="font-semibold text-foreground mr-1">Comprend :</span>
                  {u.categories.map((c) => PAYMENT_CATEGORY_LABELS_FR[c] ?? c).join(", ")}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
