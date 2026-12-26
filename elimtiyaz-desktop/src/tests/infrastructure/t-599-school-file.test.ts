// @vitest-environment node
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { account, draftRegistration, mergeSchool, recordCash, validateDatabase } from "../../infrastructure/offline/school-database";
import { exportSchool, importSchool, openSchool, saveSchool, stationCode, stationKeys } from "../../infrastructure/offline/school-file";
import fixture from "../_helpers/synthetic-school.json";

const uuid = () => crypto.randomUUID();
const initial = validateDatabase(fixture);
const { project, base } = initial;
const { school, actor } = base;
const family = base.families[0].id, year = base.years[0].id, group = base.classes[0].id;
const a = uuid(), b = uuid(), c = uuid();
const passphrase = "synthetic passphrase";
const register = (device: string) => draftRegistration(initial, { phone: "0550000002", parent: "Famille",
  operator: "Trial", device, pupils: ["A", "B"].map(name => ({ name, id: uuid(), birth: "2020-09-01", year, group })) });
const pair = () => crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);

describe("manual transport without a backend", () => {
  it("persists an unexportable local key across launches", async () => {
    const keys = await stationKeys();
    expect(keys.privateKey.extractable).toBe(false);
    expect(await stationCode(await stationKeys())).toBe(await stationCode(keys));
  });

  it("only the intended PC with the independent sender code can open the file", async () => {
    const [sender, recipient, outsider] = await Promise.all([pair(), pair(), pair()]);
    const peer = await stationCode(sender);
    const copy = register(a);
    const file = await exportSchool(copy, { keys: sender, peer: await stationCode(recipient) });
    expect(file).not.toContain(family);
    await expect(importSchool(file, { keys: recipient, peer })).resolves.toEqual(copy);
    await expect(importSchool(file, { keys: outsider, peer })).rejects.toThrow();
    await expect(importSchool(file, { keys: recipient, peer: await stationCode(outsider) })).rejects.toThrow();
    await expect(importSchool(file.slice(0, -8)+"AAAAAA==", { keys: recipient, peer })).rejects.toThrow();
    await expect(importSchool(file, { passphrase })).rejects.toThrow();
  });

  it("survives close, rejects stale saves and keeps official and provisional amounts separate", async () => {
    const alias = uuid();
    const first = await saveSchool(alias, passphrase, null, initial);
    const next = recordCash(initial, family, 120.25, "Alpha", a);
    await saveSchool(alias, passphrase, first.revision, next);
    await expect(saveSchool(alias, passphrase, first.revision, initial)).rejects.toThrow();
    await expect(saveSchool(alias, passphrase, null, initial)).rejects.toThrow();
    await expect(openSchool(alias, "different passphrase")).rejects.toThrow();
    const stored = (await openSchool(alias, passphrase)).data;
    const view = account(stored, family);
    expect(view).toMatchObject({ confirmed: 200, provisional: 79.75, conflict: false });
    expect(view.records[0].allocations.map(x => x.amount)).toEqual([100,20.25]);
    expect(stored.base.payments).toHaveLength(0);
    expect(() => recordCash(stored, family, 80, "Alpha", a)).toThrow();
    expect(() => recordCash(stored, family, -1, "Alpha", a)).toThrow();
    expect(() => recordCash(stored, family, 0.001, "Alpha", a)).toThrow();
  });

  it("converges across A → B → C → A, including old, reordered, duplicate and competing changes", () => {
    const first = recordCash(initial, family, 50, "Alpha", a);
    const second = mergeSchool(register(b), first);
    const third = recordCash(second, family, 40, "Gamma", c);
    const reverse = { ...third, events: [...third.events].reverse() };
    const result = mergeSchool(first, reverse);
    expect(mergeSchool(third, first)).toEqual(result);
    expect(mergeSchool(result, second)).toEqual(result);
    expect(account(result, family)).toMatchObject({ provisional: 110, confirmed: 200 });
    const independent = recordCash(initial, family, 50, "Alpha", b);
    const conflict = mergeSchool(result, independent);
    expect(account(conflict, family)).toMatchObject({ confirmed: 200, conflict: true });
    expect(account(conflict, family).records).toHaveLength(3);
    expect(mergeSchool(independent, result)).toEqual(conflict);
    expect(() => recordCash(conflict, family, 1, "Alpha", a)).toThrow();
    expect(() => mergeSchool(result, { ...first, events: [{...first.events[0], operator: "changed"}] })).toThrow();
    expect(() => mergeSchool(result, { ...first, base: { ...first.base, school: uuid() } })).toThrow();
    expect(() => mergeSchool(result, { ...first, project: "https://another.invalid" })).toThrow();
    expect(() => mergeSchool(result, { ...first, base: { ...first.base, captured: new Date().toISOString() } })).toThrow();
  });

  it("keeps both queue revisions without scheduling replay or reviving a deleted row", async () => {
    const row = { id: uuid(), tenantId: school, actorId: actor, entity: "installment", operation: "insert" as const,
      isMock: false, origin: { project, device: a }, status: "pending" as const, payload: { amountPaid: 20 } };
    const reference = { id: row.id, tenant: school, actor, project, device: a, entity: row.entity,
      operation: row.operation, status: row.status, original: JSON.stringify(row) };
    const old = validateDatabase({ ...initial, held: [reference] });
    const newer = validateDatabase({ ...register(b), held: [{ ...reference, original: JSON.stringify({ ...row, payload: { amountPaid: 90 } }) }] });
    const restored = mergeSchool(newer, await importSchool(await exportSchool(old, { passphrase }), { passphrase }));
    expect(restored.held).toHaveLength(2);
    expect(restored.events).toEqual(newer.events);
    expect(mergeSchool(restored, old)).toEqual(restored);
    expect(() => validateDatabase({ ...initial, held: [{ ...reference, actor: uuid() }] })).toThrow();
    expect(() => validateDatabase({ ...initial, held: [{ ...reference, original: JSON.stringify({ ...row, password: "forbidden" }) }] })).toThrow();
    const deleted = { ...base, families: [{ ...base.families[0], deleted_at: base.captured }] };
    expect(() => mergeSchool({ ...initial, base: deleted }, initial)).toThrow();
    expect(() => recordCash({ ...initial, base: deleted }, family, 50, "Alpha", a)).toThrow();
  });
});
