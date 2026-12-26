// Offline-only. Each source edition has its own ledger. Never add the editions together.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { resolve, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import { validateDatabase } from "../src/infrastructure/offline/school-database";
import { exportSchool, stationCode } from "../src/infrastructure/offline/school-file";
import { bootAndApply } from "./schema-test/local-pg.mjs";
import { ImportEngine } from "../src/infrastructure/excel/import-engine/index";
import { RepositoryStorageAdapter } from "../src/infrastructure/excel/import-engine/storage/repository-adapter";
import { analyzeImportPaymentConflicts } from "../src/infrastructure/excel/import-engine/payment-conflict-preview";
import {
  PgParentRepo,
  PgStudentRepo,
  PgLedgerRepo,
  PgPaymentRepo,
  PgInstallmentRepo,
} from "../src/tests/_helpers/local-pg-repos";
import {
  mapPaymentRow,
  mapInstallmentRow,
} from "../src/infrastructure/supabase/repositories/supabase-shared-repositories";

const input = resolve(dirname(fileURLToPath(import.meta.url)), "../../Excel");
const output = process.argv[2];
if (output && !relative(resolve(input, ".."), resolve(output)).startsWith(".." + sep))
  throw Error("Choose a private output directory outside the repository");
const recipientFile = process.argv[3] === "--recipient" && process.argv.length === 5 ? process.argv[4] : null;
if (!output || (process.argv.length !== 3 && !recipientFile)) throw Error("Specify a new private output directory and optionally --recipient <public-code.txt>");
const recipient = recipientFile ? (await readFile(recipientFile, "utf8")).trim() : null;
if (recipientFile && !/^[A-Za-z0-9+/]{87}=$/.test(recipient)) throw Error("Invalid workstation code");
await mkdir(output, { mode: 0o700 });
const { db, chainFiles } = await bootAndApply();
const query = (sql, args = []) => db.query(sql, args);
const rows = async (sql, args = []) => (await query(sql, args)).rows;
const counts = async () =>
  Object.fromEntries(
    await Promise.all(
      ["parents", "students", "ledger_entries", "payments", "installments"].map(async (table) => [
        table,
        Number((await rows("select count(*) n from " + table + " where tenant_id=current_tenant_id()"))[0].n),
      ]),
    ),
  );
const manifest = { migrations: chainFiles.length, files: [], editions: {}, comparison: {} };
const books = new Map();
const names = (await readdir(input)).filter((f) => /\.xls[xm]$/i.test(f)).sort();
// T-433 and T-615 designate the current ledger and the earlier comparison
// snapshot. Read every sheet, including supporting sheets and school register.
const primary = "2027-2026.xlsx";
const prior = "Suivis clients  2026_2027.xlsx";
await db.exec(`create schema intake;
  revoke all on schema intake from public, anon, authenticated;
  create table intake.files(name text primary key, digest text unique not null, edition text not null, tenant_id uuid references public.tenants);
  create table intake.sheets(file text references intake.files, sheet text, primary key(file,sheet));
  create table intake.source_rows(file text,sheet text,line int,cells jsonb not null,primary key(file,sheet,line), foreign key(file,sheet) references intake.sheets);
  create table intake.review(file text references intake.files, comparison jsonb not null);`);
for (const name of names) {
  const bytes = await readFile(resolve(input, name));
  const digest = createHash("sha256").update(bytes).digest("hex");
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes);
  const edition = name === primary ? "current" : name === prior ? "comparison" : "source";
  if (edition === "source" && book.worksheets.some((s) => /^ETAT/i.test(s.name)))
    throw Error("Assign a finance edition before publishing");
  await query("insert into intake.files values($1,$2,$3,null)", [name, digest, edition]);
  const sheets = [];
  for (const sheet of book.worksheets) {
    await query("insert into intake.sheets values($1,$2)", [name, sheet.name]);
    const data = [];
    sheet.eachRow((row, line) => {
      const cells = {};
      row.eachCell((cell, index) => {
        cells[index] = cell.value;
      });
      if (Object.keys(cells).length) data.push({ line, cells });
    });
    await query(
      "insert into intake.source_rows select $1,$2,line,cells from jsonb_to_recordset($3) as t(line int,cells jsonb)",
      [name, sheet.name, JSON.stringify(data)],
    );
    sheets.push({ sheet: sheet.name, rows: data.length });
  }
  manifest.files.push({ name, digest, edition, sheets });
  books.set(name, bytes);
}
async function edition(name, label) {
  await query("reset role");
  const tenantId = randomUUID(),
    uid = randomUUID();
  await query(
    "insert into tenants(id,name,slug,country,default_locale,default_currency,timezone,is_active) values($1,$2,$3,'DZ','fr','DZD','Africa/Algiers',true)",
    [tenantId, label, "excel-" + tenantId],
  );
  await query("update intake.files set tenant_id=$1 where name=$2", [tenantId, name]);
  await query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())", [
    uid,
    uid + "@example.invalid",
  ]);
  const profileId = (
    await rows(
      "update user_profiles set tenant_id=$1,display_name='Import local',status='active' where auth_user_id=$2 returning id",
      [tenantId, uid],
    )
  )[0].id;
  await query(
    "insert into role_assignments(tenant_id,user_profile_id,role_id) select $1,$2,id from roles where code='super_admin'",
    [tenantId, profileId],
  );
  await query("set role authenticated");
  await query("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({ sub: uid, role: "authenticated", app_metadata: { tenant_id: tenantId } }),
  ]);
  const year = (
    await rows(
      "insert into academic_years(tenant_id,code,label,start_date,end_date,term_structure,is_current,is_archived) values($1,'2026-2027','2026-2027','2026-09-01','2027-06-30','trimester',true,false) returning id",
      [tenantId],
    )
  )[0].id;
  const ctx = { client: { query }, tenantId, profileId };
  const parents = new PgParentRepo(ctx),
    students = new PgStudentRepo(ctx);
  const storage = new RepositoryStorageAdapter({
    parents,
    students,
    ledger: new PgLedgerRepo(ctx),
    payments: new PgPaymentRepo(ctx),
    installments: new PgInstallmentRepo(ctx),
    tenantId,
    actorId: profileId,
    actorName: "Import local",
  });
  const engine = new ImportEngine({ storage, auditSink: { async logAction() {} } });
  const run = await engine.importFile(new Uint8Array(books.get(name)), name, {
    dryRun: false,
    checkEtat: true,
  });
  if (!run.stats.rowsImported || run.errors.length || run.stats.rowsRejected)
    throw Error("Import incomplete " + JSON.stringify(run.stats));
  const before = await counts();
  const signature = async () =>
    rows(`select payment_number,amount,student_id,parent_id from payments
    where tenant_id=current_tenant_id() order by payment_number`);
  const original = await signature();
  assert.ok(original.length > 0, "Missing imported payments");
  const retry = await engine.importFile(new Uint8Array(books.get(name)), name, {
    dryRun: false,
    checkEtat: true,
  });
  assert.equal(retry.errors.length + retry.stats.rowsRejected, 0);
  assert.deepEqual(await counts(), before);
  assert.ok(
    JSON.stringify(original) === JSON.stringify(await signature()),
    "Receipt identity changed on retry",
  );
  const orphan = await rows(`select count(*) as n from payments p
    where p.tenant_id=current_tenant_id() and 1<>(select count(*) from ledger_entries l
      where l.tenant_id=p.tenant_id and l.parent_id=p.parent_id and l.student_id=p.student_id
        and l.entry_type='payment' and l.source_type='bulk_import' and l.amount=-p.amount
        and l.metadata->>'academicYearId'=p.import_academic_year_id::text
        and p.payment_number='IMP-'||split_part(l.source_id,':',1)||'-'||(l.metadata->>'field'))`);
  assert.equal(Number(orphan[0].n), 0, "Payments without a unique matching ledger entry");
  manifest.editions[label] = { ...before, retryStable: true, ledgerVerified: original.length };
  console.log("Edition", label, manifest.editions[label]);
  return { engine, parents, students, year };
}
const current = await edition(primary, "El-Imtiyaz");
// Read as the current school's authenticated actor, before switching to
// the comparison edition. Never put database dumps or logins on the PC.
let transfer = null;
if (recipient) {
  const base = (await rows("select public.workstation_snapshot() as snapshot"))[0].snapshot;
  const data = validateDatabase({ version: 2, project: "local://excel/" + base.school, base, events: [], held: [] });
  const totals = manifest.editions["El-Imtiyaz"];
  for (const [stream,table] of Object.entries({ families:"parents", students:"students", ledger:"ledger_entries",
    payments:"payments", installments:"installments" })) {
    assert.equal(data.base[stream].length,totals[table], "Incomplete current edition " + stream);
  }
  const keys = await crypto.subtle.generateKey({ name:"ECDH", namedCurve:"P-256" },false,["deriveBits"]);
  transfer = { file: await exportSchool(data,{keys,peer:recipient}), sender: await stationCode(keys) };
}
const records = [];
const off = current.engine.on("sheet:row", ({ row, rowIndex, sheet }) => {
  if (/^ETAT/i.test(sheet) && (row.nom !== undefined || row.nem !== undefined))
    records.push({ record: row, rowIndex });
});
const preview = await current.engine.importFile(new Uint8Array(books.get(prior)), prior, {
  dryRun: true,
  checkEtat: true,
});
off();
if (preview.errors.length || !records.length) throw Error("Missing review input");
const parents = await current.parents.search(""),
  students = await current.students.search("");
if (!parents.ok || !students.ok) throw Error("Snapshot unavailable");
const review = analyzeImportPaymentConflicts({
  records,
  parents: parents.value,
  students: students.value,
  existingPayments: (await rows("select * from payments where tenant_id=current_tenant_id()")).map((r) =>
    mapPaymentRow(JSON.parse(JSON.stringify(r))),
  ),
  installments: (await rows("select * from installments where tenant_id=current_tenant_id()")).map((r) =>
    mapInstallmentRow(JSON.parse(JSON.stringify(r))),
  ),
  importAcademicYearId: current.year,
  sourceFile: prior,
});
manifest.comparison = {
  ...review.summary,
  excludedFromProjection: review.overlaps.length,
  changedAmounts: review.overlaps.filter((x) => x.changed).length,
};
const quote = (value) => {
  let text = String(value ?? "");
  if (typeof value === "string" && /^\s*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
};
const report = [
  ["Ligne", "Élève", "Rubrique", "Montant de référence", "Montant proposé", "Action"],
  ...review.overlaps.map((x) => [
    x.rowIndex,
    x.student,
    x.label,
    x.retained,
    x.incoming,
    x.changed ? "Vérifier le reçu avant correction" : "Déjà compté, aucun ajout",
  ]),
];
const csv = "\ufeff" + report.map((row) => row.map(quote).join(";")).join("\r\n");

console.log("Comparison", manifest.comparison);
await edition(prior, "Comparaison uniquement");
assert.equal(manifest.editions["Comparaison uniquement"].payments, review.summary.projectedPayments);
await query("reset role");
await query("insert into intake.review values($1,$2)", [prior, JSON.stringify(review)]);
await db.exec(`create view intake.overlaps as select file, item from intake.review,
  lateral jsonb_array_elements(comparison->'overlaps') as item;
  create view intake.current_payments as select p.* from public.payments p
    join intake.files f on f.tenant_id=p.tenant_id where f.edition='current';`);
assert.equal(
  Number((await rows("select count(*) n from intake.current_payments"))[0].n),
  manifest.editions["El-Imtiyaz"].payments,
);
assert.equal(Number((await rows("select count(*) n from intake.overlaps"))[0].n), review.overlaps.length);
const archive = await db.dumpDataDir("gzip");
await writeFile(resolve(output, "database.tar.gz"), Buffer.from(await archive.arrayBuffer()), {
  flag: "wx",
  mode: 0o600,
});
await writeFile(resolve(output, "manifest.json"), JSON.stringify(manifest, null, 2), {
  flag: "wx",
  mode: 0o600,
});
await writeFile(resolve(output, "chevauchements.csv"), csv, { flag: "wx", mode: 0o600 });
await db.close();
if (transfer) {
  // Release only after the comparison and every payment check succeeded.
  await writeFile(resolve(output, "expediteur.txt"), transfer.sender + "\n", { flag: "wx", mode: 0o600 });
  await writeFile(resolve(output, "ecole.eibase"), transfer.file, { flag: "wx", mode: 0o600 });
  console.log("Offline rehearsal ready for one recipient. Verify expediteur.txt separately.");
}
