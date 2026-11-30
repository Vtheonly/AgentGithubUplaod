-- ============================================================================
-- 0011_rbac_default_matrix_vocabulary.sql
-- ARCH-054 (executing ADR-040 — the RBAC default matrix speaks ONE
-- vocabulary: the desktop permission enum).
--
-- THE MECHANICAL CENSUS (the annex, extracted per ADR-040 rule 8 — the
-- 0001 seed's 54-code catalog vs src/core/rbac/permissions.ts's 71-code
-- enum, re-derived at HEAD):
--   24 LEGACY-ONLY codes (in the 0001 default matrix, absent from the
--   desktop enum) · 41 DESKTOP-ONLY codes (0006 seeded the catalog +
--   super_admin's grants additively) · 30 codes shared by both.
--
-- THE MAPPING (explicit, in-migration — never a heuristic). Rule 3(a)
-- maps a legacy code to its canonical twin ONLY when the twin is
-- mechanically identical AND every role holding the legacy default
-- grant ALREADY holds the canonical code in the desktop
-- DEFAULT_ROLE_PERMISSIONS (the app's real gate vocabulary — the
-- session derives from the server matrix since BUG-017/T-588, so a
-- translation into a code a role's desktop defaults withhold would
-- hand that role enforced power the application never gave it: the
-- rule 3(b) widening, rejected):
--
--   MAPPED (4):
--     push_homework   -> assign_homework     (holders super_admin, teacher —
--                                             both hold assign_homework)
--     settle_expense  -> settle_expense_proof (holders super_admin,
--                                             financial_officer — both hold
--                                             settle_expense_proof)
--     log_releve      -> view_releve         (holders super_admin, teacher —
--                                             both hold view_releve)
--     view_workforce  -> view_personnel      (holders super_admin, manager —
--                                             both hold view_personnel; the
--                                             0001 FR label IS « Voir le
--                                             personnel » — the mechanically
--                                             identical twin)
--
--   DROPPED from the default matrix (20 — rule 3(c), every drop justified):
--     assign_tasks    — the canonical direction IS manage_tasks (the audited
--                       pair), but buyer/support_staff/teacher do NOT hold
--                       manage_tasks by desktop default (T-234: teachers
--                       hold view_tasks + update_task_status only) — the
--                       translation would widen three roles into task
--                       management; the manager/super_admin already hold
--                       manage_tasks, so the grant dies with zero loss.
--     view_students   — the canonical direction IS view_roster (the audited
--                       pair), but the teacher does NOT hold view_roster by
--                       desktop default — T-234/RBAC-300 DELIBERATELY removed
--                       it (the CRM directory lock; teachers exercise rosters
--                       per-class inside their Personnel workspace). The
--                       translation would silently re-open the CRM to every
--                       teacher — the exact rule 3(b) rejection. The
--                       financial_officer/manager/support_staff hold
--                       view_roster by desktop default; explicit tenant
--                       overrides are NEVER touched (ADR rule 4).
--     view_own_attendance / view_own_children / view_own_financials /
--     view_own_grades — the portal self-views are PROFILE-SCOPED server-side
--                       (parent/student sessions never pass desktop can());
--                       the only desktop neighbors (view_attendance /
--                       view_financials / enter_grades) are STAFF capabilities
--                       — translating would widen the portal roles into staff
--                       powers (rule 3(b) rejection).
--     batch_register / enroll_student — no canonical code exists; the
--                       desktop expresses enrollment as create_student +
--                       edit_student (support_staff holds both; the wizard's
--                       real gates). No second code is invented.
--     import_data / export_data — no canonical code exists; every import/
--                       export surface is gated by the read/write permission
--                       of the data it touches (its holders hold those).
--     manage_installments — the desktop expresses installment management
--                       through collect_payment/adjust_account/refund_payment
--                       (the financial_officer holds all three); no single
--                       canonical twin.
--     view_operations — subsumed by the operations action codes its holders
--                       already hold (manage_purchase_requests/manage_suppliers
--                       for buyer; manage_inventory for warehouse_worker).
--     view_calendar / manage_calendar — the desktop's calendar module has no
--                       permission code (module access rides the underlying
--                       data permissions).
--     view_dashboard — the dashboard renders per-widget under each widget's
--                       own permission; no canonical dashboard code exists.
--     view_notifications / create_alert / manage_alerts — no canonical
--                       notification code exists in the desktop vocabulary
--                       (notifications render for every signed-in session).
--     execute_workflow — no canonical execute code; the workflow surfaces
--                       gate on view_workflow_runs + the run actions.
--     manage_rbac — the RBAC editor gates on the settings surface;
--                       super_admin (the only holder) retains every canonical
--                       code.
--
-- GATES HONORED (ADR-040 rules 2-7): a NEW migration (append-only; 0010 is
-- ADR-039's); the inserts are idempotent (ON CONFLICT (role_id,
-- permission_id) DO NOTHING — a role already holding the canonical grant
-- simply keeps it); tenant_role_overrides are NEVER touched (a referenced
-- legacy catalog row stays as a dormant entry — the FK cascade trap, rule
-- 5); the legacy DEFAULT grants exit the matrix for EVERY role including
-- super_admin (whose power is untouched — 0006's completion grants all 71
-- canonical codes, rule 6); the effective-matrix RPCs are UNCHANGED (no
-- signature change, no second overload — rule 7).
--
-- Local verification ONLY (OPS-015/G2 — the PGlite chain); the live apply
-- is owner-gated exactly like 0006..0010.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- (1) The narrow-only translations (the four all-holders-aligned pairs)
-- ----------------------------------------------------------------------------
insert into public.role_permissions (role_id, permission_id)
select distinct rp.role_id, canon.id
from public.role_permissions rp
join public.permissions leg on leg.id = rp.permission_id
join (
    values
        ('push_homework'::text,   'assign_homework'::text),
        ('settle_expense'::text,  'settle_expense_proof'::text),
        ('log_releve'::text,      'view_releve'::text),
        ('view_workforce'::text,  'view_personnel'::text)
) as m(legacy_code, canonical_code) on m.legacy_code = leg.code
join public.permissions canon on canon.code = m.canonical_code
on conflict (role_id, permission_id) do nothing;

-- ----------------------------------------------------------------------------
-- (2) The legacy vocabulary exits the DEFAULT matrix (the 24 codes; the
--     mapped pairs' canonical grants are already in from step 1)
-- ----------------------------------------------------------------------------
delete from public.role_permissions rp
using public.permissions p
where rp.permission_id = p.id
  and p.code = any(array[
    'assign_tasks', 'batch_register', 'create_alert', 'enroll_student',
    'execute_workflow', 'export_data', 'import_data', 'log_releve',
    'manage_alerts', 'manage_calendar', 'manage_installments', 'manage_rbac',
    'push_homework', 'settle_expense', 'view_calendar', 'view_dashboard',
    'view_notifications', 'view_operations', 'view_own_attendance',
    'view_own_children', 'view_own_financials', 'view_own_grades',
    'view_students', 'view_workforce'
  ]);

-- ----------------------------------------------------------------------------
-- (3) The catalog retirement — ONLY the rows nothing references (ADR rule 5:
--     a row referenced by a tenant override stays as a dormant catalog entry
--     so the override keeps resolving and no cascade ever destroys a
--     tenant's explicit decision)
-- ----------------------------------------------------------------------------
delete from public.permissions p
where p.code = any(array[
    'assign_tasks', 'batch_register', 'create_alert', 'enroll_student',
    'execute_workflow', 'export_data', 'import_data', 'log_releve',
    'manage_alerts', 'manage_calendar', 'manage_installments', 'manage_rbac',
    'push_homework', 'settle_expense', 'view_calendar', 'view_dashboard',
    'view_notifications', 'view_operations', 'view_own_attendance',
    'view_own_children', 'view_own_financials', 'view_own_grades',
    'view_students', 'view_workforce'
  ])
  and not exists (
    select 1 from public.tenant_role_overrides o where o.permission_id = p.id
  );
