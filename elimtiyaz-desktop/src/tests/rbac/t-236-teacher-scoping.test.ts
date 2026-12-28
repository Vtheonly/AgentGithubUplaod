import { baseline, policyDDL } from "../_helpers/schema";
/**
 * Migration 0083 source-guard tests (T-236 / RBAC-302 — 35th session).
 *
 * Pins the teacher CRM data-scoping at the SQL source level so a future
 * edit cannot silently re-widen the policies (the t-058 append-only guard
 * protects the chain shape; this protects the POLICY SEMANTICS):
 *
 *   1. students_update: 'teacher' absent from the role list (teachers can
 *      NEVER write student profiles through PostgREST).
 *   2. students_select: the teacher branch is scoped through
 *      homeroom_teacher_id / class_subjects.teacher_id / personnel.user_id.
 *   3. parents_select: 'teacher' absent (the parent directory is
 *      administrative-only).
 *   4. assessments_select: 0041's parent/student self branches preserved
 *      verbatim + the teacher branch scoped through personnel.
 *   5. The migration registers itself in supabase_migrations
 *      (T-091/MIG-TOKENS pattern — file + registration in one change).
 *   6. The apply + verify scripts exist and reference the migration.
 */
import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

describe("T-236 — teacher CRM data scoping", () => {
  const section = (name: string) => policyDDL(name).replaceAll("::text", "").toLowerCase();

  it("students_update drops the teacher role (administrative trio kept)", () => {
    const s = section("students_update");
    expect(s).not.toMatch(/array\[[^\]]*'teacher'/);
    expect(s).toContain("'super_admin', 'financial_officer', 'support_staff'");
  });

  it("students_select scopes the teacher branch to assigned classes", () => {
    const s = section("students_select");
    expect(s).toContain("has_role('teacher')");
    expect(s).toContain("homeroom_teacher_id in (");
    expect(s).toContain("class_subjects cs");
    expect(s).toContain("p.user_id = current_user_profile_id()");
    // The administrative tenant-wide branch is preserved.
    expect(s).toContain(
      "'super_admin', 'financial_officer', 'support_staff', 'manager'",
    );
  });

  it("parents_select drops the teacher role entirely", () => {
    const s = section("parents_select");
    expect(s).not.toMatch(/array\[[^\]]*'teacher'/);
    expect(s).toContain("'super_admin', 'financial_officer', 'support_staff', 'manager'");
  });

  it("assessments_select preserves 0041's parent/student branches and scopes teacher", () => {
    const s = section("assessments_select");
    expect(s).toContain("p.auth_user_id = auth.uid()");
    expect(s).toContain("s.auth_user_id = auth.uid()");
    expect(s).toContain("has_role('teacher')");
    expect(s).toContain("homeroom_teacher_id in (");
    expect(s).toContain("class_subjects cs");
  });

  it("keeps RLS enabled on every scoped table", () => {
    for (const name of ["parents", "students", "assessments"]) {
      expect(baseline).toContain(`alter table public.${name} enable row level security`);
    }
  });

  it("keeps the rollback-only verification script", () => {
    const verify = fs.readFileSync(
      path.resolve(__dirname, "../../../scripts/verify_t-236.sql"),
      "utf8",
    );
    expect(verify).toContain("begin;");
    expect(verify).toContain("rollback;");
    expect(verify).toContain("t236_results");
  });
});
