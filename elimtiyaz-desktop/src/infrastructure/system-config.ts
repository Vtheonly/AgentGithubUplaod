/**
 * SystemConfig service — unified API for reading and writing all configurable
 * settings from the desktop app's Settings → Configuration tab.
 *
 * Two storage layers:
 *   1. LOCAL config (Electron userData/config.json) — for settings that must
 *      be available BEFORE the Supabase client initializes:
 *        - supabase.url
 *        - supabase.anon_key
 *        - supabase.use_supabase (boolean flag)
 *      These are read on app startup and used to initialize the Supabase client.
 *      In a browser (no Electron), falls back to localStorage.
 *
 *   2. SERVER config (Supabase system_settings table) — for all other settings:
 *        - AI provider API keys (Groq, OpenRouter)
 *        - Email service (Resend)
 *        - Push notifications (FCM)
 *        - Storage bucket names
 *        - Backup passphrase + retention
 *        - System (CORS, rate limits, log level, timezone)
 *        - Feature flags
 *      These are read after the Supabase client initializes.
 *
 * Sensitive values (API keys, passphrases) are stored as AES-256-GCM ciphertext
 * in the `value_encrypted` column. The actual values are NEVER stored in
 * plaintext in the database. The UI always shows "********" for configured
 * secrets and an empty field for unconfigured ones.
 *
 * Server-side secrets that need to be available to Edge Functions (GROQ_API_KEY,
 * RESEND_API_KEY, etc.) are updated via the `update-server-secret` Edge Function
 * which calls the Supabase Management API.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { Ok, Err, type Result } from "../core/result";
import { Errors } from "../core/app-error";
// OPS-318 (T-392): the shared URL-normalization seam — the probe URL and the
// persisted local config must never carry whitespace around the host (the
// `%20/rest/v1/…` request class). Pure string handling; no SDK state.
import { normalizeSupabaseUrl, supabaseUrl, supabaseAnonKey, useSupabase as activeSupabase } from "./supabase/backend-access";
// T-573: the backend-kind vocabulary (the profile switcher's kinds).
import type { BackendKind } from "../../electron/backend-profile-contract.cts";

// ============================================================================
// Types
// ============================================================================

export type SettingCategory =
  | "connection"
  | "ai"
  | "email"
  | "push"
  | "storage"
  | "backup"
  | "system"
  | "feature_flags"
  // T-429 (DEBT-100, issues #24/#25 Track 5): the configurable debt-aging
  // thresholds ("Configuration des Créances") — seeded by migration 0125:
  // debt.grace_period_days (5), debt.threshold_yellow_days (15),
  // debt.threshold_red_days (60), debt.active_payer_grace_days (15).
  | "debt";

export type SettingValueType = "string" | "number" | "boolean" | "json" | "secret";

export interface SystemSetting {
  id: string;
  category: SettingCategory;
  key: string;
  label_fr: string;
  label_ar?: string | null;
  label_en?: string | null;
  description_fr?: string | null;
  value_type: SettingValueType;
  value: unknown | null;          // plaintext value (null for secrets)
  is_sensitive: boolean;
  is_editable: boolean;
  is_required: boolean;
  sort_order: number;
  validation_pattern?: string | null;
  validation_min?: number | null;
  validation_max?: number | null;
  options?: Array<{ value: string; label_fr: string }> | null;
  is_configured: boolean;         // for secrets: true if value_encrypted is non-null
  updated_at: string;
}

export interface LocalConfig {
  supabase_url?: string;
  supabase_anon_key?: string;
  supabase_use_supabase?: boolean;
}

// ============================================================================
// Local config (Electron userData/config.json or localStorage fallback)
// ============================================================================

const LOCAL_STORAGE_KEY = "el-imtiyaz.local-config";

async function readLocalConfig(): Promise<LocalConfig> {
  // Show the resolved startup target, including the packaged factory default.
  if (window.elImtiyaz?.backendProfile) {
    return { supabase_url: supabaseUrl, supabase_anon_key: supabaseAnonKey, supabase_use_supabase: activeSupabase };
  }
  // Try Electron IPC first
  if (window.elImtiyaz?.config) {
    try {
      const result = await window.elImtiyaz.config.read();
      if (result.ok) {
        return {
          supabase_url: result.config.supabase_url as string | undefined,
          supabase_anon_key: result.config.supabase_anon_key as string | undefined,
          supabase_use_supabase: result.config.supabase_use_supabase as boolean | undefined,
        };
      }
    } catch {
      // Fall through to localStorage
    }
  }

  // Fallback: localStorage (browser dev mode)
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch {
    // ignore parse errors
  }
  return {};
}

async function writeLocalConfig(config: LocalConfig): Promise<Result<void>> {
  return persistLocalConfig(config);
}

async function deleteLocalConfig(): Promise<Result<void>> {
  return persistLocalConfig(null);
}

// The renderer boots from the synchronous cache, Electron reads userData.
// Roll back the cache on IPC failure and never restart after a partial write.
async function persistLocalConfig(config: LocalConfig | null): Promise<Result<void>> {
  let previous: string | null;
  try {
    previous = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (config) localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(config));
    else localStorage.removeItem(LOCAL_STORAGE_KEY);
  } catch {
    return Err(Errors.server("Impossible de modifier la configuration locale."));
  }

  if (!window.elImtiyaz?.config) return Ok(undefined);
  try {
    const bridge = window.elImtiyaz.config;
    const result = config ? await bridge.write({ ...config }) : await bridge.delete();
    if (result.ok) return Ok(undefined);
  } catch {
    // Restore the previous renderer configuration below.
  }
  try {
    if (previous === null) localStorage.removeItem(LOCAL_STORAGE_KEY);
    else localStorage.setItem(LOCAL_STORAGE_KEY, previous);
  } catch {
    return Err(Errors.server("La configuration locale est incohérente. Vérifiez la connexion avant de redémarrer."));
  }
  return Err(Errors.server("Échec de l’enregistrement sur ce poste."));
}

/**
 * Restart the Electron app. Required after changing Supabase connection
 * settings so the renderer re-initializes the Supabase client with the
 * new URL/key. In a browser, this reloads the page.
 */
async function restartApp(): Promise<Result<void>> {
  if (window.elImtiyaz?.app?.restart) {
    try {
      const result = await window.elImtiyaz.app.restart();
      if (!result.ok) {
        return Err(Errors.server(`Failed to restart app: ${result.error}`));
      }
      return Ok(undefined);
    } catch (err) {
      return Err(Errors.server(`Failed to restart app: ${(err as Error).message}`));
    }
  }

  // Browser fallback: reload the page
  window.location.reload();
  return Ok(undefined);
}

// ============================================================================
// Server config (Supabase system_settings table)
// ============================================================================

// Older clients stringified values before writing to jsonb. Decode only a
// compatible legacy representation, leaving ordinary strings intact.
function storedValue(type: SettingValueType, value: unknown): unknown {
  if (type === "secret") return null;
  if (typeof value !== "string") return value;
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed === type || (type === "json" && typeof parsed === "object")) return parsed;
  } catch { /* plain text */ }
  return value;
}

export class SystemConfigService {
  constructor(private readonly client: SupabaseClient | null) {}

  /**
   * Read all settings for the current tenant, grouped by category.
   * Sensitive values are returned as null (use is_configured to check status).
   */
  async listAll(): Promise<Result<SystemSetting[]>> {
    return this.readSettings();
  }

  async listByCategory(category: SettingCategory): Promise<Result<SystemSetting[]>> {
    return this.readSettings(category);
  }

  private async readSettings(category?: SettingCategory): Promise<Result<SystemSetting[]>> {
    if (!this.client) return Err(Errors.server("Supabase client not initialized."));
    const query = this.client.from("system_settings").select("*");
    if (category) query.eq("category", category);
    const { data, error } = await query.order("category").order("sort_order");
    if (error) return Err(Errors.server(`Failed to load settings: ${error.message}`));

    const settings: SystemSetting[] = (data ?? []).map((row) => ({
      id: row.id,
      category: row.category,
      key: row.key,
      label_fr: row.label_fr,
      label_ar: row.label_ar,
      label_en: row.label_en,
      description_fr: row.description_fr,
      value_type: row.value_type,
      value: storedValue(row.value_type, row.value),
      is_sensitive: row.is_sensitive,
      is_editable: row.is_editable,
      is_required: row.is_required,
      sort_order: row.sort_order,
      validation_pattern: row.validation_pattern,
      validation_min: row.validation_min,
      validation_max: row.validation_max,
      options: row.options,
      is_configured: row.value_type === "secret"
        ? !!row.value_encrypted
        : row.value !== null,
      updated_at: row.updated_at,
    }));

    return Ok(settings);
  }

  /**
   * Update a non-secret setting value.
   */
  async updateValue(settingId: string, value: unknown): Promise<Result<void>> {
    if (!this.client) {
      return Err(Errors.server("Supabase client not initialized."));
    }

    const { data, error } = await this.client
      .from("system_settings")
      .update({ value })
      .eq("id", settingId)
      .eq("is_editable", true)
      .eq("is_sensitive", false)
      .select("id")
      .single();

    if (error || data?.id !== settingId) {
      return Err(Errors.server(error?.message ?? "Paramètre non modifié."));
    }

    return Ok(undefined);
  }

  /**
   * Update a SECRET setting. The value is sent to the `update-server-secret`
   * Edge Function which:
   *   1. Calls the Supabase Management API to update the Edge Function env var
   *   2. Updates the system_settings row (value_encrypted = "********" placeholder)
   *   3. Writes an audit log entry
   *
   * The actual value is NEVER stored in the database in plaintext — it lives
   * only in the Supabase Edge Function environment.
   */
  async updateSecret(
    category: SettingCategory,
    secretKey: string,         // e.g. 'groq.api_key' — the system_settings.key
    envVarName: string,        // e.g. 'GROQ_API_KEY' — the Edge Function env var name
    value: string,
    labelFr?: string
  ): Promise<Result<void>> {
    if (!this.client) {
      return Err(Errors.server("Supabase client not initialized."));
    }

    if (!value.trim()) {
      return Err(Errors.validation("Secret value cannot be empty"));
    }

    const { data, error } = await this.client.functions.invoke("update-server-secret", {
      body: {
        key: envVarName,
        value,
        category,
        label_fr: labelFr ?? secretKey,
      },
    });

    if (error) {
      return Err(Errors.server(`Failed to update secret: ${error.message}`));
    }
    if (data?.error) {
      return Err(Errors.server(data.error.message ?? "Failed to update secret"));
    }

    return Ok(undefined);
  }

  /**
   * Delete a secret (clears the Edge Function env var + sets value_encrypted to null).
   */
  async deleteSecret(envVarName: string): Promise<Result<void>> {
    if (!this.client) {
      return Err(Errors.server("Supabase client not initialized."));
    }

    // The Edge Function supports DELETE via query param
    const supabaseUrl = (this.client as unknown as { supabaseUrl: string }).supabaseUrl;
    const response = await fetch(
      `${supabaseUrl}/functions/v1/update-server-secret?key=${encodeURIComponent(envVarName)}`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${(await this.client.auth.getSession()).data.session?.access_token ?? ""}`,
        },
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      return Err(Errors.server(`Failed to delete secret: ${response.status} ${errText}`));
    }

    return Ok(undefined);
  }
}

// ============================================================================
// Local config service — for Supabase connection settings
// ============================================================================

export class LocalConfigService {
  /**
   * Read the current local config (Supabase URL + anon key + use_supabase flag).
   */
  async read(): Promise<Result<LocalConfig>> {
    try {
      const config = await readLocalConfig();
      return Ok(config);
    } catch (err) {
      return Err(Errors.server(`Failed to read local config: ${(err as Error).message}`));
    }
  }

  /**
   * Write the local config. After writing, the app should be restarted via
   * `restart()` so the Supabase client re-initializes with the new URL/key.
   */
  async write(config: LocalConfig): Promise<Result<void>> {
    return writeLocalConfig(config);
  }

  /**
   * Validate the Supabase URL + anon key by attempting a simple query.
   * Returns Ok if the connection works, Err with details if not.
   *
   * OPS-318 (T-392): the probe URL is now built from the NORMALIZED input
   * (the shared `normalizeSupabaseUrl` seam the canonical client uses) — a
   * trailing space/newline previously survived the format check and became
   * the `…supabase.co%20/rest/v1/tenants` ERR_NAME_NOT_RESOLVED request
   * (the handed-over Root-Problem-2 artifact). The response is also
   * classified honestly: an HTTP 200 with an EMPTY array means the gateway
   * + key are valid but the PROBE runs as `anon` (RLS hides tenant rows) —
   * it is NOT proof of data access (the Task-29 trap); the note says so.
   *
   * T-573 — BACKEND-KIND-AWARE (the LOCAL-FIRST-BLUEPRINT §5 ruling, the
   * `.supabase.co`-only check dies):
   *   - "supabase" (default): the CURRENT check verbatim — https:// and a
   *     `.supabase.co` host, then the `/rest/v1/tenants` probe. Zero behavior
   *     change for every existing caller.
   *   - "relay": any `https://` origin is admitted (the self-hosted relay's
   *     host is not a *.supabase.co); the v0 probe is REACHABILITY of the
   *     origin root (the relay's REST surface is T-601's design — the note
   *     says so honestly; no fake REST semantics).
   *   - "local": NO URL/key required and NO network at all — the local-first
   *     backend (Stage B/T-599) is file-backed; Ok immediately with an
   *     honest note that the local engine is not yet activated.
   */
  async validateConnection(url: string, anonKey: string, backendKind: BackendKind = "supabase"): Promise<Result<{
    connected: boolean;
    tenantCount?: number;
    error?: string;
    note?: string;
  }>> {
    // T-573: the local kind needs NO url/key and performs ZERO network I/O.
    if (backendKind === "local") {
      return Ok({
        connected: true,
        note:
          "Backend local déclaré : aucune URL distante requise (le moteur local-first Stage B n'est pas encore activé — le profil reste en mode fichier).",
      });
    }

    // OPS-318: normalize FIRST — trim + URL-parse + strip trailing slash.
    const normalizedUrl = normalizeSupabaseUrl(url);
    const normalizedKey = typeof anonKey === "string" ? anonKey.trim() : "";

    if (!normalizedUrl || !normalizedKey) {
      return Err(Errors.validation("URL and anon key are required"));
    }

    if (backendKind === "relay") {
      // Any https origin (the relay is NOT a *.supabase.co host).
      if (!normalizedUrl.startsWith("https://")) {
        return Err(Errors.validation("URL must be an https:// origin"));
      }
    } else if (!normalizedUrl.startsWith("https://") || !normalizedUrl.includes(".supabase.co")) {
      return Err(Errors.validation("URL must be https://xxxx.supabase.co format"));
    }

    try {
      if (backendKind === "relay") {
        // The v0 relay probe: REACHABILITY of the origin root. Honest note —
        // the relay's REST surface (push/pull/health) is designed with the
        // transport adapter (T-601); this probe asserts nothing more.
        const response = await fetch(normalizedUrl, {
          headers: { apikey: normalizedKey },
        });
        return Ok({
          connected: true,
          note: `Relais joignable (HTTP ${response.status}) — sonde de joignabilité v0 ; la surface REST du relais sera définie avec le transport (T-601).`,
        });
      }

      // Test connection by fetching the tenants table with the anon key
      // (apikey header — the gateway resolves the anon role; RLS then hides
      // the rows, which the classification below reports honestly).
      const response = await fetch(`${normalizedUrl}/rest/v1/tenants?select=id&limit=1`, {
        headers: {
          apikey: normalizedKey,
        },
      });

      if (!response.ok) {
        const errText = await response.text();
        return Ok({
          connected: false,
          error: `HTTP ${response.status}: ${errText.slice(0, 200)}`,
        });
      }

      const data = await response.json();
      const rows = Array.isArray(data) ? data.length : 0;
      return Ok({
        connected: true,
        tenantCount: rows,
        // Task-29 honesty (T-392): a 200 (even with 0 rows) proves the URL +
        // key are accepted — it does NOT prove authenticated data access.
        note:
          rows === 0
            ? "Point d'entrée joignable et clé acceptée (0 ligne visible : la sonde est anonyme — connectez-vous pour accéder aux données)."
            : undefined,
      });
    } catch (err) {
      return Ok({
        connected: false,
        error: (err as Error).message,
      });
    }
  }

  /**
   * Save the Supabase connection settings + restart the app.
   *
   * OPS-318 (T-392): the URL/key are normalized through the shared seam
   * BEFORE persisting — an untrimmed value previously round-tripped into
   * `el-imtiyaz.local-config`/userData config.json (the canonical client
   * tolerated it, but every future validateConnection reproduced the
   * `%20` artifact).
   */
  async saveConnectionAndRestart(url: string, anonKey: string, useSupabase: boolean): Promise<Result<void>> {
    const normalizedUrl = normalizeSupabaseUrl(url);
    const normalizedKey = typeof anonKey === "string" ? anonKey.trim() : "";
    if (!normalizedUrl) {
      return Err(Errors.validation("URL must be https://xxxx.supabase.co format"));
    }
    const config: LocalConfig = {
      supabase_url: normalizedUrl,
      supabase_anon_key: normalizedKey || undefined,
      supabase_use_supabase: useSupabase,
    };

    const profiles = window.elImtiyaz?.backendProfile;
    if (profiles) {
      try {
        const current = profiles.getSync()?.profile;
        const result = await profiles.write({
          profileVersion: 1,
          backendKind: "supabase",
          ...(current?.note ? { note: current.note } : {}),
          supabase: { url: normalizedUrl, anonKey: normalizedKey, useSupabase },
        });
        if (!result.ok) return Err(Errors.server(result.error));
        return restartApp();
      } catch {
        return Err(Errors.server("Impossible d’enregistrer le profil de connexion."));
      }
    }
    const writeResult = await this.write(config);
    if (!writeResult.ok) {
      return writeResult;
    }

    return restartApp();
  }

  /**
   * Clear legacy overrides before removing the active profile and restoring startup defaults.
   */
  async resetAndRestart(): Promise<Result<void>> {
    const deleteResult = await deleteLocalConfig();
    if (!deleteResult.ok) {
      return deleteResult;
    }
    const profiles = window.elImtiyaz?.backendProfile;
    if (profiles) {
      try {
        const result = await profiles.clear();
        if (!result.ok) return Err(Errors.server(result.error));
      } catch {
        return Err(Errors.server("Impossible de réinitialiser le profil de connexion."));
      }
    }
    return restartApp();
  }

  /**
   * Check if running in Electron (vs browser).
   */
  isElectron(): boolean {
    return !!window.elImtiyaz?.app?.isElectron;
  }
}

// ============================================================================
// Service factories
// ============================================================================

let _localConfigService: LocalConfigService | null = null;

export function getSystemConfigService(client: SupabaseClient | null): SystemConfigService {
  // Stateless: never reuse a previous tenant's client after disconnect.
  return new SystemConfigService(client);
}

export function getLocalConfigService(): LocalConfigService {
  if (!_localConfigService) {
    _localConfigService = new LocalConfigService();
  }
  return _localConfigService;
}
