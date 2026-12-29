import ExcelJS from "exceljs";
import { cellKey, terms, type SchoolRegister } from "../../domain/calc/academics/followup";
import { indicators, indicatorNames, courseLabel } from "../../domain/model/school-followup";
import { trackLabelFr, findFiliere, findSpecialite } from "../../domain/model/filiere";

export async function exportFollowup({cls, rows, courses, missing}: SchoolRegister, data: Record<string,string>, ar = true) {
  if (missing || !courses.length) throw new Error("Répertoire incomplet");
  const book = new ExcelJS.Workbook();
  const title = [cls.name, cls.academicYear, cls.filiereCode && (ar ? findFiliere(cls.filiereCode)?.labelAr : trackLabelFr(cls.filiereCode)),
    cls.specialiteCode && (ar ? findSpecialite(cls.specialiteCode)?.labelAr : trackLabelFr(cls.specialiteCode))].filter(Boolean).join(" · ");
  const sheet = book.addWorksheet(ar ? "متابعة التمدرس" : "Suivi annuel", {
    views: [{ rightToLeft:ar, state:"frozen", xSplit:2, ySplit:3 }],
  });
  const labels = courses.map(c => courseLabel(c,ar));
  sheet.addRow([title]);
  sheet.addRow(ar ? ["الرقم","الاسم واللقب"] : ["N°","Élève"]);
  sheet.addRow(["",""]);
  let col = 3;
  function group(name: string, columns: string[]) {
    if (columns.length > 1) sheet.mergeCells(2,col,2,col+columns.length-1);
    sheet.getCell(2,col).value = name;
    for (const label of columns) sheet.getCell(3,col++).value = label;
  }
  for (const label of indicatorNames(ar)) group(label,labels);
  terms.forEach((_,i) => group(ar ? ["الفصل الأول","الفصل الثاني","الفصل الثالث"][i] : "Trimestre "+(i+1),
    [...labels,ar ? "المعدل الفصلي" : "Moyenne"]));
  group(ar ? "الملاحظات" : "Observations",[""]);
  sheet.mergeCells(1,1,1,Math.min(7,col-1));
  rows.forEach((s,i) => sheet.addRow([i+1,s.name+" · "+s.code,
    ...indicators.flatMap((_,k) => courses.map(c => data[cellKey(s.id,c.id,k)] ?? null)),
    ...s.results.flatMap(r => [...courses.map(c => r.marks.get(c.id) ?? null),r.average]),
    data[cellKey(s.id)] ?? null]));
  const info = book.addWorksheet(ar ? "المواد" : "Matières",{views:[{rightToLeft:ar}]});
  info.addRow(ar ? ["المادة","الاسم الفرنسي","الرمز","الأستاذ","ساعات الأسبوع","المعامل"] : ["Matière","Nom arabe","Code","Enseignant de la classe","Heures / semaine","Coefficient actuel"]);
  courses.forEach(c => info.addRow([courseLabel(c,ar),ar ? c.name : c.nameAr,c.code,c.teacher,c.hours,c.coefficient]));
  for (const ws of [sheet,info]) {
    ws.columns.forEach((column,i) => {
      column.width = ws === info ? 26 : i === 0 ? 7 : i === 1 || i === col-2 ? 38 : 21;
    });
    ws.eachRow((row,r) => {
      const header = r <= (ws === info ? 1 : 3);
      row.eachCell({includeEmpty:true}, cell => {
        cell.alignment = {vertical:"middle",horizontal:"center",wrapText:true};
        if (header || r%2 === 0) cell.fill = {type:"pattern",pattern:"solid",
          fgColor:{argb:header ? (r===2?"FF126E74":"FF173451") : "FFEFF5FA"}};
        if (header) cell.font = {bold:true,color:{argb:"FFFFFFFF"}};
      });
      if (header) row.height = r===3 ? 54 : 39;
    });
  }
  return new Uint8Array(await book.xlsx.writeBuffer());
}
