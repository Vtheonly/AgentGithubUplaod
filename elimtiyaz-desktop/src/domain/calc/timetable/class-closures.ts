import { constraintPeriodParam, teachingPeriods, type TimetableConfiguration,
  type TimetableConstraint, type TimetableDay } from "../../model/timetable";

export type FreeWindow = "day" | "morning" | "afternoon" | "noon";

export function classClosures(
  config: TimetableConfiguration, ids: readonly string[], day: TimetableDay,
  window: FreeWindow, existing: readonly TimetableConstraint[],
) {
  const periods = teachingPeriods(config).filter(p => {
    if (window === "morning") return p.startMinutes < 720;
    if (window === "afternoon") return p.startMinutes >= 720;
    if (window === "noon") return p.startMinutes < 780 && p.endMinutes > 720;
    return true;
  });
  const rows: { classId: string; day: TimetableDay; periodIndex?: number }[] = [];
  if (!config.schoolDays.includes(day) || !periods.length) return { periods, rows };
  for (const classId of new Set(ids)) {
    const rules = existing.filter(c => c.academicYearId === config.academicYearId &&
      c.isActive && c.severity === "hard" && c.params.day === day &&
      (c.scope === "school" || (c.scope === "class" && c.entityId === classId)));
    if (rules.some(c => c.kind === "free_day")) continue;
    if (window === "day") rows.push({ classId, day });
    else for (const p of periods) {
      if (!rules.some(c => c.kind === "unavailable_period" && constraintPeriodParam(c) === p.index)) {
        rows.push({ classId, day, periodIndex: p.index });
      }
    }
  }
  return { periods, rows };
}
