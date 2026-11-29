import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SupabaseTimetableRepository } from "../../infrastructure/supabase/repositories/supabase-timetable-repository";
import { buildFixtureProblem } from "../../domain/calc/timetable/fixture";
import type { TimetableProblem } from "../../domain/model/timetable";
import type { Result } from "../../core/result";

vi.mock("../../infrastructure/supabase/repositories/supabase-shared-repositories", async importOriginal => ({
  ...await importOriginal<typeof import("../../infrastructure/supabase/repositories/supabase-shared-repositories")>(),
  getTenantId: () => "tenant-current-inputs",
}));

function client(failTable?: string) {
  const p = buildFixtureProblem(); const cls = { id: "class-live", code: "5AP-A", name: "5AP A", capacity: 36, academic_year_id: "year-live", is_active: true };
  const rows: Record<string, unknown[]> = {
    timetable_configurations: [{ ...p.configuration, tenant_id: "tenant-current-inputs", academic_year_id: "year-live", school_days: p.configuration.schoolDays, default_lesson_minutes: 60, max_periods_per_day: 6, is_active: true }],
    rooms: p.rooms.map(r => ({ ...r, tenant_id: "tenant-current-inputs", room_type: r.roomType, is_active: r.isActive })),
    timetable_constraints: [], classes: [cls],
    class_subjects: [{ id: "assignment-live", class_id: cls.id, subject_id: "subject-live", teacher_id: "teacher-live", weekly_hours: 3, consecutive_periods: 1, required_room_type: "classroom", subjects: { code: "MATH", name_fr: "Mathématiques" }, classes: cls }],
    personnel: [{ id: "teacher-live", first_name: "Sarah", last_name: "Amrani" }],
    students: Array.from({ length: 18 }, (_, i) => ({ id: `student-${i}`, class_id: cls.id })),
  };
  return { from: (table: string) => {
    let single = false;
    const q: Record<string, unknown> = {};
    for (const method of ["select", "eq", "order", "in", "is", "not", "gt", "limit", "range"]) q[method] = () => q;
    q.maybeSingle = () => { single = true; return q; };
    q.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve({ data: failTable === table ? null : single ? rows[table]?.[0] ?? null : rows[table] ?? [], error: failTable === table ? { code: "57014", message: "read interrupted" } : null }).then(resolve, reject);
    return q;
  } } as unknown as SupabaseClient;
}

function load(repo: SupabaseTimetableRepository): Promise<Result<TimetableProblem>> {
  return (repo as unknown as { loadProblem(year: string): Promise<Result<TimetableProblem>> }).loadProblem("year-live");
}

describe("T-404 canonical Supabase timetable inputs", () => {
  it("uses the real enrolled headcount, not the class's larger nominal maximum", async () => {
    const result = await load(new SupabaseTimetableRepository(client()));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.requirements[0].classSize).toBe(18);
  });
  it("does not reinterpret an interrupted teacher read as missing teachers or a valid empty problem", async () => {
    const result = await load(new SupabaseTimetableRepository(client("personnel")));
    expect(result.ok).toBe(false);
  });
});
