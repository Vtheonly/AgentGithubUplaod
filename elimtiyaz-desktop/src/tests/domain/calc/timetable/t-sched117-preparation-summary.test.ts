// ============================================================================
// FILE: src/tests/domain/calc/timetable/t-sched117-preparation-summary.test.ts
// ============================================================================
/**
 * SCHED-117 (Session-67, the Session-64 lane's "contextual-hours setup
 * reachability" increment) — the canonical timetable preparation summary.
 *
 * The pinned contract:
 *   A. ONE derivation at the academic-inputs assembly site: the summary is
 *      computed from the SAME requirement projection (`timetableAcademicInputs`)
 *      and the SAME input-violation predicates (`timetableInputViolations`)
 *      the generation gates use — a class is "ready" exactly when it has a
 *      program and NO input violation references it (teacher_missing /
 *      weekly_hours_not_representable). No parallel KPI logic.
 *   B. A requirement whose teacher is absent or unknown blocks exactly its
 *      class (hasProgram stays true, ready falls) and increments
 *      assignmentsMissingTeacher.
 *   C. Hours that cannot be represented on the configured grid block the
 *      class; with NO configuration the representability axis is skipped
 *      (unknown, not fabricated) and configurationMissing is reported.
 *   D. Zero requirements anywhere → curriculumMissing; zero active rooms →
 *      roomsMissing (activeRooms counts only the active ones).
 *
 * Run:
 *   npx vitest run src/tests/domain/calc/timetable/t-sched117-preparation-summary.test.ts
 */

import { describe, expect, it } from "vitest";
import {
  timetableAcademicInputs,
  timetablePreparationSummary,
} from "../../../../domain/calc/timetable/academic-inputs";
import { timetableInputViolations } from "../../../../domain/calc/timetable/constraints";
import type {
  Room,
  TimetableConfiguration,
} from "../../../../domain/model/timetable";

/* ── Fixtures ─────────────────────────────────────────────────────────── */

function gridConfiguration(academicYearId: string): TimetableConfiguration {
  return {
    id: "cfg-sched117",
    tenantId: "t-1",
    academicYearId,
    label: "Grille 60 min",
    schoolDays: ["sunday", "monday", "tuesday", "wednesday", "thursday"],
    periods: [
      { index: 1, label: "S1", startMinutes: 8 * 60, endMinutes: 9 * 60 },
      { index: 2, label: "S2", startMinutes: 9 * 60, endMinutes: 10 * 60 },
      { index: 3, label: "S3", startMinutes: 10 * 60, endMinutes: 11 * 60 },
    ],
    breaks: [],
    defaultLessonMinutes: 60,
    maxPeriodsPerDay: 3,
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function room(id: string, isActive: boolean): Room {
  return {
    id,
    tenantId: "t-1",
    code: `S-${id}`,
    name: `Salle ${id}`,
    roomType: "classroom",
    capacity: 30,
    building: null,
    floorLabel: null,
    isActive,
    notes: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

const CLASSES = [
  { id: "cls-a", code: "CLS-5AP-A", name: "5AP A", capacity: 30, enrolledCount: 25 },
  { id: "cls-b", code: "CLS-5AP-B", name: "5AP B", capacity: 30, enrolledCount: 0 },
];

const SUBJECTS = [
  { id: "sub-ar", name: "Arabe" },
  { id: "sub-math", name: "Mathématiques" },
];

const TEACHERS = [{ id: "per-1", name: "Sarah Amrani" }];

const ROOMS = [room("room-1", true), room("room-off", false)];

const YEAR = "year-1";

/* ── Tests ────────────────────────────────────────────────────────────── */

describe("SCHED-117 timetablePreparationSummary — the canonical preparation KPI", () => {
  it("A. a class with a complete program is ready; readiness is EXACTLY the canonical input-violation set (no parallel predicate)", () => {
    const summary = timetablePreparationSummary({
      classes: CLASSES,
      assignments: [
        { classId: "cls-a", subjectId: "sub-ar", teacherId: "per-1", weeklyHours: 5, consecutivePeriods: 1, requiredRoomType: null },
      ],
      subjects: SUBJECTS,
      teachers: TEACHERS,
      rooms: ROOMS,
      configuration: gridConfiguration(YEAR),
    });

    expect(summary.classesTotal).toBe(2);
    expect(summary.classesWithProgram).toBe(1);
    expect(summary.classesReady).toBe(1);
    expect(summary.activeRooms).toBe(1);
    expect(summary.curriculumMissing).toBe(false);
    expect(summary.roomsMissing).toBe(false);
    expect(summary.configurationMissing).toBe(false);
    expect(summary.assignmentsMissingTeacher).toBe(0);
    expect(summary.assignmentsHoursNotRepresentable).toBe(0);
    expect(summary.perClass.find((c) => c.classId === "cls-a")).toEqual({
      classId: "cls-a",
      className: "5AP A",
      hasProgram: true,
      ready: true,
    });
    expect(summary.perClass.find((c) => c.classId === "cls-b")).toEqual({
      classId: "cls-b",
      className: "5AP B",
      hasProgram: false,
      ready: false,
    });

    // The no-parallel-logic pin: the blocked set IS the class set referenced
    // by the canonical input violations over the SAME assembled problem.
    const base = timetableAcademicInputs({
      classes: CLASSES,
      assignments: [
        { classId: "cls-a", subjectId: "sub-ar", teacherId: "per-1", weeklyHours: 5, consecutivePeriods: 1, requiredRoomType: null },
      ],
      subjects: SUBJECTS,
      teachers: TEACHERS,
    });
    const violations = timetableInputViolations({
      ...base,
      rooms: ROOMS,
      constraints: [],
      configuration: gridConfiguration(YEAR),
    });
    const canonicalBlocked = new Set(
      violations
        .filter((v) => v.kind === "teacher_missing" || v.kind === "weekly_hours_not_representable")
        .map((v) => v.refs.classId)
        .filter((id): id is string => typeof id === "string"),
    );
    const summaryBlocked = new Set(
      summary.perClass.filter((c) => c.hasProgram && !c.ready).map((c) => c.classId),
    );
    expect(summaryBlocked).toEqual(canonicalBlocked);
  });

  it("B. a requirement without a valid teacher blocks exactly its class and counts as a missing teacher", () => {
    const summary = timetablePreparationSummary({
      classes: CLASSES,
      assignments: [
        { classId: "cls-a", subjectId: "sub-ar", teacherId: null, weeklyHours: 5, consecutivePeriods: 1, requiredRoomType: null },
        { classId: "cls-a", subjectId: "sub-math", teacherId: "per-ghost", weeklyHours: 4, consecutivePeriods: 1, requiredRoomType: null },
      ],
      subjects: SUBJECTS,
      teachers: TEACHERS,
      rooms: ROOMS,
      configuration: gridConfiguration(YEAR),
    });

    expect(summary.classesWithProgram).toBe(1);
    expect(summary.classesReady).toBe(0);
    expect(summary.assignmentsMissingTeacher).toBe(2);
    const clsA = summary.perClass.find((c) => c.classId === "cls-a");
    expect(clsA?.hasProgram).toBe(true);
    expect(clsA?.ready).toBe(false);
  });

  it("C1. hours not representable on the configured grid block the class", () => {
    const summary = timetablePreparationSummary({
      classes: CLASSES,
      assignments: [
        // 1.5 h on a 60-min grid → 1.5 periods — not representable.
        { classId: "cls-a", subjectId: "sub-ar", teacherId: "per-1", weeklyHours: 1.5, consecutivePeriods: 1, requiredRoomType: null },
      ],
      subjects: SUBJECTS,
      teachers: TEACHERS,
      rooms: ROOMS,
      configuration: gridConfiguration(YEAR),
    });

    expect(summary.assignmentsHoursNotRepresentable).toBe(1);
    expect(summary.classesReady).toBe(0);
    expect(summary.perClass.find((c) => c.classId === "cls-a")?.hasProgram).toBe(true);
  });

  it("C2. with NO configuration the representability axis is skipped (never fabricated) and configurationMissing is reported", () => {
    const summary = timetablePreparationSummary({
      classes: CLASSES,
      assignments: [
        { classId: "cls-a", subjectId: "sub-ar", teacherId: "per-1", weeklyHours: 1.5, consecutivePeriods: 1, requiredRoomType: null },
      ],
      subjects: SUBJECTS,
      teachers: TEACHERS,
      rooms: ROOMS,
      configuration: null,
    });

    expect(summary.configurationMissing).toBe(true);
    expect(summary.assignmentsHoursNotRepresentable).toBe(0);
    // The grid is unknown — the class stays ready on the setup axes
    // (program + teacher); the generation path itself refuses a missing
    // configuration before any placement.
    expect(summary.classesReady).toBe(1);
  });

  it("D. zero requirements → curriculumMissing; zero active rooms → roomsMissing; inactive rooms never count", () => {
    const summary = timetablePreparationSummary({
      classes: CLASSES,
      assignments: [],
      subjects: SUBJECTS,
      teachers: TEACHERS,
      rooms: [room("room-off", false)],
      configuration: gridConfiguration(YEAR),
    });

    expect(summary.classesTotal).toBe(2);
    expect(summary.classesWithProgram).toBe(0);
    expect(summary.classesReady).toBe(0);
    expect(summary.curriculumMissing).toBe(true);
    expect(summary.roomsMissing).toBe(true);
    expect(summary.activeRooms).toBe(0);
  });

  it("the class name falls back to the code when the name is empty (the clerk never sees a raw id)", () => {
    const summary = timetablePreparationSummary({
      classes: [
        { id: "cls-x", code: "CLS-3AM-C", name: "", capacity: 20, enrolledCount: 10 },
      ],
      assignments: [
        { classId: "cls-x", subjectId: "sub-ar", teacherId: "per-1", weeklyHours: 3, consecutivePeriods: 1, requiredRoomType: null },
      ],
      subjects: SUBJECTS,
      teachers: TEACHERS,
      rooms: ROOMS,
      configuration: gridConfiguration(YEAR),
    });
    expect(summary.perClass[0].className).toBe("CLS-3AM-C");
    expect(summary.perClass[0].ready).toBe(true);
  });
});
