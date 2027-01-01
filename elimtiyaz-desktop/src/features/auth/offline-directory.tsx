import { useTranslation } from "react-i18next";
import { OfflineSetup, TransferFile, validFile, storageFailure, type Mode } from "./offline-setup";
import { ContactRound } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../../app/providers/auth-provider";
import { useRepositories } from "../../app/providers/repository-provider";
import { Button } from "../../shared/ui/button";
import { Input } from "../../shared/ui/input";
import { ConfirmModal, UnifiedModal } from "../../shared/ui/unified-modal";
import { exchange, fields, heads, maxBytes, openDirectory, revise, seal, vault,
  type Directory, type Family, type Field } from "../../infrastructure/offline/directory";
import { authorized, downloadDirectory, publishEdit } from "../../infrastructure/offline/directory-cloud";


type Opened = { data: Directory; revision: string };
// DUP-034: every destructive decision goes through the canonical
// ConfirmModal instead of the blocking browser dialog.
type DiscardAsk = { proceed: () => void };
type ChangeAsk = { name: string; label: string; previous: string; proposed: string; resolve: (ok: boolean) => void };

export function DirectoryButton({ compact = false, onDialog }: { onDialog?: (open: boolean) => void; compact?: boolean } = {}) {
  const [visible, show] = useState(false);
  const { t } = useTranslation();
  const { session } = useAuth();
  return <>
    <Button type="button" variant={compact ? "ghost" : "outline"} className={compact ? "text-xs px-2 text-muted-foreground hover:text-primary" : undefined} onClick={() => { show(true); onDialog?.(true); }}>{compact && <ContactRound aria-hidden /> }{t("access.directory")}</Button>
    {visible && <DirectoryDialog key={JSON.stringify([session?.tenantId, session?.userId])} close={() => { show(false); onDialog?.(false); }} />}
  </>;
}

function DirectoryDialog({ close }: { close: () => void }) {
  const { t } = useTranslation();
  const { session } = useAuth();
  const a = (key: string) => t("access." + key);
  const labels = { address: a("address"), occupation: a("occupation") };
  const repos = useRepositories();
  const [mode, setMode] = useState<Mode>("open");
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
  const [discardAsk, setDiscardAsk] = useState<DiscardAsk | null>(null);
  const [changeAsk, setChangeAsk] = useState<ChangeAsk | null>(null);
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
  // A session change remounts this dialog. Do not leave an unanswered
  // publication pending, or disable the inactivity lock while awaiting input.
  useEffect(() => () => changeAsk?.resolve(false), [changeAsk]);
  useEffect(() => {
    if (!opened || (busy && !changeAsk)) return;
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
  }, [opened, busy, changeAsk, close]);

  function requestClose() {
    if (busy) return;
    if (draft) setDiscardAsk({ proceed: close });
    else close();
  }

  async function run(action: () => Promise<void>, failure = "operation") {
    if (busy) return;
    if (!data && mode !== "open" && slot.startsWith("school-v2:")) {
      setMessage(a("taken")); return;
    }
    setBusy(true);
    setMessage("");
    try { await action(); }
    catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        setMessage(a("cancelled"));
        return;
      }
      setMessage(a(storageFailure(error) ? "storage" : failure));
    } finally { setBusy(false); }
  }

  async function save(next: Directory) {
    const saved = await vault(slot, { expected: opened?.revision ?? null, file: await seal(next, password) });
    if (!saved) throw Error();
    setOpened({ data: next, revision: saved.revision });
    setDraft(false);
    setMessage(a("saved"));
  }

  async function unlock() {
    const stored = await vault(slot);
    if (!stored) { setMessage(a("missing")); return; }
    setOpened({ data: await openDirectory(stored.file, password), revision: stored.revision });
  }

  async function receive() {
    if (!file || file.size > maxBytes) throw Error();
    const incoming = await openDirectory(await file.text(), transfer);
    if (!data && await vault(slot)) { setMessage(a("taken")); return; }
    await save(data ? exchange(data, incoming) : incoming);
    setTransfer(""); setFile(undefined);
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
    setMessage(t("workstation.readyFile"));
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
        <strong>{a("versions")}</strong>
        {edits.map(e => <button type="button" className="block break-all underline" key={e.id}
          onClick={event => {
            const input = event.currentTarget.form?.elements.namedItem(field);
            if (input instanceof HTMLInputElement) { input.value = e.value; input.dataset.chosen = "yes"; setDraft(true); }
          }}>{e.value || a("clear")}</button>)}
      </div>}
      {single && single.value !== family[field] && <p className="text-sm">{a("pending")}</p>}
      {single && single.value !== family[field] && authorized(session) && data &&
        <Button type="button" variant="outline" disabled={draft} onClick={() => void run(async () => {
          const next = await publishEdit(session, repos.parents, data, single, (name, previous, proposed) =>
            new Promise<boolean>(resolve => setChangeAsk({ name, label: labels[field], previous, proposed, resolve })));
          await save(next);
          setMessage(a("sent"));
        })}>{a("publish")}</Button>}
    </div>;
  }

  return <UnifiedModal open onOpenChange={(o) => { if (!o) requestClose(); }} title={a("directory")}
      size="xl" hideFooter locked={busy} closeOnBackdropClick={false}>
    <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
      <p role="status" className="text-sm">{busy ? a("wait") : draft ? a("draft") : message}</p>
      {data && <Button disabled={busy} variant="outline" onClick={requestClose}>{a("lock")}</Button>}
    </div>
    <fieldset className="min-w-0 space-y-4" disabled={busy}>
      {!data ? <>
        <p className="text-sm">{a("intro")}</p>
        <OfflineSetup mode={mode} change={next => {
          if (mode !== next) {
            setMode(next); setMessage(""); setPassword(""); setAlias(""); setFile(undefined); setTransfer("");
          }
        }} alias={alias} setAlias={setAlias} password={password} setPassword={setPassword} capture={authorized(session)} directory />
        {mode === "open" && <Button disabled={!slot || password.trim().length < 14} onClick={() => void run(unlock, "wrong")}>{a("unlock")}</Button>}
        {mode === "capture" && authorized(session) && <Button disabled={!slot || password.trim().length < 14}
          onClick={() => void run(async () => {
            if (await vault(slot)) { setMessage(a("taken")); return; }
            await save(await downloadDirectory(session));
          }, "cloudError")}>{a("capture")}</Button>}
      </> : <>
        <p>{t("access.summary", { count: data.families.length, date: new Date(data.captured).toLocaleString(), pending: changes.size })}</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <Input aria-label={a("search")} placeholder={a("hint")} value={search} onChange={e => setSearch(e.target.value)} />
            <label className="text-sm"><input type="checkbox" checked={pending} onChange={e => setPending(e.target.checked)} /> {a("only")}</label>
            <div className="max-h-72 overflow-auto">{matches?.map(f =>
              <button key={f.id} className="block w-full break-words border-b p-2 text-start hover:bg-accent" onClick={() => {
                if (current?.id === f.id) return;
                if (draft) setDiscardAsk({ proceed: () => { select(f.id); setDraft(false); } });
                else select(f.id);
              }}>
                {f.name} {changes.has(f.id) ? " · " + a("review") : ""}<small className="block">{f.phone}</small>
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
            <Button type="submit">{a("save")}</Button>
          </form>}
        </div>
      </>}
      {(data || mode === "install") && <div className="space-y-3 border-t pt-3">
        {data && <h3 className="font-medium">{a("exchange")}</h3>}
        <p className="text-sm">{a(data ? "warn" : "fromDirectory")}</p>
        <label className="block text-sm">{a("transfer")}
          <Input type="password" autoComplete="off" value={transfer} onChange={e => setTransfer(e.target.value)} />
        </label>
        {transfer && password === transfer && <p role="alert">{a("different")}</p>}
        <TransferFile file={file} select={setFile} ext=".ei" limit={maxBytes} />
        <div className="flex flex-wrap gap-2">
          <Button disabled={draft || !slot || !validFile(file, ".ei", maxBytes) || password.trim().length < 14 || transfer.trim().length < 14 || password === transfer}
            onClick={() => void run(receive, "badDirectory")}>{a(data ? "merge" : "installDirectory")}</Button>
          {data && <Button variant="outline" disabled={draft || transfer.trim().length < 14 || password === transfer} onClick={() => void run(send)}>{a("export")}</Button>}
        </div>
      </div>}
    </fieldset>
    <ConfirmModal
      open={!!discardAsk}
      onOpenChange={(o) => { if (!o) setDiscardAsk(null); }}
      title={a("discardAsk")}
      description={a("discardBody")}
      destructive
      confirmLabel={a("discard")}
      onConfirm={() => { const proceed = discardAsk?.proceed; setDiscardAsk(null); proceed?.(); }}
    />
    <ConfirmModal
      open={!!changeAsk}
      onOpenChange={(o) => { if (!o) { const resolve = changeAsk?.resolve; setChangeAsk(null); resolve?.(false); } }}
      title={a("confirm")}
      description={changeAsk ? <span className="break-words">{changeAsk.name} — {changeAsk.label}<br />
        {a("server")} : {changeAsk.previous || "—"}<br />
        {a("proposal")} : {changeAsk.proposed || "—"}</span> : undefined}
      confirmLabel={a("send")}
      onConfirm={() => { const resolve = changeAsk?.resolve; setChangeAsk(null); resolve?.(true); }}
    />
  </UnifiedModal>;
}
