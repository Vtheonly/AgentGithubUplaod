import { useEffect, useMemo, useRef, useState } from "react";
import { useRepositories } from "../../app/providers/repository-provider";
import { useObservable } from "../../shared/hooks/use-observable";
import { Button } from "../../shared/ui/button";
import { buildRegister, cellKey, terms, type SchoolRegister } from "../../domain/calc/academics/followup";
import { indicators, disciplines, matchesDiscipline, templateFor } from "../../domain/model/school-followup";
import { openRegister, type Register } from "../../infrastructure/storage/followup-store";

type Sources = Parameters<typeof buildRegister>;
type Props = {
  cls: Sources[0]; students: Sources[1]; assignments: Sources[2];
  subjects: Sources[3]; configs: Sources[4]; user: string;
};

export function ClassFollowup({cls, students, assignments, subjects, configs, user}: Props) {
  const repos = useRepositories();
  const assessments = useObservable(() => repos.grades.observeForClass(cls.id, cls.academicYear),
    [cls.id, cls.academicYear]);
  const register = useMemo(() => buildRegister(cls, students, assignments, subjects, configs, assessments),
    [cls, students, assignments, subjects, configs, assessments]);
  return <FollowupEditor register={register} user={user} />;
}

const number = new Intl.NumberFormat("fr-DZ", {maximumFractionDigits:2});
const mark = (n?: number | null) => n == null ? "—" : number.format(n);
const inputStyle = "rounded-lg bg-muted px-3 py-2 text-sm max-w-full";

export function FollowupEditor({register, user}: {register: SchoolRegister; user: string}) {
  const {cls, rows, courses, missing} = register;
  const model = templateFor(cls);
  const [courseId, select] = useState("");
  const course = courses.find(c => c.id === courseId) ?? courses[0];
  const [student, choose] = useState("");
  const [search, filter] = useState("");
  const [group, setGroup] = useState(-1);
  const visible = rows.filter(s => (s.name+" "+s.code).toLowerCase().includes(search.trim().toLowerCase()));
  const current = visible.find(s => s.id === student) ?? visible[0];
  const [data, setData] = useState<Register>({});
  const [ready, setReady] = useState(false);
  const [failed, fail] = useState(false);
  const [pending, setPending] = useState(0);
  const [exporting, busy] = useState(false);
  const [exportError, showError] = useState(false);
  const store = useRef<Awaited<ReturnType<typeof openRegister>> | null>(null);

  useEffect(() => {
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

  async function download() {
    busy(true);
    showError(false);
    try {
      const {exportFollowup} = await import("../../infrastructure/excel/school-followup");
      const {downloadBlob} = await import("../../infrastructure/excel/export-engine");
      downloadBlob(await exportFollowup(register,data), "Suivi-"+cls.code.replace(/[^\p{L}\p{N}-]/gu,"_")+".xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    } catch { showError(true); }
    finally { busy(false); }
  }

  return <section className="space-y-4 rounded-xl bg-card p-5 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold">Suivi pédagogique · متابعة تمدرس التلاميذ</h2>
        <p className="text-muted-foreground">{cls.name} · {cls.academicYear} · {rows.length} élève(s) · {courses.length} matière(s)</p>
      </div>
      <Button disabled={!ready || !course || !rows.length || !!missing || exporting || !!pending} onClick={download}>
        {exporting ? "Préparation…" : "Exporter la classe (.xlsx)"}
      </Button>
    </div>
    {model && <details className="rounded-lg bg-muted/50 p-3">
      <summary className="cursor-pointer font-medium">Programme du classeur · {model.label.split(" · ").slice(1).join(" · ")}</summary>
      <p className="my-2">Feuille « {model.sheet} » · sections de référence par niveau. Les matières de la classe restent prioritaires.</p>
      <div className="flex flex-wrap gap-2">{model.subjects.map(d => {
        const found = courses.filter(s => matchesDiscipline(s,d));
        const label = model.warning || d === "ESP" || found.length > 1 ? "à vérifier" : found.length ? "présente" : "à rapprocher";
        return <span key={d} className="rounded-md bg-card p-2">{disciplines[d][0]} · {disciplines[d][2]} — {label}</span>;
      })}</div>
    </details>}
    {model?.warning && <p role="alert">{model.warning}</p>}
    {!!missing && <p role="alert">Répertoire incomplet. Vérifiez les matières avant l’export.</p>}
    {failed && <p role="alert" className="text-destructive">Stockage indisponible ou conflit. Les dernières modifications peuvent être perdues. Exportez si possible avant de rouvrir le suivi.</p>}
    {exportError && <p role="alert">Échec de l’export Excel. Réessayez.</p>}
    {!course ? <p>Ajoutez les matières dans l’onglet Matières pour commencer.</p>
      : !rows.length ? <p>Inscrivez des élèves dans cette classe pour commencer.</p>
      : <div className="space-y-4">
        <div className="flex flex-wrap gap-3">
          <input className={inputStyle+" grow"} aria-label="Rechercher dans la classe" placeholder="Nom ou matricule…" value={search}
            onChange={e => filter(e.target.value)} />
          <select className={inputStyle+" grow"} aria-label="Matière suivie" value={course.id} onChange={e => select(e.target.value)}>
            {courses.map(c => <option key={c.id} value={c.id}>{c.name} {c.nameAr} · {c.code}</option>)}
          </select>
          <select className={inputStyle+" grow"} aria-label="Mode de saisie" value={group} onChange={e => setGroup(Number(e.target.value))}>
            <option value={-1}>Fiche individuelle</option>
            {indicators.map(([fr],i) => <option key={fr} value={i}>Classe · {fr}</option>)}
          </select>
        </div>
        <p>{course.teacher || "Enseignant non renseigné"} · {course.hours == null ? "Horaire non renseigné" : course.hours+" h/semaine"} · Coef. actuel {course.coefficient}</p>
        <p className="text-xs text-muted-foreground">Résultats issus des notes saisies. Le suivi annuel et les absences par matière sont indicatifs et ne modifient ni les notes ni l’appel.</p>
        {!current ? <p>Aucun élève trouvé.</p> : group >= 0 ? (
          <div className="overflow-auto max-h-96">
            <table className="w-full text-left">
              <thead className="sticky top-0 bg-card"><tr>
                <th className="p-2">Élève</th><th className="p-2">{indicators[group].join(" · ")}</th>
                {terms.map(t => <th className="p-2" key={t}>{t}</th>)}
              </tr></thead>
              <tbody>{visible.map(s => {
                const key = cellKey(s.id,course.id,group);
                return <tr key={key}>
                  <td className="p-2"><button className="text-primary text-left" onClick={() => {choose(s.id); setGroup(-1);}}>{s.name} · {s.code}</button></td>
                  <td className="p-2"><input dir="auto" disabled={!ready || failed} maxLength={32767} className={inputStyle+" min-w-32 w-full"}
                    aria-label={indicators[group][0]+" · "+s.name+" · "+s.code}
                    value={data[key] ?? ""} onChange={e => edit(key,e.target.value)} /></td>
                  {s.results.map(r => <td className="p-2" key={r.term}>{mark(r.marks.get(course.id))}</td>)}
                </tr>;
              })}</tbody>
            </table>
          </div>
        ) : <div className="grid gap-5 lg:grid-cols-[minmax(14rem,1fr)_minmax(0,2fr)]">
        <div className="min-w-0">
          <div className="mt-2 max-h-80 overflow-y-auto">
            {visible.map((s,i) =>
              <button key={s.id} className={"block w-full rounded-lg p-2 text-left break-words "+(current.id===s.id?"bg-primary/10 text-primary":"hover:bg-muted")}
                aria-pressed={current.id===s.id} onClick={() => choose(s.id)}>{i+1}. {s.name} · {s.code}</button>)}
          </div>
        </div>
        <div className="min-w-0 space-y-3">
          <h3 className="font-semibold break-words">{current.name} · {current.code}</h3>
          <div className="grid grid-cols-3 gap-2">
            {current.results.map((r,i) => <div key={r.term} className="rounded-lg bg-primary/5 p-2">
              <strong>{terms[i]} · {mark(r.marks.get(course.id))}</strong>
              <p className="text-xs">Moy. générale {mark(r.average)}</p>
            </div>)}
          </div>
          <fieldset disabled={!ready || failed} className="grid gap-3 sm:grid-cols-2">
            {indicators.map(([fr,ar],i) => {
              const key = cellKey(current.id,course.id,i);
              return <label className="min-w-0 text-xs" key={key}>{fr} · <bdi>{ar}</bdi>
                <input dir="auto" className={inputStyle+" mt-1 w-full"} value={data[key] ?? ""} maxLength={32767}
                  onChange={e => edit(key,e.target.value)} />
              </label>;
            })}
            <label className="text-xs sm:col-span-2">Observations générales · الملاحظات
              <textarea dir="auto" className={inputStyle+" mt-1 w-full"} value={data[cellKey(current.id)] ?? ""}
                maxLength={32767} onChange={e => edit(cellKey(current.id),e.target.value)} />
            </label>
          </fieldset>
        </div>
        </div>}
        <p role="status" className="text-xs text-muted-foreground">{failed ? "Saisie suspendue" : !ready ? "Chargement…" : pending ? "Enregistrement…" : "Enregistrement automatique"} · Sur ce poste, pour votre compte uniquement. Pensez à exporter.</p>
      </div>}
  </section>;
}
