import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../app/providers/auth-provider";
import { Button } from "../../shared/ui/button";
import { LoadingState } from "../../shared/layout/state-views";

const School = lazy(() => import("./offline-school").then(m => ({ default: m.OfflineSchool })));

export function SchoolButton() {
  const { t } = useTranslation();
  const { session } = useAuth();
  const [show, setShow] = useState(false);
  return <>
    <Button type="button" variant="outline" onClick={() => setShow(true)}>{t("workstation.database")}</Button>
    {show && <Suspense fallback={<LoadingState />}>
      <School key={JSON.stringify([session?.tenantId, session?.userId])} close={() => setShow(false)} />
    </Suspense>}
  </>;
}
