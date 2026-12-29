import type { AcademicClass } from "../../domain/model/academic";
import { GRADE_LEVEL_LABELS_FR, type Student, PROMOTION_DECISION_LABELS_FR } from "../../domain/model/student";
import { schoolPath } from "../../domain/calc/academics/continuity";

export function StudentPath({student, cls}: {student: Student; cls?: AcademicClass | null}) {
  const years = schoolPath(student, cls);
  if (!years.length) return null;
  return <section className="my-3 min-w-0" aria-label="Parcours scolaire">
    <h3 className="mb-2 text-sm font-semibold">Parcours scolaire</h3>
    <ol className="flex flex-wrap gap-2">
      {years.map(({year,grade,section,history,expected}) =>
        <li key={year} className="min-w-40 flex-1 rounded-xl bg-muted/60 px-3 py-2 text-sm">
          <p className="font-semibold text-primary">{year}</p>
          <p>{GRADE_LEVEL_LABELS_FR[grade]}</p>
          {section && <bdi className="block break-words text-xs">{section}</bdi>}
          <p className="mt-1 text-xs text-muted-foreground">{history ?
            [PROMOTION_DECISION_LABELS_FR[history.decision], history.gpa == null ? "Moyenne indisponible" :
              history.gpa.toLocaleString("fr-FR",{minimumFractionDigits:2}) + " / 20"].join(" · ")
            : expected ? "Niveau prévu · affectation à vérifier" : "Classe affectée"}</p>
        </li>)}
    </ol>
  </section>;
}
