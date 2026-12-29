import { Database } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../app/providers/auth-provider";
import { Button } from "../../shared/ui/button";
import { LoadingState } from "../../shared/layout/state-views";

const School = lazy(() => import("./offline-school").then(m => ({ default: m.OfflineSchool })));

export function SchoolButton({ compact = false }: { compact?: boolean } = {}) {
  const { t } = useTranslation();
  const { session } = useAuth();
  const [show, setShow] = useState(false);
  return <>
    <Button type="button" variant={compact ? "ghost" : "outline"} className={compact ? "text-xs px-2 text-muted-foreground hover:text-primary" : undefined} onClick={() => setShow(true)}>{compact && <Database aria-hidden /> }{t("workstation.database")}</Button>
    {show && <Suspense fallback={<LoadingState />}>
      <School key={JSON.stringify([session?.tenantId, session?.userId])} close={() => setShow(false)} />
    </Suspense>}
  </>;
}
