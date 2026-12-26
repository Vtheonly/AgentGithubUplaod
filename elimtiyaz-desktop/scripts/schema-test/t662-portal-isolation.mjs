// Disposable loopback PostgreSQL only. Exercise the portal's ordinary reads
// with RLS enabled, including identity switches over the same connection.
// T-663 (Session 108) adds the storage-object authorization matrix:
// per-family parent reads on attendance-justifications, the private
// staff document boundary and parent upload read-back, tenant-scoped staff
// reads, and the cross-tenant staff refusal.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

const port = Number(process.env.LOCAL_PG_PORT ?? 55499);
const db = new Client({ host: "127.0.0.1", port, user: "postgres", database: "postgres" });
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
    const note = randomUUID(), dossier = randomUUID();
    await query(`insert into storage.objects(id,bucket_id,name)
      values($1,'attendance-justifications',$2),($3,'student-documents',$4)`,
      [note, `${tenant}/${child}/absence-note.jpg`, dossier, `${tenant}/${child}/bulletin.pdf`]);
    families.push({ tenant, parent, child, receipt, adult, pupil, document, channel, message, note, dossier });
  }
  await query("update parents set preferred_language='en' where id=$1", [families[0].parent]);
  const staffA = await user(schools[0], "financial_officer");
  const staffB = await user(schools[1], "financial_officer");
  await query("set local role authenticated");
  const ids = async table => (await query("select id from " + table)).rows.map(r => r.id);
  for (const f of [...families, families[0]]) {
    for (const actor of [f.adult, f.pupil]) {
      await query("select set_config('request.jwt.claims',$1,true)",
        [JSON.stringify({sub: actor, role:"authenticated", app_metadata:{tenant_id:f.tenant}})]);
      assert.deepEqual(await ids("parents"), [f.parent]);
      assert.deepEqual(await ids("students"), [f.child]);
      assert.deepEqual(await ids("student_documents"), actor === f.adult ? [f.document] : []);
      assert.deepEqual(await ids("chat_channels"), actor === f.adult ? [f.channel] : []);
      assert.deepEqual(await ids("chat_messages"), actor === f.adult ? [f.message] : []);
      assert.deepEqual(await ids("payments"), actor === f.adult ? [f.receipt] : []);
    }
  }
  console.log("Portal roster, payment, document metadata and chat reads passed for six accounts, two schools and a return to the initial family.");

  // ── T-663: storage-object authorization ──────────────────────
  const become = (actor, tenant) =>
    query("select set_config('request.jwt.claims',$1,true)",
      [JSON.stringify({ sub: actor, role: "authenticated", app_metadata: { tenant_id: tenant } })]);
  const objects = async bucket =>
    (await query("select id from storage.objects where bucket_id=$1", [bucket])).rows.map(r => r.id).sort();
  for (const f of families) {
    await become(f.adult, f.tenant);
    assert.deepEqual(await objects("attendance-justifications"), [f.note],
      "a parent read a foreign family's attendance-justification object");
    assert.deepEqual(await objects("student-documents"), [],
      "a parent read a staff document");
    await become(f.pupil, f.tenant);
    assert.deepEqual(await objects("attendance-justifications"), [],
      "a student read an attendance-justification object");
    assert.deepEqual(await objects("student-documents"), [],
      "a student read a student-documents object");
  }
  const firstSchool = families.filter(f => f.tenant === schools[0]);
  const roster = async (kind, school) =>
    (await query("select * from pull_" + kind + "_for_sync($1)", [school])).rows;
  await become(staffA, schools[0]);
  const receipts = async school => (await query("select pull_payments_for_sync($1) rows", [school])).rows[0].rows;
  assert.equal((await receipts(schools[0])).length, 2);
  assert.equal((await receipts(schools[1])).length, 0);
  await become(families[0].adult, schools[0]);
  assert.deepEqual((await receipts(schools[0])).map(row => row.id), [families[0].receipt]);
  await query("savepoint interrupted_workbook");
  await query("reset role");
  await query(`insert into workbook_progress(tenant_id,digest,attempt)
    values ($1,repeat('b',64),gen_random_uuid())`, [schools[0]]);
  await query("set local role authenticated");
  await become(families[0].adult, schools[0]);
  for (const read of [() => ids("payments"), () => receipts(schools[0])]) {
    await query("savepoint portal_pending");
    await assert.rejects(read(), e => e.code === "55000");
    await query("rollback to portal_pending");
  }
  await query("rollback to interrupted_workbook");
  assert.deepEqual(await ids("payments"), [families[0].receipt]);
  await become(staffA, schools[0]);
  const parents = await roster("parents", schools[0]);
  assert.equal(parents.find(row => row.id === families[0].parent)?.preferred_language, "en");
  assert.equal(parents.find(row => row.id === families[1].parent)?.preferred_language, "fr");
  for (const kind of ["parents", "students"]) {
    assert.equal((await roster(kind, schools[1])).length, 0);
    await become(families[0].adult, schools[0]);
    const own = await roster(kind, schools[0]);
    assert.deepEqual(own.map(row => row.id), [kind === "parents" ? families[0].parent : families[0].child]);
    await become(staffA, schools[0]);
  }
  console.log("Cold roster pull preserves language and follows family and tenant visibility.");
  assert.deepEqual(await objects("student-documents"), firstSchool.map(f => f.dossier).sort(),
    "same-tenant staff student-documents visibility differs from the tenant roster");
  assert.deepEqual(await objects("attendance-justifications"), firstSchool.map(f => f.note).sort(),
    "same-tenant staff attendance-justifications visibility differs from the tenant roster");
  const otherSchool = families.filter(f => f.tenant === schools[1]);
  await become(staffB, schools[1]);
  assert.deepEqual(await objects("student-documents"), otherSchool.map(f => f.dossier).sort(),
    "the cross-tenant staff refusal failed on student-documents");
  assert.deepEqual(await objects("attendance-justifications"), otherSchool.map(f => f.note).sort(),
    "the cross-tenant staff refusal failed on attendance-justifications");
  const upload = name => query(
    "insert into storage.objects(bucket_id,name,owner_id) values('student-documents',$1,auth.uid()::text) returning id",
    [name],
  );
  const denied = async name => {
    await query("savepoint denied_upload");
    await assert.rejects(upload(name), error => error.code === "42501");
    await query("rollback to denied_upload");
  };
  for (const family of families) {
    const path = family.tenant + "/" + family.child + "/birth_certificate-1.pdf";
    await become(family.adult, family.tenant);
    const { rows: [own] } = await upload(path);
    family.upload = own.id;
    await denied(family.child + "/bad.pdf");
    for (const other of families.filter(candidate => candidate !== family)) {
      await denied(family.tenant + "/" + other.child + "/bad.pdf");
      if (other.tenant !== family.tenant) await denied(other.tenant + "/" + family.child + "/bad.pdf");
    }
    await become(family.pupil, family.tenant);
    await denied(path + ".pdf");
    assert.deepEqual(await objects("student-documents"), []);
  }
  for (const family of families) {
    await become(family.adult, family.tenant);
    assert.deepEqual(await objects("student-documents"), [family.upload]);
  }
  console.log("Parent uploads and read-back passed. Staff files, malformed paths, pupils and foreign families isolated.");
  console.log("Storage object authorization passed: per-family parent reads, private staff files, tenant-scoped staff reads and the cross-tenant refusal.");
  // T-406: a manager who did not tick their own name is still a member.
  await query("reset role");
  const manager = await user(schools[0], "manager");
  const worker = await user(schools[0], "worker");
  const profileFor = async uid => (await query("select id from user_profiles where auth_user_id=$1", [uid])).rows[0].id;
  const creator = await profileFor(manager), member = await profileFor(worker);
  await query("set local role authenticated");
  await become(manager, schools[0]);
  const group = randomUUID();
  const create = ids => query(`insert into chat_channels(id,tenant_id,code,name,channel_type,created_by,member_ids)
    values($1,$2,'test-group','Équipe','group',$3,$4) returning scope`, [group, schools[0], creator, ids]);
  await query("savepoint no_creator");
  await assert.rejects(create([member]), err => err.code === "42501");
  await query("rollback to no_creator");
  assert.equal((await create([creator, member])).rows[0].scope, "internal");
  const post = async (id, reply = null) => query(
    `insert into chat_messages(id,tenant_id,channel_id,author_id,body,parent_message_id)
     values($1,$2,$3,current_user_profile_id(),'Test',$4)`, [id, schools[0], group, reply]);
  // Count and append only the current recipient's missing receipt. Retrying a
  // channel open must never modify an earlier receipt or mark one's own post.
  const unseen = `where channel_id=$1 and author_id<>current_user_profile_id()
    and not (read_by @> jsonb_build_array(jsonb_build_object('user_id',current_user_profile_id())))`;
  const unread = async channel => (await query("select id from chat_messages " + unseen,[channel])).rowCount;
  const mark = async channel => (await query(`update chat_messages set read_by=read_by ||
    jsonb_build_array(jsonb_build_object('user_id',current_user_profile_id(),'read_at',clock_timestamp()))
    ${unseen} returning id`, [channel])).rowCount;
  const readOnce = async channel => {
    assert.equal(await unread(channel), 1);
    assert.equal(await mark(channel), 1);
    assert.equal(await unread(channel), 0);
    assert.equal(await mark(channel), 0);
  };
  const message = randomUUID();
  await post(message);
  assert.equal(await unread(group), 0);
  await become(worker, schools[0]);
  await readOnce(group);
  await post(randomUUID(), message);
  const history = async () => (await query("select id from chat_messages where channel_id=$1", [group])).rowCount;
  assert.equal(await history(), 2);
  await become(manager, schools[0]);
  await readOnce(group);
  assert.equal(await history(), 2);
  for (const [actor, school] of [[staffA, schools[0]], [families[0].adult, schools[0]], [staffB, schools[1]]]) {
    await become(actor, school);
    assert.equal(await history(), 0);
    assert.equal(await mark(group), 0);
    await query("savepoint outsider");
    await assert.rejects(post(randomUUID()), err => err.code === "42501");
    await query("rollback to outsider");
  }
  console.log("Manager and worker group post/reply passed. Non-members denied.");

  await query("reset role");
  const admin = await user(schools[0], "super_admin");
  const account = await user(schools[0], "parent");
  const pair = [await profileFor(account), await profileFor(admin)];
  await query("update user_profiles set status='pending' where id=$1", [pair[0]]);
  await query(`insert into parents(tenant_id,parent_code,first_name,last_name,primary_phone,auth_user_id)
    values($1,'P-contact','Test','Contact','0550000099',$2)`, [schools[0], account]);
  const contacts = async () => (await query(`select id from chat_channels where tenant_id=$1
    and scope='portal' and channel_type='direct' and member_ids @> $2::uuid[] and cardinality(member_ids)=2`,
    [schools[0], pair])).rows;
  assert.deepEqual(await contacts(), []);
  await query("update user_profiles set status='active' where id=$1", [pair[0]]);
  const opened = await contacts();
  assert.equal(opened.length, 1, "Activation must create one contact");
  const contact = opened[0].id;
  for (const active of [false, true]) {
    await query("update parents set is_active=$1 where auth_user_id=$2", [active, account]);
  }
  assert.deepEqual(await contacts(), opened);
  await query("set local role authenticated");
  await become(account, schools[0]);
  await query("savepoint private_helper");
  await assert.rejects(query("select public.ensure_portal_contact($1,$2,null,true)", [pair[0],schools[0]]),
    err => err.code === "42501");
  await query("rollback to private_helper");
  assert.equal((await query("select id from open_parent_admin_channel()")).rows[0].id, contact);
  const sendContact = (id, reply) => query(`insert into chat_messages(id,tenant_id,channel_id,author_id,body,parent_message_id)
    values($1,$2,$3,current_user_profile_id(),'Contact',$4)`, [id,schools[0],contact,reply]);
  const hello = randomUUID();
  await sendContact(hello, null);
  await become(admin, schools[0]);
  await readOnce(contact);
  const answer = randomUUID();
  await sendContact(answer, hello);

  // Both approval and binding triggers run repeatedly after the conversation
  // already has a reply. Preserve history, unread state and notification IDs.
  await query("reset role");
  const notifications = async () => (await query("select id from notifications where link_entity_type='chat_channel' and link_entity_id=$1 order by id",[contact])).rows;
  const originalNotices = await notifications();
  assert.equal(originalNotices.length, 2);
  for (let repeat = 0; repeat < 3; repeat++) {
    for (const active of [false, true]) {
      await query("update user_profiles set status=$1 where id=$2", [active ? "active" : "pending",pair[0]]);
      await query("update parents set is_active=$1 where auth_user_id=$2", [active,account]);
    }
    assert.deepEqual(await contacts(), opened);
    assert.deepEqual(await notifications(), originalNotices);
  }
  await query("set local role authenticated");
  await become(account, schools[0]);
  assert.equal((await query("select id from open_parent_admin_channel()")).rows[0].id, contact);
  assert.deepEqual((await query("select id,parent_message_id from chat_messages where channel_id=$1 order by parent_message_id nulls first", [contact])).rows,
    [{id:hello,parent_message_id:null},{id:answer,parent_message_id:hello}]);
  await readOnce(contact);
  await become(admin, schools[0]);
  assert.equal(await unread(contact), 0);
  console.log("Repeated approval and rebinding preserved the same contact, reply, receipts and notifications.");
  const notice = "select target_user_id,created_by from notifications where link_entity_type='chat_channel' and link_entity_id=$1";
  assert.deepEqual((await query(notice, [contact])).rows, [{ target_user_id: pair[1], created_by: pair[0] }]);
  for (const [who, expected] of [[account,2], [families[0].adult,0]]) {
    await become(who, schools[0]);
    assert.equal(await mark(contact), 0);
    assert.deepEqual((await query(notice, [contact])).rows,
      who === account ? [{ target_user_id: pair[0], created_by: pair[1] }] : []);
    assert.equal((await query("select id from chat_messages where channel_id=$1", [contact])).rowCount, expected);
  }
  await query("reset role");
  assert.equal((await query("select id from audit_logs where entity_id=$1 and action='chat.parent_admin_channel_open'",
    [contact])).rowCount, 1);
  // A school without an administrator still accepts the binding. A late
  // parent grant resolves the local support fallback, never another school.
  const late = await user(schools[1], "student");
  const lateProfile = await profileFor(late);
  await query(`insert into parents(tenant_id,parent_code,first_name,last_name,primary_phone,auth_user_id)
    values($1,'P-late','Test','Contact','0550000098',$2)`, [schools[1], late]);
  const fallback = await profileFor(await user(schools[1], "support_staff"));
  const lateMembers = async () => (await query("select member_ids from chat_channels where $1=any(member_ids)",
    [lateProfile])).rows.map(row => row.member_ids.sort());
  assert.deepEqual(await lateMembers(), []);
  await query(`insert into role_assignments(tenant_id,user_profile_id,role_id)
    select $1,$2,id from roles where code='parent'`, [schools[1],lateProfile]);
  assert.deepEqual(await lateMembers(), [[lateProfile,fallback].sort()]);
  console.log("Parent activation, reactivation, manual reopen and private replies passed.");

  // T-544. The private object and its metadata have separate RLS policies.
  await query("reset role");
  const assignee = await user(schools[0], "worker");
  const peer = await user(schools[0], "worker");
  const responsible = await profileFor(assignee);
  const expense = randomUUID(), category = randomUUID();
  await query("insert into expense_categories(id,tenant_id,code,label_fr) values($1,$2,'other','Test')",
    [category, schools[0]]);
  await query(`insert into expense_tickets(id,tenant_id,ticket_number,title,description,category_id,
      requested_amount,justification,urgency,submitted_by,responsible_profile_id)
    values($1,$2,'E1','Test','Test',$3,100,'Test','medium',$4,$5)`,
    [expense,schools[0],category,member,responsible]);
  await query("set local role authenticated");
  const path = schools[0] + "/" + expense + "/";
  const addProof = name => query(`insert into expense_attachments(tenant_id,expense_id,storage_path,
      file_name,mime_type,size_bytes,uploaded_by)
    values($1,$2,$3,'test.pdf','application/pdf',10,current_user_profile_id()) returning id`,
    [schools[0],expense,name]);
  for (const [actor, file] of [[worker,"one.pdf"], [assignee,"two.pdf"]]) {
    await become(actor, schools[0]);
    await query("insert into storage.objects(bucket_id,name,owner_id) values('expense-receipts',$1,$2)",
      [path + file,actor]);
    assert.equal((await addProof(path + file)).rowCount, 1);
  }
  for (const [actor, school, count] of [[worker,0,2],[assignee,0,2],[peer,0,0],
    [families[0].adult,0,0],[staffB,1,0],[manager,0,2]]) {
    await become(actor, schools[school]);
    assert.equal((await query("select id from expense_attachments where expense_id=$1",[expense])).rowCount,count);
    assert.equal((await query("select id from storage.objects where bucket_id='expense-receipts' and name like $1",
      [path+"%"])).rowCount,count);
    if (actor !== manager) {
      assert.equal((await query("delete from expense_attachments where expense_id=$1",[expense])).rowCount,0);
    }
  }
  await become(peer, schools[0]);
  await query("savepoint unrelated_object");
  await assert.rejects(query("insert into storage.objects(bucket_id,name) values('expense-receipts',$1)",
    [path+"foreign.pdf"]), err => err.code === "42501");
  await query("rollback to unrelated_object");
  await query("savepoint unrelated");
  await assert.rejects(addProof(path+"unrelated.pdf"), err => err.code === "42501");
  await query("rollback to unrelated");
  await become(worker, schools[0]);
  await query("savepoint wrong_path");
  await assert.rejects(addProof(schools[0]+"/"+randomUUID()+"/other.pdf"), err => err.code === "42501");
  await query("rollback to wrong_path");
  await become(manager, schools[0]);
  assert.equal((await query("delete from expense_attachments where expense_id=$1",[expense])).rowCount,2);
  await become(worker, schools[0]);
  assert.equal((await query("select id from storage.objects where name=$1",[path+"one.pdf"])).rowCount,0);
  console.log("Expense submitter and assignee attach and read. Outsiders denied, removal restricted.");
} finally {
  await query("rollback");
  await db.end();
}
