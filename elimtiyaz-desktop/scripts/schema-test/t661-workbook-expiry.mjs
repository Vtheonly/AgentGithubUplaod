// Run only against a disposable local native PostgreSQL with the repository
// compatibility prologue and the full migration chain. All fixtures roll back.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { readFileSync } from "node:fs";

const db = new Client({ host: "127.0.0.1", port: 55499, user: "postgres", database: "postgres" });
const query = (sql, args) => db.query(sql, args);
const first = async (sql, args) => (await query(sql, args)).rows[0];
const schools = [randomUUID(), randomUUID()];
const actors = [randomUUID(), randomUUID(), randomUUID()];
const begin = async () => (await first("select begin_workbook_import() token")).token;
const end = async token => (await first("select end_workbook_import($1) released", [token])).released;
async function asStaff(index, token) {
  await query("set local role authenticated");
  await query("select set_config('request.jwt.claims',$1,true),set_config('request.headers',$2,true)", [
    JSON.stringify({ role: "authenticated", sub: actors[index] }),
    JSON.stringify(token ? { "x-workbook-attempt": token } : {}),
  ]);
}
const edit = () => query("update academic_years set label='Revised' where code='2026-2027' and tenant_id=current_tenant_id()");
async function blocked(code) {
  await query("savepoint rejected");
  await assert.rejects(edit(), err => err.code === code);
  await query("rollback to rejected");
}
await db.connect();
try {
  await query("begin");
  for (const school of schools) {
    await query("insert into tenants(id,name,slug) values($1,'Admission test',$2)", [school, "test-" + school]);
    await query(`insert into academic_years(tenant_id,code,label,start_date,end_date,term_structure,is_current,is_archived)
      values($1,'2026-2027','Original','2026-09-01','2027-06-30','trimester',true,false)`, [school]);
  }
  for (const [index, actor] of actors.entries()) {
    await query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())", [actor, actor + "@example.invalid"]);
    const tenant = schools[index === 2 ? 1 : 0];
    const profile = await first("update user_profiles set tenant_id=$1, status='active' where auth_user_id=$2 returning id", [tenant, actor]);
    await query("insert into role_assignments(tenant_id,user_profile_id,role_id) select $1,$2,id from roles where code='super_admin'", [tenant, profile.id]);
  }
  // SEC-119: exercise legacy RPC permissions inside this rollback-only fixture.
  const signatures = ["batch_register_family(uuid,jsonb,jsonb,uuid,text)", "purge_expired_backups(uuid)"];
  for (const signature of signatures) {
    const acl = await first(`select has_function_privilege('anon',$1,'execute') as anonymous,
      has_function_privilege('authenticated',$1,'execute') as signed_in,
      has_function_privilege('service_role',$1,'execute') as scheduler`, [signature]);
    assert.deepEqual(acl, { anonymous: false, signed_in: true, scheduler: true });
  }
  const actorId = async () => (await first("select current_user_profile_id() id")).id;
  const register = (school, actor) => query(
    "select parent_id from batch_register_family($1,$2,'[]'::jsonb,$3)",
    [school, JSON.stringify({ first_name: "Local", last_name: "Trial", primary_phone: "0550000001" }), actor],
  );
  const purge = school => query("select * from purge_expired_backups($1)", [school]);
  const denied = async action => {
    await query("savepoint refused_rpc");
    await assert.rejects(action(), err => err.code === "42501");
    await query("rollback to refused_rpc");
  };
  await query("savepoint permissions");
  await asStaff(1);
  const colleague = await actorId();
  await asStaff(0);
  const self = await actorId();
  await denied(() => register(schools[1], self));
  await denied(() => register(schools[0], colleague));
  await denied(() => purge(schools[1]));
  assert.equal((await purge(schools[0])).rowCount, 0);
  await query("reset role");
  const setRole = async role => {
    await query("reset role");
    await query("update role_assignments set role_id=(select id from roles where code=$1) where user_profile_id=$2", [role, self]);
    await asStaff(0);
  };
  await setRole("teacher");
  await denied(() => register(schools[0], self));
  await denied(() => purge(schools[0]));
  await setRole("financial_officer");
  await denied(() => register(schools[0], self));
  assert.equal((await purge(schools[0])).rowCount, 0);
  await setRole("support_staff");
  await denied(() => purge(schools[0]));
  assert.equal((await register(schools[0], self)).rowCount, 1);
  await query("reset role");
  await query("set local role service_role");
  await query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ role: "service_role" })]);
  assert.equal((await purge(schools[1])).rowCount, 0);
  await query("rollback to permissions");
  console.log("SEC-119 legacy registration and backup caller checks passed.");
  await asStaff(0);
  const replay = (...items) => query("select sync_apply_batch($1::jsonb)", [JSON.stringify(items)]);
  const item = { id: randomUUID(), import_run_id: "old-import", tenant_id: schools[0],
    queued_at: new Date(0).toISOString(), entity: "parent", operation: "insert",
    payload: { code: "T661", firstName: "Original", lastName: "Replay" } };
  await replay(item);
  const name = async () => (await first("select first_name from parents where tenant_id=current_tenant_id() and parent_code='T661'")).first_name;
  assert.equal(await name(), "Original");
  assert.equal((await first("select has_function_privilege(current_user,'public.sync_apply_batch_v5_internal(jsonb)','execute') allowed")).allowed, false);
  const amount = async () => first("select count(*)::int n, sum(amount)::int total from payments where tenant_id=current_tenant_id()");
  const payment = { ...item, id: randomUUID(), entity: "payment",
    payload: { parentId: "T661", receiptNumber: "IMP-admission-T1", amount: 100, method: "cash",
      category: "tuition", status: "paid", collectedAt: "2026-10-01T09:00:00Z" } };
  await replay(payment);
  assert.deepEqual(await amount(), { n: 1, total: 100 });
  // A failing second mutation must undo the successful first payment and
  // its queue acknowledgement in the same database statement.
  const tentative = { ...payment, id: randomUUID(),
    payload: { ...payment.payload, receiptNumber: "IMP-admission-T2" } };
  await query("savepoint failed_batch");
  await assert.rejects(replay(tentative, { ...item, payload: { ...item.payload, firstName: "Conflict" } }),
    err => err.code === "55000");
  await query("rollback to failed_batch");
  assert.deepEqual(await amount(), { n: 1, total: 100 });
  assert.equal((await first("select count(*)::int n from sync_queue where id=$1", [tentative.id])).n, 0);
  // T-074: section changes already flow through students_audit_row_change.
  // Require both keys and the authenticated actor, even on direct updates.
  const level = randomUUID(), sectionA = randomUUID(), sectionB = randomUUID();
  await query("reset role");
  await query(`insert into academic_levels(id,tenant_id,cycle,year_label,year_number,grade_code,sort_order)
    values ($1,$2,'primaire','1AP',1,'1ap',1)`, [level, schools[0]]);
  for (const [id, section] of [[sectionA, "A"], [sectionB, "B"]]) {
    await query(`insert into classes(id,tenant_id,academic_year_id,academic_level_id,section,code)
      select $1,tenant_id,id,$2,$3,$3 from academic_years where tenant_id=$4`,
      [id, level, section, schools[0]]);
  }
  await asStaff(0);
  const child = randomUUID();
  await query(`insert into students(id,tenant_id,parent_id,student_code,first_name,last_name,date_of_birth,class_id)
    select $1,tenant_id,id,'S074','Test','Test','2015-01-01',$2 from parents
    where tenant_id=current_tenant_id() and parent_code='T661'`, [child, sectionA]);
  for (let repeat = 0; repeat < 2; repeat++) {
    assert.equal((await query("update students set class_id=$1 where id=$2", [sectionB, child])).rowCount, 1);
  }
  const trail = await query(`select before_json->>'class_id' as previous, after_json->>'class_id' as current
    from audit_logs where entity_id=$1 and action='student.update' and tenant_id=current_tenant_id()
    and actor_id=(select id from user_profiles where auth_user_id=auth.uid())`, [child]);
  assert.deepEqual(trail.rows, [{ previous: sectionA, current: sectionB }]);
  await asStaff(2);
  assert.equal((await query("select id from audit_logs where entity_id=$1", [child])).rowCount, 0);
  await asStaff(0);
  console.log("One authenticated class transfer recorded, no duplicate on retry or cross-school visibility.");
  // ACAD-515. A promotion clears the current class. The source must
  // still come from history, and no old-year class may be billed into.
  await query("savepoint enrollment");
  await query("reset role");
  const nextYear = randomUUID(), nextClass = randomUUID();
  await query(`insert into academic_years(id,tenant_id,code,label,start_date,end_date,term_structure,is_current,is_archived)
    values($1,$2,'2027-2028','Next','2027-09-01','2028-06-30','trimester',false,false)`,[nextYear,schools[0]]);
  await query(`insert into classes(id,tenant_id,academic_year_id,academic_level_id,section,code)
    values($1,$2,$3,$4,'A','Next')`,[nextClass,schools[0],nextYear,level]);
  await query(`insert into student_academic_histories(tenant_id,student_id,academic_year,cycle,grade_code,
    grade_year,class_id,gpa,decision) values($1,$2,'2026-2027','primaire','1ap',1,$3,12,'promoted')`,
    [schools[0],child,sectionB]);
  assert.equal((await first("select class_name from student_academic_histories where student_id=$1",[child])).class_name,"B");
  // Exercise an older history snapshot that predates the name stamp too.
  await query("update student_academic_histories set class_name=null where student_id=$1",[child]);
  await query("update students set class_id=null, grade_level_code='2ap' where id=$1",[child]);
  await asStaff(0);
  await query(`select fn_generate_re_enrollment_candidates(id,$1) from academic_years
    where tenant_id=current_tenant_id() and code='2026-2027'`, [nextYear]);
  const candidate = await first("select id,source_class_name from re_enrollments where student_id=$1",[child]);
  const enroll = (id, grade) => query("select fn_re_enroll_student($1,$2,$3)", [candidate.id,grade,id]);
  const totals = () => first(`select
    (select count(*) from ledger_entries where student_id=$1) as charges,
    (select count(*) from installments where student_id=$1) as schedule`, [child]);
  const beforePlacement = await totals();
  for (const [id,grade] of [[sectionB,"1ap"],[nextClass,"2ap"]]) {
    await query("savepoint invalid_assignment");
    await assert.rejects(enroll(id,grade), err => err.code === "22023");
    await query("rollback to invalid_assignment");
    assert.deepEqual(await totals(),beforePlacement);
    assert.equal((await first("select class_id from students where id=$1",[child])).class_id,null);
    assert.equal((await first("select status from re_enrollments where id=$1",[candidate.id])).status,"waiting");
  }
  assert.equal(candidate.source_class_name,"B");
  await query("savepoint no_class");
  await enroll(null,"1ap");
  assert.equal((await first("select class_id from students where id=$1",[child])).class_id,null);
  await query("rollback to no_class");
  await enroll(nextClass,"1ap");
  assert.equal((await first("select class_id from students where id=$1",[child])).class_id,nextClass);
  // T-532: drive the actual placement RPC with two sections, including
  // unknown gender (NULL), and keep unrelated sections untouched.
  const parallel = randomUUID(), untouched = randomUUID();
  const extra = [randomUUID(),randomUUID(),randomUUID()];
  await query("reset role");
  for (const [id,section] of [[parallel,"B"],[untouched,"C"]]) {
    await query(`insert into classes(id,tenant_id,academic_year_id,academic_level_id,section,code)
      values($1,$2,$3,$4,$5,$6)`,[id,schools[0],nextYear,level,section,"Next-"+section]);
  }
  await asStaff(0);
  for (const [i,id] of extra.entries()) {
    await query(`insert into students(id,tenant_id,parent_id,student_code,first_name,last_name,
      date_of_birth,gender,class_id,grade_level_code)
      select $1,tenant_id,parent_id,$2,'Test','Test','2015-01-01',$3,$4,'1ap' from students where id=$5`,
      [id,"S532-"+i,["male","female",null][i],i===1 ? untouched : nextClass,child]);
  }
  const roster = async () => (await query(`select s.id,s.class_id,s.grade_level_code,s.gender,c.academic_year_id
    from students s join classes c on c.id=s.class_id where s.id=any($1::uuid[]) order by s.id`,
    [[child,...extra]])).rows;
  const classes = (await first("select public.workstation_snapshot()->'classes' roster")).roster;
  assert.deepEqual(classes.find(c=>c.id===parallel),{
    id:parallel, name:"Next-B", grade_code:"1ap", academic_year_id:nextYear,
  });
  const original = await roster();
  assert.equal(original.length,4);
  const assign = (studentId,targetClassId,gradeLevel="1ap") => ({studentId,targetClassId,gradeLevel});
  const split = assignments => first(`select fn_finalize_class_placements(p_target_year_id=>$1,
    p_student_assignments=>$2::jsonb,p_actor_profile_id=>current_user_profile_id()) result`,
    [nextYear,JSON.stringify(assignments)]);
  const moves = [assign(extra[0],parallel),assign(extra[2],parallel)];
  for (const [invalid,code] of [[assign(child,nextClass,"2ap"),"22023"],[assign(child,sectionB),"23503"]]) {
    await query("savepoint invalid_split");
    await assert.rejects(split([...moves,invalid]), err => err.code===code);
    await query("rollback to invalid_split");
    assert.deepEqual(await roster(),original);
  }
  assert.equal((await split(moves)).result.assignedStudentsCount,2);
  await asStaff(1);
  const final = await roster();
  assert.deepEqual(final, original.map(row => row.id===extra[0] || row.id===extra[2]
    ? {...row,class_id:parallel} : row));
  assert.ok(final.every(row => row.academic_year_id===nextYear && row.grade_level_code==="1ap"));
  assert.equal(final.find(row => row.id===extra[2]).gender,null);
  console.log("Two-section split retained grade, year, unknown gender and unchanged section. Invalid batches rolled back.");
  await query("rollback to enrollment");
  console.log("Re-enrollment retained the source class, rejected old year and wrong grade, accepted target class.");

  await query("savepoint schedule");
  await query("reset role");
  await query("insert into subjects(tenant_id,code,name_fr) values($1,'test','Test')",[schools[0]]);
  const fixture = readFileSync(new URL("../ci/timetable-draft.sql",import.meta.url),"utf8");
  await query(fixture.replaceAll(":'tenant'", "'" + schools[0] + "'"));
  await asStaff(0);
  assert.equal((await first("select count(*)::int n from timetable_entries")).n,135);
  assert.equal((await first("select sum(weekly_hours)::int n from class_subjects")).n,136);
  await query("rollback to schedule");
  console.log("Authenticated 135/136 fixture ready.");
  const old = await begin();
  assert.ok(old);
  const digest = "a".repeat(64);
  const checkpoint = async (key = digest) =>
    (await first("select workbook_checkpoint($1) state", [key])).state;
  const track = async (token, generation = null) =>
    (await first("select track_workbook($1,$2,$3) ok", [token, digest, generation])).ok;
  const complete = async token => (await first("select complete_workbook($1) ok", [token])).ok;
  assert.equal(await track(old), true);
  const pending = await checkpoint();
  assert.equal(pending.incomplete, true);
  assert.equal((await checkpoint("b".repeat(64))).other_pending, true);
  await asStaff(0, old);
  await query("update parents set first_name=first_name where parent_code='T661' and tenant_id=current_tenant_id()");
  await query("savepoint cancelled_chunk");
  await query("update payments set amount=amount where tenant_id=current_tenant_id()");
  await query("rollback to cancelled_chunk");
  await query("reset role");
  assert.deepEqual((await first("select writes from workbook_progress where attempt=$1", [old])).writes, { parents: 1 });
  await asStaff(1, old);
  assert.equal(await complete(old), false);
  await blocked("55P03");
  assert.equal(await end(old), false);
  await asStaff(2);
  assert.deepEqual(await checkpoint(), { generation: null, incomplete: false, other_pending: false });
  const other = await begin();
  assert.ok(other);
  await asStaff(2, other);
  assert.equal((await edit()).rowCount, 1);
  assert.equal(await end(other), true);

  // Owner fixture simulates elapsed time only. All business writes and
  // reservation RPCs under test use the authenticated role.
  await query("reset role");
  await query("update workbook_admission set expires_at=clock_timestamp()-interval '1 second' where tenant_id=$1", [schools[0]]);
  await asStaff(0, old);
  await blocked("55000");
  assert.equal(await complete(old), false);
  assert.deepEqual(await checkpoint(), pending);
  await asStaff(1);
  const next = await begin();
  assert.ok(next && next !== old);
  await asStaff(0, old);
  assert.equal(await end(old), false);
  await blocked("55P03");
  await asStaff(1, next);
  assert.equal(await track(next), false);
  assert.equal(await track(next, pending.generation), true);
  assert.equal(await complete(old), false);
  assert.equal((await checkpoint()).incomplete, true);
  assert.equal((await first("select label from academic_years where tenant_id=current_tenant_id() and code='2026-2027'")).label, "Original");
  await query("update parents set first_name='Correction' where tenant_id=current_tenant_id() and parent_code='T661'");
  assert.equal(await name(), "Correction");
  assert.equal((await query("update payments set amount=120 where tenant_id=current_tenant_id() and payment_number='IMP-admission-T1'")).rowCount, 1);
  assert.deepEqual(await amount(), { n: 1, total: 120 });
  const collections = ["payments", "installments", "ledger_entries", "debt_summary"];
  const collection = key => first(`select read_${key}_collection() rows`);
  const pendingRead = async action => {
    await query("savepoint pending_read");
    await assert.rejects(action(), error => error.code === "55000" && /Import/.test(error.message));
    await query("rollback to pending_read");
  };
  await asStaff(0);
  await pendingRead(amount);
  for (const key of collections) await pendingRead(() => collection(key));
  for (const sql of [
    "select pull_payments_for_sync(current_tenant_id())",
    "select * from compute_debt_aging_summary()",
    "select read_dashboard_kpis('2026-2027')",
    "select read_dashboard_revenue_by_month('2026-09-01','2026-11-01')",
    "select read_dashboard_debt_aging('2026-2027')",
  ]) await pendingRead(() => query(sql));
  await asStaff(0, next); // A copied attempt alone grants no access.
  await pendingRead(amount);
  await asStaff(2);
  assert.deepEqual(await amount(), { n: 0, total: null });
  for (const key of collections) assert.deepEqual((await collection(key)).rows, []);
  await asStaff(1, next);
  assert.equal((await collection("payments")).rows[0].amount, 120);
  await query("savepoint interrupted");
  assert.equal(await end(next), true);
  await asStaff(1, next);
  await pendingRead(amount);
  await asStaff(0);
  await pendingRead(() => collection("payments"));
  const review = async generation => query("select set_config('request.headers',$1,true)",
    [JSON.stringify({ "x-workbook-review": generation })]);
  await review(pending.generation);
  await pendingRead(amount);
  await review((await checkpoint()).generation);
  assert.deepEqual(await amount(), { n: 1, total: 120 });
  assert.equal((await collection("payments")).rows[0].amount, 120);
  await query("rollback to interrupted");
  assert.equal(await complete(next), true);
  await asStaff(0);
  assert.deepEqual(await amount(), { n: 1, total: 120 });
  assert.equal((await collection("payments")).rows[0].amount, 120);
  await asStaff(1, next);
  console.log("Pending finance reads blocked, isolated review and completed reads passed.");
  assert.equal((await checkpoint()).incomplete, false);
  assert.notEqual((await checkpoint()).generation, pending.generation);
  // A delayed batch can arrive after completion, before the separate release RPC.
  const sealed = await checkpoint();
  assert.equal(await track(next, sealed.generation), false);
  await blocked("55000");
  await query("savepoint late_batch");
  await assert.rejects(
    query("update payments set amount=125 where tenant_id=current_tenant_id() and payment_number='IMP-admission-T1'"),
    err => err.code === "55000",
  );
  await query("rollback to late_batch");
  assert.deepEqual(await checkpoint(), sealed);
  assert.deepEqual(await amount(), { n: 1, total: 120 });
  assert.equal(await end(next), true);
  assert.equal(await complete(next), false);
  await asStaff(1);
  const fresh = await begin();
  assert.ok(fresh && fresh !== next);
  assert.equal(await track(fresh, sealed.generation), true);
  assert.equal(await complete(fresh), true);
  assert.equal(await end(fresh), true);
  console.log("Workbook progress, transaction rollback, expired writer and fresh generation checks passed.");
  await asStaff(0);
  assert.equal((await edit()).rowCount, 1);
  await replay(payment);
  assert.deepEqual(await amount(), { n: 1, total: 120 });
  for (const receiptNumber of [payment.payload.receiptNumber, "IMP-admission-T2"]) {
    const stale = { ...payment, id: randomUUID(), queued_at: "2099-01-01T00:00:00Z",
      payload: { ...payment.payload, receiptNumber, amount: 80 } };
    await query("savepoint financial_replay");
    await assert.rejects(replay(stale), err => err.code === "55000");
    await query("rollback to financial_replay");
    assert.deepEqual(await amount(), { n: 1, total: 120 });
  }
  console.log("Correction survived a lost acknowledgement, changed receipt and duplicate offline payment.");
  // Lost acknowledgement: exact replay must not undo a newer change.
  await replay(item);
  assert.equal(await name(), "Correction");
  for (const mutation of [
    { ...item, payload: { ...item.payload, firstName: "Divergent" } },
    { ...item, id: randomUUID() },
    // A fast workstation previously overwrote the correction after release.
    { ...item, id: randomUUID(), queued_at: "2099-01-01T00:00:00Z",
      payload: { ...item.payload, firstName: "Outdated" } },
  ]) {
    await query("savepoint stale");
    await assert.rejects(replay(mutation), err => err.code === "55000");
    await query("rollback to stale");
    assert.equal(await name(), "Correction");
  }
  console.log("Lost acknowledgement, changed payload, stale queued workbook and internal RPC isolation passed.");
  console.log("Workbook expiry, wrong actor, tenant independence, stale release and ordinary edit after release passed.");
} finally {
  await query("rollback");
  await db.end();
}
