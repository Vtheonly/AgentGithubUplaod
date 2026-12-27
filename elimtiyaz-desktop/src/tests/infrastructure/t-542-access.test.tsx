import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Role } from "../../core/rbac/roles";
import { Permission, DEFAULT_ROLE_PERMISSIONS } from "../../core/rbac/permissions";
import type { Session } from "../../core/rbac/session";
import { evaluate, alwaysOnFlagProvider } from "../../core/rbac/feature-gate";
import { Personnel } from "../../core/rbac/feature-registry";
import { Sidebar } from "../../shared/layout/sidebar";
import { makeSearchIndex, permittedSearchTypes, saveRecentSearch, loadRecentSearches, clearRecentSearches } from "../../shared/search-index";

let session: Session;
vi.mock("../../app/providers/auth-provider", () => ({ useAuth: () => ({ session }) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
function actor(role = Role.Worker, permissions = DEFAULT_ROLE_PERMISSIONS[role]): Session {
  return { role, permissions, tenantId: "school-a", userId: "one", displayName: "Test",
    email: "", avatarUrl: null, accessToken: "", refreshToken: null, expiresAt: 0, locale: "fr" };
}

describe("Desktop staff access", () => {
  it("queries only permitted repositories, including after loss of all grants", async () => {
    const observe = vi.fn(() => ({ get: () => [] }));
    const repos = { personnel: { observe } } as unknown as Parameters<typeof makeSearchIndex>[0];
    const worker = actor();
    expect(permittedSearchTypes(worker)).toEqual(["personnel"]);
    await makeSearchIndex(repos, worker).search("test");
    expect(observe).toHaveBeenCalledOnce();
    for (const restricted of [actor(Role.Worker, new Set<Permission>()), null]) {
      expect(await makeSearchIndex(repos, restricted).search("test")).toEqual([]);
    }
    expect(observe).toHaveBeenCalledOnce();
  });
  it("isolates recent results across staff and schools even with identical grants", () => {
    const a = actor();
    const b = { ...a, userId: "two" };
    const other = { ...a, tenantId: "school-b" };
    saveRecentSearch({ type: "personnel", id: "1", label: "Test", subtitle: "", route: "/personnel" }, a);
    expect(loadRecentSearches(a)).toHaveLength(1);
    expect(loadRecentSearches(b)).toEqual([]);
    expect(loadRecentSearches(other)).toEqual([]);
    clearRecentSearches(b);
    expect(loadRecentSearches(a)).toHaveLength(1);
    clearRecentSearches(a);
  });
  it("keeps the personal workspace without directory access or locked rows", () => {
    session = actor(Role.Worker, new Set());
    const { container } = render(<MemoryRouter><Sidebar /></MemoryRouter>);
    expect(container.querySelectorAll("nav li")).toHaveLength(1);
    expect(container.querySelector("nav a")?.getAttribute("href")).toBe("/personnel");
    const ctx = { session, flags: alwaysOnFlagProvider };
    expect(evaluate(Personnel.children![0].requirement, ctx).kind).toBe("disabled");
    for (const role of [Role.Parent, Role.Student]) {
      expect(evaluate(Personnel.requirement, { ...ctx, session: actor(role) }).kind).not.toBe("enabled");
    }
  });
  it("discards stale school entries, unrelated employees and broader account history", async () => {
    const row = { tenantId:"school-a", userId:"one", id:"self", firstName:"Test", lastName:"User" };
    const people = [row, {...row,tenantId:"school-b",id:"foreign"}, {...row,userId:"two",id:"colleague"}];
    const read = vi.fn(() => ({ get: () => people }));
    const repos = { personnel: { observe: read } } as unknown as Parameters<typeof makeSearchIndex>[0];
    const worker = actor();
    expect((await makeSearchIndex(repos,worker).search("Test")).map(p => p.id)).toEqual(["self"]);
    const admin = { ...worker, role:Role.SuperAdmin };
    expect((await makeSearchIndex(repos,admin).search("Test")).map(p=>p.id)).toEqual(["self","colleague"]);
    saveRecentSearch({ type:"personnel",id:"colleague",label:"Test",route:"/personnel",subtitle:"" },admin);
    expect(loadRecentSearches(worker)).toEqual([]);
    expect(await makeSearchIndex(repos,{ ...admin,tenantId:null }).search("Test")).toEqual([]);
    expect(read).toHaveBeenCalledTimes(2);
    clearRecentSearches(admin);
  });
  it("keeps the translated link name visible to assistive technology in both sidebar states", () => {
    session = actor(Role.Worker, new Set());
    const { container } = render(<MemoryRouter><Sidebar /></MemoryRouter>);
    const nav = within(container);
    const toggle = nav.getByRole("button", { name: "nav.collapse" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle);
    expect(nav.getByRole("link", { name: "nav.personnel" }).getAttribute("href")).toBe("/personnel");
    expect(nav.getByRole("button", { name: "nav.expand" }).getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(nav.getByRole("link", { name: "nav.personnel" }).textContent).toBe("nav.personnel");
    expect(container.querySelectorAll("nav a")).toHaveLength(1);
  });

  it("retains all seven sections for an administrator", () => {
    session = actor(Role.SuperAdmin);
    const { container } = render(<MemoryRouter><Sidebar /></MemoryRouter>);
    expect(container.querySelectorAll("nav a")).toHaveLength(7);
  });
});
