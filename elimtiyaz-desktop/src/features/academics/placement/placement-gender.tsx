import { useTranslation } from "react-i18next";
import type { Gender } from "../../../domain/model/parent";
import type { ClassCompositionSummary } from "../../../domain/calc/academics/class-placement";

export function PlacementGender({ gender, compact }: { gender: Gender; compact?: boolean }) {
  const { t } = useTranslation();
  if (gender !== "male" && gender !== "female") return <>{t("placementGender.unspecified")}</>;
  const label = t("placementGender." + gender);
  return <span>{!compact && label} <span role="img" aria-label={label}>{gender === "male" ? "👦" : "👧"}</span></span>;
}

export function PlacementCounts({ summary, ratio }: { summary: ClassCompositionSummary; ratio?: boolean }) {
  const { t } = useTranslation();
  return <>
    {summary.boysCount} <PlacementGender gender="male" compact /> / {summary.girlsCount} <PlacementGender gender="female" compact />
    {summary.unspecifiedCount > 0 && <span className="block">{t("placementGender.missing")} · {summary.unspecifiedCount}</span>}
    {ratio && summary.genderRatioBoysPct !== null && <span className="block">{t("placementGender.ratio")} · {summary.genderRatioBoysPct}%</span>}
  </>;
}
