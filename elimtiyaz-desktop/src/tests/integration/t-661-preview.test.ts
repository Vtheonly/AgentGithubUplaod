import { expect, it } from "vitest";
import { previewVersion } from "../../infrastructure/excel/import-engine/preview-version";
import { checkEtatLayout } from "../../infrastructure/excel/import-engine/etat-preflight";

it("invalidates a reviewed snapshot for edits, additions, removals and a different account", async () => {
  const scope = ["school","user"];
  const a = { id: "a", amount: 100 };
  const b = { id: "b", amount: 100 };
  const before = await previewVersion(scope, [a, b]);
  expect(await previewVersion(scope, [b, a])).toBe(before);
  for (const rows of [[a], [a, b, { ...b, id: "c" }], [a, { ...b, amount: 101 }]]) {
    expect(await previewVersion(scope, rows)).not.toBe(before);
  }
  expect(await previewVersion(["school","other"], [a,b])).not.toBe(before);
});

it("guards both grids at rollover and rejects a displaced payment column", () => {
  const headers = Array<string>(19).fill("");
  headers[3] = "NEM";
  headers[11] = "DEVIS ANNUEL";
  const check = (date: Date) => checkEtatLayout("ETAT 20262027", headers, date);
  for (const v of ["V1", "V2"]) {
    headers[18] = v;
    headers[5] = v === "V1" ? "" : "NOM";
    check(new Date(2027, 7, 31));
    expect(() => check(new Date(2027, 8, 1))).toThrow(/période/);
  }
  headers.unshift("");
  expect(() => check(new Date(2026, 10, 1))).toThrow(/Colonnes/);
});
