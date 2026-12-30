// ============================================================================
// FILE: elimtiyaz-desktop/src/features/dashboard/tabs/overview-tab.tsx
// ============================================================================

import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { annualCoverage, type AnnualCoverage } from "../components/annual-coverage";
import { fr } from "@/i18n/fr";
import { useTranslation } from "react-i18next";
import { SparklineKpiCard } from "../components/sparkline-kpi-card";
import {
  RecoveryFunnelCard,
  deriveRecoveryFunnel,
} from "../components/recovery-funnel-card";
import { WeeklyOperatingRhythm } from "../components/weekly-operating-rhythm";
import { InsightsRail } from "../components/insights-rail";
import { DashboardCalendar } from "../dashboard-calendar";
import { WaveVelocityCard } from "../components/analytics/executive-cards";
import { deriveDebtTriage } from "../components/analytics/executive-statistics";
import {
  derivePooledTrancheWaves,
  deriveNonWaveSummary,
} from "../../../domain/calc/payment/tranche-waves";
import type { DebtAgingThresholds } from "../../../domain/calc/ledger/debt-aging";
import {
  ThresholdsConfigTrigger,
  type ThresholdsConfigApi,
  type ThresholdsConfigScope,
} from "../../settings/contextual-thresholds-config";
import type { DashboardKpi, RevenuePoint, DebtByAgingBucket } from "../../../domain/model/operations";
import type { DebtSummary, Payment, Installment } from "../../../domain/model/payment";
import { formatDzd } from "../../../core/format/currency";
import { DashboardLayoutEditor, type DashboardLayoutItem } from "../dashboard-layout-editor";
import type { Demographics } from "./types";

export interface DashboardData {
  kpis: DashboardKpi | null;
  revenue: RevenuePoint[];
  debtAging: DebtByAgingBucket[];
  demographics: Demographics;
  topDebtors: DebtSummary[];
}

const WAVE_METER_SCOPE: ThresholdsConfigScope = {
  title: "Vagues de tranches",
  params: ["gracePeriodDays"],
  hint: "Les compteurs « En retard / À échoir » de ce composant suivent le délai de grâce configuré.",
};
const RECOVERY_FUNNEL_SCOPE: ThresholdsConfigScope = {
  title: "Entonnoir de recouvrement",
  params: [
    "gracePeriodDays",
    "yellowDays",
    "redDays",
    "amountYellowDzd",
    "amountRedDzd",
  ],
  hint: "L’escalade des phases suit la hiérarchie de seuils en jours configurée ; les bandes de montant par famille suivent les seuils DZD configurés.",
};

// Derive wave totals only after the operator opens the breakdown.
function OverviewWaves({ installments, thresholds, config }: {
  installments: readonly Installment[];
  thresholds?: DebtAgingThresholds;
  config?: ThresholdsConfigApi | null;
}) {
  const totals = useMemo(() => {
    const nowEpochMs = Date.now();
    return {
      nowEpochMs,
      pooled: derivePooledTrancheWaves(installments, nowEpochMs, thresholds),
      nonWave: deriveNonWaveSummary(installments, nowEpochMs, thresholds),
    };
  }, [installments, thresholds]);
  return <WaveVelocityCard {...totals} waves={[]} variant="hero"
    headerActions={<ThresholdsConfigTrigger scope={WAVE_METER_SCOPE} config={config} />} />;
}

function Breakdown({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <section className="rounded-xl bg-surface-panel">
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
      className="flex w-full items-center justify-between p-4 text-left text-sm font-medium hover:text-primary">
      {title}<ChevronDown size={16} className={open ? "rotate-180" : ""} />
    </button>
    {open && children}
  </section>;
}

export function OverviewTab({
  coverage,
  debtSummaries,
  onOpenParent,
  data,
  payments,
  installments,
  range,
  onDrillDown,
  onGoToAlerts,
  editing = false,
  debtThresholds,
  thresholdsConfig,
}: {
  data: DashboardData;
  coverage?: AnnualCoverage;
  debtSummaries?: readonly DebtSummary[];
  onOpenParent?: (id: string) => void;
  payments: readonly Payment[];
  installments: readonly Installment[];
  range?: { from: string; to: string };
  onDrillDown: (kpi: "students" | "monthlyRevenue" | "outstandingDebt") => void;
  onGoToAlerts: () => void;
  editing?: boolean;
  debtThresholds?: DebtAgingThresholds;
  thresholdsConfig?: ThresholdsConfigApi | null;
}) {
  const { t } = useTranslation();
  const { kpis, revenue, topDebtors } = data;
  const contacts = useMemo(() => new Map((debtSummaries ?? topDebtors).map(d => [d.parentId, d])), [debtSummaries, topDebtors]);
  const triage = useMemo(
    () => deriveDebtTriage(installments, Date.now(), debtThresholds),
    [installments, debtThresholds],
  );
  const funnelStages = useMemo(() => deriveRecoveryFunnel(triage), [triage]);

  // Compare only complete months. Future zero buckets are not a decline.
  const complete = revenue.filter((_, index) => {
    if (!range) return true;
    const start = new Date(range.from);
    const month = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + index, 1);
    const end = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + index + 1, 1);
    return month >= start.getTime() && end <= Math.min(Date.now(), Date.parse(range.to));
  });
  const last = complete.at(-1);
  const prev = complete.at(-2);
  const momDelta = last && prev && prev.amount > 0 ? Math.round(((last.amount - prev.amount) / prev.amount) * 100) : undefined;
  const outstanding = kpis?.outstandingDebt ?? 0;
  const overdueNow = kpis?.overdueAmount ?? 0;

  const items: DashboardLayoutItem[] = [
    {
      id: "kpi-students",
      label: "Élèves / familles",
      x: 0,
      y: 0,
      w: 3,
      h: 3,
      minW: 2,
      maxW: 6,
      minH: 3,
      maxH: 8,
      content: (
        <SparklineKpiCard
          label={t("dashboard.kpi.totalStudents")}
          tip="overview.students"
          value={kpis ? kpis.totalStudents.toLocaleString("fr-FR") : "—"}
          subValue={kpis ? `${kpis.totalParents.toLocaleString("fr-FR")} familles` : undefined}
          tone="primary"
          gradientKey="students"
          onClick={() => onDrillDown("students")}
        />
      ),
    },
    {
      id: "kpi-revenue",
      label: "Encaissements",
      x: 3,
      y: 0,
      w: 3,
      h: 3,
      minW: 2,
      maxW: 6,
      minH: 3,
      maxH: 8,
      content: (
        <SparklineKpiCard
          label="Encaissements"
          tip="overview.revenue"
          value={kpis ? formatDzd(kpis.monthlyRevenue, { compact: true }) : "—"}
          deltaPercent={momDelta}
          trend={complete.map(point => point.amount)}
          deltaPeriod={last && prev ? last.label + " / " + prev.label : undefined}
          subValue={momDelta === undefined ? "Période sélectionnée" : undefined}
          tone="success"
          gradientKey="monthly-revenue"
          onClick={() => onDrillDown("monthlyRevenue")}
        />
      ),
    },
    {
      id: "kpi-debt",
      label: fr.dashboard.kpi.outstandingDebt,
      x: 6,
      y: 0,
      w: 3,
      h: 3,
      minW: 2,
      maxW: 6,
      minH: 3,
      maxH: 8,
      content: (
        <SparklineKpiCard
          label={t("dashboard.kpi.outstandingDebt")}
          tip="overview.debt"
          value={kpis ? formatDzd(outstanding, { compact: true }) : "—"}
          subValue={overdueNow > 0 && overdueNow === outstanding ? "Totalité en retard" : overdueNow > 0 ? formatDzd(overdueNow, { compact: true }) + " en retard" : "Aucun retard"}
          tone="danger"
          gradientKey="outstanding-debt"
          onClick={() => onDrillDown("outstandingDebt")}
        />
      ),
    },
    {
      id: "kpi-attendance",
      label: "Présence du jour",
      x: 9,
      y: 0,
      w: 3,
      h: 3,
      minW: 2,
      maxW: 6,
      minH: 3,
      maxH: 8,
      content: (
        <SparklineKpiCard
          label="Présence du jour"
          tip="overview.attendance"
          value={kpis?.attendanceRateToday != null ? `${Math.round(kpis.attendanceRateToday * 100)}%` : "—"}
          tone="primary"
          gradientKey="attendance-today"
          subValue={kpis?.attendanceRateToday == null ? "Aucun pointage" : "Retards inclus"}
        />
      ),
    },
    {
      id: "insights", label: "Recouvrement et relances", x: 0, y: 3, w: 12, h: 5, minW: 4, minH: 4,
      content: <InsightsRail coverage={coverage ?? annualCoverage(installments)} triage={triage}
        contacts={contacts} onOpenParent={onOpenParent} onNavigateAlerts={onGoToAlerts} />,
    },
    {
      id: "wave-velocity",
      label: "Échéancier",
      x: 0,
      y: 8,
      w: 8,
      h: 12,
      minW: 5,
      maxW: 12,
      minH: 10,
      maxH: 22,
      content: (
        <Breakdown title="Détail des tranches et services">
          <OverviewWaves installments={installments} thresholds={debtThresholds} config={thresholdsConfig} />
        </Breakdown>
      ),
    },
    {
      id: "recovery-funnel",
      label: "Étapes de relance",
      x: 8,
      y: 8,
      w: 4,
      h: 12,
      minW: 3,
      maxW: 12,
      minH: 8,
      maxH: 22,
      content: (
        <Breakdown title="Étapes de relance">
        <RecoveryFunnelCard
          stages={funnelStages}
          installments={installments}
          debtThresholds={debtThresholds}
          headerActions={
            <ThresholdsConfigTrigger scope={RECOVERY_FUNNEL_SCOPE} config={thresholdsConfig} />
          }
        />
        </Breakdown>
      ),
    },
    {
      id: "weekly-rhythm",
      label: "Rythme hebdomadaire",
      x: 0,
      y: 20,
      w: 4,
      h: 10,
      minW: 3,
      maxW: 12,
      minH: 8,
      maxH: 18,
      content: <WeeklyOperatingRhythm payments={payments} range={range} />,
    },
    {
      id: "calendar",
      label: "Calendrier opérationnel",
      x: 4,
      y: 20,
      w: 8,
      h: 10,
      minW: 4,
      maxW: 12,
      minH: 8,
      maxH: 22,
      content: <DashboardCalendar />,
    },
  ];

  return (
    <div className="pb-8">
      <DashboardLayoutEditor storageKey="overview" items={items} editing={editing} />
    </div>
  );
}
