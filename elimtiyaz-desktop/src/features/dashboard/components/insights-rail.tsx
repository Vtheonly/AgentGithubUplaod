import { ArrowRight, MessageCircle } from "lucide-react";
import { formatDzd } from "../../../core/format/currency";
import type { DebtSummary } from "../../../domain/model/payment";
import { buildWhatsAppUrl, openWhatsApp } from "../../../shared/utils/whatsapp";
import { InfoTip } from "./analytics/info-tip";
import type { DebtTriage } from "./analytics/executive-statistics";
import type { AnnualCoverage } from "./annual-coverage";

export function InsightsRail({ coverage, triage, contacts, onNavigateAlerts, onOpenParent }: {
  coverage: AnnualCoverage;
  triage: DebtTriage;
  contacts: ReadonlyMap<string, DebtSummary>;
  onNavigateAlerts: () => void;
  onOpenParent?: (id: string) => void;
}) {
  const { pastDue, critical } = triage.funnelFamilyCounts;
  const { rate, paid, billed } = coverage;
  return (
    <section className="collection-summary bg-surface-panel rounded-xl px-4 py-3 [overflow-wrap:anywhere]">
      <div className="space-y-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          Recouvrement annuel <InfoTip tip="overview.coverage" />
        </h3>
        {rate === null ? <p className="text-sm text-muted-foreground">Aucune échéance facturée.</p> : <>
          <p className="text-3xl font-semibold tabular-nums tracking-tight">{rate} %</p>
          <div className="h-2 rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary" style={{width: rate + "%"}} />
          </div>
          <p className="text-xs text-muted-foreground">
            <strong className="text-foreground">{formatDzd(paid)}</strong> réglés sur {formatDzd(billed)} facturés
          </p>
        </>}
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            Relances prioritaires <InfoTip tip="overview.followUp" />
          </h3>
          <button type="button" onClick={onNavigateAlerts} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            Voir les alertes <ArrowRight size={14} />
          </button>
        </div>
        {!pastDue ? <p className="text-sm text-muted-foreground">Aucun retard enregistré pour cette année.</p> : <>
          <p className="text-xs text-muted-foreground mb-2">
            {pastDue} {pastDue === 1 ? "famille" : "familles"} en retard
            {critical > 0 && <strong className="text-status-danger"> · {critical} au-delà du seuil critique</strong>}
          </p>
          <ul className="divide-y divide-border/40">
            {triage.priorities.map(({ parentId, late, worstDaysOverdue }) => {
              const contact = contacts.get(parentId);
              const phone = contact?.parentPhone ?? "";
              const name = contact?.parentName || "Dossier familial";
              return <li key={parentId} className="flex flex-wrap gap-x-3 gap-y-1 items-center py-1 text-xs tabular-nums">
                <button type="button" className="flex-1 basis-28 text-left font-medium hover:text-primary" disabled={!onOpenParent}
                  onClick={() => onOpenParent?.(parentId)}>{name}</button>
                <span className="text-muted-foreground">{worstDaysOverdue} j</span>
                <strong>{formatDzd(late)}</strong>
                {buildWhatsAppUrl(phone) && <button type="button" className="text-status-success p-1" aria-label={`WhatsApp · ${name}`} onClick={() => void openWhatsApp(phone)}><MessageCircle size={15} /></button>}
              </li>;
            })}
          </ul>
        </>}
      </div>
    </section>
  );
}
