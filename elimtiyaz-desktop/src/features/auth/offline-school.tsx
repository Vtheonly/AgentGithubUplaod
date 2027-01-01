import { OfflineSetup, TransferFile, validFile, storageFailure, type Mode } from "./offline-setup";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../app/providers/auth-provider";
import { Button } from "../../shared/ui/button";
import { Input } from "../../shared/ui/input";
import { ConfirmModal, UnifiedModal } from "../../shared/ui/unified-modal";
import { hasSchoolCopy } from "../../infrastructure/offline/directory";
import { mergeSchool, type SchoolDatabase } from "../../infrastructure/offline/school-database";
import { captureSchool, includeQueue, mayCapture } from "../../infrastructure/offline/school-cloud";
import { hasSchool, MissingSchoolError, exportSchool, importSchool, maxFileBytes, openSchool, saveSchool, stationCode, stationKeys } from "../../infrastructure/offline/school-file";
import { SchoolRecords, download } from "./school-records";

export function OfflineSchool({ close, createCopy = false }: { close: () => void; createCopy?: boolean }) {
  const { t } = useTranslation();
  const a = (key: string) => t("access." + key);
  const w = (key: string) => t("workstation." + key);
  const { session } = useAuth();
  const [mode, setMode] = useState<Mode>(() => createCopy && mayCapture(session) ? "capture" : "open");
  const [firstUse, setFirstUse] = useState(false);
  const touched = useRef(false);
  useEffect(() => {
    let active = true;
    if (!createCopy) void hasSchoolCopy().then(exists => {
      if (!active || exists || touched.current) return;
      setFirstUse(true);
      if (mayCapture(session) && navigator.onLine !== false) setMode("capture");
    }).catch(() => { /* An explicit operation still reports storage errors. */ });
    return () => { active = false; };
  }, [createCopy, session]);
  const [alias, setAlias] = useState("");
  const [password, setPassword] = useState("");
  const [pair, setPair] = useState<CryptoKeyPair>();
  const [copyStatus, setCopyStatus] = useState("copy");
  const [code, setCode] = useState("");
  const [peer, setPeer] = useState("");
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [opened, setOpened] = useState<Awaited<ReturnType<typeof openSchool>>>();
  const [dirty, setDirty] = useState(false);
  const [ask, setAsk] = useState(false);
  const live = useRef(true);
  const running = useRef(false);
  const data = opened?.data;
  const unlocked = !!data;
  const canOpen = !!alias.trim() && password.trim().length >= 14;
  const validPeer = /^[A-Za-z0-9+/]{87}=$/.test(peer.trim()) && peer.trim() !== code;
  const canExchange = canOpen && !!pair && validPeer;

  useEffect(() => {
    live.current = true;
    let active = true;
    if (!pair && (mode === "install" || unlocked)) void stationKeys().then(async keys => {
      const publicCode = await stationCode(keys);
      if (active) { setPair(keys); setCode(publicCode); }
    }).catch(() => { if (active) setMessage("access.storage"); });
    return () => { active = false; live.current = false; };
  }, [mode, unlocked, pair]);

  useEffect(() => {
    if (!unlocked) return;
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(close, 5 * 60_000);
    };
    reset();
    window.addEventListener("keydown", reset);
    window.addEventListener("pointerdown", reset);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", reset);
      window.removeEventListener("pointerdown", reset);
    };
  }, [unlocked, close]);

  function lock() {
    if (busy) return;
    if (dirty) setAsk(true);
    else close();
  }

  async function run(action: () => Promise<void>, failure = "operation") {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    try {
      if (!data && mode !== "open" && await hasSchool(alias)) {
        setMessage("access.taken"); return;
      }
      await action();
    } catch (error) {
      if (!live.current) return;
      if (error instanceof MissingSchoolError) setMessage("access.missing");
      else setMessage(storageFailure(error) ? "access.storage" : "access." + failure);
    }
    finally { running.current = false; if (live.current) setBusy(false); }
  }

  async function save(next: SchoolDatabase) {
    if (!live.current) throw Error();
    const result = await saveSchool(alias, password, opened?.revision ?? null, next);
    if (live.current) { setOpened(result); setMessage("saved"); }
  }

  async function receive() {
    if (!pair || !file || file.size > maxFileBytes) throw Error();
    const copy = await importSchool(await file.text(), { keys: pair, peer });
    await save(data ? mergeSchool(data, copy) : copy);
    setFile(undefined);
  }

  async function send() {
    if (!data || !pair) throw Error();
    const copy = mayCapture(session) && data.base.actor === session?.userId && data.base.school === session.tenantId
      ? await includeQueue(data, session, () => live.current) : data;
    const outgoing = await exportSchool(copy, { keys: pair, peer });
    if (!live.current) return;
    download(outgoing, "el-imtiyaz-" + Date.now() + ".eibase");
    setMessage("readyFile");
  }

  return <UnifiedModal open onOpenChange={open => { if (!open) lock(); }} title={w("database")}
      size="xl" hideFooter locked={busy} closeOnBackdropClick={false}>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <p role="status" className="max-w-md text-sm">{busy ? a("wait") : message.startsWith("access.") ? t(message) : message && w(message)}</p>
      {data && <Button disabled={busy} variant="outline" onClick={lock}>{w("lock")}</Button>}
    </div>
    <fieldset onChangeCapture={() => { touched.current = true; }} disabled={busy} className="min-w-0 space-y-4">
      <p className="text-sm">{w("intro")}</p>
      {!data ? <>
        {firstUse && <p className="text-sm">{w("firstCopy")}</p>}
        <OfflineSetup mode={mode} change={next => {
          touched.current = true;
          if (mode !== next) {
            setMode(next); setMessage(""); setPassword(""); setAlias(""); setFile(undefined); setPeer(""); setCopyStatus("copy");
          }
        }} alias={alias} setAlias={setAlias} password={password} setPassword={setPassword} capture={mayCapture(session)} />
        {mode === "open" && <Button disabled={!canOpen}
          onClick={() => void run(async () => setOpened(await openSchool(alias, password)), "wrong")}>{w("unlock")}</Button>}
        {mode === "capture" && mayCapture(session) && <Button disabled={!canOpen}
          onClick={() => void run(async () => save(await captureSchool(session, () => live.current)), "cloudError")}>{w("capture")}</Button>}
      </> : <>
        <SchoolRecords data={data} save={save} run={run} setDirty={setDirty} />
        <details className="space-y-2 border-t py-2">
          <summary className="cursor-pointer">{w("archive")} ({data.held.length})</summary>
          {mayCapture(session) && <Button className="h-auto whitespace-normal" disabled={dirty}
            onClick={() => void run(async () => save(await includeQueue(data, session, () => live.current)))}>{w("include")}</Button>}
          {data.held.slice(0, 100).map((e,i) => <p key={i}>{e.entity} · {e.operation} · {e.status}</p>)}
        </details>
      </>}
      {(data || mode === "install") && <div className="space-y-3 border-t pt-3 text-sm">
        {data ? <p>{w("pair")}</p> : <ol className="list-decimal space-y-1 ps-5">
          {["sendCode", "request", "verify"].map(step => <li key={step}>{a(step)}</li>)}
        </ol>}
        <label className="block">{w("code")}<Input name="local-code" readOnly dir="ltr" value={code} onFocus={e => e.target.select()} /></label>
        <Button variant="outline" disabled={!code} onClick={async () => {
          try { await navigator.clipboard.writeText(code); setCopyStatus("copied"); }
          catch { setCopyStatus("manual"); }
        }}>{a(copyStatus)}</Button>
        <label className="block">{w("peer")}<Input name="peer-code" dir="ltr" value={peer} maxLength={92} onChange={e => setPeer(e.target.value)} /></label>
        {peer && !validPeer &&
          <p role="alert">{a("badCode")}</p>}
        <TransferFile file={file} select={setFile} ext=".eibase" limit={maxFileBytes} />
        <div className="flex flex-wrap gap-2">
          <Button disabled={dirty || !validFile(file, ".eibase", maxFileBytes) || !canExchange} onClick={() => void run(receive, "badSchool")}>{w(data ? "merge" : "install")}</Button>
          {data && <Button variant="outline" disabled={dirty || !canExchange} onClick={() => void run(send)}>{w("export")}</Button>}
        </div>
      </div>}
    </fieldset>
    <ConfirmModal open={ask} onOpenChange={setAsk} destructive title={w("closeAsk")} confirmLabel={w("lock")} onConfirm={close} />
  </UnifiedModal>;
}
