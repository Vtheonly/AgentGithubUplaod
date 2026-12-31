import assert from "node:assert/strict";
import {parseLogins,provision} from "../school-accounts.mjs";
import {activate,transaction} from "../setup-school-db.mjs";

// Synthetic addresses and ephemeral passwords only.
export async function testAccounts(db,ref) {
  const line = ["admin","one","two","three"].map(name => name+"@elimtiyaz.dz / #!%" + crypto.randomUUID()).join(" | ");
  const accounts = parseLogins("Test Logins: "+line);
  assert.throws(() => parseLogins(line+" | other@example.invalid"));
  assert.throws(() => parseLogins(line.replace("admin@", "other@")));
  assert.throws(() => parseLogins(line.replace("three@", "one@")));
  let count = 0;
  const create = async body => {
    const id=crypto.randomUUID();
    assert.ok(body.password.startsWith("#!%"));
    assert.ok(body.email_confirm);
    await db.query(`insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data,raw_app_meta_data)
      values($1,$2,now(),$3,$4)`,[id,body.email,JSON.stringify(body.user_metadata),JSON.stringify(body.app_metadata)]);
    if (++count===2) throw Error("Network interrupted");
    return id;
  };
  const run = () => provision(db,ref,accounts,create,activate,transaction);
  await assert.rejects(run(), /Network interrupted/);
  await run();
  await run();
  assert.equal(count,4);
  for (const a of accounts) {
    const {rows:[user]}=await db.query("select id from auth.users where email=$1",[a.email]);
    await transaction(db,async () => {
      await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:user.id,role:"authenticated"})]);
      await db.query("set local role authenticated");
      const {rows:[result]}=await db.query("select current_user_roles() roles,current_user_permissions() perms from public.user_profiles where auth_user_id=$1 and status='active'",[user.id]);
      assert.deepEqual(result.roles,[a.role]);
      if (a.role==="worker") assert.deepEqual(result.perms.sort(),["submit_expense","view_tasks"]);
    });
  }
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())",[crypto.randomUUID(),"external@example.invalid"]);
  await assert.rejects(run(),/Unrelated/);
  console.log("PASS interrupted creation, repeat run, role checks, unrelated user rejection");
}
