// Disposable loopback PostgreSQL only. Exercise the portal's ordinary reads
// with RLS enabled, including identity switches over the same connection.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

const db = new Client({ host: "127.0.0.1", port: 55499, user: "postgres", database: "postgres" });
const query = (sql, args) => db.query(sql, args);
async function user(tenant, role) {
  const id = randomUUID();
  await query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())", [id, id + "@example.invalid"]);
  const { rows: [profile] } = await query(
    "update user_profiles set tenant_id=$1,status='active' where auth_user_id=$2 returning id", [tenant, id]);
  const grant = await query("insert into role_assignments(tenant_id,user_profile_id,role_id) select $1,$2,id from roles where code=$3",
    [tenant, profile.id, role]);
  assert.equal(grant.rowCount, 1);
  return id;
}
await db.connect();
try {
  await query("begin");
  const schools = [randomUUID(), randomUUID()];
  for (const id of schools) {
    await query("insert into tenants(id,name,slug) values($1,'Test',$2)", [id, "school-" + id]);
  }
  const families = [];
  for (const tenant of [schools[0], schools[0], schools[1]]) {
    const parent = randomUUID(), child = randomUUID(), receipt = randomUUID();
    const adult = await user(tenant, "parent");
    const pupil = await user(tenant, "student");
    await query(`insert into parents(id,tenant_id,parent_code,first_name,last_name,primary_phone,auth_user_id)
      values($1,$2,$3,'Test','Famille',$4,$5)`, [parent,tenant,"P"+families.length,"055000000"+families.length,adult]);
    await query(`insert into students(id,tenant_id,parent_id,student_code,first_name,last_name,date_of_birth,auth_user_id)
      values($1,$2,$3,$4,'Test','Élève','2014-01-01',$5)`, [child,tenant,parent,"S"+families.length,pupil]);
    await query(`insert into payments(id,tenant_id,parent_id,student_id,payment_number,amount,method,status)
      values($1,$2,$3,$4,$5,100,'cash','paid')`, [receipt,tenant,parent,child,"R"+families.length]);
    families.push({ tenant, parent, child, receipt, adult, pupil });
  }
  await query("set local role authenticated");
  for (const f of [...families, families[0]]) {
    for (const actor of [f.adult, f.pupil]) {
      await query("select set_config('request.jwt.claims',$1,true)",
        [JSON.stringify({sub: actor, role:"authenticated", app_metadata:{tenant_id:f.tenant}})]);
      const ids = async table => (await query("select id from " + table)).rows.map(r => r.id);
      assert.deepEqual(await ids("parents"), [f.parent]);
      assert.deepEqual(await ids("students"), [f.child]);
      assert.deepEqual(await ids("payments"), actor === f.adult ? [f.receipt] : []);
    }
  }
  console.log("Portal reads passed for six accounts, two schools and a return to the initial family.");
} finally {
  await query("rollback");
  await db.end();
}
