// ============================================================================
// FILE: src/app/providers/auth-provider.tsx
// ============================================================================
/**
 * Auth state — current session, sign-in / sign-out, role gating, token refresh.
 *
 * Persisted to localStorage so reloads during a session do not force a
 * re-login. Cleared on sign-out.
 *
 * Session lifecycle contracts (T-313 / REG-006 pin):
 *   - The persisted session is serialized with `permissions: Permission[]`
 *     and re-hydrated into a `Set` by loadSession() — the ONLY boundary
 *     where the array form exists.
 *   - SuperAdmin permission repair happens at CONSTRUCTION
 *     (ensureSuperAdminPermissions — mirroring buildSession's T-266/AI-309
 *     repair) and after load, never scattered across gate consumers.
 *   - refreshSession rebuilds the domain Session from the SDK's refreshed
 *     auth session via the shared buildSession (AUTH-301) — no credential
 *     grant is ever re-issued on the refresh path.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Session } from "../../core/rbac/session";
import { isSuperAdmin } from "../../core/rbac/session";
import { isExpired } from "../../core/rbac/session";
import { Permission } from "../../core/rbac/permissions";
import { isNetworkError } from "../../core/app-error";
import { useRepositories } from "./repository-provider";
import { useSupabase } from "../../infrastructure/supabase/backend-access";
import { AuditActions } from "../../core/audit-actions";
import { logger } from "../../core/logger";

const STORAGE_KEY = "el-imtiyaz.session";

interface AuthContextValue {
  session: Session | null;
  isLoading: boolean;
  signIn(
    email: string,
    password: string,
  ): Promise<{ ok: true } | { ok: false; error: string; network?: boolean; invalid?: boolean }>;
  signOut(): Promise<void>;
  switchTenant(tenantId: string): void;
  changePassword(
    currentPassword: string,
    newPassword: string,
  ): Promise<{ ok: true } | { ok: false; error: string }>;
  /**
   * T-588 (BUG-017): best-effort live rebuild of the CURRENT session's
   * permission set (e.g. right after the RBAC matrix save). Supabase mode
   * rebuilds via refreshSession (current_user_permissions re-reads the
   * overrides); mock mode keeps the current session (the override applies
   * at the next sign-in) and returns false. NEVER evicts on failure.
   */
  refreshPermissions(): Promise<boolean>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface SerializedSession extends Omit<Session, "permissions"> {
  permissions: Permission[];
}

/**
 * The ONE SuperAdmin permission stamp (T-266/AI-309: the DB catalog may lag
 * the client permission enum). Every Session entry point — sign-in, refresh,
 * AND the persisted-session restore in loadSession — stamps the full enum
 * into a SuperAdmin's set, so `can()` needs no bypass (T-313: the stamp IS
 * the bypass; gate membership stays ordinary Set reads).
 */
function ensureSuperAdminPermissions(s: Session): Session {
  if (isSuperAdmin(s)) {
    const fullPerms = new Set(s.permissions);
    Object.values(Permission).forEach((p) => fullPerms.add(p));
    return { ...s, permissions: fullPerms };
  }
  return s;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const repos = useRepositories();
  // A response belongs to the account that started the request.
  const accountVersion = useRef(0);

  const [session, setSession] = useState<Session | null>(() => {
    const s = loadSession();
    return s && !isExpired(s) ? s : null;
  });

  const [isLoading, setIsLoading] = useState<boolean>(() => {
    const s = loadSession();
    return !!(s && isExpired(s));
  });

  const endSession = useCallback(() => {
    ++accountVersion.current;
    clearSession();
    setSession(null);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const version = accountVersion.current;
    const current = () => !cancelled && version === accountVersion.current;

    async function initSession() {
      const stored = loadSession();
      if (!stored) {
        setIsLoading(false);
        return;
      }

      try {
        // T-185 (AUTH-301): refreshSession rebuilds the domain Session via
        // the shared buildSession(user, authSession) — NEVER a second
        // credential grant. Validating the stored session against the
        // server on every startup (not only when expired) also evicts
        // sessions whose profile was suspended since the last visit.
        const res = await repos.auth.refreshSession();
        if (current()) {
          if (res.ok && res.value) {
            const s = ensureSuperAdminPermissions(res.value);
            setSession(s);
            persistSession(s);
          } else if (!res.ok) {
            // T-392 (AUTH-302): an AUTH-CLASS failure (no SDK session to
            // refresh / the refresh grant was rejected — 401, invalid
            // refresh token, suspended profile) means the stored domain
            // session has NO backing Supabase JWT. Keeping it "logged in"
            // made every subsequent REST call silently run as `anon`:
            // RLS answers 200 [] (a SELECT under RLS never 4xx-es on auth
            // loss) and the repositories' seed() degraded every list to
            // empty — the owner's "connection works but no data" state.
            // Evict honestly (sign-in screen with the real reason).
            // A NETWORK-class failure (offline start / timeout) KEEPS the
            // session: the SDK retries the refresh when connectivity
            // returns and reads degrade to the honest empty state with
            // the reason recorded (OPS-317).
            const authClassFailure = !isNetworkError(res.error);
            if (authClassFailure || isExpired(stored)) {
              logger.warn(
                "Evicting the stored session: the Supabase session could not be restored",
                { code: res.error.code },
              );
              endSession();
            }
          } else if (isExpired(stored)) {
            // Ok(null) — the repository has no session to report (mock
            // mode's refreshSession contract). Previous behaviour kept.
            endSession();
          }
        }
      } catch (err) {
        logger.warn("Failed to refresh session on startup", { err });
        if (current() && isExpired(stored)) {
          endSession();
        }
      } finally {
        if (current()) setIsLoading(false);
      }
    }

    void initSession();

    return () => {
      cancelled = true;
    };
  }, [repos.auth, endSession]);

  useEffect(() => {
    if (!session) return;
    const version = accountVersion.current;
    let cancelled = false;
    const msUntilRefresh = Math.max(
      10_000,
      session.expiresAt - Date.now() - 120_000,
    );
    const timer = setTimeout(async () => {
      try {
        const res = await repos.auth.refreshSession();
        if (!cancelled && version === accountVersion.current && res.ok && res.value) {
          const s = ensureSuperAdminPermissions(res.value);
          setSession(s);
          persistSession(s);
        }
      } catch (err) {
        logger.warn("Proactive session refresh failed", { err });
      }
    }, msUntilRefresh);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [session, repos.auth]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const version = ++accountVersion.current;
      setIsLoading(true);
      try {
        if (useSupabase && navigator.onLine === false) {
          return { ok: false as const, error: "", network: true };
        }
        const result = await repos.auth.signIn(email, password);
        if (version !== accountVersion.current) {
          return { ok: false as const, error: "Cette tentative de connexion a expiré." };
        }
        if (result.ok) {
          const s = ensureSuperAdminPermissions(result.value);
          setSession(s);
          persistSession(s);
          return { ok: true as const };
        }
        return { ok: false as const, error: result.error.userMessage, network: isNetworkError(result.error), invalid: result.error.code === "ERR_UNAUTHORIZED" };
      } finally {
        if (version === accountVersion.current) setIsLoading(false);
      }
    },
    [repos],
  );

  const signOut = useCallback(async () => {
    const version = ++accountVersion.current;
    try {
      await repos.auth.signOut();
    } catch {
      /* ignore */
    }

    if (version !== accountVersion.current) return;
    // T-662 (SYNC-102 supersession): the durable queue SURVIVES sign-out.
    // The old whole-queue clear (removed) destroyed every operator's
    // outstanding offline work at the logout click (enqueue → network
    // loss → sign-out → restart = silent data loss). Outstanding work
    // stays stored for its authorized owner; the cross-operator exposure
    // the clear guarded against is closed by the owner-scoped view,
    // actions and drain gates in SyncService, and the SyncProvider
    // re-scopes the visible snapshot on every session change.
    endSession();
    // Drop the process-wide roster caches, outstanding subscriptions and
    // delta cursors before the next user signs in. Durable work stays on disk.
    if (useSupabase) window.location.reload();
  }, [repos, endSession]);

  const switchTenant = useCallback(
    (tenantId: string) => {
      if (!session || !tenantId) return;
      ++accountVersion.current;
      const next: Session = { ...session, tenantId };
      setSession(next);
      persistSession(next);
      window.location.reload();
    },
    [session],
  );

  const changePassword = useCallback(
    async (
      currentPassword: string,
      newPassword: string,
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      if (!session) {
        return { ok: false, error: "Aucune session active." };
      }
      if (newPassword.length < 8) {
        return {
          ok: false,
          error: "Le nouveau mot de passe doit contenir au moins 8 caractères.",
        };
      }
      if (!/[a-z]/.test(newPassword)) {
        return {
          ok: false,
          error:
            "Le nouveau mot de passe doit contenir au moins une lettre minuscule.",
        };
      }
      if (!/[A-Z]/.test(newPassword)) {
        return {
          ok: false,
          error:
            "Le nouveau mot de passe doit contenir au moins une lettre majuscule.",
        };
      }
      if (!/[0-9]/.test(newPassword)) {
        return {
          ok: false,
          error: "Le nouveau mot de passe doit contenir au moins un chiffre.",
        };
      }
      if (newPassword === currentPassword) {
        return {
          ok: false,
          error: "Le nouveau mot de passe doit être différent de l'actuel.",
        };
      }

      const version = accountVersion.current;
      const result = await repos.auth.changePassword(
        currentPassword,
        newPassword,
      );
      if (!result.ok) {
        const error =
          result.error.code === "ERR_UNAUTHORIZED"
            ? "Mot de passe actuel incorrect."
            : result.error.userMessage;
        return { ok: false, error };
      }

      await repos.audit.log({
        action: AuditActions.AuthPasswordChange,
        entityType: "user",
        entityId: session.userId,
        actorId: session.userId,
        actorName: session.displayName,
        tenantId: session.tenantId,
        diff: { before: { password: "***" }, after: { password: "***" } },
        note: "Self-service password change — all sessions revoked (global signOut)",
      });

      if (version === accountVersion.current) endSession();

      logger.info("Password changed; sessions revoked", {
        userId: session.userId,
      });
      return { ok: true as const };
    },
    [repos, session, endSession],
  );

  // T-588 (BUG-017): the live post-save permission refresh. Deliberately
  // best-effort: any failure keeps the current session untouched (the
  // changes apply at the next natural refresh) — this is a UX nicety, not
  // an enforcement path.
  const refreshPermissions = useCallback(async (): Promise<boolean> => {
    const version = accountVersion.current;
    try {
      const res = await repos.auth.refreshSession();
      if (version === accountVersion.current && res.ok && res.value) {
        const next = ensureSuperAdminPermissions(res.value);
        setSession(next);
        persistSession(next);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [repos.auth]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      isLoading,
      signIn,
      signOut,
      switchTenant,
      changePassword,
      refreshPermissions,
    }),
    [session, isLoading, signIn, signOut, switchTenant, changePassword, refreshPermissions],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SerializedSession;
    // T-313 (REG-006): the permissions Set is RE-HYDRATED here — the single
    // boundary where the JSON array becomes a Set again. Downstream `can()`
    // deliberately does NOT tolerate arrays (fail loud at the producer).
    const permissions = new Set(
      Array.isArray(parsed.permissions) ? parsed.permissions : [],
    );

    // BUG-010 (E2.6): the restore path goes through the ONE stamp — this
    // previously hand-rolled its own full-enum loop, a second definition of
    // the T-266/AI-309 invariant that had already drifted from
    // ensureSuperAdminPermissions once.
    return ensureSuperAdminPermissions({ ...parsed, permissions });
  } catch {
    return null;
  }
}

function persistSession(s: Session) {
  try {
    const serializable: SerializedSession = {
      ...s,
      permissions: [...s.permissions],
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
  } catch (err) {
    logger.warn("Failed to persist session", { err });
  }
}

function clearSession() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
