// ============================================================================
// FILE: elimtiyaz-desktop/src/features/dashboard/components/analytics/cross-risk-card.tsx
// ============================================================================

import { InfoTip } from "./info-tip";
import { AlertTriangle, TrendingDown, Clock, Wallet, Bot } from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "../../../../shared/ui/card";
import { Button } from "../../../../shared/ui/button";
import type { ReactNode } from "react";
import { useAICopilot } from "../../../../ai/ui/ai-copilot-provider";
// T-503 (UI-334): the ONE reusable attachment surface for the inspection controls.
import { CardHeaderActions } from "./card-header-actions";
// T-503 (UI-335): the CANONICAL triple-risk summary — the SAME
// deriveTripleRiskSummary the pilotage view's radar consumes (one
// derivation, two presentations; the card's inline recount of the same
// four counts is retired — the §6/§9 no-parallel-implementation rule).
import type { TripleRiskSummary } from "./executive-statistics";

interface Props {
  /** T-503 (UI-335): the canonical summary — deriveTripleRiskSummary(riskProfiles). */
  summary: TripleRiskSummary;
  /** T-503 (UI-334): the inspection controls — rendered ON the card's header. */
  headerActions?: ReactNode;
  /**
   * T-503 (UI-335): the quadrant→console filter (the card's "Cliquez sur
   * un quadrant pour filtrer la console d'investigation" promise — wired
   * by the diagnostic view's tab state).
   */
  onSelectCategory?: (category: string) => void;
  /** Render inside the unified Diagnostic Actif module without a nested Card. */
  embedded?: boolean;
}

export function CrossRiskCard({
  summary,
  onSelectCategory,
  headerActions,
  embedded = false,
}: Props) {
  const { askAgent, canUse, setIsOpen: openCopilot } = useAICopilot();

  // T-503 (UI-335): ONE derivation — the counts come from the canonical
  // summary object (the tab's single deriveTripleRiskSummary call), never
  // recomputed here.
  const counts = {
    triple: summary.tripleCriticalCount,
    academic: summary.academicAlertCount,
    attendance: summary.attendanceAlertCount,
    financial: summary.financialTensionCount,
  };

  const handleLaunchEmergencyInvestigation = () => {
    const prompt =
      `Audit d'urgence sur les vulnérabilités de l'établissement :\n` +
      `- ${counts.triple} élève(s) en Triple Risque critique\n` +
      `- ${counts.academic} élève(s) en difficulté académique (GPA < 10)\n` +
      `- ${counts.attendance} élève(s) en alerte assiduité\n` +
      `- ${counts.financial} élève(s) dont la famille présente une tension financière élevée\n\n` +
      `Construis un plan de remédiation opérationnel avec priorisation et actions immédiates.`;

    openCopilot(true);
    void askAgent(prompt);
  };

  const panel = (
    <>
      <CardHeader className="py-3 px-4 border-b border-border/50 flex flex-row items-center justify-between flex-wrap gap-2">
        <div>
          <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-status-warning" />
            Triage des Vulnérabilités Croisées
            <InfoTip tip="crossRisk.card" />
          </CardTitle>
          <CardDescription className="text-xs text-muted-foreground">
            Choisissez le motif principal pour retrouver les élèves concernés.
          </CardDescription>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {canUse && <Button
            size="sm"
            variant="outline"
            onClick={handleLaunchEmergencyInvestigation}
            className="h-7 text-xs border-primary/40 text-primary gap-1.5"
          >
            <Bot className="h-3.5 w-3.5" />
            Audit IA
          </Button>}
          {/* T-503 (UI-334): the inspection controls live ON the matrix. */}
          <CardHeaderActions>{headerActions}</CardHeaderActions>
        </div>
      </CardHeader>

      <CardContent className="p-4 space-y-3 flex-1 flex flex-col justify-between">
        <div className="grid grid-cols-2 gap-3">
          {/* 1. Triple Risque */}
          <button type="button"
            onClick={() => onSelectCategory?.("triple_critical")}
            className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring p-3.5 rounded-md border border-status-danger/40 bg-status-danger/10 cursor-pointer hover:bg-status-danger/15 transition-all space-y-1"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-status-danger">
                Triple Risque
              </span>
              <AlertTriangle className="h-4 w-4 text-status-danger" />
            </div>
            <div className="text-2xl font-mono font-bold text-status-danger">
              {counts.triple}
            </div>
            <p className="text-[10px] text-muted-foreground">
              Notes, absences et reste à payer
            </p>
          </button>

          {/* 2. Échec scolaire */}
          <button type="button"
            onClick={() => onSelectCategory?.("academic_alert")}
            className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring p-3.5 rounded-md border border-status-warning/40 bg-status-warning/10 cursor-pointer hover:bg-status-warning/15 transition-all space-y-1"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-status-warning">
                Moyenne &lt; 10
              </span>
              <TrendingDown className="h-4 w-4 text-status-warning" />
            </div>
            <div className="text-2xl font-mono font-bold text-status-warning">
              {counts.academic}
            </div>
            <p className="text-[10px] text-muted-foreground">
              Décrochage pédagogique
            </p>
          </button>

          {/* 3. Assiduité */}
          <button type="button"
            onClick={() => onSelectCategory?.("attendance_alert")}
            className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring p-3.5 rounded-md border border-border/70 bg-surface-elevated/40 cursor-pointer hover:bg-surface-elevated/70 transition-all space-y-1"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-foreground">
                Assiduité
              </span>
              <Clock className="h-4 w-4 text-muted-foreground" />
            </div>
            <div className="text-2xl font-mono font-bold text-foreground">
              {counts.attendance}
            </div>
            <p className="text-[10px] text-muted-foreground">
              ≥ 3 absences non justifiées
            </p>
          </button>

          {/* 4. Retards de paiement */}
          <button type="button"
            onClick={() => onSelectCategory?.("financial_tension")}
            className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring p-3.5 rounded-md border border-border/70 bg-surface-elevated/40 cursor-pointer hover:bg-surface-elevated/70 transition-all space-y-1"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-foreground">
                Reste à payer élevé
              </span>
              <Wallet className="h-4 w-4 text-muted-foreground" />
            </div>
            <div className="text-2xl font-mono font-bold text-foreground">
              {counts.financial}
            </div>
            <p className="text-[10px] text-muted-foreground">
              Reste à payer ≥ 25 000 DA
            </p>
          </button>
        </div>

        <p className="text-[11px] text-muted-foreground text-center">
          Chaque élève est compté une fois, selon son motif principal.
        </p>
      </CardContent>
    </>
  );

  if (embedded) return <section className="min-w-0">{panel}</section>;
  return (
    <Card className="border-border/70 bg-surface-panel shadow-sm h-full flex flex-col justify-between">
      {panel}
    </Card>
  );
}
