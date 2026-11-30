/**
 * t-639-placement-draft-repository.test.ts — T-639 / ADR-039 leg 2: the
 * PlacementDraftRepository seam (the domain contract + both twins + the
 * composite wiring).
 *
 * What this suite pins:
 *
 *   A. The mock twin's CAS semantics — the 0010 RPC contract mirrored
 *      in memory: create/revision 1, current-revision update/revision 2
 *      with the ownership switch, the stale-tab conflict carrying the
 *      stored revision + the other clerk's name, the create/create
 *      conflict, the absent-context stale write (never a resurrection),
 *      the idempotent absent-clear, the stale-clear conflict.
 *   B. The Supabase twin's RPC contract (a fake client): read maps the
 *      payload (null → null); upsert sends the exact RPC arguments; the
 *      typed SQLSTATE P0401 (with the DETAIL json) maps to the conflict
 *      OUTCOME (never an Err — the conflict is the contract); other
 *      errors surface as Err; clear maps both outcomes.
 *   C. Migration 0010 content pins: the table + PK + grade CHECK, the
 *      staff RLS select policy, NO write grants (the CAS RPCs are the
 *      only write lane), the three RPC signatures, the
 *      manage_school_years gate, the P0401 code, the audit note, the
 *      narrow grants.
 *   D. The composite wiring: the placementDrafts slot exists in both
 *      composites (the t-550 census pins the full 58).
 *
 * Run:
 *   npx vitest run src/tests/infrastructure/t-639-placement-draft-repository.test.ts
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  MockPlacementDraftRepository,
  type PlacementDraftActor,
} from "../../infrastructure/mock/repositories/mock-placement-draft-repository";
import { SupabasePlacementDraftRepository } from "../../infrastructure/supabase/repositories/supabase-placement-draft-repository";
import { mockRepositories } from "../../infrastructure/mock/mock-composite";
import type { PlacementDraftPayload } from "../../domain/repository/placement-draft-repository";

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, rel), "utf8");

const payload = (assigned = 1): PlacementDraftPayload => ({
  version: 1,
  targetYearCode: "2027-2028",
  targetGradeLevel: "1ap",
  assignedMap: Array.from({ length: assigned }, (_, i) => [`stu-${i + 1}`, i % 2 === 0 ? "draft-cls-1" : null] as const),
  customClassDrafts: [],
  modifiedClassPatches: [],
  savedAt: "2026-11-30T10:00:00.000Z",
});

const ACTOR_A: PlacementDraftActor = { profileId: "profile-a", displayName: "Amina Admin" };
const ACTOR_B: PlacementDraftActor = { profileId: "profile-b", displayName: "Karim Clerc" };

/* ------------------------------------------------------------------ */
/*  A. The mock twin — the in-memory CAS mirror                        */
/* ------------------------------------------------------------------ */

describe("T-639 A — the mock twin's CAS semantics", () => {
  it("create with expected 0 → revision 1; read returns the record with the actor's name", async () => {
    const repo = new MockPlacementDraftRepository(() => ACTOR_A);
    const absent = await repo.read("2027-2028", "1ap");
    expect(absent.ok && absent.value).toBeNull(); // absent → null
    const r = await repo.upsert("2027-2028", "1ap", 0, payload());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toEqual({ kind: "saved", revision: 1, created: true });

    const readBack = await repo.read("2027-2028", "1ap");
    expect(readBack.ok && readBack.value?.revision).toBe(1);
    expect(readBack.ok && readBack.value?.ownerName).toBe("Amina Admin");
    expect(readBack.ok && readBack.value?.payload.assignedMap).toHaveLength(1);
  });

  it("the current-revision write updates (revision 2) and switches ownership to the overwriter", async () => {
    let actor = ACTOR_A;
    const repo = new MockPlacementDraftRepository(() => actor);
    await repo.upsert("2027-2028", "1ap", 0, payload());
    actor = ACTOR_B;
    const r = await repo.upsert("2027-2028", "1ap", 1, payload(2));
    expect(r.ok && r.value).toEqual({ kind: "saved", revision: 2, created: false });
    const readBack = await repo.read("2027-2028", "1ap");
    expect(readBack.ok && readBack.value?.ownerName).toBe("Karim Clerc");
    expect(readBack.ok && readBack.value?.payload.assignedMap).toHaveLength(2);
  });

  it("the stale-tab write is refused as the conflict carrying the stored revision + the other clerk's name", async () => {
    let actor = ACTOR_A;
    const repo = new MockPlacementDraftRepository(() => actor);
    await repo.upsert("2027-2028", "1ap", 0, payload());
    actor = ACTOR_B;
    await repo.upsert("2027-2028", "1ap", 1, payload(2)); // rev 2, Karim
    actor = ACTOR_A;
    const stale = await repo.upsert("2027-2028", "1ap", 1, payload(3)); // Amina's stale tab
    expect(stale.ok && stale.value.kind).toBe("conflict");
    if (!stale.ok || stale.value.kind !== "conflict") return;
    expect(stale.value.conflict.storedRevision).toBe(2);
    expect(stale.value.conflict.ownerName).toBe("Karim Clerc");
    expect(stale.value.conflict.savedAt).toBeTruthy();
    // Nothing was written: the read still shows Karim's revision 2.
    const readBack = await repo.read("2027-2028", "1ap");
    expect(readBack.ok && readBack.value?.revision).toBe(2);
    expect(readBack.ok && readBack.value?.payload.assignedMap).toHaveLength(2);
  });

  it("the create/create conflict (expected 0 while the row exists) is refused", async () => {
    const repo = new MockPlacementDraftRepository(() => ACTOR_A);
    await repo.upsert("2027-2028", "1ap", 0, payload());
    const again = await repo.upsert("2027-2028", "1ap", 0, payload(2));
    expect(again.ok && again.value.kind).toBe("conflict");
    if (!again.ok || again.value.kind !== "conflict") return;
    expect(again.value.conflict.storedRevision).toBe(1);
  });

  it("a stale write on an ABSENT context is refused (storedRevision 0 — never a resurrection)", async () => {
    const repo = new MockPlacementDraftRepository(() => ACTOR_A);
    const r = await repo.upsert("2027-2028", "2ap", 4, payload());
    expect(r.ok && r.value.kind).toBe("conflict");
    if (!r.ok || r.value.kind !== "conflict") return;
    expect(r.value.conflict.storedRevision).toBe(0);
    expect(r.value.conflict.ownerName).toBeNull();
  });

  it("clear: the current revision succeeds; re-clearing the absent context is the idempotent success; a stale clear conflicts", async () => {
    const repo = new MockPlacementDraftRepository(() => ACTOR_A);
    await repo.upsert("2027-2028", "1ap", 0, payload());
    const stale = await repo.clear("2027-2028", "1ap", 0);
    expect(stale.ok && stale.value.kind).toBe("conflict"); // expected 0 ≠ stored 1
    const good = await repo.clear("2027-2028", "1ap", 1);
    expect(good.ok && good.value).toEqual({ kind: "cleared", absent: false });
    const again = await repo.clear("2027-2028", "1ap", 0);
    expect(again.ok && again.value).toEqual({ kind: "cleared", absent: true });
    const gone = await repo.read("2027-2028", "1ap");
    expect(gone.ok && gone.value).toBeNull();
  });

  it("contexts are isolated: (year, grade) keys never collide", async () => {
    const repo = new MockPlacementDraftRepository(() => ACTOR_A);
    await repo.upsert("2027-2028", "1ap", 0, payload());
    const other = await repo.upsert("2027-2028", "2ap", 0, payload(2));
    expect(other.ok && other.value.kind).toBe("saved");
    const read1 = await repo.read("2027-2028", "1ap");
    const read2 = await repo.read("2027-2028", "2ap");
    expect(read1.ok && read1.value?.payload.assignedMap).toHaveLength(1);
    expect(read2.ok && read2.value?.payload.assignedMap).toHaveLength(2);
  });
});

/* ------------------------------------------------------------------ */
/*  B. The Supabase twin's RPC contract (a fake client)                */
/* ------------------------------------------------------------------ */

/** A minimal fake Supabase client capturing rpc calls. */
function fakeClient(handlers: {
  read?: { data: unknown; error: unknown };
  upsert?: { data: unknown; error: unknown };
  clear?: { data: unknown; error: unknown };
}) {
  const calls: Array<{ fn: string; args?: unknown }> = [];
  return {
    calls,
    client: {
      rpc: vi.fn(async (fn: string, args?: unknown) => {
        calls.push({ fn, args });
        if (fn === "read_placement_draft") {
          return handlers.read ?? { data: null, error: null };
        }
        if (fn === "upsert_placement_draft") {
          return handlers.upsert ?? { data: { saved: true, revision: 1, created: true }, error: null };
        }
        if (fn === "clear_placement_draft") {
          return handlers.clear ?? { data: { cleared: true, absent: false }, error: null };
        }
        return { data: null, error: { message: `unexpected rpc ${fn}` } };
      }),
    } as never,
  };
}

describe("T-639 B — the Supabase placement-draft repository", () => {
  it("read maps the RPC payload (revision/owner/payload); absent → null", async () => {
    const { client } = fakeClient({
      read: {
        data: {
          revision: 3,
          ownerProfileId: "profile-b",
          ownerName: "Karim Clerc",
          savedAt: "2026-11-30T09:00:00Z",
          payload: { ...payload(4), version: 1 },
        },
        error: null,
      },
    });
    const repo = new SupabasePlacementDraftRepository(client);
    const r = await repo.read("2027-2028", "1ap");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value?.revision).toBe(3);
    expect(r.value?.ownerName).toBe("Karim Clerc");
    expect(r.value?.payload.assignedMap).toHaveLength(4);

    const { client: emptyClient } = fakeClient({ read: { data: null, error: null } });
    const r2 = await new SupabasePlacementDraftRepository(emptyClient).read("2027-2028", "1ap");
    expect(r2.ok && r2.value).toBeNull();
  });

  it("upsert sends the exact RPC arguments and maps the saved outcome", async () => {
    const { client, calls } = fakeClient({});
    const repo = new SupabasePlacementDraftRepository(client);
    const r = await repo.upsert("2027-2028", "1ap", 2, payload(5));
    expect(r.ok && r.value).toEqual({ kind: "saved", revision: 1, created: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].fn).toBe("upsert_placement_draft");
    expect(calls[0].args).toEqual({
      p_year: "2027-2028",
      p_grade: "1ap",
      p_expected_revision: 2,
      p_payload: payload(5),
    });
  });

  it("the typed P0401 (with the DETAIL json) maps to the CONFLICT outcome — never an Err", async () => {
    const { client } = fakeClient({
      upsert: {
        data: null,
        error: {
          code: "P0401",
          message: "upsert_placement_draft: conflit — ce brouillon a été modifié par un autre agent",
          details: JSON.stringify({
            storedRevision: 3,
            ownerName: "Karim Clerc",
            savedAt: "2026-11-30T09:00:00Z",
          }),
        },
      },
    });
    const repo = new SupabasePlacementDraftRepository(client);
    const r = await repo.upsert("2027-2028", "1ap", 2, payload());
    expect(r.ok).toBe(true); // the conflict is the CONTRACT, not a failure
    if (!r.ok) return;
    expect(r.value.kind).toBe("conflict");
    if (r.value.kind !== "conflict") return;
    expect(r.value.conflict.storedRevision).toBe(3);
    expect(r.value.conflict.ownerName).toBe("Karim Clerc");
    expect(r.value.conflict.savedAt).toBe("2026-11-30T09:00:00Z");
  });

  it("a P0401 with malformed/absent detail degrades to the honest unknowns (storedRevision 0)", async () => {
    const { client } = fakeClient({
      upsert: { data: null, error: { code: "P0401", message: "conflit" } },
    });
    const r = await new SupabasePlacementDraftRepository(client).upsert("2027-2028", "1ap", 1, payload());
    expect(r.ok && r.value.kind).toBe("conflict");
    if (!r.ok || r.value.kind !== "conflict") return;
    expect(r.value.conflict.storedRevision).toBe(0);
    expect(r.value.conflict.ownerName).toBeNull();
  });

  it("other RPC errors surface as Err (fail-loud)", async () => {
    const { client } = fakeClient({
      upsert: { data: null, error: { code: "42501", message: "seul le personnel autorisé" } },
    });
    const r = await new SupabasePlacementDraftRepository(client).upsert("2027-2028", "1ap", 0, payload());
    expect(r.ok).toBe(false);
  });

  it("clear maps both outcomes + the P0401 conflict", async () => {
    const ok = fakeClient({ clear: { data: { cleared: true, absent: false }, error: null } });
    const rOk = await new SupabasePlacementDraftRepository(ok.client).clear("2027-2028", "1ap", 3);
    expect(rOk.ok && rOk.value).toEqual({ kind: "cleared", absent: false });

    const absent = fakeClient({ clear: { data: { cleared: true, absent: true }, error: null } });
    const rAbsent = await new SupabasePlacementDraftRepository(absent.client).clear("2027-2028", "1ap", 0);
    expect(rAbsent.ok && rAbsent.value).toEqual({ kind: "cleared", absent: true });

    const conflict = fakeClient({
      clear: {
        data: null,
        error: {
          code: "P0401",
          message: "clear_placement_draft: conflit",
          details: JSON.stringify({ storedRevision: 7, ownerName: "Amina Admin", savedAt: "2026-11-30T09:00:00Z" }),
        },
      },
    });
    const rConflict = await new SupabasePlacementDraftRepository(conflict.client).clear("2027-2028", "1ap", 3);
    expect(rConflict.ok && rConflict.value.kind).toBe("conflict");
    if (!rConflict.ok || rConflict.value.kind !== "conflict") return;
    expect(rConflict.value.conflict.storedRevision).toBe(7);
  });
});

/* ------------------------------------------------------------------ */
/*  C. Migration 0010 content pins                                     */
/* ------------------------------------------------------------------ */

describe("T-639 C — migration 0010 content pins", () => {
  const sql = read("../../../supabase/migrations/0010_placement_drafts.sql");

  it("the table: the T-628 key triple as the PK + the grade CHECK + the revision fence", () => {
    expect(sql).toContain("create table public.placement_drafts");
    expect(sql).toContain("constraint placement_drafts_pkey PRIMARY KEY (tenant_id, academic_year_code, grade_level)");
    expect(sql).toContain("constraint placement_drafts_grade_level_check");
    expect(sql).toContain("'1ere_annee'::text, '2eme_annee'::text, '3eme_annee'::text");
    expect(sql).toContain("constraint placement_drafts_revision_positive_check CHECK (revision >= 1)");
  });

  it("RLS: the staff select policy; NO write policies and NO table write grants (the CAS RPCs are the only write lane)", () => {
    expect(sql).toContain("alter table public.placement_drafts enable row level security");
    expect(sql).toContain("create policy placement_drafts_select");
    expect(sql).toContain("tenant_id = public.current_tenant_id()");
    expect(sql).toContain("public.profile_has_staff_role(public.current_user_profile_id())");
    expect(sql).toContain("grant select on public.placement_drafts to authenticated");
    // The forbidden lanes do not exist:
    expect(sql).not.toContain("grant insert");
    expect(sql).not.toContain("grant update");
    expect(sql).not.toContain("grant delete");
    expect(sql).not.toContain("create policy placement_drafts_insert");
    expect(sql).not.toContain("create policy placement_drafts_update");
    expect(sql).not.toContain("create policy placement_drafts_delete");
  });

  it("the CAS RPC trio: signatures, the manage_school_years gate, the P0401 code, the audit note", () => {
    expect(sql).toContain("create or replace function public.upsert_placement_draft(");
    expect(sql).toContain("create or replace function public.read_placement_draft(p_year text, p_grade text)");
    expect(sql).toContain("create or replace function public.clear_placement_draft(");
    expect(sql).toContain("public.has_permission('manage_school_years')");
    expect(sql).toContain("errcode = 'P0401'");
    expect(sql).toContain("'brouillon de constitution des classes'");
    // Identity is server-side only: no client-supplied identity PARAMETER
    // on any RPC (the audit call's p_tenant_id := v_tenant named arg is
    // the server-derived value, not a parameter).
    expect(sql).not.toContain("p_user_id");
    for (const sig of [
      "upsert_placement_draft(",
      "read_placement_draft(",
      "clear_placement_draft(",
    ]) {
      const at = sql.indexOf(sig);
      const head = sql.slice(at, sql.indexOf(")", at));
      expect(head).not.toContain("p_tenant_id");
      expect(head).not.toContain("p_user_id");
    }
  });

  it("the grants: revoked from public+anon, granted to authenticated", () => {
    expect(sql).toContain("revoke all on function public.read_placement_draft(text, text) from public, anon");
    expect(sql).toContain("revoke all on function public.upsert_placement_draft(text, text, bigint, jsonb) from public, anon");
    expect(sql).toContain("revoke all on function public.clear_placement_draft(text, text, bigint) from public, anon");
    expect(sql).toContain("grant execute on function public.upsert_placement_draft(text, text, bigint, jsonb) to authenticated, service_role");
  });
});

/* ------------------------------------------------------------------ */
/*  D. The composite wiring                                            */
/* ------------------------------------------------------------------ */

describe("T-639 D — the composite wiring", () => {
  it("the placementDrafts slot exists in the mock composite", () => {
    expect(mockRepositories.placementDrafts).toBeDefined();
    expect(typeof mockRepositories.placementDrafts.read).toBe("function");
    expect(typeof mockRepositories.placementDrafts.upsert).toBe("function");
    expect(typeof mockRepositories.placementDrafts.clear).toBe("function");
  });
});
