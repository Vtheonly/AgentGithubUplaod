// ============================================================================
// FILE: elimtiyaz-desktop/src/features/dashboard/components/insights-rail.tsx
// ============================================================================

/**
 * InsightsRail — Zone B Contextual Decision & Real-Time Action Rail.
 *
 * Combines:
 *   1. Operational follow-up summary over the real overdue census
 *   2. High-definition circular recovery gauge with linear gradient stroke
 *   3. Urgent relance priority list with one-click WhatsApp/Call triggers
 */

import {
  ArrowRight,
  Phone,
  Wallet,
  AlertTriangle,
  MessageCircle,
} from "lucide-react";
// T-546 (UI-352): the gauge track + gradient ride the LIVE palette tokens
// (the old rgba(255,255,255,0.08) track was invisible in Clair Épuré; the
// hardcoded #349bd4/#10b981 stops never followed the active theme).
import { chartPalette } from "../../../shared/ui/dashboard-theme";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../../shared/ui/card";
import { Button } from "../../../shared/ui/button";
import { formatDzdPlain, formatDzd } from "../../../core/format/currency";
import type { DebtSummary } from "../../../domain/model/payment";
// E2.5 / S-U5: the canonical WhatsApp handoff.
import { buildWhatsAppUrl, openWhatsApp } from "../../../shared/utils/whatsapp";

export interface InsightsRailProps {
  achieved: number;
  outstanding: number;
  overdueFamilies: number;
  deepOverdueFamilies: number;
  topDebtors: readonly DebtSummary[];
  onNavigateAlerts: () => void;
}

export function InsightsRail({
  achieved,
  outstanding,
  overdueFamilies,
  deepOverdueFamilies,
  topDebtors,
  onNavigateAlerts,
}: InsightsRailProps) {
  const totalExpected = achieved + outstanding;
  const percentage =
    totalExpected > 0
      ? Math.min(100, Math.round((achieved / totalExpected) * 100))
      : 0;

  // Circumference for r=38 (2 * pi * 38 ≈ 238.76)
  const circumference = 238.76;
  const strokeDashoffset = circumference - (circumference * percentage) / 100;
  const worst = topDebtors[0];

  return (
    <div className="space-y-4">
      {/* 1. Operational follow-up summary (deterministic, not AI-generated). */}
      <Card className="rounded-lg border border-border/70 bg-surface-panel">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-foreground text-sm font-semibold">
              <span>Priorités de recouvrement</span>
            </div>
          </div>

          {overdueFamilies === 0 ? (
            <p className="text-xs text-foreground leading-relaxed">
              Aucun retard enregistré sur la période active.
            </p>
          ) : (
            <div className="space-y-1.5 text-xs text-foreground leading-relaxed">
              <p>
                <strong>{overdueFamilies} familles</strong> cumulent un retard
                de paiement
                {deepOverdueFamilies > 0 && (
                  <>
                    , dont{" "}
                    <strong className="text-status-danger">
                      {deepOverdueFamilies} critiques (&gt; 60 j)
                    </strong>
                  </>
                )}
                .
              </p>
              {worst && (
                <p className="text-[11px] text-muted-foreground">
                  Priorité haute :{" "}
                  <strong className="text-foreground">
                    {worst.parentName}
                  </strong>{" "}
                  ({worst.daysOverdue} j de retard ·{" "}
                  {formatDzdPlain(worst.outstandingAmount)} DA).
                </p>
              )}
            </div>
          )}

          {overdueFamilies > 0 && (
            <Button
              size="sm"
              onClick={onNavigateAlerts}
              className="w-full h-8 text-xs font-semibold gap-1.5 bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm"
            >
              Voir les relances
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}
        </CardContent>
      </Card>

      {/* 2. Recovery Target Radial Gauge */}
      <Card className="rounded-xl border border-border/70 bg-surface-panel p-4 flex items-center gap-4">
        <div className="relative w-20 h-20 shrink-0 flex items-center justify-center">
          <svg
            className="w-full h-full transform -rotate-90"
            viewBox="0 0 100 100"
            aria-hidden="true"
          >
            <circle
              cx="50"
              cy="50"
              r="38"
              /* T-546: themed track — stroke-border class follows the active
                 palette (visible on white AND midnight). */
              className="stroke-border"
              strokeWidth="9"
              fill="transparent"
            />
            <circle
              cx="50"
              cy="50"
              r="38"
              stroke="url(#rail-gauge-grad)"
              strokeWidth="9"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              strokeLinecap="round"
              fill="transparent"
              className="transition-all duration-700 ease-out"
            />
            <defs>
              <linearGradient
                id="rail-gauge-grad"
                x1="0%"
                y1="0%"
                x2="100%"
                y2="100%"
              >
                {/* T-546: live token getters — the recovery gradient follows
                    the ACTIVE palette (light: #2563eb → #059669). */}
                <stop offset="0%" stopColor={chartPalette.primary} />
                <stop offset="100%" stopColor={chartPalette.success} />
              </linearGradient>
            </defs>
          </svg>
          <div className="absolute flex flex-col items-center">
            <span className="text-base font-bold font-mono text-foreground tabular-nums">
              {percentage}%
            </span>
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Part encaissée
          </p>
          <p className="text-sm font-bold font-mono text-foreground truncate">
            {formatDzd(achieved, { compact: true })} encaissés
          </p>
          <p className="text-xs text-muted-foreground font-mono truncate">
            Reste à payer : {formatDzd(outstanding, { compact: true })}
          </p>
          <div className="h-1 w-full rounded-full bg-muted/60 overflow-hidden mt-1">
            <div
              className="h-full bg-status-success rounded-full"
              style={{ width: `${percentage}%` }}
            />
          </div>
        </div>
      </Card>

      {/* 3. Priority Delinquency List */}
      <Card className="rounded-xl border border-border/70 bg-surface-panel shadow-sm">
        <CardHeader className="py-3 px-4 border-b border-border/50 flex flex-row items-center justify-between">
          <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
            <span>À Relancer en Priorité</span>
          </CardTitle>
          <span className="text-[10px] font-mono text-muted-foreground">
            {topDebtors.length} dossiers
          </span>
        </CardHeader>
        <CardContent className="p-3 space-y-2">
          {topDebtors.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-4">
              Aucun dossier en attente de relance.
            </p>
          ) : (
            topDebtors.slice(0, 4).map((d) => {
              // E2.5 / S-U5: the canonical WhatsApp handoff — the strip-
              // spaces-only cleaning kept the leading 0, which buildWhatsAppUrl
              // refuses (the app.tsx interceptor then silently no-ops); the
              // canonical normalization fixes 05xx → 213xx.
              const waTarget = d.parentPhone || "";
              const waUrl = buildWhatsAppUrl(waTarget);
              const isUrgent = d.daysOverdue > 45;

              return (
                <div
                  key={d.parentId}
                  className="group flex items-center justify-between gap-2 p-2 rounded-lg border border-border/50 bg-surface-elevated/20 hover:bg-surface-elevated/60 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-foreground truncate">
                      {d.parentName}
                    </p>
                    <div className="flex items-center gap-2 text-[10px] font-mono text-muted-foreground">
                      <span
                        className={
                          isUrgent ? "text-status-danger font-semibold" : ""
                        }
                      >
                        {d.daysOverdue} j retard
                      </span>
                      <span>·</span>
                      <span className="font-bold text-foreground">
                        {formatDzdPlain(d.outstandingAmount)} DA
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {waUrl && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0 text-status-success hover:bg-status-success/15"
                        onClick={() => void openWhatsApp(waTarget)}
                        title="WhatsApp"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 w-7 p-0 text-primary hover:bg-primary/15"
                      onClick={onNavigateAlerts}
                      title="Ouvrir le dossier"
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}
