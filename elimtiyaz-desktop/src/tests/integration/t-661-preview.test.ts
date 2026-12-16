import { expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import { ImportEngine } from "../../infrastructure/excel/import-engine/import-engine";
import { etatAcademicPeriodAnchors } from "../../infrastructure/excel/import-engine/etat-identity";
import { previewVersion } from "../../infrastructure/excel/import-engine/preview-version";
import { checkEtatLayout, checkedEtatYear } from "../../infrastructure/excel/import-engine/etat-preflight";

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

it.each(["missing", "invalid"])("blocks a %s ETAT value before sending valid siblings to storage", async kind => {
  const workbook = new ExcelJS.Workbook();
  const [first, , last] = etatAcademicPeriodAnchors();
  const sheet = workbook.addWorksheet(`ETAT ${first.slice(0, 4)}${last.slice(0, 4)}`);
  const cells = {
    D1: "NEM", E1: "TUTEUR", F1: "NOM", G1: "niveau", H1: "CLASSE",
    L1: "DEVIS ANNUEL", R1: "FI", S1: "V2", T1: "2V", U1: "v3",
    D2: "0555000001", F2: "Test Valide", S2: 100,
    D3: "0555000002", F3: kind === "missing" ? "" : "Test Montant", S3: kind === "invalid" ? "illisible" : 100,
  };
  for (const [key, value] of Object.entries(cells)) sheet.getCell(key).value = value;
  const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());
  const engine = new ImportEngine({ generateReports: false });
  const write = vi.spyOn(engine.getStorage(), "upsertRecordsBatch");
  const progress: number[][] = [];
  engine.on("sheet:progress", ({ read, total }) => { progress.push([read, total]); });
  const preview = await engine.importFile(bytes, "test.xlsx", { dryRun: true, checkEtat: true });
  expect(progress.at(-1)).toEqual([2, 2]);
  expect(preview.stats.rowsImported).toBe(1);
  expect(preview.errors.map(error => error.rowIndex)).toEqual([3]);
  await expect(engine.importFile(bytes, "test.xlsx", { checkEtat: true })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  expect(write).not.toHaveBeenCalled();
});

it("blocks missing or split calendar coverage and invalidates a changed target year", async () => {
  await expect(checkedEtatYear(async () => null)).rejects.toThrow(/trois tranches/);
  let lookups = 0;
  await expect(checkedEtatYear(async () => ++lookups === 3 ? "b" : "a")).rejects.toThrow(/trois tranches/);
  const before = await checkedEtatYear(async () => "a");
  const after = await checkedEtatYear(async () => "b");
  expect(await previewVersion(["school", "user", before])).not.toBe(await previewVersion(["school", "user", after]));
});

it.each([undefined, false, true])("allows a past ETAT inspection only regardless of checkEtat=%s", async checkEtat => {
  const workbook = new ExcelJS.Workbook();
  const first = Number(etatAcademicPeriodAnchors()[0].slice(0, 4));
  function addSheet(year: number) {
    const sheet = workbook.addWorksheet(`ETAT ${year}${year + 1}`);
    for (const [key, value] of Object.entries({
      D1: "NEM", E1: "TUTEUR", F1: "NOM", G1: "niveau", H1: "CLASSE",
      L1: "DEVIS ANNUEL", R1: "FI", S1: "V2", T1: "2V", U1: "v3",
      D2: "0555000001", F2: "Test Valide", S2: 100,
    })) sheet.getCell(key).value = value;
  }
  addSheet(first - 1);
  const engine = new ImportEngine({ generateReports: false });
  const begin = vi.spyOn(engine.getStorage(), "beginTransaction");
  const run = async (dryRun: boolean) => engine.importFile(
    new Uint8Array(await workbook.xlsx.writeBuffer()), "test.xlsx", { dryRun, checkEtat });
  const preview = await run(true);
  expect(preview.historicalPreview).toBe(`${first - 1}–${first}`);
  expect(preview.stats.rowsRead).toBe(1);
  await expect(run(false)).rejects.toThrow(/période/);
  const past = workbook.worksheets[0];
  const datedName = past.name;
  past.name = "ETAT";
  await expect(engine.importFile(new Uint8Array(await workbook.xlsx.writeBuffer()), "undated.xlsx", {
    checkEtat, historicalPeriod: preview.historicalPreview!,
  })).rejects.toThrow(/années consécutives/i);
  past.name = datedName;
  await expect(engine.importFile(new Uint8Array(await workbook.xlsx.writeBuffer()), "empty.xlsx", {
    checkEtat, historicalPeriod: "",
  })).rejects.toThrow(/période/i);
  addSheet(first);
  await expect(run(true)).rejects.toThrow(/identique/);
  expect(begin).not.toHaveBeenCalled();
});


it.each([undefined, false, true])("rejects a future ETAT period regardless of checkEtat=%s", async checkEtat => {
  const workbook = new ExcelJS.Workbook();
  const first = Number(etatAcademicPeriodAnchors()[0].slice(0, 4)) + 1;
  const sheet = workbook.addWorksheet(`ETAT ${first}${first + 1}`);
  for (const [key, value] of Object.entries({
    D1: "NEM", E1: "TUTEUR", F1: "NOM", G1: "niveau", H1: "CLASSE",
    L1: "DEVIS ANNUEL", R1: "FI", S1: "V2", T1: "2V", U1: "v3",
    D2: "0555000001", F2: "Test Valide", S2: 100,
  })) sheet.getCell(key).value = value;
  const engine = new ImportEngine({ generateReports: false });
  const begin = vi.spyOn(engine.getStorage(), "beginTransaction");
  const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());
  for (const dryRun of [true, false]) {
    await expect(engine.importFile(bytes, "future.xlsx", { dryRun, checkEtat })).rejects.toThrow(/période/);
  }
  expect(begin).not.toHaveBeenCalled();
});
