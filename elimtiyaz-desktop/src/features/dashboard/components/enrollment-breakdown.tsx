import type { Demographics } from "../tabs/types";
import { InfoTip } from "./analytics/info-tip";

export function medianAgeGroup(groups: Demographics["age"]) {
  const known = groups.filter(g => !/non renseign|inconnu|unknown/i.test(g.label));
  const total = known.reduce((sum, g) => sum + g.count, 0);
  let cumulative = 0;
  for (const group of known) {
    cumulative += group.count;
    if (total && cumulative * 2 >= total) return group.label;
  }
  return "—";
}

export function EnrollmentBreakdown({ data, expanded = false }: { data: Demographics; expanded?: boolean }) {
  const total = data.gender.reduce((sum, row) => sum + row.count, 0);
  return (
    <details open={expanded} className="mb-3 rounded-xl bg-surface-panel px-4 py-3 text-sm">
      <summary className="cursor-pointer font-semibold">Répartition des élèves · effectif actuel</summary>
      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">Élèves <strong>{total}</strong><InfoTip tip="overview.students" /></span>
        <span>Niveaux représentés <strong>{data.grade.filter(row => row.count > 0).length}</strong></span>
        <span className="inline-flex items-center gap-1">Tranche d’âge médiane <strong>{medianAgeGroup(data.age)}</strong><InfoTip tip="overview.medianAge" /></span>
      </div>
      <div className="enrollment-groups mt-3 grid gap-4">
        {([["Niveau", data.grade], ["Âge", data.age], ["Sexe", data.gender]] as const).map(([title, rows]) => (
          <section key={title} className="min-w-0">
            <h3 className="mb-2 font-semibold">{title}</h3>
            {!rows.some(row => row.count > 0) && <p className="text-xs text-muted-foreground">Aucune donnée</p>}
            <div className="enrollment-bars">
              {rows.filter(row => row.count > 0).map(row => (
                <div key={row.label} className="mb-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="[overflow-wrap:anywhere]">{row.label}</span>
                    <span className="shrink-0 tabular-nums">{row.count} · {row.percent} %</span>
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-primary" style={{ width: row.percent + "%" }} />
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </details>
  );
}
