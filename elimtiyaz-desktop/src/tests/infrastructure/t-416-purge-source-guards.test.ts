import { baseline, functionDDL } from "../_helpers/schema";
/** Safety invariants for the single deployed purge RPC. */
import { describe, expect, it } from "vitest";

/** First index of a `delete from <table>` branch for a table. */
function firstDeleteIndex(table: string, sqlLower: string): number {
  const m = sqlLower.match(new RegExp(`delete\\s+from\\s+${table.replace(/\./g, "\\.")}\\b`));
  if (!m || m.index === undefined) return -1;
  return m.index;
}

/** All `delete from X` target tables in order of appearance. */
function deleteTargets(sqlLower: string): string[] {
  return [...sqlLower.matchAll(/delete\s+from\s+([\w.]+)/g)].map((m) => m[1]);
}

/** All `select count(*) into v_n from X` dry-run branches in order. */
function countTargets(sqlLower: string): string[] {
  return [...sqlLower.matchAll(/select\s+count\(\*\)\s+into\s+v_n\s+from\s+([\w.]+)/g)].map(
    (m) => m[1],
  );
}

/** Exercise the deployed definition, including the approval closure. */
function canonicalInvariantSuite(fileName: string, sql: string): void {
  const sqlLower = sql.toLowerCase();

  describe(`T-416 — ${fileName}: the three safety gates`, () => {
    it("gate 1 — super_admin role OR a DB-superuser console session (never a PostgREST role)", () => {
      expect(sql).toContain("public.has_role('super_admin')");
      // The console path is gated on session_user rolsuper (PostgREST's
      // anon/authenticated/service_role are never superuser).
      expect(sql).toContain("rolname = session_user and rolsuper");
      // …and the gate FAILS CLOSED (returns forbidden) rather than falling through.
      expect(sql).toContain("'code', 'forbidden'");
    });

    it("gate 2 — tenant resolution is fail-closed (never a null-tenant match-everything)", () => {
      expect(sql).toContain("coalesce(p_tenant_id, public.current_tenant_id())");
      expect(sql).toContain("'code', 'tenant_unresolved'");
      expect(sql).toContain("'code', 'invalid_tenant'");
      // The resolved tenant must exist in tenants before anything else runs.
      expect(sql).toContain("from public.tenants where id = v_tenant");
    });

    it("gate 3 — the typed phrase gates EXECUTE mode only (dry-run never deletes)", () => {
      expect(sql).toContain("if not p_dry_run and coalesce(btrim(p_confirm_phrase), '') <> 'PURGER'");
      expect(sql).toContain("'code', 'confirmation_required'");
    });

    it("dry-run is the DEFAULT parameter (the issue's cannot-be-triggered-accidentally bar)", () => {
      expect(sql).toMatch(/p_dry_run\s+boolean\s+default\s+true/i);
    });
  });

  describe(`T-416 — ${fileName}: dry-run/execute parity + the FK-safe order`, () => {
    it("every delete family has a matching dry-run count branch (the preview cannot drift)", () => {
      const dels = deleteTargets(sqlLower);
      const cnts = countTargets(sqlLower);
      expect(dels.length).toBeGreaterThan(0);
      expect(new Set(dels)).toEqual(new Set(cnts));
      expect(dels.length).toBe(cnts.length);
    });

    it("the financial closure runs children-first (allocations before payments before parents)", () => {
      const alloc = firstDeleteIndex("public.payment_allocations", sqlLower);
      const pay = firstDeleteIndex("public.payments", sqlLower);
      const inst = firstDeleteIndex("public.installments", sqlLower);
      const parents = firstDeleteIndex("public.parents", sqlLower);
      expect(alloc).toBeGreaterThan(-1);
      expect(alloc).toBeLessThan(pay);
      expect(pay).toBeGreaterThan(-1);
      expect(pay).toBeLessThan(inst); // payments die with their allocations gone; installments follow
      expect(inst).toBeLessThan(parents);
    });

    it("students die BEFORE parents (students.parent_id is on delete restrict)", () => {
      const students = firstDeleteIndex("public.students", sqlLower);
      const parents = firstDeleteIndex("public.parents", sqlLower);
      expect(students).toBeGreaterThan(-1);
      expect(students).toBeLessThan(parents);
    });

    it("the portal closure runs messages → channels → profiles → auth.users", () => {
      const msgs = firstDeleteIndex("public.chat_messages", sqlLower);
      const channels = firstDeleteIndex("public.chat_channels", sqlLower);
      const profiles = firstDeleteIndex("public.user_profiles", sqlLower);
      const authUsers = firstDeleteIndex("auth.users", sqlLower);
      expect(msgs).toBeLessThan(channels);
      expect(channels).toBeLessThan(profiles);
      expect(profiles).toBeLessThan(authUsers);
    });

    it("the sync-queue cleanup is the LAST family (staging reflects the purged domain)", () => {
      const queue = firstDeleteIndex("public.sync_queue", sqlLower);
      const last = Math.max(...deleteTargets(sqlLower).map((t) => firstDeleteIndex(t, sqlLower)));
      expect(queue).toBe(last);
    });
  });

  describe(`T-416 — ${fileName}: THE NO-INTERFERENCE CONTRACT (the owner's directive)`, () => {
    it("NEVER touches the backup family — no delete/drop/alter on backup_archives or the backup RPCs", () => {
      expect(sqlLower).not.toMatch(/delete\s+from\s+(public\.)?backup_archives/);
      expect(sqlLower).not.toMatch(/(drop|alter)\s+(table|function|index)[^;]*backup/);
      expect(sqlLower).not.toContain("purge_expired_backups");
    });

    it("NEVER touches the sync infrastructure — no drop/alter/call on the queue or the sync RPCs", () => {
      expect(sqlLower).not.toMatch(/(drop|alter)\s+(table|function)[^;]*sync_queue/);
      // Operational references to the sync RPCs are banned — a bare textual
      // mention inside the never-touched DOCUMENTATION comment is fine (the
      // header names what is preserved by design).
      expect(sqlLower).not.toMatch(/(drop|alter)\s+function[^;]*(mark_sync_queue_processed|upsert_parent_from_import|upsert_student_from_import)/);
      expect(sqlLower).not.toMatch(/(call|perform|select)\s+[^;]*(mark_sync_queue_processed|upsert_parent_from_import|upsert_student_from_import)\s*\(/);
      // …and the function body (the plpgsql block between the CREATE and the
      // grants) contains no statement touching them at all.
      const body = sqlLower;
      for (const banned of ["mark_sync_queue_processed", "upsert_parent_from_import", "upsert_student_from_import"]) {
        expect(body).not.toContain(banned);
      }
    });

    it("the ONLY sync_queue deletes carry the five-domain-entity filter (PURGE-501)", () => {
      const queueDeletes = [...sqlLower.matchAll(/delete\s+from\s+public\.sync_queue[^;]*;/g)].map(
        (m) => m[0],
      );
      expect(queueDeletes.length).toBeGreaterThan(0);
      for (const d of queueDeletes) {
        expect(d).toContain("entity in ('parent', 'student', 'payment', 'installment', 'ledger_entry')");
        expect(d).toContain("tenant_id = v_tenant");
      }
      // And the function RETURNS the untouched remainder as evidence.
      expect(sql).toContain("'sync_queue_other'");
    });

    it("audit_logs is INSERT-ONLY — the purge writes one entry and deletes no history", () => {
      expect(sqlLower).not.toMatch(/delete\s+from\s+(public\.)?audit_logs/);
      expect(sqlLower).not.toMatch(/(drop|alter)\s+(table|function)[^;]*audit/);
      const auditWrites = [...sql.matchAll(/public\.write_audit_log\(/g)];
      expect(auditWrites.length).toBe(1);
      expect(sql).toContain("'system.purge_student_parent_domain'");
      // The audit entry is written in EXECUTE mode only (dry-run changed nothing).
      expect(sql).toContain("if not p_dry_run then");
    });

    it("NEVER touches the academic catalog or the workforce/operations domains", () => {
      const never: string[] = [
        "public.academic_years",
        "public.academic_levels",
        "public.subjects",
        "public.classes",
        "public.class_subjects",
        "public.filieres",
        "public.timetable_",
        "public.rooms",
        "public.personnel",
        "public.salary_",
        "public.workforce_",
        "public.expense_",
        "public.suppliers",
        "public.inventory_",
        "public.pending_receipts", // the OPERATIONS purchase-receipt table (ADR-027 naming trap)
        "public.releve_entries", // personnel timesheet
        "public.workflow_runs", // engine history — the §15.26 forensic precedent
        "public.ai_request_logs",
        "public.tasks",
      ];
      for (const table of never) {
        const re = new RegExp(`delete\\s+from\\s+${table.replace(/\./g, "\\.")}`);
        expect(sqlLower.match(re)).toBeNull();
      }
    });
  });

  describe(`T-416 — ${fileName}: the boundary guards`, () => {
    it("the receipts family is guarded by an information_schema existence check (§57c)", () => {
      const guard = sqlLower.indexOf("information_schema.tables");
      const receipts = firstDeleteIndex("public.receipts", sqlLower);
      expect(guard).toBeGreaterThan(-1);
      expect(receipts).toBeGreaterThan(-1);
      // The existence check wraps the receipts branch.
      expect(receipts).toBeGreaterThan(guard);
      expect(sqlLower).toContain("table_name = 'receipts'");
    });

    it("the staff-account guard excludes staff-role holders from the portal closure", () => {
      expect(sql).toContain("r.is_staff_role");
      expect(sql).toContain("where up.auth_user_id = ids.au");
    });

    it("grants PostgREST execute (authenticated + service_role)", () => {
      for (const role of ["authenticated", "service_role"]) {
        expect(baseline).toContain(`GRANT EXECUTE ON FUNCTION purge_student_parent_domain(text,boolean,uuid) TO ${role};`);
      }
    });
  });
}

// ---------------------------------------------------------------------------
const purge = functionDDL("purge_student_parent_domain");
canonicalInvariantSuite("consolidated purge", purge);

describe("T-416 — purge signature and approval closure", () => {
  it("defines one unambiguous purge signature with a safe default", () => {
    expect(baseline.match(/create or replace function public\.purge_student_parent_domain\(/g)).toHaveLength(1);
    expect(purge).toMatch(/p_confirm_phrase text, p_dry_run boolean DEFAULT true, p_tenant_id uuid DEFAULT NULL::uuid/);
  });

  it("PURGE-502 — the amended approval family: target-linked OR keyed to a purged account, tenant-scoped", () => {
    const approvalDeletes = [
      ...purge.toLowerCase().matchAll(/delete\s+from\s+public\.account_approval_requests[^;]*;/g),
    ].map((m) => m[0]);
    expect(approvalDeletes.length).toBe(1);
    expect(approvalDeletes[0]).toContain("target_parent_id");
    expect(approvalDeletes[0]).toContain("target_student_id");
    expect(approvalDeletes[0]).toContain("t.auth_user_id = any(v_auth_ids)");
    expect(approvalDeletes[0]).toContain("tenant_id = v_tenant");
  });

  it("PURGE-502 boundary preserved — v_auth_ids only ever contains accounts CLAIMED by the domain", () => {
    // The auth-id collection is the same claimed-accounts union (with the
    // staff exclusion) — an unclaimed pending signup's account is never in
    // the set, so its request can never match the amended predicate.
    expect(purge).toContain("where p.tenant_id = v_tenant and p.auth_user_id is not null");
    expect(purge).toContain("r.is_staff_role");
  });

  it("counts audit keys without calling the nonexistent jsonb_object_length", () => {
    expect(purge).not.toContain("jsonb_object_length");
    expect(purge).toContain("select count(*) from jsonb_object_keys(v_counts)");
  });
});
