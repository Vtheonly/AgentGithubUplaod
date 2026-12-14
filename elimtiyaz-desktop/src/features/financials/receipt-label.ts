/** Keep internal workbook identities searchable without printing UUIDs in the grid. */
export function receiptLabel(reference: string | null | undefined): string {
  if (!reference?.startsWith("IMP-")) return reference || "—";
  const field = reference.slice(reference.lastIndexOf("-") + 1);
  const labels: Record<string, string> = {
    FI: "Inscription", SEPTEMBRE: "Septembre", DECEMBRE: "Décembre", MARS: "Mars",
    REGLEMENTS_DETTES: "Règlement de dette", RATRAPAGE: "Rattrapage",
    T1: "Tranche 1", T2: "Tranche 2", T3: "Tranche 3",
    V2: "Versement 2", V2_ALT: "Versement 2 bis", V3: "Versement 3",
  };
  return Object.hasOwn(labels, field) ? "Excel · " + labels[field] : "Reçu importé";
}
