/**
 * T-660 — the explicitly confirmed historical ETAT lane.
 *
 * The old checkEtat bypass is fixed: a historical sheet is inspection-only
 * unless the caller passes the EXACT confirmed past period. This suite pins
 * the guard's three refusals (current period, mismatched period, malformed
 * period) and the one accepted shape.
 */
import { describe, expect, it } from "vitest";
import {
  checkHistoricalEtatPeriod,
  checkEtatPeriod,
  etatPeriodAnchorDate,
} from "../../infrastructure/excel/import-engine/etat-preflight";

const HEADERS = [
  "", "INFOS ", "E-MAIL", "NEM", "TUTEUR ", "", "niveau", "CLASSE ", "OPTION ",
  "REMISE", "JUSTIFICATION ", "DEVIS ANNUEL", "REMBOURCEMENT ", "DETTES ",
  "REGLEMENTS DETTES ", "TOTAL VERSEMENTS", "TOTAL*CREANCE", "FI", "V1",
];
const NOW = new Date("2026-12-14T12:00:00.000Z");

describe("T-660 historical ETAT preflight", () => {
  it("accepts exactly the confirmed past period", () => {
    expect(checkHistoricalEtatPeriod("ETAT 20252026", HEADERS, NOW, "2025–2026")).toBe("2025–2026");
  });

  it("refuses a period that differs from the confirmed one", () => {
    expect(() => checkHistoricalEtatPeriod("ETAT 20252026", HEADERS, NOW, "2024–2025"))
      .toThrow(/ne correspond pas/);
  });

  it("refuses the current period in the historical lane", () => {
    expect(() => checkHistoricalEtatPeriod("ETAT 20262027", HEADERS, NOW, "2026–2027"))
      .toThrow(/période courante/);
  });

  it("refuses a future sheet even when the caller names it", () => {
    expect(() => checkHistoricalEtatPeriod("ETAT 20272028", HEADERS, NOW, "2027–2028"))
      .toThrow(/période d’import|période courante/);
  });

  it("keeps the read-only preview behaviour for a past sheet", () => {
    expect(checkEtatPeriod("ETAT 20252026", NOW, true)).toBe("2025–2026");
    expect(() => checkEtatPeriod("ETAT 20252026", NOW, false)).toThrow(/période d’import/);
  });

  it("derives the historical anchor date from the period start year", () => {
    expect(etatPeriodAnchorDate("2025–2026").toISOString()).toBe("2025-09-01T00:00:00.000Z");
    expect(() => etatPeriodAnchorDate("not-a-year")).toThrow(/invalide/);
  });
});
