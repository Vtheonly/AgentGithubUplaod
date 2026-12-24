import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../app/providers/auth-provider";
import { useRepositories } from "../../app/providers/repository-provider";
import { Button } from "../../shared/ui/button";
import { Input } from "../../shared/ui/input";
import { exchange, fields, heads, maxBytes, openDirectory, revise, seal, vault,
  type Directory, type Family, type Field } from "../../infrastructure/offline/directory";
import { authorized, downloadDirectory, publishEdit } from "../../infrastructure/offline/directory-cloud";

const labels = { address: "Adresse", occupation: "Profession" };
type Opened = { data: Directory; revision: string };

export function DirectoryButton() {
  const [visible, show] = useState(false);
  const { session } = useAuth();
  return <>
    <Button type="button" variant="outline" onClick={() => show(true)}>Annuaire hors ligne</Button>
    {visible && <DirectoryDialog key={JSON.stringify([session?.tenantId, session?.userId])} close={() => show(false)} />}
  </>;
}

function DirectoryDialog({ close }: { close: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const { session } = useAuth();
  const repos = useRepositories();
  const [alias, setAlias] = useState("");
  const [password, setPassword] = useState("");
  const [transfer, setTransfer] = useState("");
  const [file, setFile] = useState<File>();
  const [opened, setOpened] = useState<Opened>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [pending, setPending] = useState(false);
  const [selected, select] = useState("");
  const [draft, setDraft] = useState(false);
  const data = opened?.data;
  const current = data?.families.find(f => f.id === selected);
  const active = useMemo(() => data ? heads(data) : [], [data]);
  const changes = useMemo(() => {
    const base = new Map(data?.families.map(f => [f.id, f]));
    return new Set(active.filter(e => base.get(e.family)?.[e.field] !== e.value).map(e => e.family));
  }, [active, data]);
  const matches = data?.families.filter(f => (!pending || changes.has(f.id)) &&
    [f.name, f.phone, ...f.students].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const slot = alias.trim().toLowerCase();
  useEffect(() => {
    const el = modal.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  useEffect(() => {
    if (!opened || busy) return;
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => { clearTimeout(timer); timer = setTimeout(close, 10 * 60_000); };
    reset();
    window.addEventListener("keydown", reset);
    window.addEventListener("pointerdown", reset);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", reset);
      window.removeEventListener("pointerdown", reset);
    };
  }, [opened, busy, close]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try { await action(); }
    catch {
      setMessage("Opération non confirmée. Vérifiez les mots de passe, le fichier et le stockage. Pour le serveur, vérifiez la connexion et rouvrez la fiche.");
    } finally { setBusy(false); }
  }

  async function save(next: Directory) {
    const saved = await vault(slot, { expected: opened?.revision ?? null, file: await seal(next, password) });
    if (!saved) throw Error();
    setOpened({ data: next, revision: saved.revision });
    setDraft(false);
    setMessage("Enregistré sur cet appareil.");
  }

  async function unlock() {
    const stored = await vault(slot);
    if (!stored) throw Error();
    setOpened({ data: await openDirectory(stored.file, password), revision: stored.revision });
  }

  async function receive() {
    if (!file || file.size > maxBytes) throw Error();
    const incoming = await openDirectory(await file.text(), transfer);
    if (!data && await vault(slot)) throw Error();
    await save(data ? exchange(data, incoming) : incoming);
    setTransfer("");
  }

  async function send() {
    if (!data || password === transfer) throw Error();
    const blob = new Blob([await seal(data, transfer)], { type: "application/octet-stream" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "annuaire.ei";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    setTransfer("");
  }

  function fieldEditor(family: Family, field: Field) {
    const edits = active.filter(e => e.family === family.id && e.field === field);
    const single = edits.length === 1 ? edits[0] : undefined;
    return <div key={field} className="space-y-2 border-t pt-3">
      <label className="block text-sm font-medium">{labels[field]}
        <Input key={family.id + edits.map(e => e.id).join()} maxLength={1024} onChange={event => { event.target.dataset.chosen = "yes"; setDraft(true); }}
          defaultValue={single?.value ?? family[field]} name={field} />
      </label>
      {edits.length > 1 && <div className="text-sm">
        <strong>Plusieurs versions. Choisissez ou saisissez la valeur à retenir.</strong>
        {edits.map(e => <button type="button" className="block break-all underline" key={e.id}
          onClick={event => {
            const input = event.currentTarget.form?.elements.namedItem(field);
            if (input instanceof HTMLInputElement) { input.value = e.value; input.dataset.chosen = "yes"; setDraft(true); }
          }}>{e.value || "Effacer"}</button>)}
      </div>}
      {single && single.value !== family[field] && <p className="text-sm">Modification locale en attente</p>}
      {single && single.value !== family[field] && authorized(session) && data &&
        <Button type="button" variant="outline" disabled={draft} onClick={() => void run(async () => {
          const next = await publishEdit(session, repos.parents, data, single, (name, previous, proposed) =>
            window.confirm([name, labels[field], "Serveur : " + (previous || "—"), "Proposition : " + (proposed || "—"),
              "Confirmer la modification sur le serveur ?"].join("\n")));
          await save(next);
          setMessage("Mise à jour confirmée sur le serveur.");
        })}>Vérifier et envoyer</Button>}
    </div>;
  }

  return <dialog ref={modal} onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); if (!busy && (!draft || window.confirm("Abandonner la saisie en cours ?"))) close(); }}
    className="m-auto max-h-[90vh] w-[min(94vw,54rem)] overflow-auto rounded-xl border bg-surface-panel p-5 text-foreground backdrop:bg-black/50">
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">Annuaire hors ligne</h2>
      <Button disabled={busy} variant="outline" onClick={() => { if (!draft || window.confirm("Abandonner la saisie en cours ?")) close(); }}>Fermer et verrouiller</Button>
    </div>
    <div role="status" className="mb-2 text-sm">{busy ? "Veuillez patienter…" : draft ? "Saisie non enregistrée." : message}</div>
    <fieldset className="min-w-0 space-y-4" disabled={busy}>
      {!data ? <>
        <p className="text-sm">Sur ce poste, ouvrez un dossier ou choisissez un nouveau nom pour la première installation.</p>
        <label className="block">Nom local du dossier<Input maxLength={80} value={alias} onChange={e => setAlias(e.target.value)} /></label>
        <label className="block">Mot de passe local (14 caractères minimum)
          <Input type="password" autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!slot || password.length < 14} onClick={() => void run(unlock)}>Ouvrir sur ce poste</Button>
          {authorized(session) && <Button variant="outline" disabled={!slot || password.trim().length < 14}
            onClick={() => void run(async () => {
              if (await vault(slot)) throw Error();
              await save(await downloadDirectory(session));
            })}>Télécharger les familles et les élèves</Button>}
        </div>
        {!session && <p className="text-sm">Avec Internet, connectez-vous puis ouvrez Réglages → Synchronisation. Sans Internet, importez le fichier remis par votre établissement.</p>}
      </> : <>
        <p>{data.families.length} familles · Liste du {new Date(data.captured).toLocaleString("fr-FR")} · {changes.size} à vérifier</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <Input aria-label="Rechercher" placeholder="Famille, élève ou téléphone" value={search} onChange={e => setSearch(e.target.value)} />
            <label className="text-sm"><input type="checkbox" checked={pending} onChange={e => setPending(e.target.checked)} /> À vérifier uniquement</label>
            <div className="max-h-72 overflow-auto">{matches?.map(f =>
              <button key={f.id} className="block w-full break-words border-b p-2 text-start hover:bg-accent" onClick={() => { if (!draft || (current?.id !== f.id && window.confirm("Abandonner la saisie en cours ?"))) { select(f.id); setDraft(false); } }}>
                {f.name} {changes.has(f.id) ? " · À vérifier" : ""}<small className="block">{f.phone}</small>
              </button>)}</div>
          </div>
          {current && <form key={current.id} className="min-w-0 space-y-3" onSubmit={event => {
            event.preventDefault();
            const form = event.currentTarget;
            const input = new FormData(form);
            void run(async () => {
              let next = data;
              for (const field of fields) {
                const versions = active.filter(e => e.family === current.id && e.field === field);
                const value = String(input.get(field) ?? "").trim();
                const element = form.elements.namedItem(field);
                if (versions.length > 1 && (!(element instanceof HTMLInputElement) || !element.dataset.chosen)) continue;
                if (versions.length > 1 || value !== (versions[0]?.value ?? current[field]))
                  next = revise(next, current, field, value);
              }
              if (next !== data) await save(next); else setDraft(false);
            });
          }}>
            <h3 className="break-words font-semibold">{current.name}</h3>
            <p className="break-words text-sm">{current.students.join(" · ")}</p>
            {fields.map(field => fieldEditor(current, field))}
            <Button type="submit">Enregistrer sur ce poste</Button>
          </form>}
        </div>
      </>}
      <details className="space-y-3 border-t pt-3">
        <summary className="cursor-pointer font-medium">{data ? "Échanger des modifications" : "Importer un dossier chiffré"}</summary>
        <p className="text-sm">Le fichier contient tout l’annuaire. Réservé au personnel autorisé. Transmettez le mot de passe séparément. Utilisez un mot de passe distinct du mot de passe local.</p>
        <label className="block">Mot de passe de transfert
          <Input type="password" autoComplete="off" value={transfer} onChange={e => setTransfer(e.target.value)} />
        </label>
        <input type="file" aria-label="Fichier chiffré" accept=".ei" className="block w-full" onChange={e => { setFile(e.target.files?.[0]); }} />
        <div className="flex flex-wrap gap-2">
          <Button disabled={draft || !slot || !file || password.trim().length < 14 || transfer.trim().length < 14 || password === transfer}
            onClick={() => void run(receive)}>{data ? "Rapprocher les modifications" : "Installer le dossier"}</Button>
          {data && <Button variant="outline" disabled={draft || transfer.trim().length < 14 || password === transfer} onClick={() => void run(send)}>Exporter le dossier</Button>}
        </div>
      </details>
    </fieldset>
  </dialog>;
}
