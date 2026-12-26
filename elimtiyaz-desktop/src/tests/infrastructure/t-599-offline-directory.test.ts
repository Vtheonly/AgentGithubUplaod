// @vitest-environment node
import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { exchange, heads, openDirectory, revise, seal, validateDirectory, vault,
  type Directory } from "../../infrastructure/offline/directory";
import { Permission } from "../../core/rbac/permissions";
import type { Session } from "../../core/rbac/session";
import type { ParentRepository } from "../../domain/repository/repository";
import { downloadDirectory, publishEdit } from "../../infrastructure/offline/directory-cloud";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("../../infrastructure/supabase/backend-access", () => ({
  useSupabase: true, describeSupabaseConnection: () => ({ url: "https://school.invalid" }),
  getSupabaseClient: () => mocks,
}));
const family = { id: crypto.randomUUID(), name: "Famille exemple", phone: "01234",
  occupation: "Avant", address: "Boumerdès", students: ["Enfant exemple"] };
const initial: Directory = { version: 1, tenant: crypto.randomUUID(), captured: new Date().toISOString(),
  project: "https://school.invalid", families: [family], edits: [] };
const password = "exemple uniquement pour les tests";
const staff = { tenantId: initial.tenant, permissions: new Set([Permission.ViewRoster, Permission.EditParent,
  Permission.ManageBackups]) } as unknown as Session;

describe("first workstation and transfer", () => {
  it("stores only ciphertext and reopens a durable edit without a backend", async () => {
    const data = revise(initial, family, "occupation", "Nouveau");
    const file = await seal(data, password);
    expect(file).not.toContain(family.name);
    const stored = await vault("test", { expected: null, file });
    await expect(vault("test", { expected: null, file: "stale" })).rejects.toThrow();
    await expect(vault("test", { expected: "old", file: "stale" })).rejects.toThrow();
    expect(await vault("test")).toEqual(stored);
    expect(await openDirectory((await vault("test"))!.file, password)).toEqual(data);
    await expect(openDirectory(file, "wrong")).rejects.toThrow();
    await expect(openDirectory(file.slice(0, -2) + (file.endsWith("00") ? "11" : "00"), password)).rejects.toThrow();
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("rejects unrecognized data, duplicate families and orphan edits", () => {
    expect(() => validateDirectory({ ...initial, accessToken: "unexpected" })).toThrow();
    expect(() => validateDirectory({ ...initial, families: [family, family] })).toThrow();
    const bad = revise(initial, family, "address", "X");
    bad.edits[0].replaces.push(crypto.randomUUID());
    expect(() => validateDirectory(bad)).toThrow();
  });
  it("merges disjoint edits, keeps competing values and ignores resolved replays", () => {
    const a = revise(initial, family, "occupation", "A");
    const b = revise(revise(initial, family, "address", "Rue B"), family, "occupation", "B");
    const combined = exchange(a, b);
    expect(heads(combined).map(e => e.value).sort()).toEqual(["A", "B", "Rue B"]);
    const resolved = revise(combined, family, "occupation", "Choix");
    expect(heads(exchange(resolved, b)).map(e => e.value)).toEqual(["Rue B", "Choix"]);
    expect(heads(exchange(b, resolved)).map(e => e.value).sort()).toEqual(["Choix", "Rue B"]);
    expect(() => exchange(a, { ...b, tenant: crypto.randomUUID() })).toThrow();
    expect(() => exchange(a, { ...b, project: "foreign" })).toThrow();
    expect(() => exchange(a, { ...a, edits: [{ ...a.edits[0], value: "altered" }] })).toThrow();
  });
});

function query(rows: unknown[]) {
  return {
    select() { return this; }, eq() { return this; }, is() { return this; }, order() { return this; },
    range(start: number, end: number) { return { data: rows.slice(start, end + 1), count: rows.length, error: null }; },
    single() { return { data: rows[0], error: null }; },
  };
}
const row = { id: family.id, display_name: family.name, first_name: "A", last_name: "B",
  primary_phone: family.phone, address: family.address, occupation: family.occupation,
  updated_at: "2026-12-24T08:00:00.123456Z" };

describe("authorized, bounded remote access", () => {
  it("requires a real authorized session and a successful checkpoint", async () => {
    await expect(downloadDirectory(null)).rejects.toThrow();
    await expect(downloadDirectory({ ...staff, permissions: new Set() })).rejects.toThrow();
    mocks.rpc.mockResolvedValueOnce({ error: {}, data: null });
    await expect(downloadDirectory(staff)).rejects.toThrow();
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("reads all pages and includes only the chosen fields", async () => {
    mocks.rpc.mockResolvedValue({ data: true });
    const rows = [row, ...Array.from({length: 500}, () => ({ ...row, id: crypto.randomUUID() }))];
    mocks.from.mockImplementation(t => query(t === "parents" ? rows :
      [{ id: crypto.randomUUID(), parent_id: row.id, display_name: "Élève", first_name: "E", last_name: "Z" }]));
    const data = await downloadDirectory(staff);
    expect(data.families).toHaveLength(501);
    expect(data.families[0]).toEqual({ ...family, students: ["Élève"] });
    expect(mocks.from).toHaveBeenCalledTimes(3);
  });
  it("requires confirmation and the exact server version, retaining stale proposals", async () => {
    mocks.rpc.mockResolvedValue({ data: true });
    mocks.from.mockImplementation(() => query([row]));
    const data = revise(initial, family, "occupation", "Proposition");
    const updateParent = vi.fn().mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, value: { occupation: "Proposition" } });
    const repo = { updateParent } as unknown as ParentRepository;
    const send = (confirm: boolean) => publishEdit(staff, repo, data, data.edits[0], () => confirm);
    await expect(send(false)).rejects.toThrow();
    expect(updateParent).not.toHaveBeenCalled();
    await expect(send(true)).rejects.toThrow();
    expect(updateParent).toHaveBeenCalledWith(row.id, { occupation: "Proposition" }, row.updated_at);
    expect(data.families[0].occupation).toBe("Avant");
    expect((await send(true)).families[0].occupation).toBe("Proposition");
  });
  it("awaits an async confirmation (the UI decides through the canonical modal)", async () => {
    mocks.rpc.mockResolvedValue({ data: true });
    mocks.from.mockImplementation(() => query([row]));
    const data = revise(initial, family, "occupation", "Proposition");
    const updateParent = vi.fn().mockResolvedValue({ ok: true, value: { occupation: "Proposition" } });
    const repo = { updateParent } as unknown as ParentRepository;
    const later = (ok: boolean) => () =>
      new Promise<boolean>(resolve => setTimeout(() => resolve(ok), 0));
    const published = await publishEdit(staff, repo, data, data.edits[0], later(true));
    expect(published.families[0].occupation).toBe("Proposition");
    expect(updateParent).toHaveBeenCalledTimes(1);
    await expect(publishEdit(staff, repo, data, data.edits[0], later(false))).rejects.toThrow();
    expect(updateParent).toHaveBeenCalledTimes(1);
  });
});
