import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "../../../i18n/i18n";
import { LocalConfigService, SystemConfigService, type SystemSetting } from "../../../infrastructure/system-config";
import { SettingRow } from "../../../shared/ui/settings/setting-row";
import { buildCardCallbacks } from "../../../features/settings/configuration/category-cards";
import { SecretEditModal } from "../../../features/settings/configuration/secret-edit-modal";
import { ensureRadixJsdomCompat } from "../../_helpers/radix-mouse";

const row: SystemSetting = {
  id: "row", category: "backup", key: "backup.schedule_hours", label_fr: "Intervalle",
  value_type: "number", value: 24, is_sensitive: false, is_editable: true,
  is_required: true, sort_order: 1, is_configured: true, updated_at: "",
};
const cache = "el-imtiyaz.local-config";
const bridge = Object.getOwnPropertyDescriptor(window, "elImtiyaz");
afterEach(() => {
  cleanup();
  localStorage.removeItem(cache);
  if (bridge) Object.defineProperty(window, "elImtiyaz", bridge);
  else Reflect.deleteProperty(window, "elImtiyaz");
});

describe("Settings persistence", () => {
  it.each([42, false, "03:15", { enabled: true }])("preserves jsonb type %j and requires an affected row", async value => {
    const query = {
      update: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValueOnce({ data: { id: "row" } }).mockResolvedValueOnce({ data: null }),
    };
    const service = new SystemConfigService({ from: () => query } as never);
    expect((await service.updateValue("row", value)).ok).toBe(true);
    expect(query.update).toHaveBeenCalledWith({ value });
    expect((await service.updateValue("row", value)).ok).toBe(false);
  });

  it("reads legacy and native rows identically without exposing secrets", async () => {
    const data = [
      { ...row, value: "12" }, { ...row, value: 12 },
      { ...row, value_type: "string", value: '"03:45"' },
      { ...row, value_type: "string", value: "03:45" },
      { ...row, value_type: "secret", value: "private" },
    ];
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(), data };
    const service = new SystemConfigService({ from: () => query } as never);
    for (const result of [await service.listAll(), await service.listByCategory("backup")]) {
      expect(result.ok && result.value.map(r => r.value)).toEqual([12, 12, "03:45", "03:45", null]);
    }
  });

  it.each(["write", "delete"])("rolls back a failed Electron %s without restarting", async action => {
    const restart = vi.fn();
    localStorage.setItem(cache, "previous");
    Object.defineProperty(window, "elImtiyaz", { configurable: true, value: {
      app: { restart }, config: { [action]: async () => ({ ok: false, error: "IO" }) },
    } });
    const service = new LocalConfigService();
    const result = action === "delete" ? await service.resetAndRestart()
      : await service.saveConnectionAndRestart("https://example.supabase.co", "sb_publishable_example", true);
    expect(result.ok).toBe(false);
    expect(localStorage.getItem(cache)).toBe("previous");
    expect(restart).not.toHaveBeenCalled();
  });

  it("clears both copies on reset before restarting", async () => {
    localStorage.setItem(cache, "previous");
    const restart = vi.fn(async () => ({ ok: true }));
    const remove = vi.fn(async () => ({ ok: true }));
    Object.defineProperty(window, "elImtiyaz", { configurable: true, value: {
      app: { restart }, config: { delete: remove },
    } });
    expect((await new LocalConfigService().resetAndRestart()).ok).toBe(true);
    expect(remove).toHaveBeenCalledOnce();
    expect(localStorage.getItem(cache)).toBeNull();
    expect(restart).toHaveBeenCalledOnce();
  });

  it("preserves edits on failure and unrelated refresh, clearing them after confirmation", async () => {
    const service = new SystemConfigService(null);
    const error = vi.fn();
    const update = vi.spyOn(service, "updateValue");
    const props = { readOnly: false, onEditSecret: vi.fn(),
      onUpdateValue: (v: unknown) => buildCardCallbacks(service, vi.fn(), error, vi.fn(), vi.fn()).onUpdateValue(row, v) };
    const view = render(<SettingRow {...props} setting={row} />);
    const input = screen.getByLabelText("Intervalle") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.click(screen.getByText("Enregistrer"));
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "12" } });
    fireEvent.click(screen.getByText("Enregistrer"));
    await waitFor(() => expect(error).toHaveBeenCalledOnce());
    view.rerender(<SettingRow {...props} setting={{ ...row }} />);
    expect(input.value).toBe("12");
    expect(screen.getByText("Enregistrer")).toBeTruthy();
    view.rerender(<SettingRow {...props} setting={{ ...row, value: 12 }} />);
    expect(screen.queryByText("Enregistrer")).toBeNull();
  });

  it.each([0, -1, 0.5, 597, NaN, Infinity, "24:00", "12:60", "1:05"])("rejects invalid schedules (%s)", async value => {
    const service = new SystemConfigService(null);
    const update = vi.spyOn(service, "updateValue");
    const error = vi.fn();
    const callbacks = buildCardCallbacks(service, vi.fn(), error, vi.fn(), vi.fn());
    await callbacks.onUpdateValue(typeof value === "string" ? { ...row, key: "backup.schedule_time" } : row, value);
    expect(update).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledOnce();
  });

  it("submits the current secret on the first click", async () => {
    ensureRadixJsdomCompat();
    const save = vi.fn().mockResolvedValue(true);
    const state = { settingKey: "groq.api_key", envVarName: "GROQ_API_KEY", label: "Groq", value: "" };
    render(<SecretEditModal state={state} isSaving={false} onSave={save} onCancel={vi.fn()} />);
    const input = await screen.findByPlaceholderText(/Collez la valeur/);
    expect(input.getAttribute("type")).toBe("password");
    fireEvent.change(input, { target: { value: "test-placeholder" } });
    fireEvent.click(screen.getByText("Enregistrer le secret"));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ ...state, value: "test-placeholder" }));
    expect(save).toHaveBeenCalledOnce();
  });
});

describe("Desktop connection profiles", () => {
  it.each([true, false])("uses the startup profile and restarts only on success (%s)", async ok => {
    const write = vi.fn(async () => ({ ok, error: "rejected" }));
    const legacy = vi.fn();
    const restart = vi.fn(async () => ({ ok: true }));
    Object.defineProperty(window, "elImtiyaz", { configurable: true, value: {
      app: { restart }, config: { write: legacy },
      backendProfile: { getSync: () => ({ profile: { note: "Office" } }), write },
    } });
    const result = await new LocalConfigService().saveConnectionAndRestart(
      " https://example.supabase.co/ ", " sb_publishable_example ", true,
    );
    expect(result.ok).toBe(ok);
    expect(write).toHaveBeenCalledWith({
      profileVersion: 1, backendKind: "supabase", note: "Office",
      supabase: { url: "https://example.supabase.co", anonKey: "sb_publishable_example", useSupabase: true },
    });
    expect(legacy).not.toHaveBeenCalled();
    expect(restart).toHaveBeenCalledTimes(ok ? 1 : 0);
  });
});
