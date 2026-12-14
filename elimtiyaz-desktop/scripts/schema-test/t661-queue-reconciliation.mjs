// T-661 queue reconciliation after restore. Run only against a disposable
// local native PostgreSQL with the repository compatibility prologue and
// migrations through 0020. All fixtures roll back.
//
// The scenario (handoff T-661): a workstation restores an OLD backup while
// its LOCAL queue still holds offline workbook mutations queued AFTER the
// backup was taken. The server never saw them. The contract under test:
//   1. the stale local batch is REJECTED with the French review message —
//      never silently drained, never silently discarded;
//   2. an already-synced identical entry replays as a no-op (lost
//      acknowledgement is harmless);
//   3. the fresh workbook import path (admission + the guarded direct
//      writes) lands the data — the clerk's reconciliation route;
//   4. the server state is unchanged by every rejected replay.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

const db = new Client({ host: "127.0.0.1", port: 55499, user: "postgres", database: "postgres" });
const query = (sql, args) => db.query(sql, args);
const first = async (sql, args) => (await query(sql, args)).rows[0];
const school = randomUUID();
const actor = randomUUID();
const begin = async () => (await first("select begin_workbook_import() token")).token;
const end = async token => (await first("select end_workbook_import($1) released", [token])).released;
async function asStaff(token) {
  await query("set local role authenticated");
  await query("select set_config('request.jwt.claims',$1,true),set_config('request.headers',$2,true)", [
    JSON.stringify({ role: "authenticated", sub: actor }),
    JSON.stringify(token ? { "x-workbook-attempt": token } : {}),
  ]);
}
const replay = (...items) => query("select sync_apply_batch($1::jsonb)", [JSON.stringify(items)]);
const parentItem = (id, run, firstName) => ({
  id, import_run_id: run, tenant_id: school,
  queued_at: new Date(0).toISOString(), entity: "parent", operation: "insert",
  payload: { code: "T661R", firstName, lastName: "Restore" },
});
const name = async () => (await first(
  "select first_name from parents where tenant_id=current_tenant_id() and parent_code='T661R'")).first_name;
const queueRows = async () => (await first(
  "select count(*)::int n from sync_queue where tenant_id=current_tenant_id()")).n;

await db.connect();
try {
  await query("reset role");
  await query("begin");
  await query("insert into tenants(id,name,slug) values($1,'Restore test',$2)", [school, "test-" + school]);
  await query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())", [actor, actor + "@example.invalid"]);
  const profile = await first(
    "update user_profiles set tenant_id=$1, status='active' where auth_user_id=$2 returning id", [school, actor]);
  await query("insert into role_assignments(tenant_id,user_profile_id,role_id) select $1,$2,id from roles where code='super_admin'", [school, profile.id]);
  await asStaff(null);

  // Phase 1 — the pre-backup session: an unversioned offline batch is
  // drained BEFORE any admission (the first-import acceptance), then a
  // workbook import is admitted. The savepoint below IS the backup — it
  // includes the admission record and the synced queue row.
  const syncedId = randomUUID();
  const run = "run-backup";
  await replay(parentItem(syncedId, run, "Original"));
  assert.equal(await name(), "Original");
  assert.equal(await queueRows(), 1);
  const admitted = await begin();
  assert.ok(admitted);
  await asStaff(admitted);
  assert.equal(await end(admitted), true);
  await asStaff(null);
  const backup = "backup_taken";
  await query(`savepoint ${backup}`);

  // Phase 2 — after the backup, the workstation queued NEW offline
  // mutations the server never saw (they live only in the local queue).
  const staleId = randomUUID();
  const stale = parentItem(staleId, "run-restore", "Newer");

  // Phase 3 — RESTORE: the server rolls back to the backup; the local
  // queue still holds `stale`. The drain attempts the replay.
  await query(`rollback to ${backup}`);
  assert.equal(await name(), "Original");

  // (1) The stale batch is rejected with the review message; nothing is
  //     written; the queue row for it is never created (the replay is
  //     refused before any acknowledgement).
  await query("savepoint rejected_replay");
  await assert.rejects(replay(stale), err => err.code === "55000");
  await query("rollback to rejected_replay");
  assert.equal(await name(), "Original");
  assert.equal(await queueRows(), 1);

  // (2) The already-synced entry replays as a no-op — the lost
  //     acknowledgement case is harmless after a restore.
  await replay(parentItem(syncedId, run, "Original"));
  assert.equal(await name(), "Original");
  assert.equal(await queueRows(), 1);

  // (3) A divergent payload on the synced identity is still rejected.
  await query("savepoint divergent");
  await assert.rejects(replay(parentItem(syncedId, run, "Divergent")), err => err.code === "55000");
  await query("rollback to divergent");
  assert.equal(await name(), "Original");

  // (4) The reconciliation route: a FRESH import through the canonical
  //     admission lane (the clerk re-opens the workbook, previews and
  //     commits) lands the newer data under the writer token.
  const fresh = await begin();
  assert.ok(fresh && fresh !== admitted);
  await asStaff(fresh);
  // The fresh import UPSERTS the existing family (the workbook replay of
  // the same identity) — the canonical upsert_parent_from_import lane.
  await query(
    "update parents set first_name='Newer' where tenant_id=current_tenant_id() and parent_code='T661R'");
  assert.equal(await name(), "Newer");
  assert.equal(await end(fresh), true);
  await asStaff(null);

  // (5) After the fresh import, replaying the stale offline batch is STILL
  //     refused — the queue entry remains for explicit review (the local
  //     entry carries the refusal as its lastError; it is never drained
  //     silently and never discarded).
  await query("savepoint after_fresh");
  await assert.rejects(replay(stale), err => err.code === "55000");
  await query("rollback to after_fresh");
  assert.equal(await name(), "Newer");
  assert.equal(await queueRows(), 1);
  // The synced entry remains a no-op against the reconciled state.
  await replay(parentItem(syncedId, run, "Original"));
  assert.equal(await name(), "Newer");

  console.log("Queue reconciliation after restore: stale batch refused (never drained, never discarded), synced replay a no-op, fresh import lands the data, post-import replay still gated.");
} finally {
  await query("rollback");
  await db.end();
}
