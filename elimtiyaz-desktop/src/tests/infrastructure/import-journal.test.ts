import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { listJournal, readEvidence, recordJournal, startJournal } from "../../infrastructure/excel/import-engine/import-journal";

it("preserves repeated previews, both editions and rejected attempts across database reopens", async () => {
  const scope = JSON.stringify(["project", "school", "user"]);
  const [a,b,c] = await Promise.all([1,2,1].map(n => startJournal(scope,"same.xlsx",new Uint8Array([n]))));
  expect(a.digest).toBe(c.digest);
  expect(a.digest).not.toBe(b.digest);
  const evidence = { report: null, issues: [{sheet:"ETAT", rowIndex:2, message:"test"}] };
  await recordJournal({ ...a, status:"Aperçu" }, evidence);
  await recordJournal({ ...b, status:"Refusé" }, evidence);
  await recordJournal({ ...a, status:"Importé" });
  await expect(recordJournal({ ...a, status:"Interrompu" }, evidence)).rejects.toBeTruthy();
  expect((await listJournal(scope)).map(r => r.status).sort()).toEqual(["Importé","Lecture","Refusé"]);
  expect(await readEvidence(scope, a.id)).toEqual(evidence);
  expect(await readEvidence("other", a.id)).toBeUndefined();
  expect(await listJournal("other")).toHaveLength(0);
  await expect(startJournal("", "x", new Uint8Array([1]))).rejects.toThrow();
});
