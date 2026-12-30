/** Cleared payments by method, Sunday through Thursday in Algiers. */
import { SCHOOL_WEEK_ROWS as SCHOOL_WEEK } from "./analytics/analytics-derivations";
import { useMemo } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { CalendarCheck } from "lucide-react";
// T-468 (UI-329): the card-level explainability tooltip.
import { InfoTip } from "./analytics/info-tip";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "../../../shared/ui/card";
import { formatDzdPlain } from "../../../core/format/currency";
import { DASHBOARD_THEME, chartPalette } from "../../../shared/ui/dashboard-theme";
import { PAYMENT_METHOD_LABELS_FR, type Payment, type PaymentMethod } from "../../../domain/model/payment";
// T-502 (DATA-062): the school-local weekday resolver — the ONE reliable
// "which weekday was this payment recorded on" helper (Africa/Algiers,
// the school's calendar, never the machine's zone and never raw UTC).
import { schoolLocalWeekdayIndex } from "../../../domain/calc/shared/dates";

const METHODS: PaymentMethod[] = ["cash", "check", "transfer"];

export interface WeeklyRhythmDatum {
  day: string;
  cash: number;
  check: number;
  transfer: number;
}

/**
 * Derive the weekday × method collection matrix from REAL payments.
 * Pure function — exported for unit tests (T-243 test suite).
 *
 * T-502 (DATA-062): the weekday resolves in the SCHOOL's timezone
 * (Africa/Algiers — `schoolLocalWeekdayIndex`), never raw UTC: a payment
 * recorded at the Algiers counter Monday 00:30 local is Sunday 23:30
 * UTC, and the pre-T-502 `getUTCDay()` attributed it to Sunday — the
 * wrong day by the school's own calendar. Dates parse through ONE
 * resolver (full ISO timestamps, date-only strings and timestamptz wire
 * values all agree).
 */
export function deriveWeeklyRhythm(
  payments: readonly Payment[],
  range?: { from: string; to: string },
): WeeklyRhythmDatum[] {
  const fromTs = range ? Date.parse(`${range.from}T00:00:00Z`) : null;
  const toTs = range ? Date.parse(`${range.to}T00:00:00Z`) : null;
  const cells = SCHOOL_WEEK.map(() => ({ cash: 0, check: 0, transfer: 0 }));
  for (const p of payments) {
    if (p.status !== "paid") continue;
    const ts = Date.parse(p.collectedAt);
    if (Number.isNaN(ts)) continue;
    if (fromTs !== null && ts < fromTs) continue;
    if (toTs !== null && ts >= toTs) continue;
    const jsDay = schoolLocalWeekdayIndex(p.collectedAt);
    if (jsDay === null) continue; // unparseable date — skipped, never guessed
    const idx = SCHOOL_WEEK.findIndex((d) => d.jsDay === jsDay);
    if (idx === -1) continue; // Fri/Sat — outside the Algerian school week
    cells[idx][p.method] += p.amount;
  }
  return SCHOOL_WEEK.map((d, i) => ({ day: d.key, ...cells[i] }));
}

export function WeeklyOperatingRhythm({
  payments,
  range,
}: {
  payments: readonly Payment[];
  range?: { from: string; to: string };
}) {
  const data = useMemo(() => deriveWeeklyRhythm(payments, range), [payments, range]);
  const isEmpty = data.every((d) => d.cash === 0 && d.check === 0 && d.transfer === 0);

  return (
    <Card className="h-full border-border bg-surface-panel flex flex-col justify-between">
      <CardHeader className="pb-2 border-b border-border/50">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm font-semibold text-foreground flex items-center gap-2">
            <CalendarCheck className="h-3.5 w-3.5 text-primary" />
            Encaissements par jour
            <InfoTip tip="rhythm.card" />
          </CardTitle>
          <div className="flex items-center gap-3 text-[10px] font-mono text-muted-foreground shrink-0">
            {METHODS.map((m) => (
              <span key={m} className="flex items-center gap-1">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor:
                      m === "cash"
                        ? chartPalette.primary
                        : m === "check"
                          ? chartPalette.gold
                          : chartPalette.cyan,
                  }}
                />
                {PAYMENT_METHOD_LABELS_FR[m]}
              </span>
            ))}
          </div>
        </div>
        <CardDescription className="text-xs text-muted-foreground">
          Volume journalier au guichet (Dimanche à Jeudi)
        </CardDescription>
      </CardHeader>

      <CardContent className="pt-1 pb-3 flex-1">
        {isEmpty ? (
          <p className="text-xs text-muted-foreground text-center py-8">
            Aucun encaissement sur la période sélectionnée.
          </p>
        ) : (
          <div className="weekly-bars h-[160px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 5, right: 0, bottom: 0, left: -20 }}>
                <XAxis
                  dataKey="day"
                  {...DASHBOARD_THEME.axisTick}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  {...DASHBOARD_THEME.axisTick}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) => `${Math.round(v / 1000)}k`}
                />
                <Tooltip
                  contentStyle={DASHBOARD_THEME.tooltipStyle}
                  formatter={(val: number, name: string) => [
                    `${formatDzdPlain(val)} DZD`,
                    PAYMENT_METHOD_LABELS_FR[name as PaymentMethod] ?? name,
                  ]}
                />
                <Bar isAnimationActive={false} dataKey="cash" stackId="a" fill={chartPalette.primary} radius={[0, 0, 0, 0]} />
                <Bar isAnimationActive={false} dataKey="check" stackId="a" fill={chartPalette.gold} radius={[0, 0, 0, 0]} />
                <Bar isAnimationActive={false} dataKey="transfer" stackId="a" fill={chartPalette.cyan} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
