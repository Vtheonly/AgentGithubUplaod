import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "../../i18n/i18n";
import { MemoryRouter } from "react-router-dom";
import { WorkbookBoundary } from "../../app/workbook-boundary";
import { Role } from "../../core/rbac/roles";

const env = vi.hoisted(() => ({ rpc: vi.fn(), session: { userId: "me", tenantId: "A", role: "super_admin" } }));
vi.mock("../../app/providers/auth-provider", () => ({ useAuth: () => ({ session: env.session }) }));
vi.mock("../../infrastructure/supabase/backend-access", () => ({
  useSupabase: true, getSupabaseClient: () => ({ rpc: (name: string) => ({ abortSignal: () => env.rpc(name) }) }),
}));
vi.mock("../../shared/layout/window-frame", () => ({ DesktopWindowFrame: ({children}: {children: React.ReactNode}) => children }));
vi.mock("../../features/auth/offline-directory", () => ({ DirectoryButton: () => null }));
vi.mock("../../features/crm/excel-import-modal", () => ({ ExcelImportModal: () => <div>review</div> }));
const ready = { actor: "me", school: "A", ready: true, published: null };
const view = () => <MemoryRouter><WorkbookBoundary><div>cached reports, search and PDFs</div></WorkbookBoundary></MemoryRouter>;
const hidden = () => expect(screen.queryByText(/cached reports/)).toBeNull();
afterEach(cleanup);
beforeEach(() => {
  env.rpc.mockReset().mockResolvedValue({ data: ready });
  env.session = { userId: "me", tenantId: "A", role: Role.SuperAdmin };
});

describe("T-661 ordinary workstation", () => {
  it.each(["focus", "online", "workbook-refresh", "workbook-closed"])("blocks warm content on %s and never reuses the stale generation", async event => {
    render(view());
    hidden();
    await screen.findByText(/cached reports/);
    env.rpc.mockResolvedValueOnce({ data: { ...ready, ready: false } });
    fireEvent(window, new Event(event));
    await screen.findByText("Import inachevé");
    hidden();
    fireEvent.click(screen.getByText("Vérifier à nouveau"));
    await screen.findByText("Actualiser les dossiers");
    hidden();
  });
  it("permits only isolated recovery on a cold start", async () => {
    env.rpc.mockResolvedValue({ data: { ...ready, ready: false } });
    render(view());
    fireEvent.click(await screen.findByText("Reprendre l’import Excel"));
    await screen.findByText("review");
    hidden();
  });
  it("withholds review for non-finance staff", async () => {
    env.session.role = Role.Teacher;
    env.rpc.mockResolvedValue({ data: { ...ready, ready: false } });
    render(view());
    await screen.findByText("Import inachevé");
    expect(screen.queryByText("Reprendre l’import Excel")).toBeNull();
    hidden();
  });
  it.each([{ data: null }, { data: { ...ready, actor: "other" } }, { data: { ...ready, school: "B" } },
    { data: { ...ready, ready: "true" } }, { data: ready, error: { code: 402 } }])("fails closed on a missing or invalid comparison", async result => {
    env.rpc.mockResolvedValueOnce(result);
    render(view());
    await screen.findByText("Vérification impossible");
    hidden();
  });
  it("checks the next school independently and ignores a late reply for the previous one", async () => {
    let settle!: (value: unknown) => void;
    env.rpc.mockReturnValueOnce(new Promise(resolve => { settle = resolve; }));
    const page = render(view());
    env.session = { ...env.session, tenantId: "B", userId: "colleague" };
    env.rpc.mockResolvedValueOnce({ data: { ...ready, actor: "colleague", school: "B" } });
    page.rerender(view());
    hidden();
    await screen.findByText(/cached reports/);
    settle({ data: { ...ready, ready: false } });
    await waitFor(() => expect(screen.getByText(/cached reports/)).toBeTruthy());
  });
  it("requires a clean restart after missed completion", async () => {
    render(view());
    await screen.findByText(/cached reports/);
    env.rpc.mockResolvedValueOnce({ data: { ...ready, published: new Date().toISOString() } });
    fireEvent(window, new Event("online"));
    await screen.findByText("Actualiser les dossiers");
    hidden();
  });
});
