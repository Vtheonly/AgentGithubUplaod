import { describe, it, expect, vi } from "vitest";
import { SupabaseTimetableRepository } from "../../infrastructure/supabase/repositories/supabase-timetable-repository";
import { publicationErrors } from "../../domain/calc/timetable/constraints";
import { buildFixtureProblem } from "../../domain/calc/timetable/fixture";
import { getTimetableSolver, GREEDY_SOLVER_ID } from "../../domain/calc/timetable/solver";
import type { TimetableScheduleEntry } from "../../domain/model/timetable";

function paged(fail = false) {
  const rows = Array.from({ length: 2005 }, (_, i) => ({
    id: String(i + 1).padStart(5, "0"),
    version_id: "v",
    academic_year_id: "y",
    day: "sunday",
    period_index: 1 + (i % 6),
    class_id: "c" + i,
    start_minutes: 480,
    end_minutes: 540,
  }));
  const cursors: string[] = [];
  const client = {
    from(table: string) {
      let after = "";
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return this;
        },
        gt(_: string, id: string) {
          after = id;
          return this;
        },
        async maybeSingle() {
          return { data: { id: "v" }, error: null };
        },
        then(resolve: (res: unknown) => void) {
          if (table === "rooms") return resolve({ data: [], error: null });
          if (table !== "timetable_entries") throw Error(table);
          cursors.push(after);
          if (fail && after) return resolve({ data: null, error: { message: "network" } });
          resolve({ data: rows.filter((r) => r.id > after).slice(0, 1000), error: null });
        },
      };
    },
  };
  return { repo: new SupabaseTimetableRepository(client as never), cursors };
}
describe("Published timetable", () => {
  it("delivers all pages to the initial subscriber", async () => {
    const { repo, cursors } = paged();
    const stream = repo.observePublishedEntries("y");
    const listener = vi.fn();
    const unsubscribe = stream.subscribe(listener);
    await vi.waitFor(() => expect(stream.get()).toHaveLength(2005));
    expect(listener).toHaveBeenCalledTimes(2);
    expect(new Set(stream.get().map((e) => e.id)).size).toBe(2005);
    expect(cursors).toEqual(["", "01000", "02000"]);
    unsubscribe();
  });
  it("fails on a missing second page instead of using a partial schedule", async () => {
    const { repo } = paged(true);
    expect((await repo.readPublishedEntries("y")).ok).toBe(false);
  });
  it("rechecks classes, assigned teachers, rooms and school hours before publication", () => {
    const p = buildFixtureProblem();
    const entries = getTimetableSolver(GREEDY_SOLVER_ID)!
      .solve(p)
      .entries.map((e) => {
        const period = p.configuration.periods.find((t) => t.index === e.periodIndex)!;
        return {
          ...e,
          startMinutes: period.startMinutes,
          endMinutes: period.endMinutes,
        } as TimetableScheduleEntry;
      });
    expect(publicationErrors(p, entries)).toEqual([]);
    for (const change of [
      { teacherId: null },
      { teacherId: "wrong" },
      { roomId: null },
      { startMinutes: 1 },
    ]) {
      expect(
        publicationErrors(p, [{ ...entries[0], ...change }, ...entries.slice(1)]).length,
      ).toBeGreaterThan(0);
    }
    expect(
      publicationErrors({ ...p, classes: [...p.classes, { ...p.classes[0], id: "new" }] }, entries).join(" "),
    ).toContain("aucun cours");
  });
});
