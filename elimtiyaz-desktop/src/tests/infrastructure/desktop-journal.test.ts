// @vitest-environment node
import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { currentSchoolStartYear } from "../../domain/calc/shared/dates";
import { account, draftRegistration, recordCash, validateDatabase, type SchoolDatabase } from "../../infrastructure/offline/school-database";
import { vault } from "../../infrastructure/offline/directory";
import { openSchool, saveSchool } from "../../infrastructure/offline/school-file";
import fixture from "../_helpers/synthetic-school.json";

const password = "synthetic school password";
const device = crypto.randomUUID();
const initial = validateDatabase(fixture);
const family = initial.base.families[0].id;
const cash = (data: SchoolDatabase) => recordCash(data, family, 1, "Agent", device);
const storage = (alias: string) => vault("school-v2:" + alias);

it("uses the Algiers September boundary, including the January rollover", () => {
  expect(currentSchoolStartYear(new Date("2027-01-01T00:00:00Z"))).toBe(2026);
  expect(currentSchoolStartYear(new Date("2027-08-31T22:59:59Z"))).toBe(2026);
  expect(currentSchoolStartYear(new Date("2027-08-31T23:00:00Z"))).toBe(2027);
});

it("survives restarts and seals the 32nd edit without losing provisional cash", async () => {
  const alias = crypto.randomUUID();
  let session = await saveSchool(alias, password, null, initial);
  const original = await storage(alias);
  for (let i = 1; i <= 32; i++) {
    session = await saveSchool(alias, password, session.revision, cash(session.data));
    if (i === 1 || i === 31) {
      const stored = await storage(alias);
      expect(stored?.checkpoint).toBe(original?.file);
      expect(stored?.file).toMatch(/^EI2J\./);
      expect(stored?.file).not.toContain(family);
      session = await openSchool(alias, password);
      expect(session.data.events).toHaveLength(i);
    }
  }
  expect((await storage(alias))?.file).toMatch(/^EI2L\./);
  expect((await storage(alias))?.checkpoint).toBeUndefined();
  const reopened = await openSchool(alias, password);
  expect(reopened.data.events).toHaveLength(32);
  expect(account(reopened.data, family)).toMatchObject({ confirmed: 200, provisional: 168 });
});

it("keeps exactly one concurrent append, preserves registrations and rejects stale writers", async () => {
  const alias = crypto.randomUUID();
  const first = await saveSchool(alias, password, null, initial);
  const attempts = await Promise.allSettled([1,2].map(() =>
    saveSchool(alias, password, first.revision, cash(first.data))));
  expect(attempts.filter(item => item.status === "fulfilled")).toHaveLength(1);
  const second = await openSchool(alias, password);
  const changed = draftRegistration(second.data, { parent: "Pending family", phone: "0550000002", device, operator: "Agent",
    pupils: [{ id: crypto.randomUUID(), group: initial.base.classes[0].id, year: initial.base.years[0].id,
      name: "Pupil", birth: "2020-05-01" }] });
  await saveSchool(alias, password, second.revision, changed);
  expect((await storage(alias))?.file).not.toContain("Pending family");
  await expect(openSchool(alias, "wrong secret phrase")).rejects.toThrow();
  await expect(saveSchool(alias, password, second.revision, cash(second.data))).rejects.toThrow();
  expect((await openSchool(alias, password)).data).toEqual(changed);
});

it("fails closed if encrypted journal heads are swapped between local files", async () => {
  const aliases = [crypto.randomUUID(), crypto.randomUUID()];
  for (const name of aliases) {
    const opened = await saveSchool(name, password, null, initial);
    await saveSchool(name, password, opened.revision, cash(opened.data));
  }
  const [a,b] = await Promise.all(aliases.map(storage));
  await vault("school-v2:" + aliases[0], { expected: a!.revision, file: b!.file, journalRevision: b!.revision });
  await expect(openSchool(aliases[0], password)).rejects.toThrow();
});
