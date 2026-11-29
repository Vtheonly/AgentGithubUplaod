// ============================================================================
// FILE: src/tests/features/academics/t-404-editable-time-grid.test.tsx
// ============================================================================
/**
 * SCHED-116 (Session-66, the Session-64 lane's "canonical editable time
 * grid" increment) — the timetable configuration editor preserves the
 * ACTUAL period/break rows instead of reconstructing an idealized grid
 * from four shape fields with the fixed 12:15-lunch / 15-min-after-S2
 * logic.
 *
 * The pinned contract:
 *   A. THE PRESERVATION PIN (the core defect): loading a configuration
 *      whose rows differ from the seeded Algerian shape (varied
 *      per-period durations, a custom label, a 30-min morning pause, a
 *      12:00–13:30 lunch) and saving WITHOUT touching anything passes the
 *      loaded rows BYTE-IDENTICALLY through the UNCHANGED
 *      `saveConfiguration` repository contract.
 *   B. The panel renders ONE editable row per actual period (its own
 *      label / Début / Fin), not four shape fields.
 *   C. Editing one row's time changes only that row on save.
 *   D. Adding a period appends a real row (start = the last end,
 *      duration = the last duration, label S<N+1>); removing a period
 *      re-indexes the rows 1..N.
 *   E. A fresh year (no configuration yet) seeds the Algerian profile
 *      rows AS DATA (algerianDefaultConfiguration) — the pre-charged
 *      profile, never a reconstruction.
 *   F. Plain-French validation with no silent manufacture: an invalid
 *      time or a period ending before it starts is rejected WITHOUT a
 *      saveConfiguration call.
 *   G. Break rows are actual editable rows too (label / after-period /
 *      times) and are preserved byte-identically.
 *   H. Source-scan guard: the fixed 12:15-lunch reconstruction pattern
 *      (12 * 60 + 15) never returns to timetable-tab.tsx.
 *
 * Run:
 *   npx vitest run src/tests/features/academics/t-404-editable-time-grid.test.tsx
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import "../../../i18n/i18n";
import { ConfigurationPanel } from "../../../features/academics/timetable/timetable-tab";
import {
  RepositoryProvider,
  mockRepositories,
} from "../../../app/providers/repository-provider";
import type { Repositories } from "../../../app/providers/repository-provider";
import type {
  TimetableConfiguration,
} from "../../../domain/model/timetable";
import type {
  SaveTimetableConfigurationInput,
} from "../../../domain/repository/timetable-repository";
import { algerianDefaultConfiguration } from "../../../domain/calc/timetable/algerian-profile";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PANEL_SOURCE = join(
  __dirname,
  "..",
  "..",
  "..",
  "features",
  "academics",
  "timetable",
  "timetable-tab.tsx",
);

/* ── The custom-shaped configuration (varied durations, custom label,
      30-min pause, 12:00–13:30 lunch — NOT the seeded shape) ─────────── */

function makeCustomConfiguration(
  academicYearId: string,
): TimetableConfiguration {
  return {
    id: "cfg-custom-grid",
    tenantId: "t-1",
    academicYearId,
    label: "Grille personnalisée",
    schoolDays: ["sunday", "monday", "tuesday", "wednesday", "thursday"],
    periods: [
      { index: 1, label: "S1", startMinutes: 8 * 60, endMinutes: 9 * 60 },
      { index: 2, label: "Accueil", startMinutes: 9 * 60, endMinutes: 9 * 60 + 45 },
      { index: 3, label: "S3", startMinutes: 10 * 60 + 15, endMinutes: 11 * 60 + 15 },
      { index: 4, label: "S4", startMinutes: 11 * 60 + 15, endMinutes: 12 * 60 },
      { index: 5, label: "S5", startMinutes: 13 * 60 + 30, endMinutes: 14 * 60 + 15 },
      { index: 6, label: "S6", startMinutes: 14 * 60 + 15, endMinutes: 15 * 60 },
    ],
    breaks: [
      { afterPeriodIndex: 2, label: "Grande pause", startMinutes: 9 * 60 + 45, endMinutes: 10 * 60 + 15 },
      { afterPeriodIndex: 4, label: "Déjeuner", startMinutes: 12 * 60, endMinutes: 13 * 60 + 30 },
    ],
    defaultLessonMinutes: 60,
    maxPeriodsPerDay: 6,
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

/* ── The harness: the REAL mock repositories with a capture spy on the
      ONE method under test (saveConfiguration) ───────────────────────── */

let saveSpy: ReturnType<typeof spyOnSaveConfiguration>;

function spyOnSaveConfiguration(repositories: Repositories) {
  return vi.spyOn(repositories.timetable, "saveConfiguration");
}

/** The panel's own reporting contract: onSaved/onError callbacks (the
 *  parent toasts them) — the tests capture them directly. */
interface PanelHarness {
  errors: string[];
  saved: string[];
}

function renderPanel(
  configuration: TimetableConfiguration | null,
  academicYearId: string,
): PanelHarness {
  const harness: PanelHarness = { errors: [], saved: [] };
  const repositories = {
    ...mockRepositories,
  } as Repositories;
  saveSpy = spyOnSaveConfiguration(repositories);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <RepositoryProvider repositories={repositories}>
      {children}
    </RepositoryProvider>
  );
  render(
    <ConfigurationPanel
      configuration={configuration}
      academicYearId={academicYearId}
      canManage
      actor={{ actorId: "user-1", actorName: "Admin" }}
      onSaved={(msg) => {
        harness.saved.push(msg);
      }}
      onError={(msg) => {
        harness.errors.push(msg);
      }}
    />,
    { wrapper },
  );
  return harness;
}

function lastSaveInput(): SaveTimetableConfigurationInput {
  expect(saveSpy).toHaveBeenCalled();
  return saveSpy.mock.calls[saveSpy.mock.calls.length - 1][0];
}

function saveButton(): HTMLElement {
  return screen.getByRole("button", { name: "Enregistrer la configuration" });
}

beforeEach(() => {
  cleanup();
});
afterEach(() => {
  vi.restoreAllMocks();
});

/* ── A. THE PRESERVATION PIN ─────────────────────────────────────────── */

describe("SCHED-116 — the untouched save preserves the actual rows", () => {
  it("passes the loaded period rows byte-identically through saveConfiguration", async () => {
    const cfg = makeCustomConfiguration("ay-grid-a");
    renderPanel(cfg, "ay-grid-a");
    fireEvent.click(saveButton());
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1));
    const input = lastSaveInput();
    expect(input.periods).toEqual(cfg.periods.map((p) => ({ ...p })));
  });

  it("passes the loaded break rows byte-identically through saveConfiguration", async () => {
    const cfg = makeCustomConfiguration("ay-grid-b");
    renderPanel(cfg, "ay-grid-b");
    fireEvent.click(saveButton());
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1));
    const input = lastSaveInput();
    expect(input.breaks).toEqual(cfg.breaks.map((b) => ({ ...b })));
  });

  it("carries the row count as maxPeriodsPerDay and the first period's duration as defaultLessonMinutes", async () => {
    const cfg = makeCustomConfiguration("ay-grid-c");
    renderPanel(cfg, "ay-grid-c");
    fireEvent.click(saveButton());
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1));
    const input = lastSaveInput();
    expect(input.maxPeriodsPerDay).toBe(6);
    expect(input.defaultLessonMinutes).toBe(60); // S1: 08:00–09:00
  });
});

/* ── B. The rows are the editing surface ─────────────────────────────── */

describe("SCHED-116 — one editable row per actual period", () => {
  it("renders each period's own label, start and end as editable inputs", () => {
    renderPanel(makeCustomConfiguration("ay-grid-d"), "ay-grid-d");
    // The custom S2 row carries its own label and 45-minute times.
    const start = screen.getByLabelText("Début Accueil") as HTMLInputElement;
    const end = screen.getByLabelText("Fin Accueil") as HTMLInputElement;
    const label = screen.getByLabelText(
      "Libellé Accueil",
    ) as HTMLInputElement;
    expect(start.value).toBe("09:00");
    expect(end.value).toBe("09:45");
    expect(label.value).toBe("Accueil");
    // And the afternoon S5 row keeps its 13:30 start.
    expect(
      (screen.getByLabelText("Début S5") as HTMLInputElement).value,
    ).toBe("13:30");
  });

  it("renders each break as its own editable row with its real times", () => {
    renderPanel(makeCustomConfiguration("ay-grid-e"), "ay-grid-e");
    expect(
      (screen.getByLabelText("Début Grande pause") as HTMLInputElement).value,
    ).toBe("09:45");
    expect(
      (screen.getByLabelText("Fin Grande pause") as HTMLInputElement).value,
    ).toBe("10:15");
    expect(
      (screen.getByLabelText("Début Déjeuner") as HTMLInputElement).value,
    ).toBe("12:00");
  });
});

/* ── C. Editing one row changes only that row ───────────────────────── */

describe("SCHED-116 — editing a single row's time changes only that row", () => {
  it("updates only the edited period's end on save", async () => {
    const cfg = makeCustomConfiguration("ay-grid-f");
    renderPanel(cfg, "ay-grid-f");
    fireEvent.change(screen.getByLabelText("Fin S1"), {
      target: { value: "08:45" },
    });
    fireEvent.click(saveButton());
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1));
    const input = lastSaveInput();
    // Only S1's end changed; every other row is byte-identical.
    expect(input.periods[0]).toEqual({ ...cfg.periods[0], endMinutes: 8 * 60 + 45 });
    expect(input.periods.slice(1)).toEqual(
      cfg.periods.slice(1).map((p) => ({ ...p })),
    );
    expect(input.breaks).toEqual(cfg.breaks.map((b) => ({ ...b })));
  });

  it("updates an edited break label and passes it through", async () => {
    const cfg = makeCustomConfiguration("ay-grid-g");
    renderPanel(cfg, "ay-grid-g");
    fireEvent.change(screen.getByLabelText("Libellé Grande pause"), {
      target: { value: "Récréation" },
    });
    fireEvent.click(saveButton());
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1));
    const input = lastSaveInput();
    expect(input.breaks[0]).toEqual({
      ...cfg.breaks[0],
      label: "Récréation",
    });
    expect(input.breaks.slice(1)).toEqual(cfg.breaks.slice(1).map((b) => ({ ...b })));
  });
});

/* ── D. Add / remove rows ───────────────────────────────────────────── */

describe("SCHED-116 — adding and removing period rows", () => {
  it("appends a new period after the last (start = last end, duration = last duration)", async () => {
    const cfg = makeCustomConfiguration("ay-grid-h");
    renderPanel(cfg, "ay-grid-h");
    fireEvent.click(screen.getByRole("button", { name: "Ajouter une période" }));
    // The new row: start = S6's end (15:00), duration = S6's duration (45).
    expect(
      (screen.getByLabelText("Début S7") as HTMLInputElement).value,
    ).toBe("15:00");
    expect(
      (screen.getByLabelText("Fin S7") as HTMLInputElement).value,
    ).toBe("15:45");
    fireEvent.click(saveButton());
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1));
    const input = lastSaveInput();
    expect(input.periods).toHaveLength(7);
    expect(input.periods[6]).toEqual({
      index: 7,
      label: "S7",
      startMinutes: 15 * 60,
      endMinutes: 15 * 60 + 45,
    });
    expect(input.maxPeriodsPerDay).toBe(7);
  });

  it("removing a period re-indexes the remaining rows 1..N", async () => {
    const cfg = makeCustomConfiguration("ay-grid-i");
    renderPanel(cfg, "ay-grid-i");
    fireEvent.click(screen.getByLabelText("Supprimer Accueil"));
    fireEvent.click(saveButton());
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1));
    const input = lastSaveInput();
    expect(input.periods).toHaveLength(5);
    expect(input.periods.map((p) => p.index)).toEqual([1, 2, 3, 4, 5]);
    expect(input.periods[1]).toEqual({
      index: 2,
      label: "S3",
      startMinutes: 10 * 60 + 15,
      endMinutes: 11 * 60 + 15,
    });
  });
});

/* ── E. The fresh-year default is the seeded profile AS DATA ─────────── */

describe("SCHED-116 — a fresh year seeds the Algerian profile rows as data", () => {
  it("renders the seeded profile's own rows (labels, times, breaks)", () => {
    renderPanel(null, "ay-grid-j");
    expect(
      (screen.getByLabelText("Début S1") as HTMLInputElement).value,
    ).toBe("08:00");
    expect(
      (screen.getByLabelText("Fin S6") as HTMLInputElement).value,
    ).toBe("15:00");
    expect(
      (screen.getByLabelText("Début Pause") as HTMLInputElement).value,
    ).toBe("10:00");
    expect(
      (screen.getByLabelText("Début Déjeuner") as HTMLInputElement).value,
    ).toBe("12:15");
  });

  it("saves the seeded profile rows through the unchanged contract", async () => {
    renderPanel(null, "ay-grid-k");
    // A fresh year starts with NO school day chosen — select the seeded
    // profile's own week (Sun–Thu) exactly as a clerk would.
    for (const day of ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi"]) {
      fireEvent.click(screen.getByRole("button", { name: day }));
    }
    fireEvent.click(saveButton());
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1));
    const input = lastSaveInput();
    const seeded = algerianDefaultConfiguration("t", "ay-grid-k");
    expect(input.schoolDays).toEqual(seeded.schoolDays);
    expect(input.periods).toEqual(seeded.periods.map((p) => ({ ...p })));
    expect(input.breaks).toEqual(seeded.breaks.map((b) => ({ ...b })));
    expect(input.defaultLessonMinutes).toBe(60);
    expect(input.maxPeriodsPerDay).toBe(6);
  });
});

/* ── F. Plain-French validation, no silent manufacture ───────────────── */

describe("SCHED-116 — plain-French validation rejects invalid rows without saving", () => {
  it("rejects a period whose end is not after its start, without calling saveConfiguration", async () => {
    const harness = renderPanel(makeCustomConfiguration("ay-grid-l"), "ay-grid-l");
    fireEvent.change(screen.getByLabelText("Fin S1"), {
      target: { value: "07:30" },
    });
    fireEvent.click(saveButton());
    // No save call — the validation refused the row.
    await waitFor(() => {
      expect(harness.errors[0]).toMatch(
        /La période S1 doit se terminer après son heure de début/,
      );
    });
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it("rejects two overlapping periods without calling saveConfiguration", async () => {
    const harness = renderPanel(makeCustomConfiguration("ay-grid-m"), "ay-grid-m");
    fireEvent.change(screen.getByLabelText("Début S4"), {
      target: { value: "10:30" }, // S3 ends 11:15 — S4 starts before S3 ends.
    });
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(harness.errors[0]).toMatch(
        /La période S4 commence avant la fin de la période précédente/,
      );
    });
    expect(saveSpy).not.toHaveBeenCalled();
  });
});

/* ── G. The day/label behavior is preserved ──────────────────────────── */

describe("SCHED-116 — preserved behavior", () => {
  it("still refuses to save with no school day selected", async () => {
    const cfg = makeCustomConfiguration("ay-grid-n");
    const harness = renderPanel(cfg, "ay-grid-n");
    // Deselect every selected day (Sun..Thu are active in the fixture).
    for (const day of ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi"]) {
      fireEvent.click(screen.getByRole("button", { name: day }));
    }
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(harness.errors[0]).toBe("Sélectionnez au moins un jour d'école.");
    });
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it("hides the save button when canManage is false", () => {
    const repositories = { ...mockRepositories } as Repositories;
    saveSpy = spyOnSaveConfiguration(repositories);
    const onSaved = vi.fn();
    const onError = vi.fn();
    render(
      <ConfigurationPanel
        configuration={makeCustomConfiguration("ay-grid-o")}
        academicYearId="ay-grid-o"
        canManage={false}
        actor={{ actorId: "user-1", actorName: "Admin" }}
        onSaved={onSaved}
        onError={onError}
      />,
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <RepositoryProvider repositories={repositories}>
            {children}
          </RepositoryProvider>
        ),
      },
    );
    expect(
      screen.queryByRole("button", { name: "Enregistrer la configuration" }),
    ).toBeNull();
  });
});

/* ── H. Source-scan guard: the reconstruction never returns ──────────── */

describe("SCHED-116 — the fixed-lunch reconstruction is gone from the source", () => {
  it("timetable-tab.tsx contains no 12:15 fixed-lunch reconstruction", () => {
    const source = readFileSync(PANEL_SOURCE, "utf8");
    expect(source).not.toContain("12 * 60 + 15");
    expect(source).not.toContain("cursor >= 12 * 60");
  });
});
