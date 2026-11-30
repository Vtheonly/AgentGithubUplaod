/**
 * T-639 — the 0010_placement_drafts RPC verification against the LOCAL
 * OFFLINE database (the Rule-3 gate; zero remote egress).
 *
 * The ADR-039 persona matrix (the t-627/t-588 pattern): seed as postgres,
 * then SET ROLE authenticated + session claims for each caller persona
 * (super_admin → teacher → parent → cross-tenant → anon), RESET ROLE
 * between personas.
 *
 * Run: node scripts/schema-test/t639-placement-draft-rpc.mjs   (server on 5433)
 */
import { Client } from "pg";

const PORT = Number(process.env.LOCAL_PG_PORT || 5433);
const ADMIN_UID = "00000000-0000-0000-0000-00000000e711";
const CLERK2_UID = "00000000-0000-0000-0000-00000000e712";
const TEACHER_UID = "00000000-0000-0000-0000-00000000e713";
const PARENT_UID = "00000000-0000-0000-0000-00000000e714";
const claims = (sub, tenantId) =>
  JSON.stringify({ sub, role: "authenticated", app_metadata: { tenant_id: tenantId } });

let failures = 0;
function check(label, ok, detail = "") {
  console.log((ok ? "OK   " : "FAIL ") + label + (detail ? " — " + detail : ""));
  if (!ok) failures++;
}

const c = new Client({ host: "127.0.0.1", port: PORT, user: "postgres", database: "postgres" });
await c.connect();

// ── Phase 1: seed a tenant + the personas (as postgres) ────────────────────
const tenant = await c.query(
  `insert into tenants (name, slug, country, default_locale, default_currency, timezone, is_active)
   values ('T639 Tenant', 't639-tenant', 'DZ', 'fr', 'DZD', 'Africa/Algiers', true) returning id`,
);
const tenantId = tenant.rows[0].id;
const other = await c.query(
  `insert into tenants (name, slug, country, default_locale, default_currency, timezone, is_active)
   values ('T639 Other', 't639-other', 'DZ', 'fr', 'DZD', 'Africa/Algiers', true) returning id`,
);
const otherTenantId = other.rows[0].id;

async function provisionPersona(authUid, email, name, roleCode, tId = tenantId) {
  await c.query(
    `insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now()) on conflict (id) do nothing`,
    [authUid, email],
  );
  await c.query(
    `update user_profiles set tenant_id = $1, display_name = $2, status = 'active' where auth_user_id = $3`,
    [tId, name, authUid],
  );
  const prof = await c.query(`select id from user_profiles where auth_user_id = $1`, [authUid]);
  await c.query(
    `insert into role_assignments (tenant_id, user_profile_id, role_id)
     select $1, $2, r.id from roles r where r.code = $3 limit 1`,
    [tId, prof.rows[0].id, roleCode],
  );
  return prof.rows[0].id;
}
const adminProfileId = await provisionPersona(ADMIN_UID, "t639-admin@elimtiyaz.dz", "Amina Admin", "super_admin");
const clerk2ProfileId = await provisionPersona(CLERK2_UID, "t639-clerk2@elimtiyaz.dz", "Karim Clerc", "super_admin");
await provisionPersona(TEACHER_UID, "t639-teacher@elimtiyaz.dz", "T639 Teacher", "teacher");
await provisionPersona(PARENT_UID, "t639-parent@elimtiyaz.dz", "T639 Parent", "parent");

const draftPayload = (year = "2027-2028", grade = "1ap") => ({
  version: 1,
  targetYearCode: year,
  targetGradeLevel: grade,
  assignedMap: [["stu-1", "draft-cls-1"]],
  customClassDrafts: [],
  modifiedClassPatches: [],
  savedAt: "2026-11-30T10:00:00.000Z",
});

async function asPersona(uid, tId, fn) {
  await c.query("reset role");
  await c.query("set role authenticated");
  await c.query("select set_config('request.jwt.claims', $1, false)", [claims(uid, tId)]);
  try {
    return await fn();
  } finally {
    await c.query("reset role");
  }
}

// ── Phase 2: the super_admin caller — the CAS matrix ───────────────────────
await asPersona(ADMIN_UID, tenantId, async () => {
  // 1. The honest null for an absent context.
  const read0 = await c.query("select read_placement_draft($1, $2) as d", ["2027-2028", "1ap"]);
  check("reader returns NULL for an absent context", read0.rows[0].d === null);

  // 2. Create with expected 0 → revision 1.
  const up1 = await c.query("select upsert_placement_draft($1, $2, $3, $4) as r", [
    "2027-2028", "1ap", 0, JSON.stringify(draftPayload()),
  ]);
  check("create with expected 0 → revision 1", up1.rows[0].r.revision === 1 && up1.rows[0].r.created === true,
    JSON.stringify(up1.rows[0].r));

  // 3. The read carries revision + owner display name + payload.
  const read1 = await c.query("select read_placement_draft($1, $2) as d", ["2027-2028", "1ap"]);
  const d1 = read1.rows[0].d;
  check("read carries revision/ownerName/payload", d1.revision === 1 && d1.ownerName === "Amina Admin"
    && d1.payload.targetYearCode === "2027-2028" && d1.payload.assignedMap.length === 1,
    JSON.stringify({ revision: d1.revision, ownerName: d1.ownerName }));

  // 4. Update with the CURRENT revision → revision 2.
  const up2 = await c.query("select upsert_placement_draft($1, $2, $3, $4) as r", [
    "2027-2028", "1ap", 1, JSON.stringify({ ...draftPayload(), assignedMap: [["stu-1", "draft-cls-1"], ["stu-2", null]] }),
  ]);
  check("update with the current revision → revision 2", up2.rows[0].r.revision === 2 && up2.rows[0].r.created === false,
    JSON.stringify(up2.rows[0].r));
});

// 5. A second clerk updates (ownership switches) then the FIRST clerk's
//    stale tab writes on the old revision → P040 with stored revision/owner.
await asPersona(CLERK2_UID, tenantId, async () => {
  const up3 = await c.query("select upsert_placement_draft($1, $2, $3, $4) as r", [
    "2027-2028", "1ap", 2, JSON.stringify({ ...draftPayload(), assignedMap: [["stu-1", "draft-cls-2"]] }),
  ]);
  check("the second clerk's current-revision write → revision 3 (ownership switches)",
    up3.rows[0].r.revision === 3, JSON.stringify(up3.rows[0].r));
});
await asPersona(ADMIN_UID, tenantId, async () => {
  try {
    await c.query("select upsert_placement_draft($1, $2, $3, $4) as r", [
      "2027-2028", "1ap", 2, JSON.stringify(draftPayload()),
    ]);
    check("the stale-tab write (expected 2, stored 3) is refused", false, "no exception raised");
  } catch (e) {
    const detail = JSON.parse(e.detail || "{}");
    check("the stale-tab write is refused with SQLSTATE P0401", e.code === "P0401", e.code + " " + e.message.slice(0, 60));
    check("the P040 detail carries the stored revision + the other clerk's name",
      detail.storedRevision === 3 && detail.ownerName === "Karim Clerc" && !!detail.savedAt,
      e.detail);
  }
  // 6. The create/create conflict: expected 0 while the row exists → P040.
  try {
    await c.query("select upsert_placement_draft($1, $2, $3, $4) as r", [
      "2027-2028", "1ap", 0, JSON.stringify(draftPayload()),
    ]);
    check("the create/create conflict (expected 0, row exists) is refused", false, "no exception raised");
  } catch (e) {
    check("the create/create conflict is refused with P040 + stored revision", e.code === "P0401" && JSON.parse(e.detail).storedRevision === 3, e.code);
  }
  // 7. Update on an ABSENT context with expected > 0 → P040 (never resurrect).
  try {
    await c.query("select upsert_placement_draft($1, $2, $3, $4) as r", [
      "2027-2028", "2ap", 4, JSON.stringify(draftPayload("2027-2028", "2ap")),
    ]);
    check("the stale write on an absent context (expected 4, row gone) is refused", false, "no exception raised");
  } catch (e) {
    check("the absent-context stale write is refused with P040 (storedRevision 0)",
      e.code === "P0401" && JSON.parse(e.detail || "{}").storedRevision === 0, e.code);
  }
  // 8. Structural gates: version mismatch, year/grade mismatch, non-object.
  for (const [label, payload] of [
    ["wrong version refused", { ...draftPayload(), version: 2 }],
    ["payload/context mismatch refused", draftPayload("2026-2027", "1ap")],
    ["non-object payload refused", "not-an-object"],
  ]) {
    try {
      await c.query("select upsert_placement_draft($1, $2, $3, $4) as r", ["2027-2028", "1ap", 3, JSON.stringify(payload)]);
      check(label, false, "no exception raised");
    } catch (e) {
      check(label + " (22023)", e.code === "22023", e.code);
    }
  }
  // 9. The audit trail: every accepted save audited with the actor.
  const audit = await c.query(
    `select actor_id, after_json->>'revision' as rev from audit_logs
      where tenant_id = $1 and action = 'placement_draft.save' order by occurred_at`,
    [tenantId],
  );
  check("three audited saves (rev 1, 2, 3) with the server-resolved actors",
    audit.rows.length === 3 && audit.rows[0].rev === "1" && audit.rows[0].actor_id === adminProfileId
      && audit.rows[2].actor_id === clerk2ProfileId && audit.rows[2].rev === "3",
    JSON.stringify(audit.rows.map((r) => [r.rev, r.actor_id === adminProfileId ? "admin" : "clerk2"])));
});

// ── Phase 3: the clear — same CAS ──────────────────────────────────────────
await asPersona(CLERK2_UID, tenantId, async () => {
  try {
    await c.query("select clear_placement_draft($1, $2, $3) as r", ["2027-2028", "1ap", 2]);
    check("the stale clear (expected 2, stored 3) is refused", false, "no exception raised");
  } catch (e) {
    check("the stale clear is refused with P040", e.code === "P0401", e.code);
  }
  const clr = await c.query("select clear_placement_draft($1, $2, $3) as r", ["2027-2028", "1ap", 3]);
  check("the current-revision clear succeeds", clr.rows[0].r.cleared === true && clr.rows[0].r.absent === false, JSON.stringify(clr.rows[0].r));
  const clr2 = await c.query("select clear_placement_draft($1, $2, $3) as r", ["2027-2028", "1ap", 0]);
  check("re-clearing the absent context is the idempotent success", clr2.rows[0].r.absent === true, JSON.stringify(clr2.rows[0].r));
  const clearedAudit = await c.query(
    `select count(*)::int as n from audit_logs where tenant_id = $1 and action = 'placement_draft.clear'`,
    [tenantId],
  );
  check("the clear is audited", clearedAudit.rows[0].n === 1, String(clearedAudit.rows[0].n));
});

// ── Phase 4: the audience gates ─────────────────────────────────────────────
await asPersona(TEACHER_UID, tenantId, async () => {
  const read = await c.query("select read_placement_draft($1, $2) as d", ["2027-2028", "1ap"]);
  check("a teacher (staff, no manage_school_years) READS the draft", read.rows[0].d === null); // absent now — the read itself must succeed
  try {
    await c.query("select upsert_placement_draft($1, $2, $3, $4) as r", ["2027-2028", "3ap", 0, JSON.stringify(draftPayload("2027-2028", "3ap"))]);
    check("a teacher WITHOUT manage_school_years cannot write", false, "no exception raised");
  } catch (e) {
    check("a teacher WITHOUT manage_school_years cannot write (42501)", e.code === "42501", e.code);
  }
});
await asPersona(PARENT_UID, tenantId, async () => {
  try {
    await c.query("select read_placement_draft($1, $2) as d", ["2027-2028", "1ap"]);
    check("a parent cannot read (staff surface)", false, "no exception raised");
  } catch (e) {
    check("a parent cannot read (42501)", e.code === "42501", e.code);
  }
  try {
    await c.query("select upsert_placement_draft($1, $2, $3, $4) as r", ["2027-2028", "1ap", 0, JSON.stringify(draftPayload())]);
    check("a parent cannot write", false, "no exception raised");
  } catch (e) {
    check("a parent cannot write (42501)", e.code === "42501", e.code);
  }
  // Direct table access: the RLS select policy hides other-tenant rows and
  // there is NO write lane (no grant, no policy).
  const direct = await c.query("select count(*)::int as n from placement_drafts");
  check("direct table SELECT sees zero rows for a parent (RLS)", direct.rows[0].n === 0, String(direct.rows[0].n));
});

// ── Phase 5: cross-tenant isolation ─────────────────────────────────────────
await asPersona(ADMIN_UID, tenantId, async () => {
  await c.query("select upsert_placement_draft($1, $2, $3, $4) as r", ["2027-2028", "4ap", 0, JSON.stringify(draftPayload("2027-2028", "4ap"))]);
});
const OTHER_TENANT_ADMIN_UID = "00000000-0000-0000-0000-00000000e715";
const otherAdminProfile = await provisionPersona(OTHER_TENANT_ADMIN_UID, "t639-other-admin@elimtiyaz.dz", "Other Admin", "super_admin", otherTenantId);
await asPersona(OTHER_TENANT_ADMIN_UID, otherTenantId, async () => {
  const read = await c.query("select read_placement_draft($1, $2) as d", ["2027-2028", "4ap"]);
  check("a cross-tenant caller reads NULL (tenant-scoped reader)", read.rows[0].d === null);
  try {
    await c.query("select upsert_placement_draft($1, $2, $3, $4) as r", ["2027-2028", "4ap", 1, JSON.stringify(draftPayload("2027-2028", "4ap"))]);
    check("a cross-tenant write on another tenant's row is refused (stale-read → P040, no resurrection)",
      false, "no exception raised");
  } catch (e) {
    check("a cross-tenant write cannot touch the other tenant's row", e.code === "P0401", e.code + " — the write resolved to the CALLER's tenant where no row exists");
  }
  // The caller CAN create a draft in its OWN tenant under the same key shape.
  const own = await c.query("select upsert_placement_draft($1, $2, $3, $4) as r", ["2027-2028", "4ap", 0, JSON.stringify(draftPayload("2027-2028", "4ap"))]);
  check("the same-context key in the caller's OWN tenant creates independently (revision 1)",
    own.rows[0].r.revision === 1, JSON.stringify(own.rows[0].r));
});

// ── Phase 6: anon + the CHECK constraint ────────────────────────────────────
await c.query("reset role");
await c.query("set role anon");
try {
  await c.query("select read_placement_draft($1, $2)", ["2027-2028", "1ap"]);
  check("anon cannot execute the reader (no grant)", false, "no exception raised");
} catch (e) {
  check("anon cannot execute the reader", e.code === "42501", e.code);
}
await c.query("reset role");
try {
  await c.query(
    `insert into placement_drafts (tenant_id, academic_year_code, grade_level, revision, owner_profile_id, payload)
     values ($1, '2027-2028', '99zz', 1, null, '{}')`,
    [tenantId],
  );
  check("the grade CHECK constraint rejects an out-of-vocabulary level", false, "no exception raised");
} catch (e) {
  check("the grade CHECK constraint rejects an out-of-vocabulary level (23514)", e.code === "23514", e.code);
}

await c.end();
console.log(failures === 0 ? "\nT-639 placement-draft persona matrix: ALL GREEN" : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
