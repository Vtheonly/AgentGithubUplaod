// ============================================================================
// FILE: src/tests/domain/calc/timetable/t-441-scoped-feasibility.test.ts
// ============================================================================
/**
 * T-441 / SCHED-115 — the SCOPED feasibility pre-analysis.
 *
 * `regenerateClassIds` restricts Gate 1's placement math to the classes
 * being (re)generated — the solver's OWN semantics: the other classes'
 * requirements are NOT placement demand (their placements arrive as
 * carried pins), while locked + carried pins (a) already cover part of
 * each requirement and (b) occupy teacher / room-pool / class slots the
 * remainder cannot use.
 *
 * Every no-scope / no-pin output stays byte-identical — that contract is
 * pinned by the existing t-441-feasibility suite (untouched); this suite
 * pins the SCOPED and PINNED contracts.
 */
import { describe, expect, it } from "vitest";
import { analyzeTimetableFeasibility } from "../../../../domain/calc/timetable/feasibility";
import { buildFixtureProblem } from "../../../../domain/calc/timetable/fixture";
import type {
  TimetableDay,
  TimetableProblem,
  TimetableRequirement,
  TimetableSlotAssignment,
} from "../../../../domain/model/timetable";

// ── Helpers ─────────────────────────────────────────────────────────────────

/** A maths requirement (60-min periods → weeklyHours = periods 1:1). */
function mathReq(classId: string, className: string, weeklyHours: number): TimetableRequirement {
  return {
    ...buildFixtureProblem().requirements[0],
    classId,
    className,
    subjectId: "sub-math",
    teacherId: "tch-math",
    weeklyHours,
  };
}

/** A lab double-block requirement (Sciences physiques). */
function physReq(classId: string, className: string, weeklyHours: number): TimetableRequirement {
  return {
    ...buildFixtureProblem().requirements[1],
    classId,
    className,
    subjectId: "sub-phys",
    teacherId: "tch-phys",
    weeklyHours,
    consecutivePeriods: 2,
    requiredRoomType: "science_lab",
  };
}

/** Deterministic pin builder (unique lessonGroup per call). */
let nextGroup = 500;
function pin(
  classId: string,
  subjectId: string,
  teacherId: string | null,
  roomId: string | null,
  day: TimetableDay,
  periodIndex: number,
): TimetableSlotAssignment {
  return {
    classId,
    subjectId,
    teacherId,
    roomId,
    day,
    periodIndex,
    lessonGroup: nextGroup++,
  };
}

function pins(
  classId: string,
  subjectId: string,
  teacherId: string | null,
  roomId: string | null,
  days: readonly TimetableDay[],
  periods: readonly number[],
): TimetableSlotAssignment[] {
  const out: TimetableSlotAssignment[] = [];
  for (const day of days) {
    for (const p of periods) out.push(pin(classId, subjectId, teacherId, roomId, day, p));
  }
  return out;
}

// ============================================================================
// The scoped analysis: only the regenerated classes are placement demand
// ============================================================================

describe("T-441/SCHED-115 — scoped feasibility (regeneration scoping)", () => {
  it("a scoped regeneration is NOT blocked by non-regenerated classes' demand (the false block)", () => {
    const base = buildFixtureProblem();
    // The whole school is currently infeasible: the teacher would need
    // 50 periods (10 + 20 + 20) but only has 30.
    const problem: TimetableProblem = {
      ...base,
      requirements: [
        mathReq("cls-1as-a", "1ère AS — Section A", 10),
        mathReq("cls-2as-a", "2ème AS — Section A", 20),
        mathReq("cls-3as-a", "3ème AS — Section A", 20),
      ],
    };
    expect(
      analyzeTimetableFeasibility(problem).some((i) => i.kind === "teacher_overloaded"),
    ).toBe(true);

    // Regenerating ONLY 1AS-A against the reference (the other classes'
    // 8-period placements carried): 10 periods to place, 14 free teacher
    // slots left — feasible. The scoped analysis must report NOTHING.
    const scoped: TimetableProblem = {
      ...problem,
      regenerateClassIds: ["cls-1as-a"],
      carriedEntries: [
        ...pins("cls-2as-a", "sub-math", "tch-math", "room-c2", ["monday", "tuesday"], [1, 2, 3, 4]),
        ...pins("cls-3as-a", "sub-math", "tch-math", "room-c3", ["monday", "tuesday"], [5, 6]),
        ...pins("cls-3as-a", "sub-math", "tch-math", "room-c3", ["wednesday", "thursday"], [1, 2]),
      ],
    };
    expect(analyzeTimetableFeasibility(scoped)).toEqual([]);
  });

  it("carried pins reduce the teacher's FREE slots honestly (the insufficiency math)", () => {
    const base = buildFixtureProblem();
    const scoped: TimetableProblem = {
      ...base,
      requirements: [
        mathReq("cls-1as-a", "1ère AS — Section A", 20),
        mathReq("cls-2as-a", "2ème AS — Section A", 12),
        mathReq("cls-3as-a", "3ème AS — Section A", 12),
      ],
      regenerateClassIds: ["cls-1as-a"],
      // 24 carried pins: only 6 teacher slots remain free.
      carriedEntries: [
        ...pins("cls-2as-a", "sub-math", "tch-math", "room-c2", ["sunday", "monday", "tuesday"], [1, 2, 3, 4]),
        ...pins("cls-3as-a", "sub-math", "tch-math", "room-c3", ["wednesday", "thursday"], [1, 2, 3, 4, 5, 6]),
      ],
    };
    const hit = analyzeTimetableFeasibility(scoped).find(
      (i) => i.kind === "teacher_overloaded",
    );
    expect(hit).toBeDefined();
    if (hit) {
      // The SCOPED remainder (20), the real FREE capacity (6), the pinned
      // occupancy (24) and the honest shortfall (14) — not whole-school
      // totals for classes that are not being regenerated.
      expect(hit.message).toContain("20 périodes/semaine");
      expect(hit.message).toContain("6 périodes libres");
      expect(hit.message).toContain("24 déjà occupées");
      expect(hit.message).toContain("il manque 14 périodes");
    }
  });

  it("scoped carried pins that EXCEED their class's shrunk hours point at the class to regenerate", () => {
    const base = buildFixtureProblem();
    const scoped: TimetableProblem = {
      ...base,
      requirements: [
        mathReq("cls-1as-a", "1ère AS — Section A", 10),
        mathReq("cls-2as-a", "2ème AS — Section A", 8),
        mathReq("cls-3as-a", "3ème AS — Section A", 8),
      ],
      regenerateClassIds: ["cls-1as-a"],
      // 2AS-A's curriculum shrank to 8h but its reference carries 12.
      carriedEntries: [
        ...pins("cls-2as-a", "sub-math", "tch-math", "room-c2", ["monday", "tuesday"], [1, 2, 3, 4, 5, 6]),
        ...pins("cls-3as-a", "sub-math", "tch-math", "room-c3", ["wednesday", "thursday"], [1, 2, 3, 4]),
      ],
    };
    const hit = analyzeTimetableFeasibility(scoped).find(
      (i) => i.kind === "pinned_entry_excess",
    );
    expect(hit).toBeDefined();
    if (hit) {
      expect(hit.refs.classId).toBe("cls-2as-a");
      expect(hit.message).toContain("cours reportés de Mathématiques");
      expect(hit.message).toContain("12 périodes reportées pour 8 requises");
      expect(hit.message).toContain("régénérez aussi cette classe");
    }
  });

  it("a fully pinned requirement contributes NO placement demand (no starvation fire)", () => {
    const base = buildFixtureProblem();
    const scoped: TimetableProblem = {
      ...base,
      requirements: [mathReq("cls-1as-a", "1ère AS — Section A", 4)],
      regenerateClassIds: ["cls-1as-a"],
      lockedEntries: pins("cls-1as-a", "sub-math", "tch-math", "room-c1", ["sunday"], [1, 2, 3, 4]),
    };
    expect(analyzeTimetableFeasibility(scoped)).toEqual([]);
  });
});

// ============================================================================
// Pins as coverage + occupancy (whole-school AND scoped alike)
// ============================================================================

describe("T-441/SCHED-115 — pins as coverage + occupancy", () => {
  it("locked pins count as coverage AND occupy the class's slots (capacity math)", () => {
    const base = buildFixtureProblem();
    const problem: TimetableProblem = {
      ...base,
      requirements: [mathReq("cls-1as-a", "1ère AS — Section A", 29)],
      // 2 locked pins already cover 2 of the 29 periods — and occupy
      // 2 of the class's 24 open slots (Wednesday is free).
      lockedEntries: [
        pin("cls-1as-a", "sub-math", "tch-math", "room-c1", "sunday", 1),
        pin("cls-1as-a", "sub-math", "tch-math", "room-c1", "monday", 1),
      ],
    };
    const hit = analyzeTimetableFeasibility(problem).find(
      (i) => i.kind === "class_capacity_exceeded",
    );
    expect(hit).toBeDefined();
    if (hit) {
      expect(hit.message).toContain("27 périodes hebdomadaires");
      expect(hit.message).toContain("22 périodes sont libres");
      expect(hit.message).toContain("2 cours épinglés ou reportés déjà en place");
      expect(hit.message).toContain("il manque 5 périodes");
    }
  });

  it("over-pinned locked entries are reported BEFORE generation (the precise pin reason)", () => {
    const base = buildFixtureProblem();
    const problem: TimetableProblem = {
      ...base,
      requirements: [mathReq("cls-1as-a", "1ère AS — Section A", 10)],
      lockedEntries: pins("cls-1as-a", "sub-math", "tch-math", "room-c1", ["sunday", "monday", "tuesday"], [1, 2, 3, 4]),
    };
    const hit = analyzeTimetableFeasibility(problem).find(
      (i) => i.kind === "pinned_entry_excess",
    );
    expect(hit).toBeDefined();
    if (hit) {
      expect(hit.message).toContain("12 périodes épinglées pour 10 requises");
      expect(hit.message).toContain("déverrouillez 2 cours épinglé(s)");
    }
  });

  it("carried pins exhaust the lab pool: the pool message reports FREE créneaux, not raw availability", () => {
    const base = buildFixtureProblem();
    const scoped: TimetableProblem = {
      ...base,
      requirements: [
        physReq("cls-1as-a", "1ère AS — Section A", 20),
        physReq("cls-2as-a", "2ème AS — Section A", 20),
        physReq("cls-3as-a", "3ème AS — Section A", 8),
      ],
      regenerateClassIds: ["cls-1as-a"],
      // The other classes' reference fills the whole lab (28 carried lab
      // pins — Thursday P5/P6 are the lab's maintenance slots).
      carriedEntries: [
        ...pins("cls-2as-a", "sub-phys", "tch-fr", "room-lab", ["sunday", "monday", "tuesday", "wednesday"], [1, 2, 3, 4, 5]),
        ...pins("cls-3as-a", "sub-phys", "tch-fr", "room-lab", ["sunday", "monday", "tuesday", "wednesday"], [6]),
        ...pins("cls-3as-a", "sub-phys", "tch-fr", "room-lab", ["thursday"], [1, 2, 3, 4]),
      ],
    };
    const hit = analyzeTimetableFeasibility(scoped).find(
      (i) => i.kind === "room_pool_exhausted",
    );
    expect(hit).toBeDefined();
    if (hit) {
      expect(hit.message).toContain("totalisent 20 périodes/semaine");
      expect(hit.message).toContain("0 créneaux libres");
      expect(hit.message).toContain("28 créneaux déjà occupés par des cours épinglés ou reportés");
      expect(hit.message).toContain("il manque 20 créneaux");
    }
  });

  it("a locked pin that breaks EVERY break-free run makes a double block provably impossible", () => {
    const base = buildFixtureProblem();
    const problem: TimetableProblem = {
      ...base,
      // ONLY the lab subject is being placed for the class…
      requirements: [physReq("cls-1as-a", "1ère AS — Section A", 2)],
      // …and 12 locked pins (an orphan maths pin, subject since removed)
      // sit at P2/P4/P5 of every open day, cutting every consecutive run
      // to 1 period: the 2-period lab block can never fit.
      lockedEntries: pins("cls-1as-a", "sub-math", "tch-math", "room-c1", ["sunday", "monday", "tuesday", "thursday"], [2, 4, 5]),
    };
    const hit = analyzeTimetableFeasibility(problem).find(
      (i) => i.kind === "block_never_fits",
    );
    expect(hit).toBeDefined();
    if (hit) {
      expect(hit.message).toContain("séances de 2 périodes consécutives");
      expect(hit.message).toContain("plus de 1 périodes consécutives");
    }
  });
});
