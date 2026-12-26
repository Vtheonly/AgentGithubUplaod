import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../app/providers/auth-provider";
import { Button } from "../../shared/ui/button";
import { Input } from "../../shared/ui/input";
import { ConfirmModal, UnifiedModal } from "../../shared/ui/unified-modal";
import { mergeSchool, type SchoolDatabase } from "../../infrastructure/offline/school-database";
import { captureSchool, includeQueue, mayCapture } from "../../infrastructure/offline/school-cloud";
import { exportSchool, importSchool, maxFileBytes, openSchool, saveSchool, stationCode, stationKeys } from "../../infrastructure/offline/school-file";
import { SchoolRecords, download } from "./school-records";

export function OfflineSchool({ close }: { close: () => void }) {
  const { t } = useTranslation();
  const w = (key: string) => t("workstation." + key);
  const { session } = useAuth();
  const [alias, setAlias] = useState("");
  const [password, setPassword] = useState("");
  const [pair, setPair] = useState<CryptoKeyPair>();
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
  const canExchange = canOpen && !!pair && peer.trim().length === 88 && peer.trim() !== code;

  useEffect(() => {
    live.current = true;
    void stationKeys().then(async keys => {
      const publicCode = await stationCode(keys);
      if (live.current) { setPair(keys); setCode(publicCode); }
    }).catch(() => setMessage("error"));
    return () => { live.current = false; };
  }, []);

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

  async function run(action: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    try { await action(); }
    catch { if (live.current) setMessage("error"); }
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
      <p role="status" className="max-w-md text-sm">{busy ? "…" : message && w(message)}</p>
      <Button disabled={busy} variant="outline" onClick={lock}>{w("lock")}</Button>
    </div>
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      <p className="text-sm">{w("intro")}</p>
      {!data ? <>
        <label className="block">{w("alias")}<Input name="local-alias" maxLength={80} value={alias} onChange={e => setAlias(e.target.value)} /></label>
        <label className="block">{w("password")}<Input name="local-secret" type="password" autoComplete="off" value={password}
          onChange={e => setPassword(e.target.value)} /></label>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!canOpen} onClick={() => void run(async () => setOpened(await openSchool(alias, password)))}>{w("unlock")}</Button>
          {mayCapture(session) && <Button variant="outline" disabled={!canOpen}
            onClick={() => void run(async () => save(await captureSchool(session, () => live.current)))}>{w("capture")}</Button>}
        </div>
      </> : <>
        <SchoolRecords data={data} save={save} run={run} setDirty={setDirty} />
        <details className="space-y-2 border-t py-2">
          <summary className="cursor-pointer">{w("archive")} ({data.held.length})</summary>
          {mayCapture(session) && <Button className="h-auto whitespace-normal" disabled={dirty}
            onClick={() => void run(async () => save(await includeQueue(data, session, () => live.current)))}>{w("include")}</Button>}
          {data.held.slice(0, 100).map((e,i) => <p key={i}>{e.entity} · {e.operation} · {e.status}</p>)}
        </details>
      </>}
      <div className="space-y-2 border-t pt-3">
        <p className="text-sm">{w("pair")}</p>
        <label className="block">{w("code")}<Input name="local-code" readOnly dir="ltr" value={code} onFocus={e => e.target.select()} /></label>
        <label className="block">{w("peer")}<Input name="peer-code" dir="ltr" value={peer} maxLength={92} onChange={e => setPeer(e.target.value)} /></label>
        <input type="file" accept=".eibase" className="block w-full" aria-label={w("file")} onChange={e => setFile(e.target.files?.[0])} />
        <div className="flex flex-wrap gap-2">
          <Button disabled={dirty || !file || !canExchange} onClick={() => void run(receive)}>{w(data ? "merge" : "install")}</Button>
          {data && <Button variant="outline" disabled={dirty || !canExchange} onClick={() => void run(send)}>{w("export")}</Button>}
        </div>
      </div>
    </fieldset>
    <ConfirmModal open={ask} onOpenChange={setAsk} destructive title={w("closeAsk")} confirmLabel={w("lock")} onConfirm={close} />
  </UnifiedModal>;
}
