// Run locally with node --import=tsx scripts/schema-test/t599-five-stations.mjs.
// No network required. Five separate IndexedDB factories, synthetic cash only.
import { IDBFactory } from "fake-indexeddb";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { account, mergeSchool, recordCash, reviewSchool, validateDatabase } from "../../src/infrastructure/offline/school-database";
import { exportSchool, importSchool, openSchool, saveSchool, stationCode, stationKeys } from "../../src/infrastructure/offline/school-file";

function check(ok) { if (!ok) throw new Error("Unexpected workstation state"); }
async function refuse(fn) {
  try { await fn(); } catch { return; }
  throw new Error("Unexpectedly accepted");
}
const stations = Array.from({ length: 5 }, () => ({
  db: new IDBFactory(), device: randomUUID(), secret: randomUUID(),
}));
function use(s) { globalThis.indexedDB = s.db; }
async function open(s) {
  use(s);
  check(await stationCode(await stationKeys()) === s.code);
  return openSchool("trial", s.secret);
}
async function save(s, rev, data) {
  use(s);
  return saveSchool("trial", s.secret, rev, data);
}
async function send(from, to, data) {
  use(from);
  return exportSchool(data, { keys: await stationKeys(), peer: to.code });
}
async function receive(to, peer, body) {
  use(to);
  return importSchool(body, { keys: await stationKeys(), peer });
}

async function verify(dir) {
  for (const s of stations) {
    use(s);
    s.code = await stationCode(await stationKeys());
  }
  check(new Set(stations.map(s => s.code)).size === 5);
  const [a,b,c,d,e] = stations;
  const fixture = validateDatabase(JSON.parse(await readFile("src/tests/_helpers/synthetic-school.json", "utf8")));
  let baseline = fixture;
  if (process.argv[2] === "--excel") {
    const code = join(dir, "recipient.txt"), output = join(dir, "school");
    await writeFile(code, a.code, { flag: "wx", mode: 0o600 });
    const child = spawnSync(process.execPath, ["--import=tsx", "scripts/build-excel-database.mjs", output, "--recipient", code], {
      stdio: "ignore", timeout: 900000,
    });
    check(child.status === 0);
    const source = (await readFile(join(output, "expediteur.txt"), "utf8")).trim();
    const file = await readFile(join(output, "ecole.eibase"), "utf8");
    await refuse(() => receive(b, source, file));
    const original = await receive(a, source, file);
    check(original.project.startsWith("local://excel/") && !original.events.length);
    const base = original.base;
    const counts = JSON.parse(await readFile(join(output, "manifest.json"), "utf8")).editions["El-Imtiyaz"];
    const streams = { families: "parents", students: "students", payments: "payments", ledger: "ledger_entries", installments: "installments" };
    for (const [key, table] of Object.entries(streams)) check(base[key].length === counts[table] && base[key].length > 0);
    const active = base.families.filter(p => !p.deleted_at);
    use(a);
    await saveSchool("original", a.secret, null, original);
    const restored = (await openSchool("original", a.secret)).data;
    check(JSON.stringify(restored) === JSON.stringify(original));
    check(active.every(({id}) => account(original,id).confirmed === account(restored,id).confirmed));
    console.log("Verified five source streams and active balances after reopening:", active.length);
    // All new entries target a fictional family in a disposable copy.
    const full = structuredClone(original);
    for (const key of ["families","students","installments","ledger","classes","years"]) {
      full.base[key].push(...fixture.base[key]);
    }
    baseline = validateDatabase(full);
  }
  const id = fixture.base.families[0].id;
  check(account(baseline,id).confirmed === 200);
  await save(a, null, baseline);
  const fromA = await send(a,b,baseline);
  await refuse(() => receive(c,a.code,fromA));
  for (const target of [b,c,d,e]) {
    const transfer = target === b ? fromA : await send(a,target,baseline);
    await save(target, null, await receive(target,a.code,transfer));
  }
  console.log("Installed one verified baseline on five isolated profiles");
  const originalB = await open(b);
  const one = recordCash(originalB.data, id, 50, "B", b.device);
  await save(b, originalB.revision, one);
  await refuse(() => save(b, originalB.revision, baseline));
  const old = await receive(b,a.code,fromA);
  const current = await open(b);
  check(account(mergeSchool(current.data, old),id).provisional === 150);
  const next = await receive(c,b.code,await send(b,c,current.data));
  const two = recordCash(next, id, 25, "C", c.device);
  await save(c, (await open(c)).revision, two);
  const fourth = await open(d);
  const independent = recordCash(fourth.data, id, 50, "D", d.device);
  await save(d, fourth.revision, independent);
  const atE = await open(e);
  const competing = await receive(e,d.code,await send(d,e,independent));
  const sequential = await receive(e,c.code,await send(c,e,two));
  check(account(sequential,id).provisional === 125);
  const combined = mergeSchool(competing,sequential);
  check(JSON.stringify(combined) === JSON.stringify(mergeSchool(sequential,competing)));
  await save(e, atE.revision, combined);
  for (const s of [a,b,c,d]) {
    const incoming = await receive(s,e.code,await send(e,s,combined));
    const saved = await open(s);
    await save(s, saved.revision, mergeSchool(mergeSchool(saved.data,incoming),incoming));
  }
  for (const s of stations) {
    const { data } = await open(s);
    const info = account(data,id);
    check(info.confirmed === 200 && info.conflict && info.records.length === 3);
    check(reviewSchool(data).payments.filter(p => p.conflict).length === 1);
    check(JSON.stringify(data) === JSON.stringify(combined));
    await refuse(() => recordCash(data,id,1,"blocked",s.device));
  }
  console.log("All five reopened identical histories. Three operations, one frozen family, no duplicate or official posting.");
}

if (process.argv.length > 3 || (process.argv[2] && process.argv[2] !== "--excel")) throw new Error("Optional flag --excel");
const dir = await mkdtemp(join(tmpdir(), "ei-stations-"));
try { await verify(dir); }
catch { console.error("Local verification failed. No records logged."); process.exitCode = 1; }
finally { await rm(dir, { recursive: true, force: true }); }
