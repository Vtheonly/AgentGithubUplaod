import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../shared/ui/button";
import { Input } from "../../shared/ui/input";
import { deviceId } from "../../infrastructure/offline/workstation";
import { account, draftRegistration, recordCash, reviewSchool, type SchoolDatabase } from "../../infrastructure/offline/school-database";

export function download(content: string, filename: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type: filename.endsWith(".txt") ? "text/plain;charset=utf-8" : "application/octet-stream" }));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
const label = (row: { display_name: string | null; first_name: string | null; last_name: string | null }) =>
  row.display_name || [row.last_name, row.first_name].filter(Boolean).join(" ");
const currency = new Intl.NumberFormat("fr-DZ", { style: "currency", currency: "DZD" });
const sum = (value: number) => currency.format(value);
const when = (date: string) => new Date(date).toLocaleString("fr-FR");

export function SchoolRecords({ data, save, run, setDirty }: {
  data: SchoolDatabase; save: (data: SchoolDatabase) => Promise<void>;
  run: (fn: () => Promise<void>) => Promise<void>; setDirty: (dirty: boolean) => void;
}) {
  const { t } = useTranslation();
  const w = (key: string) => t("workstation." + key);
  const [query, setQuery] = useState("");
  const [selected, select] = useState("");
  const [operator, setOperator] = useState("");
  const [value, setValue] = useState("");
  const [children, setChildren] = useState(1);
  const [editing, setEditing] = useState(false);
  const { base } = data;
  useEffect(() => setDirty(editing || !!value), [editing, value, setDirty]);
  const names = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const s of base.students) {
      if (s.deleted_at) continue;
      const group = map.get(s.parent_id) ?? [];
      group.push(label(s));
      map.set(s.parent_id, group);
    }
    return map;
  }, [base]);
  const people = useMemo(() => new Map(base.families.filter(p => !p.deleted_at).map(p => [p.id,p])), [base]);
  const groups = useMemo(() => new Map(base.classes.map(g => [g.id,g.name])), [base]);
  const years = useMemo(() => new Map(base.years.map(y => [y.id,y.code])), [base]);
  const { payments, sharedPhone } = useMemo(() => reviewSchool(data), [data]);
  const conflicts = payments.filter(p => p.conflict).length;
  const family = people.get(selected);
  const info = useMemo(() => family ? account(data, family.id) : null, [data, family]);
  const index = useMemo(() => Array.from(people.values(), person => ({
    person, text: [label(person), person.primary_phone, ...(names.get(person.id) ?? [])].join(" ").toLowerCase(),
  })), [people, names]);
  const studentCount = useMemo(() => base.students.filter(s => !s.deleted_at).length, [base]);
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const hits = [];
    for (const row of index) {
      if (row.text.includes(needle)) hits.push(row.person);
      if (hits.length === 50) break;
    }
    return hits;
  }, [index, query]);
  return <>
    <div className="rounded-lg border p-3 text-sm">
      {w("date")} {when(base.captured)} · {w("families")} {people.size}
      {" · "}{w("students")} {studentCount} · {w("operations")} {data.events.length}
    </div>
    {conflicts > 0 && <p role="alert" className="font-semibold text-status-danger">{w("conflicts")} · {conflicts}</p>}
    {sharedPhone.size > 0 && <p role="status" className="text-sm">{w("sharedPhone")} · {sharedPhone.size}</p>}
    {payments.length > 0 && <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer">{w("reviewCash")} · {payments.length}</summary>
      <div className="max-h-48 overflow-auto">
        {payments.map(({ family: id, count, conflict }) => {
          const parent = people.get(id);
          return parent && <button type="button" key={id} disabled={!!value} aria-pressed={selected === id}
            onClick={() => select(id)} className="block w-full break-words border-b p-2 text-start hover:bg-accent aria-pressed:bg-accent">
            {conflict && <strong className="text-status-danger">{w("check")} · </strong>}
            {label(parent)} · <bdi>{parent.primary_phone}</bdi> · {count}
          </button>;
        })}
      </div>
    </details>}
    <label className="block">{w("operator")}<Input name="operator" value={operator} maxLength={180} onChange={e => setOperator(e.target.value)} /></label>
    <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="min-w-0">
        <Input aria-label={w("search")} placeholder={w("search")} value={query} onChange={e => setQuery(e.target.value)} />
        <div className="max-h-60 overflow-auto">{matches.map(p =>
          <button type="button" disabled={!!value} key={p.id} aria-pressed={p.id === selected}
            className="block w-full break-words border-b p-2 text-start hover:bg-accent aria-pressed:bg-accent"
            onClick={() => select(p.id)}>{label(p)}<small className="block">{p.primary_phone}</small></button>)}</div>
      </div>
      {family && info && <div className="min-w-0 space-y-2 break-words text-sm">
        <h3 className="font-semibold">{label(family)}</h3>
        <p>{(names.get(selected) ?? []).join(" · ")}</p>
        <p>{w("balance")} <bdi>{sum(info.confirmed)}</bdi></p>
        <details><summary>{w("payments")}</summary>
          {base.payments.filter(p => p.parent_id === selected).map(p => <p key={p.id}>
            {when(p.collected_at)} · {p.receipt_number} · {sum(p.amount)} · {p.status}</p>)}
        </details>
        {info.conflict ? <p role="alert">{w("attention")}</p> : <>
          <p>{w("projected")} <strong><bdi>{sum(info.provisional)}</bdi></strong></p>
          <p>{w("warning")}</p>
          <label className="block">{w("amount")}<Input name="cash" type="number" min="0.01" step="0.01" max={info.provisional}
            value={value} onChange={e => setValue(e.target.value)} /></label>
          <Button className="h-auto whitespace-normal" disabled={!operator.trim() || !(Number(value) > 0 && Number(value) <= info.provisional)}
            onClick={() => void run(async () => {
              await save(recordCash(data, selected, Number(value), operator, deviceId()));
              setValue("");
            })}>{w("cash")}</Button>
        </>}
        {info.records.map(e => <div key={e.id} className="border-t py-2">
          {when(e.at)} · {e.operator} · {sum(e.amount)}
          <small className="block font-mono" dir="ltr">PROV-{e.id}</small>
          <button type="button" className="block text-start underline" onClick={() => download([
            "JUSTIFICATIF PROVISOIRE — NE VAUT PAS REÇU OFFICIEL", "PROV-" + e.id,
            label(family), "Espèces · " + sum(e.amount), when(e.at), e.operator,
            "En attente de rapprochement. Ne pas encaisser une seconde fois.",
          ].join("\n"), "provisoire-" + e.id + ".txt")}>{w("note")}</button>
        </div>)}
      </div>}
    </div>
    <details className="space-y-2 border-t py-2">
      <summary className="cursor-pointer">{w("registration")}</summary>
      {data.events.map(e => e.kind === "registration" && <p key={e.id} className="break-words text-sm">
        {sharedPhone.has(e.id) && <strong className="block">{w("check")} · {w("phone")}</strong>}
        {e.parent} · {e.phone} · {e.pupils.map(p => p.name).join(", ")} · {when(e.at)} · {e.operator}
        {e.pupils.map(p => <small key={p.id} className="block">{p.name} · <bdi>{p.birth}</bdi> · {years.get(p.year)} · {groups.get(p.group)}</small>)}
      </p>)}
      <form className="space-y-2" onChange={() => setEditing(true)}
        onSubmit={event => {
          event.preventDefault();
          const form = event.currentTarget;
          const values = new FormData(form);
          void run(async () => {
            const pupils = Array.from({ length: children }, (_, i) => {
              const group = base.classes.find(g => g.id === values.get("group" + i));
              if (!group) throw Error();
              return { id: crypto.randomUUID(), name: String(values.get("name" + i)),
                birth: String(values.get("birth" + i)), group: group.id, year: group.academic_year_id };
            });
            await save(draftRegistration(data, { parent: String(values.get("parent")), phone: String(values.get("phone")),
              operator, device: deviceId(), pupils }));
            form.reset(); setChildren(1); setEditing(false);
          });
        }}>
        <label className="block">{w("parent")}<Input name="parent" required maxLength={180} /></label>
        <label className="block">{w("phone")}<Input name="phone" type="tel" required maxLength={40} /></label>
        {Array.from({ length: children }, (_, i) => <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label>{w("student")}<Input name={"name"+i} required maxLength={180} /></label>
          <label>{w("birth")}<Input type="date" name={"birth"+i} required /></label>
          <label>{w("group")}<select className="block h-10 w-full rounded border bg-background" name={"group"+i} required>
            <option value="">—</option>
            {base.classes.map(g => <option key={g.id} value={g.id}>{years.get(g.academic_year_id)} · {g.name}</option>)}
          </select></label>
        </div>)}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={children >= 50} onClick={() => setChildren(children + 1)}>{w("add")}</Button>
          {children > 1 && <Button type="button" variant="outline" onClick={() => setChildren(children - 1)}>{w("remove")}</Button>}
          <Button type="submit" className="h-auto whitespace-normal" disabled={!operator.trim() || !base.classes.length}>{w("draft")}</Button>
        </div>
      </form>
    </details>
  </>;
}
