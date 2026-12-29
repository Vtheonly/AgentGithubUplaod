// @vitest-environment node
import { expect, it } from "vitest";
import "fake-indexeddb/auto";
import ExcelJS from "exceljs";
import { existsSync } from "node:fs";
import { schoolTemplates, disciplines, indicators, templateFor } from "../../../domain/model/school-followup";
import { getFilieresForGrade, getSpecialitesForFiliere } from "../../../domain/model/filiere";
import { openRegister } from "../../../infrastructure/storage/followup-store";
import { exportFollowup } from "../../../infrastructure/excel/school-followup";
import { buildRegister, cellKey } from "../../../domain/calc/academics/followup";

const source = "../Excel/متابعة تمدرس التلاميذ.xlsx";
it.skipIf(!existsSync(source))("matches all header blocks in the original without reading pupil identities", async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(source);
  expect(wb.worksheets).toHaveLength(8);
  let blocks = 0;
  for (const sheet of wb.worksheets) sheet.eachRow(row => {
    if (!row.getCell(1).isMerged || row.getCell(1).master === row.getCell(1)) {
      if (row.getCell(1).text.startsWith("الشعبة")) blocks++;
    }
  });
  expect(blocks).toBe(19);
  expect(schoolTemplates).toHaveLength(blocks);
  for (const p of schoolTemplates) {
    const sheet = wb.getWorksheet(p.sheet)!;
    expect(sheet.getCell(p.row,1).text.trim().endsWith(p.section)).toBe(true);
    const headers = sheet.getRow(p.row+4);
    const expected = p.subjects.map(d => disciplines[d][2]);
    const columns: string[] = [];
    headers.eachCell((c,i) => { if (i > 2 && !c.isMerged && c.text.trim()) columns.push(c.text.trim()); });
    expect(columns).toEqual([...Array(8).fill(expected).flat(),...Array(3).fill([...expected,"معدل الفصلي"]).flat()]);
    const labels = new Set<string>();
    for (const i of [2,3]) sheet.getRow(p.row+i).eachCell(c => labels.add(c.text.trim()));
    for (const [,label] of indicators) expect(labels.has(label)).toBe(true);
    expect(labels.has("الملاحظات")).toBe(true);
  }
},30000);

it("uses grade and specialty, never the ambiguous section label alone", () => {
  for (const p of schoolTemplates) {
    expect(getFilieresForGrade(p.grade).some(f=>f.code===p.stream)).toBe(true);
    if (p.specialty) expect(getSpecialitesForFiliere(p.stream).some(f=>f.code===p.specialty)).toBe(true);
    expect(templateFor({gradeCode:p.grade,filiereCode:p.stream,specialiteCode:p.specialty,section:p.section})).toBe(p);
  }
  expect(templateFor({gradeCode:"2eme_annee",filiereCode:"technique_mathematique",section:"2 ت رياضي"})).toBeUndefined();
  expect(schoolTemplates.filter(p => p.warning).map(p=>p.section)).toEqual(["3 ت إ"]);
});

it("isolates private drafts, rejects stale writes, reopens and clears", async () => {
  const scope = ["school","user","year","class"];
  const a = await openRegister(scope);
  const b = await openRegister(scope);
  await a.write("k","","A");
  await expect(b.write("k","","B")).rejects.toThrow();
  a.close();
  expect(await b.read()).toEqual({k:"A"});
  for (let i=0;i<scope.length;i++) {
    const other = await openRegister(scope.map((s,j)=>i===j?"other":s));
    expect(await other.read()).toEqual({});
    other.close();
  }
  await b.write("k","A","");
  expect(await b.read()).toEqual({});
  b.close();
});

it("exports RTL, all subjects and terms, preserving zeros and excluding other years", async () => {
  const args = [
    {tenantId:"demo",id:"c",name:"2 AS",academicYear:"2026"},
    [{id:"s",classId:"c",tenantId:"demo",firstName:"Test",lastName:"A",code:"01"}],
    ["a","b"].map(subjectId=>({classId:"c",subjectId,weeklyHours:3,teacherName:"Prof"})),
    ["a","b"].map(id=>({tenantId:"demo",id,name:id,code:id,coefficient:1})),[],
    [0,12,20].map((subjectAverage,i)=>({studentId:"s",subjectId:i?"b":"a",term:"T1",
      classId:"c",academicYear:i===2?"2025":"2026",subjectAverage,coefficient:i?2:1})),
  ] as unknown as Parameters<typeof buildRegister>;
  const register = buildRegister(...args);
  const bytes = await exportFollowup(register,{[cellKey("s","b",7)]:"2",[cellKey("s")]:"=texte"});
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.buffer as ArrayBuffer);
  const ws = wb.worksheets[0];
  expect(ws.views[0].rightToLeft).toBe(true);
  expect(ws.getCell("C2").text).toBe("التقويم التشخيصي");
  const french = new ExcelJS.Workbook();
  const fr = await exportFollowup(register,{},false);
  await french.xlsx.load(fr.buffer as ArrayBuffer);
  expect(french.worksheets[0].views[0].rightToLeft).toBeFalsy();
  expect(french.worksheets[0].getCell("C2").text).toBe("Diagnostic");
  expect(ws.getRow(4).getCell(18).text).toBe("2");
  expect([19,20,21,24,27,28].map(n=>ws.getCell(4,n).value)).toEqual([0,12,8,null,null,"=texte"]);
  expect(wb.worksheets[1].getCell("D2").text).toBe("Prof");
});
