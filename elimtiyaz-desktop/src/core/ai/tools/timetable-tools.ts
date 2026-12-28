import type { Repositories } from "../../../app/providers/repository-provider";
import { resourceClashes } from "../../../domain/calc/timetable/constraints";
import { TIMETABLE_DAY_LABELS_FR, type TimetableDay } from "../../../domain/model/timetable";
import { validateChartArtifact, withArtifact } from "../artifacts";

export const timetableCommands = {
  timetable_periods: "Nombre de périodes publiées",
  timetable_classes: "Classes avec cours publiés",
  timetable_teachers: "Enseignants avec cours publiés",
  timetable_rooms: "Salles utilisées dans le planning",
  timetable_missing_teacher: "Périodes sans enseignant",
  timetable_missing_room: "Périodes sans salle",
  timetable_teacher_clashes: "Conflits des enseignants",
  timetable_class_clashes: "Conflits des classes",
  timetable_room_clashes: "Conflits des salles",
  chart_timetable_days: "Périodes par jour",
  chart_timetable_slots: "Charge par créneau",
} as const;
type Command = keyof typeof timetableCommands;

export async function executeTimetableTool(name: Command, repos: Repositories): Promise<string> {
  const years = repos.academicYears
    .observeAll()
    .get()
    .filter((y) => y.isCurrent && !y.isArchived);
  if (years.length !== 1)
    return JSON.stringify({ error: "Vérifiez que l’année scolaire active est chargée." });
  const year = years[0];
  const result = await repos.timetable.readPublishedEntries(year.id);
  if (!result.ok) return JSON.stringify({ error: "Lecture du planning impossible. Réessayez." });
  const rows = result.value;
  if (!rows.length) return JSON.stringify({ error: "Aucune période publiée visible pour cette année." });
  if (
    rows.some(
      (r) =>
        r.academicYearId !== year.id ||
        r.versionId !== rows[0].versionId ||
        !TIMETABLE_DAY_LABELS_FR[r.day] ||
        !Number.isSafeInteger(r.periodIndex) ||
        r.periodIndex < 1,
    )
  ) {
    return JSON.stringify({ error: "Planning incohérent. Vérifiez la version publiée." });
  }
  const scope = "Emploi du temps publié · " + year.code + " · cours visibles";
  const title = timetableCommands[name];
  const count = (value: number, detail = "") =>
    JSON.stringify({
      scope,
      value,
      answer: `${scope} — ${title} · ${value}.${detail}`,
    });
  const distinct = (field: "classId" | "teacherId" | "roomId") =>
    new Set(rows.map((r) => r[field]).filter(Boolean)).size;
  switch (name) {
    case "timetable_periods":
      return count(rows.length);
    case "timetable_classes":
      return count(distinct("classId"));
    case "timetable_teachers":
      return count(distinct("teacherId"));
    case "timetable_rooms":
      return count(distinct("roomId"));
    case "timetable_missing_teacher":
      return count(rows.filter((r) => !r.teacherId).length);
    case "timetable_missing_room":
      return count(rows.filter((r) => !r.roomId).length);
    case "timetable_teacher_clashes":
    case "timetable_class_clashes":
    case "timetable_room_clashes": {
      const kind =
        name === "timetable_teacher_clashes"
          ? "teacher_double_booking"
          : name === "timetable_class_clashes"
            ? "class_double_booking"
            : "room_double_booking";
      const hits = resourceClashes(rows).filter((v) => v.kind === kind);
      const slots = [
        ...new Set(hits.map(({ refs }) => `${TIMETABLE_DAY_LABELS_FR[refs.day!]} P${refs.periodIndex}`)),
      ];
      return count(
        hits.length,
        hits.length
          ? " Affectations en trop. Créneaux à vérifier · " +
              slots.slice(0, 10).join(", ") +
              (slots.length > 10 ? "…" : ".")
          : "",
      );
    }
    case "chart_timetable_days":
    case "chart_timetable_slots": {
      const byDay = name === "chart_timetable_days";
      const order: TimetableDay[] = [
        "sunday",
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
      ];
      const counts = new Map<number, number>();
      for (const row of rows) {
        const index = byDay ? order.indexOf(row.day) : row.periodIndex;
        counts.set(index, (counts.get(index) ?? 0) + 1);
      }
      const keys = [...counts.keys()].sort((a, b) => a - b);
      const categories = keys.map((i) => (byDay ? TIMETABLE_DAY_LABELS_FR[order[i]] : "P" + i));
      const data = keys.map((i) => counts.get(i)!);
      const chart = validateChartArtifact({
        kind: "chart",
        chartType: "bar",
        title,
        unit: "count",
        categories,
        series: [{ name: "Périodes de cours", data }],
        caption: scope + " · Créneaux occupés uniquement.",
      });
      if (!chart) return JSON.stringify({ error: "Planning trop volumineux pour ce graphique." });
      return withArtifact(
        { scope, categories, data, answer: `${scope} — ${rows.length} périodes de cours.` },
        chart,
      );
    }
  }
}
