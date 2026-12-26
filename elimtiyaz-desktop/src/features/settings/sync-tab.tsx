/**
 * SyncTab — Settings tab for monitoring + managing the sync queue.
 *
 * Surfaces the SyncService state in a human-friendly way:
 *   - Status card (online/offline + Supabase configured)
 *   - Queue summary (pending / synced / failed / skipped mock)
 *   - Last sync timestamp + last error
 *   - Manual "Sync now" button
 *   - Manual "Check connection" probe button
 *   - Queue table (first 50 entries, with the last error as a row tooltip)
 *   - "Clear queue" admin action (with confirmation)
 *
 * T-171 (SYNC-200) additions:
 *   - "Réessayer les échecs (N)" — re-queue terminal-failed entries for a
 *     fresh retry cycle (the pre-T-171 UI had NO recovery path: failed
 *     entries were dead forever and "Synchroniser maintenant" answered
 *     "Aucune entrée à synchroniser" while the topbar badge showed them).
 *   - "Supprimer les échecs (N)" — discard stale residue (destructive,
 *     confirmed) for entries whose data is already server-side.
 *   - Honest toasts: a no-op drain with failed entries says so instead of
 *     the misleading "Aucune entrée à synchroniser".
 *
 * Built with the same shadcn-style primitives as every other tab.
 */
import { tableLabel } from "../../shared/ui/table-label";
import { useEffect, useState } from "react";
import { SchoolButton } from "../auth/school-button";
import { DirectoryButton } from "../auth/offline-directory";
import { RefreshCw, Trash2, AlertCircle, CheckCircle2, Clock, CloudOff, Cloud, RotateCcw } from "lucide-react";
import { useAuth } from "../../app/providers/auth-provider";
import { useSyncStatus, useSyncActions } from "../../app/providers/sync-provider";
import type { SyncQueueEntry } from "../../infrastructure/sync/sync-types";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "../../shared/ui/card";
import { Button } from "../../shared/ui/button";
import { Badge } from "../../shared/ui/badge";
import { StatusChip } from "../../shared/ui/status-chip";
import { ConfirmModal } from "../../shared/ui/unified-modal";
import { useToast } from "../../app/providers/toast-provider";
import { formatDateTime } from "../../core/format/date";
import { GitMerge } from "lucide-react";
import { ConflictResolverModal } from "./conflict-resolver-modal";
import { TooltipHint } from "../../shared/ui/tooltip";

export function SyncTab() {
  const { session } = useAuth();
  // Drop the previous account's open resolver, pending confirmation and rows.
  return <SessionSyncTab key={JSON.stringify([session?.tenantId, session?.userId])} />;
}

function SessionSyncTab() {
  const status = useSyncStatus();
  const actions = useSyncActions();
  const toast = useToast();
  const [entries, setEntries] = useState<SyncQueueEntry[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [probing, setProbing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // T-298 (OFFLINE-400): the resolver entry opened from this tab.
  const [resolverEntry, setResolverEntry] = useState<SyncQueueEntry | null>(null);

  // Refresh the queue entries whenever the snapshot changes.
  useEffect(() => {
    if (!status) return;
    let active = true;
    void (async () => {
      try {
        const all = await actions.listEntries();
        if (!active) return;
        // Sort: conflicts first (they block the push), then pending, then
        // failed, then synced, then skipped_mock.
        const order: Record<string, number> = { conflict: 0, pending: 1, failed: 2, synced: 3, skipped_mock: 4 };
        all.sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));
        setEntries(all.slice(0, 50));
      } catch (err) {
        if (!active) return;
        setEntries([]);
        console.error("[SyncTab] Failed to load entries:", err);
      }
    })();
    return () => { active = false; };
  }, [status, actions]);

  if (!status) {
    return <div className="text-sm text-muted-foreground">Chargement…</div>;
  }

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const result = await actions.syncNow();
      if (result.lastError) {
        toast.showError("Synchronisation interrompue", "Vérifiez la file avant de réessayer.");
      } else if (result.failed > 0) {
        toast.showError("Échecs de synchronisation", `${result.failed} entrée(s) en échec.`);
      } else if (result.pendingCount > 0) {
        toast.showWarning("Synchronisation incomplète", `${result.pendingCount} entrée(s) en attente.`);
      } else if (result.pushed > 0) {
        toast.showSuccess("Synchronisation terminée", `${result.pushed} entrée(s) synchronisée(s).`);
      } else if (status.failedCount > 0) {
        // T-171 (SYNC-200): the drain only processes PENDING entries —
        // terminal failures are not retried by "Synchroniser maintenant".
        // The pre-T-171 toast ("Aucune entrée à synchroniser") was a lie by
        // omission when the queue held stuck failures.
        toast.showWarning(
          "Aucune entrée en attente",
          `${status.failedCount} entrée(s) restent en échec — utilisez « Réessayer les échecs » ou supprimez-les si les données existent déjà côté serveur.`,
        );
      } else {
        toast.showInfo("Synchronisation", "Aucune entrée à synchroniser — la file est à jour.");
      }
    } finally {
      setSyncing(false);
    }
  };

  // T-171 (SYNC-200): re-queue every terminal-failed entry for a fresh
  // retry cycle (attempts reset → full backoff budget).
  const handleRetryFailed = async () => {
    setRetrying(true);
    try {
      const count = await actions.retryFailed();
      if (count > 0) {
        toast.showSuccess(
          "Réessai programmé",
          `${count} entrée(s) en échec reprogrammée(s) — nouvelle tentative en cours.`,
        );
        // The retry already schedules a debounced drain; also run one now
        // so the user sees the outcome immediately.
        const result = await actions.syncNow().catch(() => null);
        if (result && result.failed > 0) {
          toast.showError("Échecs persistants", `${result.failed} entrée(s) échouent toujours — vérifiez l'erreur au survol d'une ligne. Si les données existent déjà côté serveur, supprimez ces entrées.`);
        }
      } else {
        toast.showInfo("Réessai", "Aucune entrée en échec à relancer.");
      }
    } finally {
      setRetrying(false);
    }
  };

  // T-171 (SYNC-200): discard stale residue (destructive — confirmed).
  const handleDiscardFailed = async () => {
    setConfirmDiscard(false);
    const count = await actions.discardFailed();
    toast.showSuccess("Échecs supprimés", `${count} entrée(s) en échec supprimée(s) de la file locale.`);
  };

  const handleProbe = async () => {
    setProbing(true);
    try {
      const ok = await actions.probeNow();
      if (ok) {
        toast.showSuccess("Connexion", "Le réseau est accessible.");
      } else {
        toast.showError("Connexion", "Aucune connexion réseau détectée.");
      }
    } finally {
      setProbing(false);
    }
  };

  const handleClear = async () => {
    try {
      await actions.clearQueue();
      toast.showSuccess("File d'attente", "Vos entrées pour cet établissement ont été supprimées.");
    } catch {
      toast.showError("Suppression impossible", "Vérifiez votre session et attendez la fin de la synchronisation.");
    } finally {
      setConfirmClear(false);
    }
  };

  return (
    <div className="space-y-4 max-w-4xl">
      <DirectoryButton /> <SchoolButton />
      {/* Status card */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            {status.online ? (
              <Cloud className="h-4 w-4 text-status-success" />
            ) : (
              <CloudOff className="h-4 w-4 text-muted-foreground" />
            )}
            État de la synchronisation
          </CardTitle>
          <CardDescription>
            Les données importées depuis Excel sont synchronisées avec Supabase lorsque le réseau est disponible.
            Les données mock sont exclues de toute synchronisation.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <StatusRow
              label="Réseau"
              value={status.online ? "En ligne" : "Hors ligne"}
              tone={status.online ? "success" : "muted"}
            />
            <StatusRow
              label="Supabase"
              value={status.supabaseConfigured ? "Configuré" : "Non configuré"}
              tone={status.supabaseConfigured ? "success" : "warning"}
            />
            <StatusRow
              label="Synchronisation"
              value={status.syncing ? "En cours…" : "Inactive"}
              tone={status.syncing ? "info" : "muted"}
            />
            <StatusRow
              label="Dernière synchro"
              value={status.lastSyncAt ? formatDateTime(status.lastSyncAt) : "Jamais"}
              tone="muted"
            />
          </div>
          {status.lastError && (
            <div className="rounded-md border border-status-danger/30 bg-status-danger/5 p-3 text-xs text-status-danger flex items-start gap-2">
              <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span>{status.lastError}</span>
            </div>
          )}
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={handleSyncNow}
              disabled={syncing || status.syncing || !status.online || !status.supabaseConfigured}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing || status.syncing ? "animate-spin" : ""}`} />
              Synchroniser maintenant
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={handleProbe}
              disabled={probing}
            >
              {probing ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Cloud className="h-3.5 w-3.5" />}
              Vérifier la connexion
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Queue summary */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">File d'attente</CardTitle>
          <CardDescription>
            Les entrées sont traitées automatiquement lorsque le réseau est disponible.
            Les données mock sont marquées « exclue » et ne sont jamais envoyées à Supabase.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-5 gap-3 mb-4">
            <QueueStat label="En attente" value={status.pendingCount} tone="warning" icon={<Clock className="h-3.5 w-3.5" />} />
            <QueueStat label="Synchronisées" value={status.syncedCount} tone="success" icon={<CheckCircle2 className="h-3.5 w-3.5" />} />
            <QueueStat label="Échecs" value={status.failedCount} tone="danger" icon={<AlertCircle className="h-3.5 w-3.5" />} />
            <QueueStat label="Conflits" value={status.conflictCount} tone="danger" icon={<GitMerge className="h-3.5 w-3.5" />} />
            <QueueStat label="Exclues (mock)" value={status.skippedMockCount} tone="muted" icon={<Trash2 className="h-3.5 w-3.5" />} />
          </div>

          {/* T-298 (OFFLINE-400): the 3-way conflict work list — parked
              entries NEVER push until a human resolves them. */}
          {status.conflictCount > 0 && (
            <div className="rounded-md border border-status-danger/30 bg-status-danger/5 p-3 mb-4 space-y-2" data-testid="sync-conflict-section">
              <p className="text-xs text-status-danger flex items-start gap-2">
                <GitMerge className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                <span>
                  {status.conflictCount} édition(s) concurrente(s) détectée(s) — un autre opérateur a modifié le serveur
                  pendant que la version locale était en file d'attente. Aucune donnée n'est écrasée : résolvez chaque
                  conflit champ par champ (votre version / serveur / valeur manuelle).
                </span>
              </p>
              <div className="space-y-1.5">
                {entries.filter((e) => e.status === "conflict").map((e) => (
                  <div key={e.id} className="flex items-center gap-2 rounded border border-border bg-background p-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium truncate">
                        <code className="font-mono text-[11px]">{e.entity}</code> · {e.operation}
                      </p>
                      <p className="text-[10px] text-muted-foreground truncate font-mono">
                        {e.conflict?.conflictPaths.join(", ")}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs border-status-danger/40 text-status-danger"
                      onClick={() => setResolverEntry(e)}
                    >
                      <GitMerge className="h-3 w-3" />
                      Résoudre
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* T-171 (SYNC-200): recovery actions for terminal-failed entries. */}
          {status.failedCount > 0 && (
            <div className="rounded-md border border-status-danger/30 bg-status-danger/5 p-3 mb-4 space-y-2">
              <p className="text-xs text-status-danger flex items-start gap-2">
                <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                <span>
                  {status.failedCount} entrée(s) en échec définitif (5 tentatives épuisées). Survolez une ligne pour voir son erreur.
                  Les entrées d'import mock-era (fichier Excel importé avant la configuration de Supabase) ne peuvent pas aboutir :
                  leurs données sont déjà présentes côté serveur — supprimez-les, ou réessayez si l'erreur était transitoire.
                </span>
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={handleRetryFailed}
                  disabled={retrying || syncing || status.syncing || !status.online || !status.supabaseConfigured}
                >
                  <RotateCcw className={`h-3.5 w-3.5 ${retrying ? "animate-spin" : ""}`} />
                  Réessayer les échecs ({status.failedCount})
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmDiscard(true)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Supprimer les échecs
                </Button>
              </div>
            </div>
          )}

          {entries.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-6">
              File d'attente vide. Les nouvelles données importées depuis Excel apparaîtront ici.
            </p>
          ) : (
            <div role="region" aria-label={tableLabel("sync")} tabIndex={0}
              className="min-w-0 max-w-full focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring rounded-md border border-border overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/30 text-muted-foreground">
                  <tr>
                    <th className="text-left p-2">Statut</th>
                    <th className="text-left p-2">Entité</th>
                    <th className="text-left p-2">Opération</th>
                    <th className="text-left p-2">Source</th>
                    <th className="text-left p-2">Mock</th>
                    <th className="text-right p-2">Tentatives</th>
                    <th className="text-left p-2">Mis en file</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {entries.map((e) => (
                    <TooltipHint key={e.id} content={e.lastError ? `Erreur : ${e.lastError}` : undefined}><tr>
                      <td className="p-2">
                        <StatusChip
                          label={statusLabel(e.status)}
                          tone={statusTone(e.status)}
                        />
                      </td>
                      <td className="p-2 font-mono">{e.entity}</td>
                      <td className="p-2 font-mono">{e.operation}</td>
                      <TooltipHint content={e.sourceFile ?? ""}><td className="p-2 truncate max-w-[160px]">
                        {e.sourceFile ?? "—"}
                      </td></TooltipHint>
                      <td className="p-2">
                        {e.isMock ? <Badge variant="secondary">mock</Badge> : <Badge variant="outline">réel</Badge>}
                      </td>
                      <td className="p-2 text-right font-mono">{e.attempts}</td>
                      <td className="p-2 text-muted-foreground">{formatDateTime(e.queuedAt)}</td>
                    </tr></TooltipHint>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex justify-end mt-3">
            <Button size="sm" variant="outline" onClick={() => setConfirmClear(true)} disabled={entries.length === 0 || status.syncing}>
              <Trash2 className="h-3.5 w-3.5" />
              Vider ma file
            </Button>
          </div>
        </CardContent>
      </Card>

      <ConfirmModal
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Vider ma file d'attente ?"
        description={`Vous allez supprimer toutes vos entrées locales pour cet établissement, dont ${status.pendingCount} en attente, ${status.failedCount} en échec et ${status.conflictCount} en conflit. Les modifications non envoyées seront perdues. Cette action est irréversible.`}
        confirmLabel="Vider"
        destructive
        onConfirm={handleClear}
      />

      {/* T-171 (SYNC-200): discard failed residue — separate, targeted,
          non-destructive to the synced entries' audit history. */}
      <ConfirmModal
        open={confirmDiscard}
        onOpenChange={setConfirmDiscard}
        title="Supprimer les entrées en échec ?"
        description={`${status.failedCount} entrée(s) en échec seront supprimées de la file locale (les entrées synchronisées sont conservées). Vérifiez d'abord que leurs données existent déjà côté serveur — cette action est irréversible.`}
        confirmLabel="Supprimer"
        destructive
        onConfirm={handleDiscardFailed}
      />

      {/* T-298 (OFFLINE-400): the mounted 3-way resolver. */}
      <ConflictResolverModal
        entry={resolverEntry}
        onOpenChange={(open) => {
          if (!open) setResolverEntry(null);
        }}
      />
    </div>
  );
}

function StatusRow({ label, value, tone }: { label: string; value: string; tone: "success" | "warning" | "danger" | "info" | "muted" }) {
  const toneClass = {
    success: "text-status-success",
    warning: "text-status-warning",
    danger: "text-status-danger",
    info: "text-status-info",
    muted: "text-muted-foreground",
  }[tone];
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className={`text-sm font-medium ${toneClass}`}>{value}</span>
    </div>
  );
}

function QueueStat({ label, value, tone, icon }: { label: string; value: number; tone: "success" | "warning" | "danger" | "muted"; icon: React.ReactNode }) {
  const toneClass = {
    success: "text-status-success border-status-success/30 bg-status-success/5",
    warning: "text-status-warning border-status-warning/30 bg-status-warning/5",
    danger: "text-status-danger border-status-danger/30 bg-status-danger/5",
    muted: "text-muted-foreground border-border bg-muted/10",
  }[tone];
  return (
    <div className={`rounded-md border p-3 ${toneClass}`}>
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide">
        {icon}
        {label}
      </div>
      <div className="text-2xl font-mono font-semibold mt-1">{value}</div>
    </div>
  );
}

function statusLabel(s: SyncQueueEntry["status"]): string {
  return {
    pending: "En attente",
    synced: "Synchronisée",
    failed: "Échec",
    skipped_mock: "Exclue (mock)",
    conflict: "Conflit",
  }[s];
}

function statusTone(s: SyncQueueEntry["status"]): "success" | "warning" | "danger" | "neutral" {
  return {
    pending: "warning",
    synced: "success",
    failed: "danger",
    skipped_mock: "neutral",
    conflict: "danger",
  }[s] as "success" | "warning" | "danger" | "neutral";
}
