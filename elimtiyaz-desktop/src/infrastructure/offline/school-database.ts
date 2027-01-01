import { normalizePhones } from "../../domain/identity/normalize";
import { z } from "zod";
import { allocatePaymentToInstallments } from "../../domain/calc/payment/waterfall-allocator";
import { computeParentSummary } from "../../domain/calc/ledger/balance";
import { createPaymentEntry } from "../../domain/calc/ledger/entries";
import { mapLedgerRow, mapInstallmentRow } from "../supabase/financial-rows";
import type { LedgerEntryRow, InstallmentRow } from "../supabase/types";

const id = z.string().uuid();
const text = z.string().max(4096);
const name = z.string().trim().min(1).max(180);
const time = z.string().datetime({ offset: true });
const date = z.string().date();
const amount = z.number().finite().nonnegative().max(9_999_999_999.99);
const money = amount.positive().multipleOf(0.01);
const person = { id, first_name: text.nullable(), last_name: text.nullable(), display_name: text.nullable(), deleted_at: time.nullable() };
const limited = <T extends z.ZodTypeAny>(row: T) => z.array(row).max(150000);

const snapshot = z.object({
  school: id, actor: id, captured: time,
  years: limited(z.object({ id, code: name, start_date: date, end_date: date }).strict()),
  classes: limited(z.object({ id, name, grade_code: text.nullable(), academic_year_id: id }).strict()),
  families: limited(z.object({ ...person, primary_phone: text.nullable(), address: text.nullable(), occupation: text.nullable() }).strict()),
  students: limited(z.object({ ...person, parent_id: id, class_id: id.nullable(), grade_level_code: text.nullable() }).strict()),
  payments: limited(z.object({ id, parent_id: id, amount, method: text, status: text, receipt_number: text.nullable(),
    collected_at: time, academic_year_id: id.nullable() }).strict()),
  installments: limited(z.object({ id, parent_id: id, student_id: id.nullable(), label: text.nullable(), category: text,
    tranche_number: z.number().int().min(0).max(4).nullable(), amount_due: amount, amount_paid: amount,
    amount_pending: amount, due_date: date, paid_date: date.nullable(), status: text, academic_year_id: id.nullable() }).strict()),
  ledger: limited(z.object({ id, parent_id: id, student_id: id.nullable(), account_id: text,
    entry_type: z.enum(["charge", "payment", "adjustment", "refund", "reversal", "transfer"]),
    amount: z.number().finite(), category: text.nullable(), method: text.nullable(), receipt_number: text.nullable(),
    payment_status: text.nullable(), reverses_id: text.nullable(), at: time, source_type: text.nullable(), source_id: text.nullable() }).strict()),
  allocations: limited(z.object({ id, payment_id: id, installment_id: id.nullable(),
    allocated_amount: amount, academic_year_id: id.nullable() }).strict()),
}).strict();

const audit = { id, at: time, operator: name, device: id };
const cash = z.object({
  ...audit, kind: z.literal("cash"), family: id, amount: money, previous: id.nullable(),
  allocations: limited(z.object({ installment: id, amount: money }).strict()),
}).strict();
const registration = z.object({
  ...audit, kind: z.literal("registration"), parent: name, phone: name,
  pupils: z.array(z.object({ id, name, birth: date, group: id, year: id }).strict()).min(1).max(50),
}).strict();
// Recovery records stay in quarantine. A transferred document cannot
// create executable sync commands or grant an online role.
const held = z.object({
  id: name, device: id, actor: id, tenant: id, project: text, status: z.enum(["pending", "failed", "conflict"]),
  entity: name, operation: z.enum(["insert","update","delete"]), original: z.string().min(2).max(2_000_000),
}).strict();
const schema = z.object({
  version: z.literal(2), project: z.string().url().max(500), base: snapshot,
  events: limited(z.discriminatedUnion("kind", [cash, registration])), held: limited(held),
}).strict();

export type SchoolDatabase = z.infer<typeof schema>;
type Event = SchoolDatabase["events"][number];
type Cash = z.infer<typeof cash>;
const refused = () => new Error("Référence, historique ou version incompatible.");

function unique<T extends { id: string }>(rows: T[]) {
  const result = new Map(rows.map(item => [item.id, item]));
  if (result.size !== rows.length) throw refused();
  return result;
}

export function validateDatabase(input: unknown): SchoolDatabase {
  const data = schema.parse(input);
  const { base } = data;
  const years = unique(base.years), groups = unique(base.classes), families = unique(base.families);
  const pupils = unique(base.students), installments = unique(base.installments), payments = unique(base.payments);
  unique(base.ledger);
  unique(base.allocations);
  for (const row of [...base.students, ...base.payments, ...base.ledger, ...base.installments]) {
    if (!families.has(row.parent_id)) throw refused();
    if ("student_id" in row && row.student_id && pupils.get(row.student_id)?.parent_id !== row.parent_id) throw refused();
    if ("academic_year_id" in row && row.academic_year_id && !years.has(row.academic_year_id)) throw refused();
  }
  for (const row of groups.values()) if (!years.has(row.academic_year_id)) throw refused();
  for (const a of base.allocations) {
    const p = payments.get(a.payment_id);
    if (!p || (a.installment_id && installments.get(a.installment_id)?.parent_id !== p.parent_id) ||
      (a.academic_year_id && !years.has(a.academic_year_id))) throw refused();
  }
  const events = unique(data.events);
  const active = new Set<string>();
  for (const e of data.events) {
    if (e.kind === "registration") {
      unique(e.pupils);
      for (const p of e.pupils) if (groups.get(p.group)?.academic_year_id !== p.year || p.birth >= e.at.slice(0,10)) throw refused();
    } else {
      const family = families.get(e.family);
      if (!family || family.deleted_at || !e.allocations.length ||
        e.allocations.some(a => installments.get(a.installment)?.parent_id !== e.family) ||
        Math.round(e.amount * 100) !== e.allocations.reduce((sum,a) => sum + Math.round(a.amount * 100),0)) throw refused();
      const prior = e.previous && events.get(e.previous);
      if (e.previous && (!prior || prior.kind !== "cash" || prior.family !== e.family)) throw refused();
      active.add(e.family);
    }
  }
  for (const item of data.held) {
    if (item.actor !== base.actor || item.project !== data.project || item.tenant !== base.school ||
        /"(?:access_?token|refresh_?token|password|authorization|api_?key|secret)"\s*:/i.test(item.original)) throw refused();
    const row = JSON.parse(item.original);
    if (row.id !== item.id || row.actorId !== item.actor || row.tenantId !== item.tenant ||
        row.origin?.device !== item.device || row.origin?.project !== item.project || row.status !== item.status ||
        row.operation !== item.operation || row.entity !== item.entity || row.isMock !== false || !row.payload) throw refused();
  }
  // Reject cycles, including a cycle concealed behind a valid branch.
  const visited = new Set<string>();
  for (const e of data.events) {
    const path = new Set<string>();
    let node: Event | undefined = e;
    while (node?.kind === "cash" && !visited.has(node.id)) {
      if (path.has(node.id)) throw refused();
      path.add(node.id);
      node = node.previous ? events.get(node.previous) : undefined;
    }
    for (const key of path) visited.add(key);
  }
  if (active.size <= 1) {
    for (const family of active) account(data, family);
  } else {
    // Account validation replays the same ordered rows as the single-family
    // view. Group once instead of scanning the school for every cash payer.
    const group = <T,>(rows: T[], owner: (row: T) => string | null | undefined) => {
      const grouped = new Map<string, T[]>();
      for (const row of rows) {
        const id = owner(row);
        if (!id || !active.has(id)) continue;
        const list = grouped.get(id);
        if (list) list.push(row);
        else grouped.set(id, [row]);
      }
      return grouped;
    };
    const ledger = group(base.ledger, row => row.parent_id);
    const schedules = group(base.installments, row => row.parent_id);
    const payments = group(data.events, row => row.kind === "cash" ? row.family : null);
    for (const family of active) {
      const parent = families.get(family);
      if (!parent) throw refused();
      account({ ...data, events: payments.get(family) ?? [], base: {
        ...base, families: [parent], ledger: ledger.get(family) ?? [], installments: schedules.get(family) ?? [],
      } }, family);
    }
  }
  return data;
}

export function mergeSchool(local: SchoolDatabase, incoming: SchoolDatabase): SchoolDatabase {
  const other = validateDatabase(incoming);
  if (local.project !== other.project || JSON.stringify(snapshot.parse(local.base)) !== JSON.stringify(other.base)) {
    throw new Error("Liste de départ différente. Installez cette copie sous un autre nom pour la comparer.");
  }
  const changes = unique(local.events);
  for (const e of other.events) {
    const before = changes.get(e.id);
    if (before && JSON.stringify(before) !== JSON.stringify(e)) throw refused();
    changes.set(e.id, e);
  }
  // Preserve both archived payloads if the queue item changed between copies.
  const records = new Map([...local.held, ...other.held].map(item => [item.original, item]));
  return validateDatabase({ ...local, events: [...changes.values()].sort((a,b) => a.id.localeCompare(b.id)),
    held: [...records.values()].sort((a,b) => a.original < b.original ? -1 : a.original > b.original ? 1 : 0) });
}

// Two successors of one acknowledged state require review even when
// amounts, operators or collection times happen to match.
function successors(records: Cash[]) {
  const next = new Map<string | null, Cash>();
  for (const record of records) {
    if (next.has(record.previous)) return null;
    next.set(record.previous, record);
  }
  return next;
}

export function reviewSchool(data: SchoolDatabase) {
  const cashByFamily = new Map<string, Cash[]>();
  const phones = new Map<string, number>();
  const countPhone = (raw: string | null) => {
    for (const phone of normalizePhones(raw)) phones.set(phone, (phones.get(phone) ?? 0) + 1);
  };
  const sharedPhone = new Set<string>();
  for (const event of data.events) {
    if (event.kind === "cash") {
      const group = cashByFamily.get(event.family) ?? [];
      group.push(event);
      cashByFamily.set(event.family, group);
    } else countPhone(event.phone);
  }
  if (phones.size) {
    for (const family of data.base.families) if (!family.deleted_at) countPhone(family.primary_phone);
    for (const event of data.events) {
      if (event.kind === "registration" && normalizePhones(event.phone).some(p => (phones.get(p) ?? 0) > 1)) {
        sharedPhone.add(event.id);
      }
    }
  }
  const payments = Array.from(cashByFamily, ([family, records]) => ({
    family, count: records.length, conflict: !successors(records),
  })).sort((a,b) => Number(b.conflict) - Number(a.conflict));
  return { payments, sharedPhone };
}

export function account(data: SchoolDatabase, family: string) {
  const { base } = data;
  const parent = base.families.find(f => f.id === family && !f.deleted_at);
  if (!parent) throw refused();
  const entries = base.ledger.filter(e => e.parent_id === family)
    .map(e => mapLedgerRow({ ...e, tenant_id: base.school } as LedgerEntryRow));
  const confirmed = computeParentSummary(entries, family, parent.display_name ?? "").totalOutstanding;
  const schedule = base.installments.filter(i => i.parent_id === family)
    .map(i => mapInstallmentRow({ ...i, tenant_id: base.school } as InstallmentRow));
  const records = data.events.filter((e): e is Cash => e.kind === "cash" && e.family === family);
  const following = successors(records);
  if (!following) return { confirmed, records, conflict: true as const };
  let previous: string | null = null;
  for (let index = 0; index < records.length; index++) {
    const e: Cash | undefined = following.get(previous);
    if (!e) throw refused();
    const applied = distribute(schedule, e.amount, e.at);
    if (JSON.stringify(applied) !== JSON.stringify(e.allocations)) throw refused();
    for (const row of applied) {
      const i = schedule.findIndex(item => item.id === row.installment);
      schedule[i] = { ...schedule[i], amountPaid: schedule[i].amountPaid + row.amount };
    }
    const entry = createPaymentEntry({ tenantId: base.school, parentId: family, studentId: null, category: "other",
      amount: e.amount, method: "cash", receiptNumber: "PROV-" + e.id, paymentStatus: "paid",
      sourceType: "payment", sourceId: e.id, description: "Versement provisoire", actorId: e.device, actorName: e.operator, at: e.at });
    entries.push({ ...entry, id: e.id });
    previous = e.id;
  }
  const provisional = computeParentSummary(entries, family, parent.display_name ?? "").totalOutstanding;
  return { confirmed, provisional, records, conflict: false as const, schedule, previous };
}

function distribute(schedule: ReturnType<typeof mapInstallmentRow>[], value: number, at: string) {
  const result = allocatePaymentToInstallments(schedule, value, null, "paid", new Date(at));
  if (Math.round(result.unallocatedAmount * 100) !== 0) throw refused();
  return result.allocations.map(a => ({ installment: a.installmentId, amount: Math.round(a.allocatedAmount * 100) / 100 }));
}

// Only a single validated local append can take the journal path. Keep the
// prior snapshot by weak reference so a session doesn't retain every edit.
const edits = new WeakMap<SchoolDatabase, WeakRef<SchoolDatabase>>();
export function appendedTo(data: SchoolDatabase) { return edits.get(data)?.deref(); }

function appendEvent(data: SchoolDatabase, event: Event) {
  const checked = validateDatabase({ ...data, events: [...data.events, event] });
  if (!Object.isFrozen(data) || !Object.isFrozen(data.events)) return checked;
  const next = Object.freeze({ ...data, events: [...data.events, checked.events.at(-1)!] });
  freezeSchool(next.events);
  edits.set(next, new WeakRef(data));
  return next;
}

export function freezeSchool(value: unknown): void {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return;
  for (const field of Object.values(value)) freezeSchool(field);
  Object.freeze(value);
}

export function recordCash(data: SchoolDatabase, family: string, value: number, operator: string, device: string) {
  const current = account(data, family);
  if (current.conflict || money.parse(value) > current.provisional) throw refused();
  const at = new Date().toISOString();
  const event: Cash = { kind: "cash", family, id: crypto.randomUUID(), previous: current.previous,
    at, operator, device, amount: value, allocations: distribute(current.schedule, value, at) };
  return appendEvent(data, event);
}

export function draftRegistration(data: SchoolDatabase, input: Pick<z.infer<typeof registration>, "parent" | "phone" | "pupils" | "operator" | "device">) {
  const event = registration.parse({ ...input, kind: "registration", id: crypto.randomUUID(), at: new Date().toISOString() });
  return appendEvent(data, event);
}
