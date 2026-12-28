import { useEffect, useState } from "react";
import type { Session } from "../../core/rbac/session";
import { Permission } from "../../core/rbac/permissions";
import { can } from "../../core/rbac/session";
import { useRepositories } from "../../app/providers/repository-provider";
import { useObservable } from "../../shared/hooks/use-observable";
import { formatDzd } from "../../core/format/currency";
import { PAYMENT_CONFLICT_CLASS_LABELS_FR } from "../../domain/calc/payment/payment-conflict";
import { fileChecksum } from "../../infrastructure/excel/import-engine/utils/checksum";
import type { PaymentConflictReview } from "../../domain/repository/payment-conflict-review-repository";
import { appendDecision, decisionHistory, listJournal, readEvidence, type JournalEvidence, type JournalRun } from "../../infrastructure/excel/import-engine/import-journal";

const choices = ["Aucune version correcte", "Fausse alerte", "Erreur confirmée", "À vérifier"];
const amount = (value: number | null) => value == null ? "—" : formatDzd(value);

export function ImportJournalPanel({ session, scope, current }: { session: Session; scope: string; current?: string }) {
  const [runs, setRuns] = useState<JournalRun[]>([]);
  const [selected, select] = useState(current);
  const [error, fail] = useState(false);
  useEffect(() => {
    let active = true;
    listJournal(scope).then(rows => { if (active) setRuns(rows); }, () => { if (active) fail(true); });
    return () => { active = false; };
  }, [scope]);
  const run = runs.find(r => r.id === selected);
  if (error) return <p role="alert">Journal local indisponible.</p>;
  if (!runs.length) return null;
  return <details className="rounded border p-3 text-sm">
    <summary className="cursor-pointer font-medium">Journal des imports · {runs.length} lecture(s) sur ce poste</summary>
    <p className="my-2">Historique de votre compte sur cet appareil. Vos décisions documentent le contrôle sans modifier la comptabilité.</p>
    <select className="w-full border p-2 bg-background" aria-label="Classeur à examiner" value={selected ?? ""}
      onChange={event => select(event.target.value)}>
      <option value="">Choisir une lecture</option>
      {runs.map(r => <option key={r.id} value={r.id}>{new Date(r.at).toLocaleString("fr-FR")} · {r.file} · {r.status} · {r.rows ?? 0} lignes</option>)}
    </select>
    {run && <Evidence key={run.id} run={run} session={session} />}
  </details>;
}

function Evidence({ run, session }: { run: JournalRun; session: Session }) {
  const repos = useRepositories();
  const reviews = useObservable(() => repos.paymentConflictReviews.observe(), [repos]);
  const [history, remember] = useState<PaymentConflictReview[]>([]);
  const [data, set] = useState<JournalEvidence>();
  const [query, search] = useState("");
  const [filter, change] = useState("all");
  const [index, go] = useState(0);
  const [note, write] = useState("");
  const [choice, choose] = useState("");
  const [busy, wait] = useState(false);
  const [message, tell] = useState("");
  useEffect(() => {
    Promise.all([readEvidence(run.scope, run.id), decisionHistory(run)]).then(([value, saved]) => {
      remember(saved.filter(row => row.tenantId === session.tenantId));
      if (value) set(value);
      else tell("Aucune analyse disponible pour cette lecture.");
    }, () => tell("Échec de lecture du journal."));
  }, [run, session.tenantId]);
  const key = (id: string) => `excel:${run.id}:${id}`;
  const decisions = new Map([...history, ...reviews].filter(r => r.tenantId === session.tenantId && r.origin === "import")
    .map(r => [r.findingKey, r]));
  const results = (data?.report?.findings ?? []).filter(f => {
    const review = decisions.get(key(f.id));
    return (filter === "all" || (filter === "pending" ? !review || review.resolution === "deferred" : filter === f.block)) &&
      [f.parentLabel, f.studentLabel, f.fieldLabel, f.reason, f.rowIndex, f.sheet].join(" ").toLowerCase().includes(query.trim().toLowerCase());
  });
  const pos = Math.min(index, results.length - 1);
  const f = results[pos];
  const review = f && decisions.get(key(f.id));
  function move(to: number) { go(to); write(""); choose(""); tell(""); }
  async function decide() {
    if (!f || !session.tenantId || !choice || !note.trim() || busy || !can(session, Permission.CollectPayment)) return;
    wait(true);
    tell("");
    try {
      const evidenceHash = await fileChecksum(new TextEncoder().encode(JSON.stringify([run.digest, run.version, f])));
      const findingKey = key(f.id);
      const saved = await repos.paymentConflictReviews.saveReview({
        tenantId: session.tenantId, findingKey, origin: "import", conflictClass: f.class,
        resolution: choice === "À vérifier" ? "deferred" : "reviewed", evidenceHash,
        paymentIds: f.paymentId ? [f.paymentId] : [], note: choice + " — " + note.trim(),
        resolvedBy: session.userId, resolvedByName: session.displayName,
      });
      if (!saved.ok) throw Error();
      let local = true;
      try {
        await appendDecision(run, saved.value);
        remember(previous => [...previous, saved.value]);
      } catch { local = false; }
      write(""); choose("");
      try {
        const logged = await repos.audit.log({
          action: "import.conflict_decision", entityType: "import_payment_conflicts", entityId: saved.value.id,
          actorId: session.userId, actorName: session.displayName, tenantId: session.tenantId,
          diff: { after: { findingKey, choice, evidenceHash, digest: run.digest, row: f.rowIndex,
            sheet: f.sheet, registered: f.existingAmount, incoming: f.incomingAmount } }, note: saved.value.note ?? choice,
        });
        tell(!local ? "Copie locale impossible. Vérifiez la décision avant de quitter ce poste." :
          logged.ok ? "Décision enregistrée." : "Décision enregistrée, journal d’audit indisponible.");
      } catch { tell(local ? "Décision enregistrée, journal d’audit indisponible." : "Copie locale et journal d’audit indisponibles."); }
    } catch { tell("Décision non enregistrée. Réessayez."); }
    finally { wait(false); }
  }
  return <div className="space-y-2 pt-2">
    {message && <p role="status">{message}</p>}
    {!!data?.issues.length && <details>
      <summary>Contrôles du classeur · {data.issues.length}</summary>
      <div className="max-h-40 overflow-auto">{data.issues.map((issue,i) =>
        <p key={i}>{issue.sheet} · Ligne {issue.rowIndex} · {issue.message}</p>)}</div>
    </details>}
    {data?.report && <>
      <p>{data.report.summary.projectedPayments} paiements · {data.report.overlaps.length} chevauchements · {results.length} alertes affichées</p>
      <details>
        <summary>Cellules de paiement et confirmations</summary>
        {data.report.confirmations.map(c => <p key={c.id}>{c.sheet} · Ligne {c.row} · {c.label} ·
          {run.confirmed?.includes(c.id) ? " Choix confirmé" : " Sans confirmation"}
          {c.retained != null && ` · ${amount(c.retained)} retenus, ${amount(c.alternative ?? null)} proposés`}</p>)}
        <div className="max-h-48 overflow-auto">
          {data.report.cells.filter(c => [c.sheet, c.row, c.student, c.field].join(" ").toLowerCase().includes(query.trim().toLowerCase()))
            .map((c,i) => <p key={i}>{c.sheet} · Ligne {c.row} · {c.student} · {c.field} · {amount(c.value)}</p>)}
        </div>
      </details>
      <fieldset disabled={busy} className="flex flex-wrap gap-2">
        <input type="search" className="border p-1 bg-background" aria-label="Rechercher une alerte" placeholder="Élève, rubrique, ligne" value={query} onChange={e => { search(e.target.value); move(0); }} />
        <select className="border bg-background" aria-label="Filtrer les alertes" value={filter} onChange={e => { change(e.target.value); move(0); }}>
          <option value="all">Toutes</option><option value="pending">À examiner</option>
          <option value="changed">Montants différents</option><option value="identity">Identités ambiguës</option>
          <option value="missing">Paiements absents</option>
        </select>
        {f && <>
          <button type="button" disabled={!pos} onClick={() => move(pos-1)}>Précédent</button>
          <span>{pos+1} / {results.length}</span>
          <button type="button" disabled={pos+1 >= results.length} onClick={() => move(pos+1)}>Suivant</button>
        </>}
      </fieldset>
      {f && <>
        <p className="font-medium">{f.sheet} · Ligne {f.rowIndex} · {f.studentLabel ?? f.parentLabel} · {f.fieldLabel}</p>
        <p>{PAYMENT_CONFLICT_CLASS_LABELS_FR[f.class]} · {f.reason}</p>
        {(f.existingAmount != null || f.incomingAmount != null) && <p>{f.otherRow ? `${f.otherSheet ?? ""} ligne ${f.otherRow}` : "Enregistré"} {amount(f.existingAmount)} · Fichier {amount(f.incomingAmount)}</p>}
        <p>{[...f.matchingEvidence, ...f.differingEvidence, ...f.missingEvidence].join(" · ")}</p>
        {review && <p>{review.note} · {review.resolvedByName} · {new Date(review.resolvedAt).toLocaleString("fr-FR")}</p>}
        {history.some(h => h.findingKey === key(f.id)) && <details><summary>Historique de cette alerte</summary>
          {history.filter(h => h.findingKey === key(f.id)).map((h,i) =>
            <p key={i}>{new Date(h.resolvedAt).toLocaleString("fr-FR")} · {h.resolvedByName} · {h.note}</p>)}
        </details>}
        {can(session, Permission.CollectPayment) && <fieldset disabled={busy} className="flex flex-wrap gap-2">
          <select className="border bg-background" aria-label="Décision" value={choice} onChange={e => choose(e.target.value)}>
            <option value="">Décision du responsable</option>
            {f.otherRow ? <>
              <option>{`Ligne ${f.rowIndex} correcte · ${f.sheet ?? ""}`}</option>
              <option>{`Ligne ${f.otherRow} correcte · ${f.otherSheet ?? ""}`}</option>
            </> : <>
              <option>Version enregistrée correcte</option>
              <option>Version du fichier correcte</option>
            </>}
            {choices.map(x => <option key={x}>{x}</option>)}
          </select>
          <input className="border bg-background p-1" aria-label="Justification" placeholder="Justification ou reçu" maxLength={450} value={note} onChange={e => write(e.target.value)} />
          <button type="button" className="underline" disabled={!choice || !note.trim()} onClick={() => void decide()}>Enregistrer la décision</button>
        </fieldset>}
      </>}
    </>}
  </div>;
}
