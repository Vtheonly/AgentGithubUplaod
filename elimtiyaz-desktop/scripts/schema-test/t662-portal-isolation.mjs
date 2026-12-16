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
    const document = randomUUID(), channel = randomUUID(), message = randomUUID();
    const { rows: [profile] } = await query("select id from user_profiles where auth_user_id=$1", [adult]);
    await query(`insert into student_documents(id,tenant_id,student_id,kind,file_name,storage_path)
      values($1,$2,$3,'report_card','test.pdf',$4)`, [document, tenant, child, child + "/test.pdf"]);
    await query(`insert into chat_channels(id,tenant_id,code,name,channel_type,scope,member_ids)
      values($1,$2,$3,'Test','direct','portal',array[$4::uuid])`, [channel, tenant, "C"+families.length, profile.id]);
    await query(`insert into chat_messages(id,tenant_id,channel_id,author_id,body)
      values($1,$2,$3,$4,'Test')`, [message, tenant, channel, profile.id]);
    families.push({ tenant, parent, child, receipt, adult, pupil, document, channel, message });
  }
  await query("set local role authenticated");
  for (const f of [...families, families[0]]) {
    for (const actor of [f.adult, f.pupil]) {
      await query("select set_config('request.jwt.claims',$1,true)",
        [JSON.stringify({sub: actor, role:"authenticated", app_metadata:{tenant_id:f.tenant}})]);
      const ids = async table => (await query("select id from " + table)).rows.map(r => r.id);
      assert.deepEqual(await ids("parents"), [f.parent]);
      assert.deepEqual(await ids("students"), [f.child]);
      assert.deepEqual(await ids("student_documents"), actor === f.adult ? [f.document] : []);
      assert.deepEqual(await ids("chat_channels"), actor === f.adult ? [f.channel] : []);
      assert.deepEqual(await ids("chat_messages"), actor === f.adult ? [f.message] : []);
      assert.deepEqual(await ids("payments"), actor === f.adult ? [f.receipt] : []);
    }
  }
  console.log("Portal roster, payment, document metadata and chat reads passed for six accounts, two schools and a return to the initial family.");
} finally {
  await query("rollback");
  await db.end();
}
