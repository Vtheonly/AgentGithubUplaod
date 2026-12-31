import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";
import { pg_stat_statements } from "@electric-sql/pglite/contrib/pg_stat_statements";
import { activate, checkTarget, install, inspect } from "../setup-school-db.mjs";

const ref = "abcdefghijklmnopqrst";
const pooler = "aws-0-eu-west-1.pooler.supabase.com";
checkTarget(ref, pooler);
assert.throws(() => checkTarget(ref, pooler + ".invalid"));
assert.throws(() => checkTarget("hkvkefubghbbotgnteir", pooler));
const prologue = readFileSync(new URL("./0000_local_compat.sql", import.meta.url),"utf8");
const engine = new PGlite({extensions:{pgcrypto,pg_trgm,btree_gist,uuid_ossp,pg_stat_statements}});
const db = {query:async (sql, args) => args ? engine.query(sql,args) : (await engine.exec(sql)).at(-1)};
try {
  await engine.exec(prologue);
  await assert.rejects(install(db,ref, file => {
    if (file.startsWith("0003")) throw Error("Simulated interruption");
  }), /Simulated interruption/);
  assert.equal((await inspect(db)).relations,0);
  await install(db,ref);
  console.log(await inspect(db));
  await assert.rejects(install(db,ref), /occupied/);
  const id = crypto.randomUUID(), email = "school@example.invalid";
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())", [id,email]);
  await assert.rejects(activate(db,ref,id,"other@example.invalid"), /pending user/);
  await activate(db,ref,id,email);
  await assert.rejects(activate(db,ref,id,email), /pending user/);
  console.log("PASS rollback, install, occupied project, identity, authenticated role and repeat activation");
} catch (e) {
  console.error(e.message, e.code, e.where, e.query?.slice(Math.max(0,e.position-100),Number(e.position)+100));
  process.exitCode=1;
} finally { await engine.close(); }
