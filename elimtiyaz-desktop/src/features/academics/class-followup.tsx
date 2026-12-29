import { useEffect, useRef, useState } from "react";
import type { SchoolRegister } from "../../domain/calc/academics/followup";
import { openRegister, type Register } from "../../infrastructure/storage/followup-store";

// The same keys as the original register keep existing private observations intact.
export function useClassFollowup(register: SchoolRegister, user?: string) {
  const {cls} = register;
  const [data, setData] = useState<Register>({});
  const [ready, setReady] = useState(false);
  const [failed, fail] = useState(false);
  const [pending, setPending] = useState(0);
  const [exporting, busy] = useState(false);
  const [exportError, showError] = useState(false);
  const store = useRef<Awaited<ReturnType<typeof openRegister>> | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    void openRegister([cls.tenantId,user,cls.academicYearId,cls.id]).then(async db => {
      if (!active) return db.close();
      store.current = db;
      const values = await db.read();
      if (active) { setData(values); setReady(true); }
    }).catch(() => { if (active) fail(true); });
    return () => { active = false; store.current?.close(); store.current = null; };
  }, [cls.tenantId,user,cls.academicYearId,cls.id]);

  function edit(key: string, value: string) {
    if (!ready || !store.current || failed) return;
    const previous = data[key] ?? "";
    setData(d => ({...d, [key]:value}));
    setPending(n => n+1);
    void store.current.write(key,previous,value).catch(() => fail(true)).finally(() => setPending(n => n-1));
  }

  async function download(ar:boolean) {
    busy(true);
    showError(false);
    try {
      const {exportFollowup} = await import("../../infrastructure/excel/school-followup");
      const {downloadBlob} = await import("../../infrastructure/excel/export-engine");
      downloadBlob(await exportFollowup(register,data,ar), "Suivi-"+cls.code.replace(/[^\p{L}\p{N}-]/gu,"_")+".xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    } catch { showError(true); }
    finally { busy(false); }
  }

  return {data, ready, failed, pending, exporting, exportError, edit, download};
}
