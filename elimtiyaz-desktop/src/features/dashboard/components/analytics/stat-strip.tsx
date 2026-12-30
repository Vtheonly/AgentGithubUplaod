// ============================================================================
// FILE: elimtiyaz-desktop/src/features/dashboard/components/analytics/stat-strip.tsx
// ============================================================================

import { useMemo } from "react";
import {
  Wallet,
  Receipt,
  Scale,
  ArrowUpDown,
  Trophy,
  Activity,
} from "lucide-react";
import { formatDzd } from "../../../../core/format/currency";
import { derivePaymentStats, type PaymentStats } from "./analytics-derivations";
import type { Payment } from "../../../../domain/model/payment";
// T-447 (UI-325): the bilingual explainability tooltip (glossary: src/i18n/stats-tips.ts).
import { InfoTip } from "./info-tip";
import { TooltipHint } from "../../../../shared/ui/tooltip";

export interface StatStripProps {
  slice: readonly Payment[];
}

function StatTile({
  icon,
  label,
  value,
  sub,
  color,
  tip,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
  color: string;
  /** T-447 (UI-325): the glossary key for the tile's explanation tooltip. */
  tip?: string;
}) {
  return (
    <div className="min-w-0 p-3 flex flex-col justify-between space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground [overflow-wrap:anywhere] flex items-center gap-0.5">
          {label}
          {tip && <InfoTip tip={tip} size={10} className="shrink-0" />}
        </span>
        <div
          className="h-6 w-6 rounded-md flex items-center justify-center shrink-0"
          style={{
            backgroundColor: `${color}15`,
            color: color,
          }}
        >
          {icon}
        </div>
      </div>
      <TooltipHint content={value}><div
        className="font-mono text-base font-bold text-foreground tabular-nums [overflow-wrap:anywhere]"
      >
        {value}
      </div></TooltipHint>
      {sub && (
        <div className="text-[10px] text-muted-foreground [overflow-wrap:anywhere]">{sub}</div>
      )}
    </div>
  );
}

export function StatStrip({ slice }: StatStripProps) {
  const stats = useMemo(() => derivePaymentStats(slice), [slice]);

  return (
    <div
      className="grid rounded-xl bg-surface-panel [grid-template-columns:repeat(auto-fit,minmax(min(100%,155px),1fr))]"
      data-testid="analytics-stat-strip"
      data-count={stats.count}
      data-total={stats.total}
    >
      <StatTile
        icon={<Wallet className="h-3.5 w-3.5" />}
        label="Total Encaissé"
        tip="statStrip.total"
        value={formatDzd(stats.total, { compact: true })}
        color="var(--brand-blue, #349bd4)"
      />
      <StatTile
        icon={<Receipt className="h-3.5 w-3.5" />}
        label="Volume Transactions"
        tip="statStrip.count"
        value={String(stats.count)}
        sub="versements validés"
        color="var(--brand-cyan, #3dd6d0)"
      />
      <StatTile
        icon={<Scale className="h-3.5 w-3.5" />}
        label="Versement moyen"
        tip="statStrip.mean"
        value={stats.count > 0 ? formatDzd(stats.mean, { compact: true }) : "—"}
        sub="moyenne / opération"
        color="var(--status-success, #10b981)"
      />
      <StatTile
        icon={<Activity className="h-3.5 w-3.5" />}
        label="Versement central"
        tip="statStrip.median"
        value={
          stats.count > 0 ? formatDzd(stats.median, { compact: true }) : "—"
        }
        sub="moitié au-dessus, moitié en-dessous"
        color="var(--brand-violet, #8b5cf6)"
      />
      <StatTile
        icon={<Trophy className="h-3.5 w-3.5" />}
        label="Mois Record"
        tip="statStrip.bestMonth"
        value={stats.bestMonth ? stats.bestMonth.label : "—"}
        sub={
          stats.bestMonth
            ? formatDzd(stats.bestMonth.amount, { compact: true })
            : undefined
        }
        color="var(--brand-gold, #eab308)"
      />
      <StatTile
        icon={<ArrowUpDown className="h-3.5 w-3.5" />}
        label="Écart entre montants"
        tip="statStrip.stdDev"
        value={
          stats.count > 1 ? formatDzd(stats.stdDev, { compact: true }) : "—"
        }
        sub="grand écart = montants variés"
        color="var(--muted-foreground, #94a3b8)"
      />
    </div>
  );
}
