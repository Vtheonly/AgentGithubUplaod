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
  assert.equal((await inspect(db)).routines,0);
  await engine.exec("create function public.rls_auto_enable() returns int language sql as 'select 1'");
  await assert.rejects(install(db,ref), /unrecognized public routines/);
  await engine.exec("drop function public.rls_auto_enable()");
  await engine.exec(`create function public.rls_auto_enable() returns event_trigger language plpgsql as $$
    declare cmd record;
    begin
      for cmd in select * from pg_event_trigger_ddl_commands() loop
        if cmd.schema_name = 'public' and cmd.object_type = 'table' then
          execute format('alter table %s enable row level security',cmd.object_identity);
        end if;
      end loop;
    end $$`);
  await assert.rejects(install(db,ref), /unrecognized public routines/);
  await engine.exec(`create event trigger ensure_rls on ddl_command_end
    when tag in ('CREATE TABLE','CREATE TABLE AS','SELECT INTO') execute function public.rls_auto_enable()`);
  const initial = await inspect(db);
  assert.equal(initial.routines,1);
  assert.ok(initial.automaticRls);
  await engine.exec("create table public.existing(id int)");
  await assert.rejects(install(db,ref), /relations/);
  await engine.exec("drop table public.existing");
  await engine.exec("create function public.existing() returns int language sql as 'select 1'");
  await assert.rejects(install(db,ref), /unrecognized public routines/);
  await engine.exec("drop function public.existing()");
  await assert.rejects(install(db,ref, file => {
    if (file.startsWith("0003")) throw Error("Simulated interruption");
  }), /Simulated interruption/);
  assert.equal((await inspect(db)).relations,0);
  await install(db,ref);
  assert.equal((await inspect(db)).automaticRls,initial.automaticRls);
  console.log(await inspect(db));
  await assert.rejects(install(db,ref), /occupied/);
  if (process.argv.includes("--accounts")) {
    const {testAccounts} = await import("./school-accounts.mjs");
    await testAccounts(db,ref);
  } else {
    const id = crypto.randomUUID(), email = "school@example.invalid";
    await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())", [id,email]);
    await assert.rejects(activate(db,ref,id,"other@example.invalid"), /pending user/);
    await activate(db,ref,id,email);
    await assert.rejects(activate(db,ref,id,email), /pending user/);
    console.log("PASS rollback, install, occupied project, identity, authenticated role and repeat activation");
  }
} catch (e) {
  console.error(e.message, e.code, e.where, e.query?.slice(Math.max(0,e.position-100),Number(e.position)+100));
  process.exitCode=1;
} finally { await engine.close(); }
