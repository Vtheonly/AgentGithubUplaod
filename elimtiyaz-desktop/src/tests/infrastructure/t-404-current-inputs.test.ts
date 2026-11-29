import { afterEach, describe, expect, it } from "vitest";
import { MockTimetableRepository } from "../../infrastructure/mock/repositories/timetable-repository";
import { store } from "../../infrastructure/mock/repositories/mock-store";
import { buildFixtureProblem } from "../../domain/calc/timetable/fixture";
import { analyzeTimetableFeasibility } from "../../domain/calc/timetable/feasibility";
import { validateTimetable } from "../../domain/calc/timetable/constraints";

const actor = { actorId: "t404-current", actorName: "Timetable staff" };
const original = { classes: store.classes, classSubjects: store.classSubjects, personnel: store.personnel, subjects: store.subjects };
afterEach(() => Object.assign(store, original));

describe("T-404/T-441 current preparation inputs", () => {
  it("generates from the same real mock academic inputs used by the UI, without a test-only problem argument", async () => {
    const year = "year-current-inputs";
    const cls = { ...store.classes[0], id: "class-current", academicYearId: year, capacity: 36, enrolledCount: 18, isActive: true };
    const person = store.personnel[0]; const subject = store.subjects[0];
    store.classes = [cls]; store.personnel = [person]; store.subjects = [subject];
    store.classSubjects = [{ ...store.classSubjects[0], id: "assignment-current", classId: cls.id, subjectId: subject.id, teacherId: person.id, teacherName: "Teacher", weeklyHours: 3, consecutivePeriods: 1, requiredRoomType: "classroom" }];
    const repo = new MockTimetableRepository();
    await repo.createRoom({ code: "CURRENT", name: "Salle courante", roomType: "classroom", capacity: 24 }, actor);
    const result = await repo.generateTimetable({ academicYearId: year }, actor);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const entries = repo.observeEntries(result.value.id).get();
      expect(entries).toHaveLength(3);
      expect(entries.every(e => e.classId === cls.id && e.teacherId === person.id)).toBe(true);
    }
  });

  it("rejects fractional hours that the configured grid cannot represent instead of rounding them into extra teaching", () => {
    const p = buildFixtureProblem();
    const problem = { ...p, requirements: [{ ...p.requirements[0], weeklyHours: 1.5 }] };
    expect(analyzeTimetableFeasibility(problem).some(i => i.kind === "weekly_hours_not_representable")).toBe(true);
    expect(validateTimetable(problem, []).some(i => i.kind === "weekly_hours_not_representable")).toBe(true);
  });

  it("names an unassigned teacher before running the solver", () => {
    const p = buildFixtureProblem();
    const problem = { ...p, requirements: [{ ...p.requirements[0], teacherId: null }] };
    const issues = analyzeTimetableFeasibility(problem);
    expect(issues.some(i => i.kind === "teacher_missing" && i.message.includes(p.requirements[0].subjectName) && i.message.includes(p.requirements[0].className))).toBe(true);
  });

  it("does not accept an empty curriculum as a successfully generated school", () => {
    const p = buildFixtureProblem();
    expect(analyzeTimetableFeasibility({ ...p, requirements: [] }).some(i => i.kind === "curriculum_missing")).toBe(true);
  });
});
