import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import "../../../i18n/i18n";
import { ConfigurationTab } from "../../../features/settings/configuration-tab";
import { Role } from "../../../core/rbac/roles";
import { ensureRadixJsdomCompat } from "../../_helpers/radix-mouse";

const api = vi.hoisted(() => ({
  read: vi.fn(), listByCategory: vi.fn(), listAll: vi.fn(), updateSecret: vi.fn(),
  validateConnection: vi.fn(), showError: vi.fn(), showSuccess: vi.fn(), updateValue: vi.fn(),
}));
let role: Role;
vi.mock("../../../app/providers/auth-provider", () => ({ useAuth: () => ({ session: { role } }) }));
vi.mock("../../../app/providers/toast-provider", () => ({ useToast: () => api }));
vi.mock("../../../infrastructure/supabase/backend-access", () => ({
  useSupabase: true, isSupabaseConfigured: () => true, getSupabaseClient: () => ({}),
}));
vi.mock("../../../infrastructure/system-config", () => ({
  getLocalConfigService: () => api, getSystemConfigService: () => api,
}));

function setting(category: string, key: string, value: unknown = 12) {
  return { id: key, key, label_fr: key, category, value, value_type: value === null ? "secret" : typeof value,
    is_sensitive: value === null, is_editable: true, is_required: true };
}
beforeEach(() => {
  ensureRadixJsdomCompat();
  vi.resetAllMocks();
  role = Role.SuperAdmin;
  api.read.mockResolvedValue({ ok: true, value: { supabase_url: "https://example.supabase.co", supabase_anon_key: "test" } });
  api.listAll.mockResolvedValue({ ok: true, value: [] });
});
afterEach(cleanup);

it("denies access before either the device or server is queried", () => {
  role = Role.SupportStaff;
  render(<ConfigurationTab />);
  expect(screen.getByText("Accès refusé")).toBeTruthy();
  expect(api.read).not.toHaveBeenCalled();
  expect(api.listAll).not.toHaveBeenCalled();
});

it("shows each service once and keeps AI, schedule, debt and obsolete flags outside the connection pane", async () => {
  api.listAll.mockResolvedValue({ ok: true, value: [
    setting("email", "resend.api_key", null), setting("ai", "groq.api_key", null),
    setting("debt", "debt.grace_period_days"), setting("backup", "backup.schedule_hours"),
    setting("feature_flags", "feature.enable_backup_daemon"), setting("push", "fcm.server_key", null),
  ] });
  render(<ConfigurationTab />);
  expect(await screen.findByText("resend.api_key")).toBeTruthy();
  expect(screen.queryByText(/groq|grace_period|schedule_hours|enable_backup|fcm/)).toBeNull();
});

it("edits the actual scheduler fields only and confirms a typed save by reloading the same scope", async () => {
  const rows = [setting("backup", "backup.schedule_hours"), setting("backup", "backup.schedule_time", "02:00"),
    setting("backup", "backup.retention_days"), setting("backup", "backup.passphrase", null)];
  api.listByCategory.mockImplementation(async () => ({ ok: true, value: rows.map(r => ({ ...r })) }));
  api.updateValue.mockImplementation(async (_, value) => { rows[0].value = value; return { ok: true }; });
  render(<ConfigurationTab scope="backup" />);
  const hours = await screen.findByLabelText("backup.schedule_hours");
  expect(screen.queryByText(/passphrase|retention_days/)).toBeNull();
  expect(api.read).not.toHaveBeenCalled();
  expect(api.listAll).not.toHaveBeenCalled();
  fireEvent.change(hours, { target: { value: "6" } });
  fireEvent.click(screen.getByText("Enregistrer"));
  await waitFor(() => expect(screen.queryByText("Enregistrer")).toBeNull());
  expect(api.updateValue).toHaveBeenCalledWith("backup.schedule_hours", 6);
  expect(api.listByCategory.mock.calls).toEqual([["backup"], ["backup"]]);
});

it("keeps a rejected server secret open and submits the corrected draft on retry", async () => {
  api.listByCategory.mockResolvedValue({ ok: true, value: [setting("ai", "groq.api_key", null)] });
  api.updateSecret.mockResolvedValueOnce({ ok: false, error: { userMessage: "Refus" } }).mockResolvedValue({ ok: true });
  render(<ConfigurationTab scope="ai" />);
  fireEvent.click(await screen.findByText("Configurer"));
  const field = await screen.findByPlaceholderText(/Collez la valeur/);
  fireEvent.change(field, { target: { value: "first-test" } });
  fireEvent.click(screen.getByText("Enregistrer le secret"));
  await waitFor(() => expect(api.showError).toHaveBeenCalledOnce());
  expect(screen.getByPlaceholderText(/Collez la valeur/)).toBe(field);
  fireEvent.change(field, { target: { value: "retry-test" } });
  fireEvent.click(screen.getByText("Enregistrer le secret"));
  await waitFor(() => expect(screen.queryByPlaceholderText(/Collez la valeur/)).toBeNull());
  expect(api.updateSecret).toHaveBeenLastCalledWith("ai", "groq.api_key", "GROQ_API_KEY", "retry-test", "groq.api_key");
});

it("discards late connection results once the supplied address changes", async () => {
  let resolve!: (value: unknown) => void;
  const pending = new Promise<unknown>(done => { resolve = done; });
  api.validateConnection.mockReturnValue(pending);
  render(<ConfigurationTab />);
  fireEvent.click(await screen.findByText("Tester"));
  fireEvent.change(screen.getByLabelText("URL Supabase"), { target: { value: "https://other.supabase.co" } });
  await act(async () => { resolve({ ok: true, value: { connected: true } }); });
  expect(api.showSuccess).not.toHaveBeenCalled();
  expect(screen.queryByText("Connexion réussie")).toBeNull();
});
