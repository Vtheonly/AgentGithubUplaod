import { heartbeat } from "../shared/heartbeat";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { Role } from "../core/rbac/roles";
import { useAuth } from "./providers/auth-provider";
import { getSupabaseClient, useSupabase } from "../infrastructure/supabase/backend-access";
import { DesktopWindowFrame } from "../shared/layout/window-frame";
import { Button } from "../shared/ui/button";
import { LoadingState } from "../shared/layout/state-views";
import { SchoolButton } from "../features/auth/school-button";
import { DirectoryButton } from "../features/auth/offline-directory";

const Recovery = lazy(() => import("../features/crm/excel-import-modal").then(m => ({ default: m.ExcelImportModal })));

type Access = "checking" | "ready" | "pending" | "unavailable" | "reload";

// Scope the entire subtree, including portals, search, print actions and the
// scheduled backup. A route-level check alone would leave the previous
// operator's drawers and cached reports mounted.
export function WorkbookBoundary({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  if (!useSupabase || !session?.tenantId) return <>{children}</>;
  return <Reader key={JSON.stringify([session.tenantId, session.userId])}
    school={session.tenantId} actor={session.userId}
    review={session.role === Role.SuperAdmin || session.role === Role.FinancialOfficer}>
    {children}
  </Reader>;
}

function Reader({ school, actor, review, children }: {
  school: string; actor: string; review: boolean; children: ReactNode;
}) {
  const { t } = useTranslation();
  const { signOut, session } = useAuth();
  const { pathname } = useLocation();
  const [access, setAccess] = useState<Access>("checking");
  const [recover, setRecover] = useState(false);
  const [localOpen, setLocalOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  const [snapshot] = useState<{ published?: string | null; invalid: boolean }>(() => ({ invalid: false }));

  useEffect(() => {
    // These dialogs exist only on the blocked screen. Reconnecting must
    // not unmount a local save or discard unsaved offline work.
    if (localOpen) return;
    let disposed = false;
    let version = 0;
    let active: AbortController | undefined;
    function cancel() {
      version++;
      active?.abort();
      active = undefined;
    }
    function block(next: Access) {
      // A network error before the first successful read cannot have mounted
      // stale reports. Recovery and warm sessions still require fresh caches.
      if (next !== "unavailable" || snapshot.published !== undefined) snapshot.invalid = true;
      setAccess(next);
    }
    async function check() {
      // The active import dialog owns its review client and must be allowed
      // to finish/cancel and release its reservation before we recheck.
      if (active || recover || document.querySelector("[data-workbook-dialog]")) return;
      const turn = ++version;
      const controller = new AbortController();
      active = controller;
      // Even a stalled auth refresh can hold the request before fetch sees its signal.
      const timer = setTimeout(() => {
        if (disposed || turn !== version) return;
        cancel();
        if (!document.querySelector("[data-workbook-dialog]")) block("unavailable");
      }, 12_000);
      controller.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
      try {
        const { data, error } = await getSupabaseClient().rpc("workstation_state").abortSignal(controller.signal);
        if (disposed || turn !== version || document.querySelector("[data-workbook-dialog]")) return;
        if (error || data?.actor !== actor || data.school !== school || typeof data.ready !== "boolean" ||
          !(data.published === null || typeof data.published === "string")) return block("unavailable");
        if (!data.ready) return block("pending");
        // Singleton repositories retain their last nonempty result. Do not
        // remount a new generation over those caches, even on a fast import.
        if (snapshot.invalid || (snapshot.published !== undefined && snapshot.published !== data.published)) {
          return block("reload");
        }
        snapshot.published = data.published;
        setAccess("ready");
      } catch {
        if (!disposed && turn === version && !document.querySelector("[data-workbook-dialog]")) block("unavailable");
      } finally {
        clearTimeout(timer);
        if (active === controller) active = undefined;
      }
    }
    const offline = () => {
      cancel();
      if (!recover && !document.querySelector("[data-workbook-dialog]")) block("unavailable");
    };
    const refresh = () => { if (!document.hidden) void check(); };
    // A request that began before import may still report the old publication.
    // Never let it swallow the close/reconnect check, even on a slow network.
    const recheck = (event: Event) => {
      cancel();
      if (event.type === "workbook-closed" && (event as CustomEvent).detail?.published) {
        snapshot.invalid = true;
        setAccess("checking");
      }
      void check();
    };
    if (navigator.onLine === false) offline();
    else void check();
    const poll = heartbeat(refresh, 30_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", recheck);
    window.addEventListener("offline", offline);
    window.addEventListener("workbook-closed", recheck);
    window.addEventListener("workbook-refresh", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      cancel();
      poll();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", recheck);
      window.removeEventListener("offline", offline);
      window.removeEventListener("workbook-closed", recheck);
      window.removeEventListener("workbook-refresh", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [school, actor, pathname, recover, retry, snapshot, localOpen]);

  if (access === "ready") return <>{children}</>;
  if (access === "checking") return <DesktopWindowFrame>
    <main role="status" className="flex-1"><LoadingState message={t("workstation.checking")} /></main>
  </DesktopWindowFrame>;
  return <DesktopWindowFrame>
    <main className="mx-auto max-w-lg space-y-4 overflow-auto p-6" data-workbook-state={access}>
      <h1 role="alert" className="text-lg font-semibold">{access === "pending" ? t("workstation.pending") :
        access === "reload" ? t("workstation.reload") : t("workstation.unavailable")}</h1>
      <p>{t(access === "reload" ? "workstation.readyHint" :
        access === "pending" ? "workstation.pendingHint" : "workstation.message")}</p>
      <div className="flex flex-wrap gap-2">
        {access === "pending" && review && <Button onClick={() => setRecover(true)}>{t("workstation.resume")}</Button>}
        {access === "reload" ? <Button onClick={() => window.location.reload()}>{t("workstation.refresh")}</Button> :
          <Button variant="outline" onClick={() => setRetry(n => n + 1)}>{t("workstation.retry")}</Button>}
        {access === "reload" && session?.role === Role.SuperAdmin && <SchoolButton createCopy onDialog={setLocalOpen} />}
        <DirectoryButton onDialog={setLocalOpen} /> <SchoolButton onDialog={setLocalOpen} />
        <Button variant="outline" onClick={() => void signOut()}>{t("workstation.exit")}</Button>
      </div>
      {recover && review && <Suspense fallback={<LoadingState />}><Recovery open onOpenChange={setRecover} /></Suspense>}
    </main>
  </DesktopWindowFrame>;
}
