// ============================================================================
// FILE: src/tests/domain/model/t-sched118-generation-failure-reader.test.ts
// ============================================================================
/**
 * SCHED-118 (Session-68, the Session-64 lane's "persistent structured
 * issue/correction surface" increment) — the pure presentation reader of
 * the canonical generation-refusal messages.
 *
 * The pinned contract:
 *   A. GATE-1 SHAPE — `feasibilityErrorMessage` output (headline line +
 *      numbered reason lines) splits into the headline (trailing « : »
 *      trimmed) + the reasons with their « N. » prefixes stripped.
 *   B. GATE-2 SHAPE — the repositories' bounded-search exhaustion message
 *      (long headline + numbered unplaced/conflict lines) splits the same
 *      way; the reason texts stay VERBATIM (the canonical wording is the
 *      owner contract — the reader never rewrites a reason).
 *   C. GATE-3 SHAPE — `persistedValidationError` output splits the same
 *      way.
 *   D. SINGLE-LINE FALLBACK — a non-canonical one-line refusal is kept as
 *      the one reason under the generic « Génération refusée » headline
 *      (never dropped, never guessed).
 *   E. EMPTY — an empty message yields the generic headline + no reasons.
 *   F. NON-NUMBERED CONTINUATION LINES survive as reasons (no drop).
 *
 * Run:
 *   npx vitest run src/tests/domain/model/t-sched118-generation-failure-reader.test.ts
 */

import { describe, it, expect } from "vitest";
import { readGenerationFailure } from "../../../domain/model/timetable";

describe("SCHED-118 — readGenerationFailure (the canonical refusal-message reader)", () => {
  it("A. splits a Gate-1 feasibility refusal into headline + numbered reasons", () => {
    const message = [
      "Génération impossible — les contraintes sont mathématiquement irréalisables :",
      "1. Mathématiques — 4AM A : la demande hebdomadaire (5 périodes) dépasse les créneaux disponibles (3).",
      "2. Sciences physiques — 4AM B : aucune salle du type requis (Labo sciences) n'est configurée.",
    ].join("\n");
    expect(readGenerationFailure(message)).toEqual({
      headline:
        "Génération impossible — les contraintes sont mathématiquement irréalisables",
      reasons: [
        "Mathématiques — 4AM A : la demande hebdomadaire (5 périodes) dépasse les créneaux disponibles (3).",
        "Sciences physiques — 4AM B : aucune salle du type requis (Labo sciences) n'est configurée.",
      ],
    });
  });

  it("B. splits a Gate-2 bounded-search exhaustion refusal, reasons verbatim", () => {
    const message = [
      "Génération incomplète — aucune impossibilité mathématique n'a été détectée par l'analyse préalable, mais le solveur n'a pas réussi à produire un emploi du temps complet et sans conflit (limite de la recherche déterministe, pas une preuve d'impossibilité). Essayez un périmètre plus réduit (une seule classe) ou allégez volumes horaires et indisponibilités :",
      "1. Arabe — 3AM A : aucun créneau libre compatible avec l'enseignant Sarah Amrani.",
      "2. [Conflit] Deux cours occupent la salle S-101 sur le même créneau.",
    ].join("\n");
    const report = readGenerationFailure(message);
    expect(report.headline).toBe(
      "Génération incomplète — aucune impossibilité mathématique n'a été détectée par l'analyse préalable, mais le solveur n'a pas réussi à produire un emploi du temps complet et sans conflit (limite de la recherche déterministe, pas une preuve d'impossibilité). Essayez un périmètre plus réduit (une seule classe) ou allégez volumes horaires et indisponibilités",
    );
    expect(report.reasons).toEqual([
      "Arabe — 3AM A : aucun créneau libre compatible avec l'enseignant Sarah Amrani.",
      "[Conflit] Deux cours occupent la salle S-101 sur le même créneau.",
    ]);
  });

  it("C. splits a Gate-3 persisted-validation refusal", () => {
    const message = [
      "Génération annulée — la validation indépendante des lignes persistées a échoué :",
      "1. Validation indépendante : 42 lignes persistées pour 45 attendues.",
    ].join("\n");
    expect(readGenerationFailure(message)).toEqual({
      headline:
        "Génération annulée — la validation indépendante des lignes persistées a échoué",
      reasons: [
        "Validation indépendante : 42 lignes persistées pour 45 attendues.",
      ],
    });
  });

  it("D. keeps a single-line refusal as the one reason under the generic headline", () => {
    expect(readGenerationFailure("Erreur réseau pendant la génération.")).toEqual({
      headline: "Génération refusée",
      reasons: ["Erreur réseau pendant la génération."],
    });
  });

  it("E. returns the empty report for an empty message", () => {
    expect(readGenerationFailure("")).toEqual({
      headline: "Génération refusée",
      reasons: [],
    });
    expect(readGenerationFailure("\n  \n")).toEqual({
      headline: "Génération refusée",
      reasons: [],
    });
  });

  it("F. keeps non-numbered continuation lines as reasons (nothing dropped)", () => {
    const message = [
      "Génération impossible — les contraintes sont mathématiquement irréalisables :",
      "1. Mathématiques — 4AM A : dépassement de capacité.",
      "une ligne de continuation sans numéro",
    ].join("\n");
    const report = readGenerationFailure(message);
    expect(report.reasons).toEqual([
      "Mathématiques — 4AM A : dépassement de capacité.",
      "une ligne de continuation sans numéro",
    ]);
  });
});
