import { Database } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../app/providers/auth-provider";
import { Button } from "../../shared/ui/button";
import { LoadingState } from "../../shared/layout/state-views";

const School = lazy(() => import("./offline-school").then(m => ({ default: m.OfflineSchool })));

export function SchoolButton({ compact = false, createCopy = false, onDialog }: { onDialog?: (open: boolean) => void; compact?: boolean; createCopy?: boolean } = {}) {
  const { t } = useTranslation();
  const { session } = useAuth();
  const [show, setShow] = useState(false);
  return <>
    <Button type="button" variant={compact ? "ghost" : "outline"} className={compact ? "text-xs px-2 text-muted-foreground hover:text-primary" : undefined} onClick={() => { setShow(true); onDialog?.(true); }}>{compact && <Database aria-hidden /> }{t(createCopy ? "workstation.capture" : "workstation.database")}</Button>
    {show && <Suspense fallback={<LoadingState />}>
      <School createCopy={createCopy} key={JSON.stringify([session?.tenantId, session?.userId])} close={() => { setShow(false); onDialog?.(false); }} />
    </Suspense>}
  </>;
}
