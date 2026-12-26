// Only ephemeral local Auth credentials arrive on stdin. Never log bodies.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { SupabaseTimetableRepository } from "../../src/infrastructure/supabase/repositories/supabase-timetable-repository.ts";
import { coverageGaps } from "../../src/domain/calc/timetable/constraints.ts";

const { tenant, token, anon, profile } = JSON.parse(readFileSync(0,"utf8"));
Object.defineProperty(globalThis, "localStorage", { configurable: true,
  value: { getItem: key => key === "el-imtiyaz.session" ? JSON.stringify({tenantId:tenant}) : null } });
const origin = "http://127.0.0.1:54321";
let interrupt = false, refused = 0, writes = 0;
const client = createClient(origin, anon, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { headers: { Authorization: "Bearer " + token }, fetch: async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    assert.equal(url.origin, origin);
    if (url.pathname === "/rest/v1/timetable_entries") {
      if (init?.method === "PATCH") writes++;
      if (interrupt && url.searchParams.has("version_id")) {
        refused++;
        return Response.json({ code:"CI", message:"synthetic read interruption" }, { status:400 });
      }
    }
    return fetch(input, { ...init, redirect:"error" });
  }},
});
let stage = "setup";
try {
  const repo = new SupabaseTimetableRepository(client);
  const actor = { actorId:profile, actorName:"Test" };
  const { data:version } = await client.from("timetable_versions").select("*").single();
  assert.equal(version.status, "draft");
  const { data:cls } = await client.from("classes").select("id").eq("code","TT1").single();
  const read = async () => {
    const { data:rows,error } = await client.from("timetable_entries").select("*")
      .eq("version_id",version.id).order("id");
    assert(!error);
    assert.equal(rows.length,135);
    return rows;
  };
  stage = "input";
  const problem = await repo.loadProblem(version.academic_year_id);
  assert(problem.ok);
  assert.equal(problem.value.requirements.length,17);
  const gaps = rows => coverageGaps(problem.value,rows.map(r=>({classId:r.class_id,subjectId:r.subject_id})));
  const before = await read();
  const first = before.find(r=>r.class_id===cls.id && r.day==="monday" && r.period_index===1);
  const gap = gaps(before);
  assert.equal(gap.length,1);
  assert.equal(gap[0].requiredPeriods,8);
  assert.equal(gap[0].placedPeriods,7);
  const free = { day:"tuesday",periodIndex:5 };
  stage = "collision";
  assert.equal((await repo.moveEntry(first.id,{day:"monday",periodIndex:2},actor)).ok,false);
  stage = "interrupted read";
  interrupt = true;
  assert.equal((await repo.moveEntry(first.id,free,actor)).ok,false);
  interrupt = false;
  assert(refused > 0);
  assert.equal(writes,0);
  assert.deepEqual(await read(),before);
  stage = "valid move";
  assert.equal((await repo.moveEntry(first.id,free,actor)).ok,true);
  assert.equal(writes,1);
  const after = await read();
  assert.deepEqual(gaps(after),gap);
  const moved = after.find(r=>r.id===first.id);
  assert.equal(moved.day,free.day);
  assert.equal(moved.period_index,free.periodIndex);
  assert.equal(moved.source,"manual");
  assert.deepEqual(after.filter(r=>r.id!==first.id),before.filter(r=>r.id!==first.id));
  stage = "publication";
  assert.equal((await repo.publishVersion(version.id,actor)).ok,false);
  const {data:stored} = await client.from("timetable_versions").select("status").eq("id",version.id).single();
  assert.equal(stored.status,"draft");
  process.stdout.write("PASS");
} catch {
  process.stdout.write("Failed local " + stage);
  process.exitCode=1;
}
