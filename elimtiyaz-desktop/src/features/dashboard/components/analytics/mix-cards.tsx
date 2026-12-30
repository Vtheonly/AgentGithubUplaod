// ============================================================================
// FILE: elimtiyaz-desktop/src/features/dashboard/components/analytics/mix-cards.tsx
// ============================================================================

import { useState, type ReactNode } from "react";
// T-447 (UI-325): the bilingual explainability tooltip (glossary: src/i18n/stats-tips.ts).
import { InfoTip } from "./info-tip";
// T-503 (UI-334): the ONE reusable attachment surface for the inspection controls.
import { CardHeaderActions } from "./card-header-actions";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { CreditCard, Layers } from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "../../../../shared/ui/card";
import {
  DASHBOARD_THEME,
  chartPalette,
} from "../../../../shared/ui/dashboard-theme";
import { formatDzd, formatDzdPlain } from "../../../../core/format/currency";
import type { Payment } from "../../../../domain/model/payment";
import { deriveDepartmentMix, deriveMethodMix, deriveCategoryMix } from "./analytics-derivations";

/** BUG-075 (T-589): the module-level `chartPalette` capture was the
 * T-546 stale-capture class's LAST survivor — these maps froze whatever
 * palette was active at import time, so switching themes never reached the
 * mix donut/bars. Both are now LIVE resolvers: every access re-reads the
 * ACTIVE palette (the same getter discipline as chartPalette itself). */
function methodColor(key: string): string {
  const colors: Record<string, string> = {
    get cash() {
      return chartPalette.primary;
    },
    get check() {
      return chartPalette.gold;
    },
    get transfer() {
      return chartPalette.cyan;
    },
  };
  return colors[key] ?? chartPalette.slate;
}

function categoryColor(index: number): string {
  const palette = () => [
    chartPalette.primary,
    chartPalette.cyan,
    chartPalette.violet,
    chartPalette.gold,
    chartPalette.success,
    chartPalette.info,
    chartPalette.danger,
  ];
  const p = palette();
  return p[index % p.length];
}

export function MethodMixCard({
  slice,
  headerActions,
}: {
  slice: readonly Payment[];
  /** T-503 (UI-334): the inspection controls — rendered ON the card's header. */
  headerActions?: ReactNode;
}) {
  const mix = deriveMethodMix(slice);
  const total = mix.reduce((s, m) => s + m.amount, 0);

  return (
    <Card
      className="border-border/70 bg-surface-panel shadow-sm h-full flex flex-col justify-between"
      data-testid="method-mix-card"
    >
      <CardHeader className="py-3 px-4 border-b border-border/50 flex flex-row items-center justify-between flex-wrap gap-2">
        <div>
          <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-primary" />
            Répartition par Mode de Paiement
            <InfoTip tip="methodMix.card" />
          </CardTitle>
          <CardDescription className="text-xs text-muted-foreground">
            Paiements filtrés : part du montant encaissé par mode
          </CardDescription>
        </div>
        {/* T-503 (UI-334): the inspection controls live ON the chart. */}
        <CardHeaderActions>{headerActions}</CardHeaderActions>
      </CardHeader>

      <CardContent className="p-4 flex-1 flex flex-col justify-center">
        {mix.length === 0 ? (
          <p
            className="text-xs text-muted-foreground text-center py-10"
            data-testid="method-mix-empty"
          >
            Aucun paiement ne correspond aux filtres actifs.
          </p>
        ) : (
          <div className="space-y-3">
            <div
              className="relative h-[160px] w-full flex items-center justify-center"
              data-testid="method-mix-chart"
            >
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie isAnimationActive={false}
                    data={mix}
                    dataKey="amount"
                    nameKey="label"
                    innerRadius={52}
                    outerRadius={72}
                    paddingAngle={3}
                    stroke="none"
                  >
                    {mix.map((m) => (
                      <Cell key={m.key} fill={methodColor(m.key)} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={DASHBOARD_THEME.tooltipStyle}
                    formatter={(val: number, name: string) => [
                      `${formatDzdPlain(val)} DZD`,
                      name,
                    ]}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">
                  Total
                </span>
                <span className="font-mono text-sm font-bold text-foreground">
                  {formatDzd(total, { compact: true })}
                </span>
              </div>
            </div>

            <div className="space-y-1.5" data-testid="method-mix-legend">
              {mix.map((m) => (
                <div
                  key={m.key}
                  className="flex items-center justify-between text-xs py-1 px-2 rounded-lg bg-surface-elevated/30 border border-border/30"
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: methodColor(m.key),
                      }}
                    />
                    <span className="font-medium text-foreground">
                      {m.label}
                    </span>
                  </span>
                  <span className="font-mono text-muted-foreground">
                    <strong className="text-foreground">{m.percent}%</strong> ·{" "}
                    {formatDzd(m.amount, { compact: true })}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function CategoryMixCard({
  slice,
  headerActions,
}: {
  slice: readonly Payment[];
  /** T-503 (UI-334): the inspection controls — rendered ON the card's header. */
  headerActions?: ReactNode;
}) {
  const [metric, setMetric] = useState<"amount" | "count">("amount");
  const [byDepartment, setByDepartment] = useState(false);
  const mix = byDepartment ? deriveDepartmentMix(slice) : deriveCategoryMix(slice);
  const maxMetric = Math.max(
    ...mix.map((m) => (metric === "amount" ? m.amount : m.count)),
    0,
  );

  return (
    <Card
      className="border-border/70 bg-surface-panel shadow-sm h-full flex flex-col justify-between"
      data-testid="category-mix-card"
    >
      <CardHeader className="py-3 px-4 border-b border-border/50 flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
            <Layers className="h-4 w-4 text-brand-cyan" />
            Répartition des encaissements
            <InfoTip tip="categoryMix.card" />
          </CardTitle>
          <CardDescription className="text-xs text-muted-foreground">
            <select aria-label="Regrouper les encaissements" className="max-w-full bg-surface-panel py-1 text-foreground"
              value={byDepartment ? "department" : "category"}
              onChange={event => setByDepartment(event.target.value === "department")}>
              <option value="category">Par prestation</option>
              <option value="department">Par département</option>
            </select>
          </CardDescription>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div
            className="flex items-center gap-1 rounded-md border border-border bg-surface-elevated/40 p-0.5 text-xs"
            data-testid="category-metric-toggle"
          >
            <InfoTip tip="categoryMix.toggle" size={11} />
            <button
              type="button"
              onClick={() => setMetric("amount")}
              aria-pressed={metric === "amount"}
              className={`px-2.5 py-1 rounded transition-colors ${
                metric === "amount"
                  ? "bg-primary text-primary-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Montant
            </button>
            <button
              type="button"
              onClick={() => setMetric("count")}
              aria-pressed={metric === "count"}
              className={`px-2.5 py-1 rounded transition-colors ${
                metric === "count"
                  ? "bg-primary text-primary-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Nb Opérations
            </button>
          </div>
          {/* T-503 (UI-334): the inspection controls live ON the chart. */}
          <CardHeaderActions>{headerActions}</CardHeaderActions>
        </div>
      </CardHeader>

      <CardContent className="p-4 flex-1">
        {mix.length === 0 ? (
          <p
            className="text-xs text-muted-foreground text-center py-10"
            data-testid="category-mix-empty"
          >
            Aucun paiement ne correspond aux filtres actifs.
          </p>
        ) : (
          <div className="h-[210px] w-full" data-testid="category-mix-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={mix}
                layout="vertical"
                margin={{ top: 0, right: 12, bottom: 0, left: 0 }}
              >
                <XAxis
                  type="number"
                  hide
                  domain={[0, maxMetric === 0 ? 1 : maxMetric]}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={130}
                  {...DASHBOARD_THEME.axisTick}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={DASHBOARD_THEME.tooltipStyle}
                  formatter={(val: number) => [
                    metric === "amount"
                      ? `${formatDzdPlain(val)} DZD`
                      : `${val} opération(s)`,
                    "Volume",
                  ]}
                />
                <Bar isAnimationActive={false} dataKey={metric} radius={[0, 4, 4, 0]} barSize={16}>
                  {mix.map((m, i) => (
                    <Cell key={m.key} fill={categoryColor(i)} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
