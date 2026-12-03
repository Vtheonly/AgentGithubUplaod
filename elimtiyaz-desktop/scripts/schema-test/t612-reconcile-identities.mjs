/** Self-contained offline T-612/AUDIT-512 persona + >1000-row matrix.
 * Uses the canonical fresh chain and authenticated SQL; no remote URLs.
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import assert from 'node:assert/strict';

const port = Number(process.env.LOCAL_PG_PORT ?? 5441);
const server = spawn(process.execPath, [fileURLToPath(new URL('./local-pg.mjs', import.meta.url)), 'start', '--fresh', '--port', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
let startup = '';
server.stdout.on('data', (d) => { startup += d; });
server.stderr.on('data', (d) => { startup += d; });
let c;
try {
  const deadline = Date.now() + 180000;
  while (!c) {
    if (server.exitCode !== null) throw new Error(startup);
    const candidate = new Client({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' });
    try { await candidate.connect(); c = candidate; }
    catch { await candidate.end().catch(() => {}); if (Date.now() > deadline) throw new Error(startup); await new Promise((r) => setTimeout(r, 200)); }
  }
  const tenant = async (slug) => (await c.query("insert into tenants(name,slug) values('FAKE Auditor test',$1) returning id", [slug])).rows[0].id;
  const t = await tenant('t612-a');
  const other = await tenant('t612-b');
  const personas = {};
  for (const role of ['super_admin', 'financial_officer', 'support_staff', 'teacher', 'parent']) {
    const uid = (await c.query("insert into auth.users(id,email,email_confirmed_at) values(gen_random_uuid(),$1,now()) returning id", [`t612-${role}@example.invalid`])).rows[0].id;
    await c.query("update user_profiles set tenant_id=$1,status='active' where auth_user_id=$2", [t, uid]);
    await c.query("insert into role_assignments(tenant_id,user_profile_id,role_id) select $1,p.id,r.id from user_profiles p cross join roles r where p.auth_user_id=$2 and r.code=$3 limit 1", [t, uid, role]);
    personas[role] = uid;
  }
  const parent = async (tenantId, code) => (await c.query("insert into parents(tenant_id,parent_code,first_name,last_name,primary_phone) values($1,$2,'FAKE','Test','0550000000') returning id", [tenantId, code])).rows[0].id;
  const p = await parent(t, 'PAR-T612');
  const op = await parent(other, 'PAR-OTHER');
  await c.query("insert into students(tenant_id,parent_id,student_code,first_name,last_name,date_of_birth) select $1,$2,'ELV-'||n,'FAKE','Student','2015-01-01'::date from generate_series(1,1501) n", [t, p]);
  await c.query("insert into students(tenant_id,parent_id,student_code,first_name,last_name,date_of_birth,deleted_at) values($1,$2,'ELV-DELETED','FAKE','Deleted','2015-01-01',now()),($3,$4,'ELV-FOREIGN','FAKE','Foreign','2015-01-01',null)", [t, p, other, op]);
  let checks = 0;
  const check = (label, ok) => { assert.ok(ok, label); checks++; console.log('PASS', label); };
  for (const [role, uid] of Object.entries(personas)) {
    await c.query('reset role');
    await c.query('set role authenticated');
    await c.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: uid, role: 'authenticated', app_metadata: { tenant_id: t } })]);
    if (['teacher', 'parent'].includes(role)) {
      await assert.rejects(c.query('select read_reconcile_inputs()'), /forbidden/); checks++; console.log('PASS', role, 'denied');
      continue;
    }
    const data = (await c.query('select read_reconcile_inputs() data')).rows[0].data;
    check(role + ' complete population', data.students.length === 1501);
    check(role + ' excludes deleted/foreign', data.students.every((s) => !['ELV-DELETED', 'ELV-FOREIGN'].includes(s.student_code)));
    check(role + ' minimal keys', data.students.every((s) => Object.keys(s).sort().join(',') === 'id,student_code'));
    // The permanent BEGIN/ROLLBACK verification script, executed verbatim.
    const results = await c.query(readFileSync(new URL('../verify_t-612.sql', import.meta.url), 'utf8'));
    const rows = results.flatMap((r) => r.rows ?? []);
    check(role + ' reusable SQL checks', rows.length === 3 && rows.every((r) => r.passed));
  }
  await c.query('reset role');
  await c.query('set role anon');
  await c.query("select set_config('request.jwt.claims','{}',false)");
  await assert.rejects(c.query('select read_reconcile_inputs()'), /forbidden|permission denied/); checks++; console.log('PASS anon denied');
  await c.query('reset role');
  check('RLS remains enabled', (await c.query("select relrowsecurity from pg_class where oid='public.students'::regclass")).rows[0].relrowsecurity);
  console.log(JSON.stringify({ checks, failed: 0, students: 1501, remoteCalls: 0 }));
} finally {
  await c?.end().catch(() => {});
  server.kill('SIGTERM');
}
