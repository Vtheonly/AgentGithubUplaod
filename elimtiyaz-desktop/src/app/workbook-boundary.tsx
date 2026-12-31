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
  const { signOut } = useAuth();
  const { pathname } = useLocation();
  const [access, setAccess] = useState<Access>("checking");
  const [recover, setRecover] = useState(false);
  const [retry, setRetry] = useState(0);
  const [snapshot] = useState<{ published?: string | null; invalid: boolean }>(() => ({ invalid: false }));

  useEffect(() => {
    let disposed = false;
    let version = 0;
    let running = false;
    function block(next: Access) {
      snapshot.invalid = true;
      setAccess(next);
    }
    async function check() {
      // The active import dialog owns its review client and must be allowed
      // to finish/cancel and release its reservation before we recheck.
      if (running || recover || document.querySelector("[data-workbook-dialog]")) return;
      running = true;
      const turn = ++version;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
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
        if (!disposed && turn === version) block("unavailable");
      } finally {
        clearTimeout(timer);
        running = false;
      }
    }
    const offline = () => {
      version++;
      if (!recover && !document.querySelector("[data-workbook-dialog]")) block("unavailable");
    };
    const refresh = () => { if (!document.hidden) void check(); };
    void check();
    const poll = heartbeat(refresh, 30_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", offline);
    window.addEventListener("workbook-closed", refresh);
    window.addEventListener("workbook-refresh", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      poll();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", offline);
      window.removeEventListener("workbook-closed", refresh);
      window.removeEventListener("workbook-refresh", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [school, actor, pathname, recover, retry, snapshot]);

  if (access === "ready") return <>{children}</>;
  if (access === "checking") return <LoadingState />;
  return <DesktopWindowFrame>
    <main className="mx-auto max-w-lg space-y-4 overflow-auto p-6" data-workbook-state={access}>
      <h1 role="alert" className="text-lg font-semibold">{access === "pending" ? t("workstation.pending") :
        access === "reload" ? t("workstation.reload") : t("workstation.unavailable")}</h1>
      <p>{t("workstation.message")}</p>
      <div className="flex flex-wrap gap-2">
        {access === "pending" && review && <Button onClick={() => setRecover(true)}>{t("workstation.resume")}</Button>}
        {access === "reload" ? <Button onClick={() => window.location.reload()}>{t("workstation.refresh")}</Button> :
          <Button variant="outline" onClick={() => setRetry(n => n + 1)}>{t("workstation.retry")}</Button>}
        <DirectoryButton /> <SchoolButton />
        <Button variant="outline" onClick={() => void signOut()}>{t("workstation.exit")}</Button>
      </div>
      {recover && review && <Suspense fallback={<LoadingState />}><Recovery open onOpenChange={setRecover} /></Suspense>}
    </main>
  </DesktopWindowFrame>;
}
