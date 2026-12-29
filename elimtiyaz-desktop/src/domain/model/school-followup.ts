// Header-only transcription of Excel/متابعة تمدرس التلاميذ.xlsx.
// No roster data. Source spellings are preserved separately from directory names.
import type { AcademicClass, Subject } from "./academic";
import { trackLabelFr } from "./filiere";

export const indicators = [
  ["Diagnostic", "تقويم تشخيصي"],
  ["Cahier", "الكراس"],
  ["Participation", "المشاركة"],
  ["Devoirs (?)", "الوجبات"],
  ["Comportement", "السلوك"],
  ["Interrogations écrites", "الاستجوبات الكتابية"],
  ["Interrogations orales", "الاستجوبات الشفاهية"],
  ["Absences", "الغيابات"],
] as const;

export const disciplines = {
  AR: ["Arabe", "اللغة العربية", "عربية"],
  MAT: ["Mathématiques", "الرياضيات", "رياضيات"],
  TEC: ["Technologie", "التكنولوجيا", "تكنولوجيا"],
  PHY: ["Physique", "الفيزياء", "فيزياء"],
  SN: ["Sciences naturelles", "العلوم الطبيعية", "علوم طبيعية"],
  FR: ["Français", "اللغة الفرنسية", "فرنسية"],
  ANG: ["Anglais", "اللغة الإنجليزية", "انجليزية"],
  HG: ["Histoire et géographie", "التاريخ والجغرافيا", "تا / ج"],
  ISL: ["Éducation islamique", "التربية الإسلامية", "ت اسلا"],
  PHI: ["Philosophie", "الفلسفة", "فلسفة"],
  CPT: ["Comptabilité", "المحاسبة", "محاسبة"],
  MGT: ["Management", "المناجمنت", "مناجمنت"],
  DRT: ["Droit", "القانون", "القانون"],
  ESP: ["Espagnol", "اللغة الإسبانية", "اسباية"],
} as const;
export type Discipline = keyof typeof disciplines;

const science: Discipline[] = ["AR","MAT","TEC","PHY","SN","FR","ANG","HG","ISL"];
const standard = science.filter(d => d !== "TEC");
const terminal: Discipline[] = [...standard,"PHI"];
const technical: Discipline[] = [...science.slice(0,7),"PHI","HG","ISL"];
const languages: Discipline[] = ["AR","FR","ANG","ESP","HG","MAT","ISL"];
const management: Discipline[] = ["AR","MAT","CPT","MGT","DRT","FR","ANG","HG","ISL"];

function profile(sheet: string, row: number, section: string, stream: string,
  subjects: Discipline[], specialty = "", warning = "") {
  const grade = (["1ere_annee","2eme_annee","3eme_annee"] as const)[Number(section[0])-1];
  const label = [section, trackLabelFr(stream), specialty && trackLabelFr(specialty)].filter(Boolean).join(" · ");
  return {sheet, row, section, grade, stream, specialty, subjects, label, warning};
}

export const schoolTemplates = [
  ...[3,37,72,107,142].map((r,i) => profile("جع مشترك",r,"1ع"+(i+1),"tronc_commun_sciences",science)),
  profile("جع مشترك",176,"1آ1","tronc_commun_lettres",standard),
  profile("الرياضات",3,"2 رياضي1","mathematiques",standard),
  profile("الرياضات",36,"2 رياضي2","mathematiques",standard),
  profile("الرياضات",72,"3 رياضي","mathematiques",terminal),
  ...[2,38,73,109].map((r,i) => profile("تقني رياضي",r,i<2?"2 ت رياضي":"3 ت رياضي",
    "technique_mathematique", i<2?science:technical, i%2?"genie_civil":"genie_mecanique")),
  profile("علوم تجريبية",3,"2 علوم1","sciences_experimentales",standard),
  profile("علوم تجريبية",45,"3 علوم1","sciences_experimentales",terminal),
  profile("تسيير واقتصاد",3,"2 ت إ","gestion_economie",management),
  profile("تسيير واقتصاد",37,"3 ت إ","gestion_economie",technical,"",
    "Programme à vérifier : le classeur reprend les matières de 3e technique mathématique."),
  profile("لغات اجنبية",3,"3 لغات","langues_etrangeres",[...languages,"PHI"]),
  profile("لغات اجنبية",35,"2 لغات","langues_etrangeres",languages),
];

export function templateFor(cls: Pick<AcademicClass,"gradeCode"|"filiereCode"|"specialiteCode"|"section">) {
  const matches = schoolTemplates.filter(p => p.grade === cls.gradeCode &&
    p.stream === cls.filiereCode && p.specialty === (cls.specialiteCode || ""));
  // Parallel sections use the same programme. Never guess between specialities.
  return matches.find(p => p.section === cls.section) ?? matches[0];
}

function normalize(label: string) {
  return label.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
}

export function matchesDiscipline(subject: Pick<Subject,"name"|"nameAr">, code: Discipline) {
  const labels = disciplines[code].map(normalize);
  return [subject.name,subject.nameAr].some(n => n && labels.includes(normalize(n)));
}

// Display wording is distinct from the exact workbook spellings used for parity.
const arabicIndicators = ["التقويم التشخيصي","الكراس","المشاركة","الواجبات","السلوك","الاختبارات الكتابية","الاختبارات الشفهية","الغيابات"];

export function indicatorNames(ar: boolean) {
  return indicators.map(([fr],i) => ar ? arabicIndicators[i] : i===3 ? "Devoirs" : fr);
}

export function courseLabel(course: Pick<Subject,"name"|"nameAr">, ar:boolean) {
  if (!ar) return course.name;
  if (course.nameAr) return course.nameAr;
  const alias = (Object.keys(disciplines) as Discipline[]).find(d => matchesDiscipline(course,d));
  return alias ? disciplines[alias][1] : course.name;
}
