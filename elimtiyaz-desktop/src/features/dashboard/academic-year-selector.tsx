/**
 * AcademicYearSelector — dynamic academic year + date-range filter.
 *
 * Iteration 9 — replaces the static "Année 2025-2026" header button on
 * the dashboard with an interactive control that:
 *   - Switches between academic years (e.g. 2024–2025, 2025–2026, 2026–2027)
 *   - Filters dashboard metrics by month, quarter, or custom date range
 *   - Surfaces the currently-active filter as a compact badge
 *
 * The selector uses a DropdownMenu (no separate modal) so users can switch
 * quickly without losing context. All changes call back to the parent
 * component which re-fetches dashboard data with the new range.
 */
import { useState, useMemo } from "react";
import { Calendar, ChevronDown, X } from "lucide-react";
import { Button } from "../../shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../shared/ui/dropdown-menu";
import { cn } from "../../shared/ui/cn";

export interface AcademicYearRange {
  /** Academic year code, e.g. "2025-2026". */
  academicYear: string;
  /** Optional finer-grained date range (ISO dates). */
  range?: { from: string; to: string };
  /** Preset that produced this range (for badge display). */
  preset: DateRangePreset;
}

export type DateRangePreset = "ytd" | "month" | "quarter" | "custom";

interface AcademicYearSelectorProps {
  value: AcademicYearRange;
  onChange: (next: AcademicYearRange) => void;
  /** Available academic years, e.g. ["2024-2025", "2025-2026", "2026-2027"]. */
  availableYears: readonly string[];
}

const PRESET_LABELS_FR: Record<DateRangePreset, string> = {
  ytd: "Année complète",
  month: "Même mois",
  quarter: "Même trimestre",
  custom: "Personnalisé",
};

/**
 * Returns the newest academic year from the supplied list. Academic years
 * are ordered by their ending calendar year, so 2026–2027 is newer than
 * 2025–2026. This keeps the default aligned with the latest data without
 * hard-coding a specific school year.
 */
export function getLatestAcademicYear(availableYears: readonly string[]): string {
  let latest = "";
  let latestEndYear = Number.NEGATIVE_INFINITY;

  for (const year of availableYears) {
    const match = /^(\d{4})-(\d{4})$/.exec(year);
    if (!match) continue;
    const endYear = Number(match[2]);
    if (endYear > latestEndYear) {
      latest = year;
      latestEndYear = endYear;
    }
  }

  if (latest) return latest;
  const now = new Date();
  const currentYear = now.getFullYear() - Number(now.getMonth() < 8);
  return `${currentYear}-${currentYear + 1}`;
}

/**
 * Compute the [from, to] ISO date window for an academic year + preset.
 * Used by callers to convert the selector's value into a dashboard query range.
 */
export function computeDateRange(
  academicYear: string,
  preset: DateRangePreset,
  now: Date = new Date(),
): { from: string; to: string } {
  const m = /^(\d{4})-(\d{4})$/.exec(academicYear);
  const startYear = m ? parseInt(m[1], 10) : now.getFullYear();
  // Calendar dates passed to the repository are UTC, end exclusive.
  // Anchor historical presets to the selected school year.
  const offset = (now.getMonth() + 4) % 12;
  const months = preset === "ytd" ? 12 : preset === "quarter" ? 3 : 1;
  const start = 8 + Math.floor(offset / months) * months;
  const iso = (month: number) => new Date(Date.UTC(startYear, month, 1)).toISOString().slice(0, 10);
  return { from: iso(start), to: iso(start + months) };
}

/** Attendance reads use inclusive dates. The dashboard range ends at midnight exclusive. */
export function inclusiveLastDay(end: string) {
  return new Date(Date.parse(end) - 86400000).toISOString().slice(0, 10);
}

export function AcademicYearSelector({
  value,
  onChange,
  availableYears,
}: AcademicYearSelectorProps) {
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");

  const presetLabel = useMemo(() => PRESET_LABELS_FR[value.preset], [value.preset]);
  const showActiveFilter = value.preset !== "ytd";

  function selectYear(year: string) {
    const preset = value.preset === "custom" ? "ytd" : value.preset;
    setCustomFrom("");
    setCustomTo("");
    onChange({ academicYear: year, range: computeDateRange(year, preset), preset });
  }

  function selectPreset(preset: DateRangePreset) {
    const range = computeDateRange(value.academicYear, preset);
    onChange({ academicYear: value.academicYear, range, preset });
  }

  const bounds = computeDateRange(value.academicYear, "ytd");
  const valid = customFrom >= bounds.from && customFrom <= customTo && customTo < bounds.to;
  function applyCustom() {
    if (!valid) return;
    onChange({
      academicYear: value.academicYear,
      range: { from: customFrom, to: new Date(Date.parse(customTo) + 86400000).toISOString().slice(0, 10) },
      preset: "custom",
    });
  }

  function reset() {
    const range = computeDateRange(value.academicYear, "ytd");
    onChange({ academicYear: value.academicYear, range, preset: "ytd" });
  }

  return (
    <div className="flex items-center gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="max-w-full flex-wrap h-auto py-1.5 gap-1.5">
            <Calendar className="h-3.5 w-3.5" />
            <span className="font-mono text-xs">{value.academicYear}</span>
            <span className="text-[10px] text-muted-foreground">·</span>
            <span className="text-[10px] text-muted-foreground">{value.preset === "custom" && value.range ? value.range.from.split("-").reverse().join("/") + " – " + inclusiveLastDay(value.range.to).split("-").reverse().join("/") : presetLabel}</span>
            <ChevronDown className="h-3 w-3 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel>Année académique</DropdownMenuLabel>
          {availableYears.map((year) => (
            <DropdownMenuItem
              key={year}
              onClick={() => selectYear(year)}
              className={cn(
                "flex items-center justify-between",
                year === value.academicYear && "bg-primary/10 text-primary",
              )}
            >
              <span className="font-mono text-xs">{year}</span>
              {year === value.academicYear && <span className="text-[10px]"></span>}
            </DropdownMenuItem>
          ))}

          <DropdownMenuSeparator />
          <DropdownMenuLabel>Filtrer par période</DropdownMenuLabel>
          {(["ytd", "month", "quarter"] as const).map((preset) => (
            <DropdownMenuItem
              key={preset}
              onClick={() => selectPreset(preset)}
              className={cn(
                "flex items-center justify-between",
                value.preset === preset && "bg-primary/10 text-primary",
              )}
            >
              <span className="text-xs">{PRESET_LABELS_FR[preset]}</span>
              {value.preset === preset && <span className="text-[10px]"></span>}
            </DropdownMenuItem>
          ))}

          <DropdownMenuSeparator />
          <DropdownMenuLabel>Plage personnalisée</DropdownMenuLabel>
          <div className="px-2 py-1 space-y-2">
            <div className="flex flex-col gap-1">
              <label className="text-[10px] uppercase text-muted-foreground">Du</label>
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="text-xs rounded border border-border bg-background px-2 py-1"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[10px] uppercase text-muted-foreground">Au (inclus)</label>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="text-xs rounded border border-border bg-background px-2 py-1"
              />
            </div>
            {customFrom && customTo && !valid && <p role="alert" className="text-xs text-destructive">Choisissez des dates dans l’ordre et dans l’année sélectionnée.</p>}
            <Button size="sm" className="w-full h-7 text-xs" onClick={applyCustom} disabled={!valid}>
              Appliquer
            </Button>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>

      {showActiveFilter && (
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-[10px] text-muted-foreground"
          onClick={reset}
          title="Réinitialiser le filtre"
        >
          <X className="h-3 w-3" />
        </Button>
      )}
    </div>
  );
}
