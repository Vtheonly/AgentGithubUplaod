// ============================================================================
// FILE: src/features/academics/timetable/timetable-grid.tsx
// ============================================================================
/**
 * The canonical Timetable / Emploi du temps grid — T-404.
 *
 * ONE grid component renders the SAME canonical schedule from three
 * projections: by class (the primary staff view), by teacher, and by room.
 * No view-specific schedule stores — every projection reads the same
 * TimetableScheduleEntry rows (ADR-020 §8: "Class, teacher and room
 * timetable views are projections of the same canonical schedule").
 *
 * T-409 / SCHED-111 — CLASS-FIRST rendering contract:
 *   - The class view is filtered STRICTLY by the selected `classId`; a
 *     null entity in class mode renders the honest empty state, NEVER
 *     the flattened multi-class grid (the old defect returned ALL
 *     entries when no entity was selected).
 *   - A visual schedule position is contextual: (class A, day, period)
 *     and (class B, day, period) are DIFFERENT positions. Cells hold a
 *     LIST of entries — concurrent lessons stack, nothing is silently
 *     overwritten (the old single-entry Map kept only the LAST entry).
 *
 * T-410 / SCHED-112 — EVERY projection is scoped to ONE entity: a null
 *   entity renders the honest "select an entity" empty state in ALL
 *   three modes. The universal all-classes mixed grid (the old teacher /
 *   room "Tout afficher" fallback `: entries`) is GONE from the product
 *   surface — the owner's contract is N classes → N separate timetables
 *   (+ per-teacher / per-room projections), never one school-wide grid
 *   where every class, teacher and room is mixed together. The LIST-cell
 *   stacking stays as anomaly tolerance: if data defects ever put two
 *   entries in one entity's cell, both render — nothing is overwritten.
 *
 * Manual adjustment: clicking a cell opens the adjustment dialog with LIVE
 * validation feedback (the repository's canonical engine).
 */

import { tableLabel } from "../../../shared/ui/table-label";
import { useMemo } from "react";
import { CalendarDays, Clock } from "lucide-react";
import { cn } from "../../../shared/ui/cn";
import type {
  TimetableConfiguration,
  TimetableDay,
  TimetableScheduleEntry,
} from "../../../domain/model/timetable";
import { TIMETABLE_DAY_LABELS_FR } from "../../../domain/model/timetable";
import { TooltipHint } from "../../../shared/ui/tooltip";

export type TimetableViewMode = "class" | "teacher" | "room";

export interface TimetableGridProps {
  readonly configuration: TimetableConfiguration | null;
  readonly entries: readonly TimetableScheduleEntry[];
  readonly viewMode: TimetableViewMode;
  /** The selected class/teacher/room id for the projection. */
  readonly viewEntityId: string | null;
  readonly names: {
    readonly classes: ReadonlyMap<string, string>;
    readonly subjects: ReadonlyMap<string, string>;
    readonly teachers: ReadonlyMap<string, string>;
    readonly rooms: ReadonlyMap<string, string>;
  };
  readonly subtitle?: string;
  readonly editable: boolean;
  readonly onEntryClick?: (entry: TimetableScheduleEntry) => void;
}

/**
 * High-contrast subject palette.
 *
 * Keep the mapping deterministic so the same subject keeps the same visual
 * identity across renders and across the class/teacher/room projections.
 * Each swatch carries its own readable foreground/border instead of relying
 * on the global muted text color, which was too low-contrast on pastel cards.
 */
type SubjectColor = Readonly<{
  background: string;
  foreground: string;
  border: string;
}>;

const SUBJECT_COLORS: readonly SubjectColor[] = [
  { background: "#dbeafe", foreground: "#1e3a8a", border: "#93c5fd" },
  { background: "#ccfbf1", foreground: "#115e59", border: "#5eead4" },
  { background: "#dcfce7", foreground: "#166534", border: "#86efac" },
  { background: "#fef3c7", foreground: "#92400e", border: "#fcd34d" },
  { background: "#ffedd5", foreground: "#9a3412", border: "#fdba74" },
  { background: "#fee2e2", foreground: "#991b1b", border: "#fca5a5" },
  { background: "#fce7f3", foreground: "#9d174d", border: "#f9a8d4" },
  { background: "#ede9fe", foreground: "#5b21b6", border: "#c4b5fd" },
  { background: "#e0e7ff", foreground: "#3730a3", border: "#a5b4fc" },
  { background: "#cffafe", foreground: "#155e75", border: "#67e8f9" },
  { background: "#ecfccb", foreground: "#3f6212", border: "#bef264" },
  { background: "#f3e8ff", foreground: "#6b21a8", border: "#d8b4fe" },
  { background: "#e2e8f0", foreground: "#334155", border: "#94a3b8" },
  { background: "#d1fae5", foreground: "#065f46", border: "#6ee7b7" },
  { background: "#fae8ff", foreground: "#86198f", border: "#e879f9" },
  { background: "#fef9c3", foreground: "#854d0e", border: "#fde047" },
  { background: "#dbeafe", foreground: "#1e40af", border: "#60a5fa" },
  { background: "#ccfbf1", foreground: "#134e4a", border: "#2dd4bf" },
] as const;

function subjectColor(subjectId: string): SubjectColor {
  let hash = 0;
  for (let i = 0; i < subjectId.length; i++) {
    hash = (hash * 31 + subjectId.charCodeAt(i)) >>> 0;
  }
  return SUBJECT_COLORS[hash % SUBJECT_COLORS.length];
}

function hhmm(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(
    minutes % 60,
  ).padStart(2, "0")}`;
}

export function TimetableGrid({
  configuration,
  entries,
  viewMode,
  viewEntityId,
  names,
  editable,
  subtitle,
  onEntryClick,
}: TimetableGridProps) {
  const days = useMemo<TimetableDay[]>(
    () => (configuration ? [...configuration.schoolDays] : []),
    [configuration],
  );
  const periods = useMemo(
    () =>
      configuration
        ? [...configuration.periods].sort((a, b) => a.index - b.index)
        : [],
    [configuration],
  );

  const projected = useMemo(() => {
    // T-409 / SCHED-111: the class view is ALWAYS scoped to ONE class. A
    // null entity in class mode is the honest EMPTY projection — never
    // "every class at once" (the old `!viewEntityId → return entries`
    // fallback was the cross-class overwrite root cause).
    // T-410 / SCHED-112: the SAME contract now holds for the teacher and
    // room projections — a projection is ALWAYS one entity's weekly
    // timetable. The universal all-entries mixed grid is gone: the owner
    // requires N classes → N separate timetables, and the teacher / room
    // views project exactly one teacher's / one room's week.
    switch (viewMode) {
      case "class":
        return viewEntityId
          ? entries.filter((e) => e.classId === viewEntityId)
          : [];
      case "teacher":
        return viewEntityId
          ? entries.filter((e) => e.teacherId === viewEntityId)
          : [];
      case "room":
        return viewEntityId
          ? entries.filter((e) => e.roomId === viewEntityId)
          : [];
    }
  }, [entries, viewMode, viewEntityId]);

  // T-409 + T-410: a visual cell holds a LIST of entries — entries
  // APPEND, they can never overwrite one another. With every projection
  // scoped to ONE entity (T-410) a cell normally holds ONE lesson; the
  // LIST rendering stays as anomaly tolerance so a data defect (e.g. a
  // teacher clash introduced by a manual adjustment) SHOWS both lessons
  // instead of silently hiding one.
  const cellEntries = useMemo(() => {
    const map = new Map<string, TimetableScheduleEntry[]>();
    for (const e of projected) {
      const key = `${e.day}#${e.periodIndex}`;
      const list = map.get(key);
      if (list) list.push(e);
      else map.set(key, [e]);
    }
    return map;
  }, [projected]);

  if (!configuration || periods.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border p-10 text-center">
        <CalendarDays className="h-8 w-8 text-muted-foreground opacity-50" />
        <p className="text-sm font-medium text-foreground">
          Aucune configuration active
        </p>
        <p className="text-xs text-muted-foreground">
          Définissez les jours d'école et les périodes dans l'onglet Configuration.
        </p>
      </div>
    );
  }

  // T-409 + T-410: ANY projection without a selected entity renders the
  // honest empty state — the mixed all-classes grid is NEVER shown.
  if (!viewEntityId) {
    const entityLabel =
      viewMode === "class"
        ? "une classe"
        : viewMode === "teacher"
          ? "un enseignant"
          : "une salle";
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border p-10 text-center">
        <CalendarDays className="h-8 w-8 text-muted-foreground opacity-50" />
        <p className="text-sm font-medium text-foreground">
          Sélectionnez {entityLabel}
        </p>
        <p className="text-xs text-muted-foreground">
          Chaque emploi du temps est affiché individuellement — choisissez{" "}
          {entityLabel} pour afficher son emploi du temps hebdomadaire complet.
        </p>
      </div>
    );
  }

  const label = (entry: TimetableScheduleEntry): string => {
    const subject = names.subjects.get(entry.subjectId) ?? "Matière";
    if (viewMode === "class") return subject;
    const cls = names.classes.get(entry.classId) ?? "Classe";
    return `${subject} · ${cls}`;
  };
  const teacherName = (e: TimetableScheduleEntry) =>
    (e.teacherId && names.teachers.get(e.teacherId)) || "Enseignant à préciser";
  const roomName = (e: TimetableScheduleEntry) =>
    (e.roomId && names.rooms.get(e.roomId)) || "Salle à préciser";
  const subLabel = (entry: TimetableScheduleEntry): string => {
    const teacher = teacherName(entry);
    const room = roomName(entry);
    if (viewMode === "class") return `${teacher} · ${room}`;
    if (viewMode === "teacher") return room;
    return teacher;
  };

  return (
    <div role="region" aria-label={tableLabel("timetable")} tabIndex={0}
      className="min-w-0 max-w-full focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring overflow-x-auto">
      <table className="w-full min-w-[820px] table-fixed border-collapse text-xs"
        style={{ minWidth: 100 + 132 * periods.length }}>
        <caption className="pb-3 text-left">
          <span className="block text-base font-semibold">
            Emploi du temps · {viewMode === "class" ? names.classes.get(viewEntityId) :
              viewMode === "teacher" ? names.teachers.get(viewEntityId) : names.rooms.get(viewEntityId)}
          </span>
          {subtitle && <span className="text-muted-foreground">{subtitle}</span>}
        </caption>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 w-24 border border-border bg-surface-panel p-2">
              <Clock className="mx-auto mb-1 h-4 w-4" />Jour
            </th>
            {periods.map(period => {
              const pause = configuration.breaks.find(b => b.afterPeriodIndex === period.index);
              return (
                <th scope="col" key={period.index} className="border border-border bg-surface-panel p-2">
                  <div className="text-[10px] font-medium text-muted-foreground">{period.label}</div>
                  <div className="whitespace-nowrap tabular-nums">{hhmm(period.startMinutes)}–{hhmm(period.endMinutes)}</div>
                  {pause && <div className="text-[10px] font-normal text-muted-foreground">
                    {pause.label} {hhmm(pause.startMinutes)}–{hhmm(pause.endMinutes)}
                  </div>}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {days.map(day => (
            <tr key={day}>
              <th scope="row" className="sticky left-0 z-10 border border-border bg-surface-panel px-2 py-4 text-left">
                {TIMETABLE_DAY_LABELS_FR[day]}
              </th>
              {periods.map(period => {
                const cell = cellEntries.get(`${day}#${period.index}`);
                return (
                  <td
                    key={`${day}-${period.index}`}
                    className="border-b border-l border-border p-1 min-w-[120px]"
                  >
                    {cell && cell.length > 0 ? (() => {
                      return (
                        <div className="flex flex-col gap-1">
                          {cell.length > 1 && <strong className="text-status-danger">Conflit de créneau</strong>}
                          {cell.map((entry) => {
                            const colors = subjectColor(entry.subjectId);
                            return (
                              <TooltipHint key={`${entry.id}-${entry.lessonGroup}`} content={`${label(entry)} — ${subLabel(entry)}${entry.isLocked ? " (épinglé)" : ""}`}><button
                                type="button"
                                onClick={() => onEntryClick?.(entry)}
                                className={cn(
                                  "flex min-h-[52px] w-full flex-col justify-center gap-0.5 rounded-md border px-2 py-1 text-left transition-[filter,box-shadow]",
                                  editable
                                    ? "cursor-pointer hover:brightness-95 hover:shadow-sm"
                                    : "cursor-default",
                                )}
                                style={{
                                  backgroundColor: colors.background,
                                  color: colors.foreground,
                                  borderColor: colors.border,
                                }}
                              >
                                <span className="break-words text-[11px] font-semibold text-inherit">
                                  {label(entry)}
                                  {entry.isLocked ? " *" : ""}
                                </span>
                                <span className="break-words text-[10px] font-medium text-inherit opacity-80">
                                  {viewMode === "class" ? <>
                                    <span className="block">{teacherName(entry)}</span>
                                    <span className="block">{roomName(entry)}</span>
                                  </> : subLabel(entry)}
                                </span>
                              </button></TooltipHint>
                            );
                          })}
                        </div>
                      );
                    })() : (
                      <div className="flex min-h-[52px] w-full items-center justify-center text-[10px] text-muted-foreground/40">
                        —
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 text-[10px] text-muted-foreground">
        * = épinglé (conservé à la régénération) — cliquez un cours pour
        l'ajuster (brouillons uniquement).
      </div>
    </div>
  );
}
