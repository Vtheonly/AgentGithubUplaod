// Disposable loopback PostgreSQL only. T-663 (Session 108) / IMPORT-123:
// prove the repeat-import placeholder contract of
// upsert_parent_from_import against the live chain on this instance.
//
//   1. A first import without a workbook phone stores '(inconnu)'.
//   2. A clerk's manual phone survives a repeat import that still has no
//      phone (the 0022 fix; RED before it — the 0016 UPDATE branch wrote
//      the placeholder back).
//   3. preferred_language (0016's contract) is preserved on the same repeat.
//   4. A real workbook phone still updates on repeat (the school's
//      corrected-sheet flow must keep working).
//
// Run against the disposable local stack (schema-test/local-pg.mjs),
// default port 55499 like t662-portal-isolation.mjs, or LOCAL_PG_PORT.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

const port = Number(process.env.LOCAL_PG_PORT ?? 55499);
const db = new Client({ host: "127.0.0.1", port, user: "postgres", database: "postgres" });
const query = (sql, args) => db.query(sql, args);

async function importParent(tenant, code, phone, language) {
  const { rows } = await query(
    "select out_parent_id, out_was_inserted from upsert_parent_from_import($1,$2,'','','Famille T663', $3, null, null, null, null, null, $4, true, null, null, null)",
    [tenant, code, phone, language],
  );
  assert.equal(rows.length, 1);
  return { id: rows[0].out_parent_id, inserted: rows[0].out_was_inserted };
}

const stored = async (column, tenant, id) => {
  const { rows } = await query(
    `select ${column} from parents where tenant_id = $1 and id = $2`,
    [tenant, id],
  );
  return rows[0][column];
};

await db.connect();
try {
  await query("begin");
  const tenant = randomUUID();
  await query("insert into tenants(id,name,slug) values($1,'T663','t663')", [tenant]);
  const code = "PAR-T663";

  // 1. First import, workbook has no phone → the placeholder is stored.
  const first = await importParent(tenant, code, "(inconnu)", "fr");
  assert.equal(first.inserted, true);
  assert.equal(await stored("primary_phone", tenant, first.id), "(inconnu)");
  assert.equal(await stored("preferred_language", tenant, first.id), "fr");

  // The clerk manually corrects the phone and the preferred language.
  await query(
    "update parents set primary_phone = '0551 00 00 01', preferred_language = 'en' where id = $1",
    [first.id],
  );

  // 2 + 3. Repeat import, workbook STILL has no phone/language.
  await importParent(tenant, code, "(inconnu)", "fr");
  assert.equal(
    await stored("primary_phone", tenant, first.id),
    "0551 00 00 01",
    "repeat import reset the clerk's manual phone to the (inconnu) placeholder",
  );
  assert.equal(
    await stored("preferred_language", tenant, first.id),
    "en",
    "repeat import reset the clerk's preferred language (0016 contract)",
  );

  // 4. A corrected workbook phone is authoritative on repeat.
  await importParent(tenant, code, "0551 00 00 02", "fr");
  assert.equal(await stored("primary_phone", tenant, first.id), "0551 00 00 02");

  console.log(
    "Repeat-import placeholder preservation passed: manual phone and language survive a phoneless re-import; a real workbook phone still updates.",
  );
} finally {
  await query("rollback");
  await db.end();
}
