import { it, expect } from "vitest";
import { classClosures } from "../../domain/calc/timetable/class-closures";
import { algerianDefaultConfiguration } from "../../domain/calc/timetable/algerian-profile";
import { timetableAcademicInputs } from "../../domain/calc/timetable/academic-inputs";
import { createGreedySolver } from "../../domain/calc/timetable/solver/greedy-solver";
import type { Room, RoomType, TimetableConstraint } from "../../domain/model/timetable";

const config = algerianDefaultConfiguration("school", "year");
const fourth = ["4AM-A", "4AM-B"];
const classes = [...fourth, "3AM-A"].map(id => ({ id, name: id, code: id, capacity: 30, enrolledCount: 24 }));
const rules = [
  ...classClosures(config, fourth, "tuesday", "afternoon", []).rows,
  ...classClosures(config, fourth, "thursday", "day", []).rows,
].map(({ classId, day, periodIndex }, i): TimetableConstraint => ({
  id: String(i), academicYearId: "year", tenantId: "school", scope: "class", entityId: classId,
  kind: periodIndex == null ? "free_day" : "unavailable_period", severity: "hard",
  params: { day, periodIndex }, isActive: true, createdAt: "", updatedAt: "",
}));

it("expands the chosen grade once and treats a lesson crossing noon as occupied", () => {
  expect(rules.length).toBe(6);
  expect(classClosures(config, fourth, "tuesday", "afternoon", rules).rows.length).toBe(0);
  expect(classClosures(config, fourth, "thursday", "morning", rules).rows.length).toBe(0);
  expect(classClosures(config, ["3AM-A"], "tuesday", "afternoon", rules).rows.length).toBe(2);
  expect(classClosures(config, fourth, "monday", "noon", []).rows.map(r => r.periodIndex)).toEqual([4, 4]);
  expect(classClosures(config, fourth, "friday", "day", []).rows.length).toBe(0);
});

const room = (id: string, roomType: RoomType): Room => ({
  id, name: id, code: id, tenantId: "school", roomType, capacity: 30, isActive: true,
  notes: null, floorLabel: null, building: null, createdAt: "", updatedAt: "",
});
const problem = {
  configuration: config, constraints: rules,
  rooms: [room("A", "classroom"), room("L", "science_lab"), room("G", "sports")],
  ...timetableAcademicInputs({
    classes,
    subjects: ["math", "science", "sport"].map(id => ({ id, name: id })),
    teachers: ["T1", "T2", "T3", "T4"].map(id => ({ id, name: id })),
    assignments: classes.flatMap(({ id: classId }) => [
      { classId, subjectId: "math", teacherId: classId === "4AM-A" ? "T1" : "T2", weeklyHours: 5 },
      { classId, subjectId: "science", teacherId: "T3", weeklyHours: 2, requiredRoomType: "science_lab", consecutivePeriods: 2 },
      { classId, subjectId: "sport", teacherId: "T4", weeklyHours: 2, requiredRoomType: "sports" },
    ]),
  }),
};

it("schedules all three classes together with one teacher exception and shared facilities", () => {
  const result = createGreedySolver().solve(problem);
  expect(result.entries.length).toBe(27);
  expect(result.statistics.hardViolationCount).toBe(0);
  const occupied = new Set<string>();
  for (const e of result.entries) {
    if (fourth.includes(e.classId)) {
      expect(e.day === "thursday" || (e.day === "tuesday" && e.periodIndex >= 5)).toBe(false);
    }
    if (e.subjectId === "math") expect(e.teacherId).toBe(e.classId === "4AM-A" ? "T1" : "T2");
    expect(e.roomId).toBe(e.subjectId === "science" ? "L" : e.subjectId === "sport" ? "G" : "A");
    for (const key of ["classId", "teacherId", "roomId"] as const) {
      const slot = [key, e[key], e.day, e.periodIndex].join("|");
      expect(occupied.has(slot)).toBe(false);
      occupied.add(slot);
    }
  }
});

it("leaves PE unplaced when the gym is closed all week", () => {
  const closed = config.schoolDays.map(day => ({
    ...rules[0], scope: "room" as const, entityId: "G", kind: "free_day" as const, params: { day },
  }));
  const result = createGreedySolver().solve({ ...problem, constraints: [...rules, ...closed] });
  expect(result.entries.some(e => e.subjectId === "sport")).toBe(false);
  expect(result.unplaced.length > 0).toBe(true);
});
