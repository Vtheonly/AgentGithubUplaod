import { etatAcademicPeriodAnchors } from "./etat-identity";

/** Clerk imports use positional ETAT columns, including a supported blank F header. */
export function checkEtatLayout(sheet: string, headers: readonly string[], now = new Date()): void {
  const at = (i: number) => String(headers[i] ?? "").trim().toUpperCase();
  if (at(3) !== "NEM" || at(11) !== "DEVIS ANNUEL" || !["V1", "V2"].includes(at(18))
      || (at(5) && at(5) !== "NOM")) {
    throw new Error("Colonnes ETAT incompatibles. Vérifiez NEM (D), le nom (F), le devis annuel (L) et V1 ou V2 (S).");
  }
  const [first, , last] = etatAcademicPeriodAnchors(now);
  const start = first.slice(0, 4);
  const end = last.slice(0, 4);
  const years = sheet.match(/(?:19|20)\d{2}/g) ?? [];
  if (years.length !== 2 || years[0] !== start || years[1] !== end) {
    throw new Error(`L’année de la feuille ETAT doit correspondre à la période d’import ${start}–${end}. Vérifiez le classeur avant de continuer.`);
  }
}
