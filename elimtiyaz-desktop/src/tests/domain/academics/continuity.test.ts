import { describe, expect, it } from "vitest";
import type { Student } from "../../../domain/model/student";
import type { AcademicClass, Assessment, Subject } from "../../../domain/model/academic";
import { acceptsRegistration, belongsToClass, schoolPath, pupilYearClass, pupilYearMarks } from "../../../domain/calc/academics/continuity";
import { buildPromotionReviewQueue, createAcademicHistoryEntry } from "../../../domain/calc/academics/promotion";
import { buildPlacementCandidatesPool } from "../../../domain/calc/academics/class-placement";

const academicYear = "2025-2026";
const targetAcademicYear = "2026-2027";
const cls = {id:"a", tenantId:"t", gradeCode:"5ap", name:"A", isActive:true, academicYear, academicYearId:"y"} as AcademicClass;
const student = {id:"s", classId:"a", tenantId:"t", status:"active", gradeLevel:"5ap", level:"primaire", gradeYear:5} as Student;
const subjects = [{id:"m", coefficient:1, tenantId:"t", isActive:true}] as Subject[];
const mark = (n:number, year=academicYear, classId="a") => ({
  academicYear:year, studentId:"s", classId, subjectId:"m", subjectAverage:n, coefficient:1, term:"T1",
  devoir1:n, devoir2:n, examen:n, cc:null,
} as Assessment);
function candidate(assessments:Assessment[], passingThreshold?:number) {
  return buildPromotionReviewQueue({students:[student], assessments, subjects, sourceClassId:"a",
    academicYear, targetAcademicYear, passingThreshold}).candidates[0];
}
const history = createAcademicHistoryEntry(candidate([]),academicYear,"A","promoted");
const promoted = {...student,classId:null,academicHistory:[history]};
const pool = (s:Student,year=targetAcademicYear) => buildPlacementCandidatesPool({
  students:[s],targetGradeLevel:"1am",targetAcademicYear:year,existingTargetClasses:[],
});
describe("Parcours, décisions et affectation",()=>{
  it.each([[10,"promoted"],[9.99,"repeated"],[0,"repeated"]] as const)("applies the threshold at %s", (n,result)=>{
    const c = candidate([mark(n),mark(20,"2024-2025"),mark(20,academicYear,"b")]);
    expect(c.yearlyGpa).toBe(n);
    expect(c.suggestedDecision).toBe(result);
  });
  it("uses the configured threshold and rejects invalid thresholds",()=>{
    expect(candidate([mark(10)],11).suggestedDecision).toBe("repeated");
    expect(()=>candidate([],NaN)).toThrow(RangeError);
  });
  it("distinguishes an unknown mark from zero even after a council override",()=>{
    expect(history.gpa).toBeNull();
    expect(schoolPath(promoted)).toMatchObject([{year:academicYear,section:"A"},{year:targetAcademicYear,grade:"1am",expected:true}]);
    expect(pool(promoted)[0]).toMatchObject({provenance:"promoted",previousGpa:null});
  });
  it("replaces a projection with the real class and keeps past membership in the right school",()=>{
    const enrolled = {...promoted,classId:"b",gradeLevel:"1am" as const};
    const next = {...cls,id:"b",name:"B",academicYear:targetAcademicYear,gradeCode:"1am" as const};
    expect(schoolPath(enrolled,next).map(y=>y.section)).toEqual(["A","B"]);
    expect(belongsToClass(enrolled,cls)).toBe(true);
    expect(belongsToClass(enrolled,{...cls,tenantId:"other"})).toBe(false);
    expect(belongsToClass(enrolled,{...cls,academicYear:"2024-2025"})).toBe(false);
  });
  it("does not infer advancement from an adjacent grade or a stale result",()=>{
    expect(pool(student)).toEqual([]);
    expect(pool(promoted,"2027-2028")).toEqual([]);
  });
  it("respects repetition, graduation and transfer",()=>{
    for (const decision of ["repeated","graduated","transferred"] as const) {
      const s = {...student,academicHistory:[{...history,decision}]};
      expect(pool(s)).toEqual([]);
      expect(schoolPath(s,cls).map(y=>y.grade)).toEqual(decision==="repeated"?["5ap","5ap"]:["5ap"]);
    }
  });
  it("keeps one pupil and year per bulletin",()=>{
    expect(pupilYearMarks([mark(10),mark(1,targetAcademicYear),{...mark(4),studentId:"other"}],"s",academicYear)).toEqual([mark(10)]);
  });
  it("only offers active matching classes in the registration year",()=>{
    expect(acceptsRegistration(cls,"y","5ap")).toBe(true);
    expect(acceptsRegistration(cls,"next","5ap")).toBe(false);
    expect(acceptsRegistration({...cls,isActive:false},"y","5ap")).toBe(false);
    expect(acceptsRegistration(cls,"y","1am")).toBe(false);
  });
});

it("keeps the recorded teacher after a class transfer and never guesses from conflicting marks", () => {
  const original = {...cls, homeroomTeacherName: "Prof A"};
  const other = {...cls, id:"b", homeroomTeacherName: "Prof B"};
  const groups = [other, original];
  const marks = [mark(12,academicYear,"b"),mark(13)];
  expect(pupilYearClass({...promoted,classId:"b"},academicYear,groups,marks)).toBe(original);
  expect(pupilYearClass({...student,classId:null},academicYear,groups,marks)).toBeUndefined();
  expect(pupilYearClass(student,targetAcademicYear,groups,marks)).toBeUndefined();
  expect(pupilYearClass({...student,tenantId:"other"},academicYear,groups,marks)).toBeUndefined();
});
