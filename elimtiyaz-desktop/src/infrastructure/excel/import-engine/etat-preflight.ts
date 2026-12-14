import { etatAcademicPeriodAnchors } from "./etat-identity";

export function checkCurrentPeriod(date: Date): string {
  const [first, , last] = etatAcademicPeriodAnchors(date);
  return `${first.slice(0, 4)}–${last.slice(0, 4)}`;
}

/** Clerk imports use positional ETAT columns, including a supported blank F header. */
export function checkEtatLayout(sheet: string, headers: readonly string[], now = new Date(), inspectPast = false): string {
  const at = (i: number) => String(headers[i] ?? "").trim().toUpperCase();
  if (at(3) !== "NEM" || at(11) !== "DEVIS ANNUEL" || !["V1", "V2"].includes(at(18))
      || (at(5) && at(5) !== "NOM")) {
    throw new Error("Colonnes ETAT incompatibles. Vérifiez NEM (D), le nom (F), le devis annuel (L) et V1 ou V2 (S).");
  }
  return checkEtatPeriod(sheet, now, inspectPast);
}

/** Period safety is independent of the optional clerk-specific layout check. */
export function checkEtatPeriod(sheet: string, now: Date, inspectPast: boolean): string {
  const [start, end] = checkCurrentPeriod(now).split("–");
  const pair = sheet.match(/(?:^|\D)((?:19|20)\d{2})[\s/–_-]*((?:19|20)\d{2})(?!\d)/);
  const years = sheet.match(/(?:19|20)\d{2}/g) ?? [];
  if (!pair || years.length !== 2 || Number(pair[2]) !== Number(pair[1]) + 1) {
    throw new Error("L’année de la feuille ETAT doit indiquer deux années consécutives.");
  }
  if (inspectPast && Number(pair[1]) < Number(start)) return `${pair[1]}–${pair[2]}`;
  if (years[0] !== start || years[1] !== end) {
    throw new Error(`L’année de la feuille ETAT doit correspondre à la période d’import ${start}–${end}. Vérifiez le classeur avant de continuer.`);
  }
  return `${start}–${end}`;
}

/**
 * T-660: validate an explicitly requested HISTORICAL period. The caller has
 * already shown the clerk the read-only preview and collected a confirmation;
 * this function refuses anything that is not exactly the requested past
 * period. A current or future sheet never enters the historical lane.
 */
export function checkHistoricalEtatPeriod(
  sheet: string,
  headers: readonly string[],
  now: Date,
  requested: string,
): string {
  const current = checkCurrentPeriod(now);
  const selected = checkEtatLayout(sheet, headers, now, true);
  if (selected === current) {
    throw new Error("La période demandée est la période courante. Utilisez l’import normal.");
  }
  if (selected !== requested) {
    throw new Error(`La période du classeur (${selected}) ne correspond pas à la période historique confirmée (${requested}).`);
  }
  return selected;
}

/** The anchor date inside an ETAT period — its 1 September, UTC. */
export function etatPeriodAnchorDate(period: string): Date {
  const startYear = Number(period.slice(0, 4));
  if (!Number.isInteger(startYear) || startYear < 1900 || startYear > 2200) {
    throw new Error("Période historique invalide.");
  }
  return new Date(Date.UTC(startYear, 8, 1, 0, 0, 0));
}

/** Use the very same resolver as the installment writer. Read sequentially so
 * the first lookup populates the repository's window cache before the others. */
export async function checkedEtatYear(
  resolve: (due: string) => Promise<string | null>,
  now = new Date(),
): Promise<string> {
  const ids = new Set<string | null>();
  for (const due of etatAcademicPeriodAnchors(now)) ids.add(await resolve(due));
  const [year] = ids;
  if (ids.size !== 1 || !year) {
    throw new Error("L’année scolaire doit couvrir les trois tranches. Vérifiez les dates dans les paramètres.");
  }
  return year;
}
