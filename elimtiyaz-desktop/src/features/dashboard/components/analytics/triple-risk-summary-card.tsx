import type { ReactNode } from "react";
import { Radar } from "lucide-react";
import { Button } from "../../../../shared/ui/button";
import { ExecutiveCard } from "./executive-card";
import type { deriveTripleRiskSummary } from "./executive-statistics";
import type { StudentRiskProfile } from "./operational-query-engine";
import { InfoTip } from "./info-tip";

export function TripleRiskSummaryCard({
  summary,
  headerActions,
  onInvestigate,
}: {
  summary: ReturnType<typeof deriveTripleRiskSummary>;
  profiles: readonly StudentRiskProfile[];
  headerActions?: ReactNode;
  onInvestigate?: () => void;
}) {
  const tripleCount = summary.tripleCriticalCount;

  return (
    <ExecutiveCard
      testId="triple-risk-summary-card"
      shellClassName={
        tripleCount > 0
          ? "border-status-danger/40"
          : "border-border/80"
      }
      icon={<Radar className="h-4 w-4 text-status-danger" />}
      title="Radar de Vigilance Multi-Critères"
      headerClassName="flex-col items-start"
      infoTip="risk.card"
      description="Élèves cumulant difficultés scolaires, absences et reste à payer familial"
      headerActions={headerActions}
      contentClassName="p-4 space-y-3.5 flex-1 flex flex-col justify-between"
    >
      <div className="flex flex-wrap gap-2 items-baseline justify-between">
        <div>
          <span className={`text-3xl font-semibold tabular-nums ${tripleCount ? "text-status-danger" : "text-foreground"}`}>
            {tripleCount}
          </span>
          <span className="text-xs text-muted-foreground block mt-0.5">
            élèves cumulant le triple risque critique
          </span>
        </div>
        <span className="text-xs font-medium text-muted-foreground">
          {summary.tripleCriticalPct}% cohorte
        </span>
      </div>

      {onInvestigate ? (
        <Button size="sm" variant="outline" onClick={onInvestigate}>Examiner les élèves concernés</Button>
      ) : <div
        className="grid grid-cols-3 gap-2 text-center text-xs"
        data-testid="triple-risk-counts"
      >
        <div className="rounded-lg bg-surface-elevated/40 p-2 border border-border/40">
          <span className="text-[10px] text-muted-foreground block flex items-center gap-0.5">
            Moyenne &lt; 10
            <InfoTip tip="risk.academic" size={10} className="shrink-0" />
          </span>
          <span className="text-sm font-bold font-mono text-status-warning">
            {summary.academicAlertCount}
          </span>
        </div>
        <div className="rounded-lg bg-surface-elevated/40 p-2 border border-border/40">
          <span className="text-[10px] text-muted-foreground block flex items-center gap-0.5">
            Absences ≥ 3
            <InfoTip tip="risk.attendance" size={10} className="shrink-0" />
          </span>
          <span className="text-sm font-bold font-mono text-status-warning">
            {summary.attendanceAlertCount}
          </span>
        </div>
        <div className="rounded-lg bg-surface-elevated/40 p-2 border border-border/40">
          <span className="text-[10px] text-muted-foreground block flex items-center gap-0.5">
            Reste à payer
            <InfoTip tip="risk.financial" size={10} className="shrink-0" />
          </span>
          <span className="text-sm font-bold font-mono text-status-danger">
            {summary.financialTensionCount}
          </span>
        </div>
      </div>}
    </ExecutiveCard>
  );
}
