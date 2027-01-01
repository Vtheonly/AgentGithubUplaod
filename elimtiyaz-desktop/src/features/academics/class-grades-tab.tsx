import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Download, Pencil, Search, ArrowLeft, ArrowRight, Languages } from "lucide-react";
import { useRepositories } from "../../app/providers/repository-provider";
import { useObservable } from "../../shared/hooks/use-observable";
import { Button } from "../../shared/ui/button";
import { formatDate } from "../../core/format/date";
import { buildRegister, cellKey, terms, type SchoolRegister } from "../../domain/calc/academics/followup";
import { indicatorNames, courseLabel, disciplines, matchesDiscipline, templateFor } from "../../domain/model/school-followup";
import { useClassFollowup } from "./class-followup";

type Sources = Parameters<typeof buildRegister>;
type Access = {canGrade:boolean; user?:string; studentId?:string|null; initialTerm?:string|null; initialCourse?:string|null};
type Props = Access & {
  cls: Sources[0]; students: Sources[1]; assignments: Sources[2];
  subjects: Sources[3]; configs: Sources[4];
};

export function ClassGradesTab({cls, students, assignments, subjects, configs, ...access}: Props) {
  const repos = useRepositories();
  const assessments = useObservable(() => repos.grades.observeForClass(cls.id, cls.academicYear),
    [cls.id, cls.academicYear]);
  const register = useMemo(() => buildRegister(cls, students, assignments, subjects, configs, assessments),
    [cls, students, assignments, subjects, configs, assessments]);
  return <GradeBook register={register} {...access} />;
}

const number = new Intl.NumberFormat("fr-DZ", {maximumFractionDigits:2});
const mark = (n?: number | null) => n == null ? "—" : number.format(n);
const field = "min-w-0 max-w-full rounded-lg bg-muted/65 px-3 py-2 text-sm";
export function GradeBook({register, user, studentId, initialTerm, initialCourse, canGrade}: Access & {register:SchoolRegister}) {
  const {cls, rows, courses, missing} = register;
  const {i18n} = useTranslation();
  const [language, setLanguage] = useState<"fr"|"ar">();
  const ar = (language ?? i18n.language?.split("-")[0]) === "ar";
  const t = (fr:string, arabic:string) => ar ? arabic : fr;
  const navigate = useNavigate();
  const model = templateFor(cls);
  const [courseId, select] = useState(initialCourse ?? "");
  const course = courses.find(c => c.id === courseId) ?? courses[0];
  const [student, choose] = useState(studentId);
  const [search, filter] = useState("");
  const [group, setGroup] = useState(-1);
  const [term, changeTerm] = useState(Math.max(0, terms.findIndex(v => v === initialTerm)));
  useEffect(() => {choose(studentId);},[studentId]);
  useEffect(() => {changeTerm(Math.max(0, terms.findIndex(v => v === initialTerm)));},[initialTerm]);
  const current = rows.find(s => s.id === student);
  const visible = rows.filter(s => (s.name+" "+s.code).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const {data, ready, failed, pending, exporting, exportError, edit, download} = useClassFollowup(register,user);
  const labels = indicatorNames(ar);
  const termName = (i:number) => t("Trimestre "+(i+1),["الفصل الأول","الفصل الثاني","الفصل الثالث"][i]);
  const records = rows.flatMap(s => s.results[term].records);
  const scores = records.flatMap(r => r.subjectAverage == null ? [] : [r.subjectAverage]);
  const mean = scores.length ? scores.reduce((sum,n) => sum+n,0)/scores.length : null;
  const passing = scores.filter(n => n>=10).length;
  const summary = [
    [t("Évaluations de la classe","تقييمات القسم"),records.length],
    [t("Moyenne des notes","متوسط العلامات"),mark(mean)],
    [t("Notes ≥ 10 / 20","عشر نقاط فأكثر"), passing],
    [t("Notes < 10 / 20","أقل من عشر نقاط"),scores.length-passing],
  ];
  const back = t("Toute la classe","كل القسم");
  const components = [t("Devoir 1","الفرض الأول"),t("Devoir 2","الفرض الثاني"),t("Contrôle continu","التقويم المستمر"),t("Examen","الاختبار")];
  const result = t("Moyenne","المعدل");
  const local = t("Suivi annuel","المتابعة السنوية");
  const lang = t("fr","ar");
  const enter = () => {
    const query = new URLSearchParams({term:terms[term]});
    if (current) query.set("studentId",current.id);
    navigate(`/academics/class/${cls.id}/grades/${course.id}?${query}`);
  };

  return <section lang={lang} dir={ar?"rtl":"ltr"} className="school-register min-w-0 space-y-5 rounded-2xl bg-card p-4 text-sm sm:p-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold">{t("Carnet de classe","دفتر القسم")}</h2>
        <div className="flex flex-wrap gap-x-3 text-muted-foreground">
          <bdi className="break-words">{cls.name}</bdi><bdi>{cls.academicYear}</bdi>
          <span>{t("Élèves","التلاميذ")} {rows.length}</span><span>{t("Matières","المواد")} {courses.length}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" onClick={() => setLanguage(ar?"fr":"ar")}>
          <Languages className="size-4"/><span lang={ar?"fr":"ar"}>{ar?"Français":"العربية"}</span>
        </Button>
        {user && <Button variant="secondary" size="sm" disabled={!ready || !course || !rows.length || !!missing || exporting || !!pending} onClick={() => download(ar)}>
          <Download className="size-4"/>{t("Exporter la classe","تصدير القسم")}
        </Button>}
      </div>
    </header>
    {!current && <>
    <div className="flex flex-wrap gap-2" role="group" aria-label={t("Trimestre","الفصل")}>
      {terms.map((v,i) => <button key={v} aria-pressed={term===i} onClick={() => changeTerm(i)}
        className={"rounded-full px-4 py-2 text-sm font-medium "+(term===i?"bg-primary text-primary-foreground":"bg-muted/60 text-muted-foreground hover:text-foreground")}>{termName(i)}</button>)}
    </div>
    <div className="grid grid-cols-2 gap-4 rounded-xl bg-muted/40 p-4 sm:grid-cols-4">
      {summary.map(([name,value],i) => <div key={name}>
        <p className="text-xs text-muted-foreground">{name}</p>
        <strong className={"mt-1 block text-xl tabular-nums "+["","text-primary","text-status-success","text-status-danger"][i]}>{value}</strong>
      </div>)}
    </div>
    </>}
    {user && !current && model && <details className="text-sm">
      <summary className="cursor-pointer font-medium text-primary">{t("Comparer au programme de référence","مقارنة بالبرنامج المرجعي")}</summary>
      <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">{model.subjects.map(d => {
        const matches = courses.filter(c => matchesDiscipline(c,d));
        const status = model.warning || d==="ESP" || matches.length>1 ? t("À vérifier","للمراجعة") :
          matches.length ? t("Présente","موجودة") : t("À rapprocher","للمطابقة");
        return <li key={d} className="flex flex-wrap justify-between gap-1 rounded-lg bg-muted/40 px-3 py-2">
          {disciplines[d][ar?1:0]}<span className="text-muted-foreground">{status}</span></li>;
      })}</ul>
    </details>}
    {model?.warning && <p role="alert">{t(model.warning,"يرجى مراجعة مواد التسيير والاقتصاد لأنها تطابق مواد التقني الرياضي في الملف.")}</p>}
    {!!missing && <p role="alert">{t("Vérifiez les matières manquantes avant l’export.","يرجى مراجعة المواد الناقصة قبل التصدير.")}</p>}
    {failed && <p role="alert" className="text-destructive">{t("Stockage indisponible ou conflit. Exportez les saisies avant de rouvrir le carnet.","تعذر الحفظ أو حدث تعارض. صدّر البيانات قبل إعادة فتح الدفتر.")}</p>}
    {exportError && <p role="alert">{t("Échec de l’export Excel.","تعذر تصدير الملف.")}</p>}
    {!course ? <p>{t("Ajoutez une matière à cette classe.","أضف مادة إلى هذا القسم.")}</p> : <>
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 basis-52 text-xs font-medium">{t("Matière","المادة")}
          <select className={field+" mt-1 block w-full"} value={course.id} onChange={e => select(e.target.value)}>
            {courses.map(c => <option key={c.id} value={c.id}>{courseLabel(c,ar)}</option>)}
          </select>
        </label>
        {!current && user && <label className="min-w-0 flex-1 basis-48 text-xs font-medium">{t("Affichage","العرض")}
          <select className={field+" mt-1 block w-full"} value={group} onChange={e => setGroup(Number(e.target.value))}>
            <option value={-1}>{t("Notes détaillées","العلامات المفصلة")}</option>
            <optgroup label={local}>{labels.map((name,i) => <option key={i} value={i}>{name}</option>)}</optgroup>
          </select>
        </label>}
        {!current && <label className="relative min-w-0 flex-1 basis-48"><Search className="absolute start-3 top-2.5 size-4 text-muted-foreground"/>
          <input className={field+" w-full ps-9"} aria-label={t("Rechercher un élève","بحث عن تلميذ")} placeholder={t("Nom ou matricule","الاسم أو الرقم")} value={search} onChange={e => filter(e.target.value)} />
        </label>}
        {canGrade && course.editable && <Button onClick={enter}><Pencil className="size-4"/>{t("Saisir les notes","إدخال العلامات")}</Button>}
      </div>
      <div className="flex flex-wrap gap-x-4 text-xs text-muted-foreground">
        <bdi>{course.teacher || t("Enseignant non renseigné","الأستاذ غير محدد")}</bdi>
        {course.hours != null && <span>{course.hours} {t("h par semaine","ساعة أسبوعيا")}</span>}
        <span>{t("Coefficient","المعامل")} {course.coefficient}</span>
      </div>
      {current ? <div className="space-y-4">
        <button className="flex items-center gap-2 text-primary" onClick={() => choose(null)}>
          {ar?<ArrowRight className="size-4"/>:<ArrowLeft className="size-4"/>}{back}</button>
        <h3 className="break-words text-lg font-semibold"><bdi>{current.name}</bdi> <small className="font-normal text-muted-foreground"><bdi>{current.code}</bdi></small></h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {current.results.map((r,i) => <button key={r.term} onClick={() => changeTerm(i)}
            className={"rounded-xl p-3 text-start "+(term===i?"bg-primary/10 text-primary":"bg-muted/50")}>
            <div className="flex flex-wrap items-center justify-between gap-1">{termName(i)}<strong className="text-lg">{mark(r.marks.get(course.id))}</strong></div>
            <span className="text-xs">{t("Moyenne générale","المعدل العام")} {mark(r.average)}</span>
          </button>)}
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {components.map((label,i) => {
            const a = current.results[term].records.find(r => r.subjectId===course.id);
            return <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="font-semibold">{mark([a?.devoir1,a?.devoir2,a?.cc,a?.examen][i])}</dd></div>;
          })}
        </dl>
        {user && <fieldset disabled={!ready || failed} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <legend className="mb-3 font-semibold">{local}</legend>
          {labels.map((name,i) => {
            const key = cellKey(current.id,course.id,i);
            return <label className="min-w-0 text-sm" key={key}>{name}
              <input dir="auto" className={field+" mt-1 w-full"} value={data[key] ?? ""} maxLength={32767} onChange={e => edit(key,e.target.value)}/>
            </label>;
          })}
          <label className="col-span-full">{t("Observations générales","ملاحظات عامة")}
            <textarea dir="auto" className={field+" mt-1 w-full"} value={data[cellKey(current.id)] ?? ""} maxLength={32767} onChange={e => edit(cellKey(current.id),e.target.value)}/>
          </label>
        </fieldset>}
      </div> : !visible.length ? <p>{t("Aucun élève trouvé.","لم يتم العثور على تلميذ.")}</p> :
      <div className="overflow-auto" role="region" aria-label={t("Notes de la classe","علامات القسم")} tabIndex={0}>
        <table className="w-full text-start text-sm tabular-nums">
          <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>
            <th className="text-start">{t("Élève","التلميذ")}</th>
            {(group<0 ? [...components,result,t("Saisie","تاريخ الإدخال")] :
              [labels[group],...terms.map((_,i)=>termName(i))]).map(h => <th key={h}>{h}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-border/50">{visible.map(s => {
            const key = cellKey(s.id,course.id,group);
            const a = s.results[term].records.find(r => r.subjectId===course.id);
            return <tr key={s.id} className="text-center hover:bg-muted/30">
              <td className="min-w-40 text-start"><button className="text-start font-medium text-primary hover:underline" onClick={() => choose(s.id)}>
                <bdi>{s.name}</bdi><bdi className="block text-xs font-normal text-muted-foreground">{s.code}</bdi></button></td>
              {group<0 ? <>
                <td>{mark(a?.devoir1)}</td><td>{mark(a?.devoir2)}</td><td>{mark(a?.cc)}</td><td>{mark(a?.examen)}</td>
                <td className="font-semibold">{mark(a?.subjectAverage)}</td><td className="text-xs">{a?.enteredAt ? formatDate(a.enteredAt) : "—"}</td>
              </> : <>
                <td><input dir="auto" disabled={!ready || failed} maxLength={32767} className={field+" min-w-32 w-full"}
                  aria-label={labels[group]+" · "+s.name+" · "+s.code} value={data[key] ?? ""} onChange={e => edit(key,e.target.value)} /></td>
                {s.results.map(r => <td key={r.term}>{mark(r.marks.get(course.id))}</td>)}
              </>}
            </tr>;
          })}</tbody>
        </table>
      </div>}
    </>}
    {user && <footer className="space-y-1 text-xs text-muted-foreground">
      <p>{t("Le suivi annuel ne modifie ni les notes ni l’appel.","لا تغيّر المتابعة السنوية العلامات أو سجل الحضور.")}</p>
      <p role="status">{failed ? t("Saisie suspendue","الإدخال متوقف") : !ready ? t("Chargement…","جار التحميل…") : pending ?
        t("Enregistrement…","جار الحفظ…") : t("Suivi enregistré sur ce poste pour votre compte.","حُفظت المتابعة على هذا الجهاز لحسابك.")}</p>
    </footer>}
  </section>;
}
