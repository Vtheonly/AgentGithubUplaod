# ADR-040 — The RBAC default matrix speaks ONE vocabulary: the desktop permission enum

Status: Accepted, 2026-11-30 (ARCH-054 — registered by T-588/Session 56; the vocabulary-split scope fence deliberately deferred this decision to its own ADR. The reconciliation migration that executes this decision is the follow-up task).

## Context

The DB `role_permissions` DEFAULT matrix (the `0001_initial_consolidated_schema.sql` seed, 54 permission catalog rows) speaks a LEGACY code vocabulary; the desktop `Permission` enum (`src/core/rbac/permissions.ts`, 71 codes) is the vocabulary the application actually models, enforces client-side with `can()`, and edits in the RBAC matrix editor. The `0006_rbac_matrix_persistence` migration deliberately seeded only the MISSING desktop codes and completed super_admin's grants additively — leaving ~24 DB-only legacy codes (the audited examples: `view_students`, `assign_tasks`, `settle_expense`, `push_homework`, `log_releve`, `manage_calendar`, `view_own_*`, `import_data`, `export_data`, …) whose default grants still ride inside `current_user_permissions()` (the effective matrix = default ∪ overrides, deny-wins).

Consequences today: (1) the effective matrix the editor shows (server truth) differs from `DEFAULT_ROLE_PERMISSIONS` even with ZERO tenant overrides — the honest « N permissions serveur supplémentaires » note is permanent; (2) full-matrix editing is blocked (the editor manages the desktop vocabulary and cannot touch the legacy grants); (3) authorization HONESTY drifts — `can()` never consults the legacy codes, so they inflate the server-reported matrix without granting any real capability. RLS does NOT break (it gates on `has_role`, not per-permission): this is a coherence defect, not an outage — which is why MEDIUM severity and a deliberate scope fence, not an emergency.

## The decision

1. **ONE vocabulary wins: the desktop enum.** It is what every client models, what 0006 seeded toward, what the editor edits, and what `can()` enforces. The legacy DB codes are retired from the DEFAULT matrix.

2. **The reconciliation is a NEW migration — `0011` (append-only; 0010 is ADR-039's).** A one-time, deterministic translation of the `role_permissions` default grants, expressed as an EXPLICIT in-migration mapping table (legacy code → canonical code), never a heuristic.

3. **Mapping rules, in precedence order:**
   - **(a) Exact-semantics map** — the audited pairs `view_students → view_roster`, `assign_tasks → manage_tasks`, `settle_expense → settle_expense_proof`, `push_homework → assign_homework`, `log_releve → view_releve`, plus every remaining legacy code whose canonical twin is mechanically identical.
   - **(b) Narrow-only** — a legacy grant maps to a canonical code ONLY when the canonical capability is equivalent-or-narrower. A mapping that would silently WIDEN a role's power is rejected; the code falls to (c).
   - **(c) No safe mapping → DROP from the default matrix.** The grant dies with a per-code comment in the migration and a line in the change-log annex. No invented codes, no guesses.
   - **(d) Idempotent, duplicate-free** — the insert uses `ON CONFLICT (role_id, permission_id) DO NOTHING` so a role that already holds the canonical grant simply keeps it (no duplicate rows; the PK holds).

4. **`tenant_role_overrides` are NEVER touched.** Existing tenant grants/denies ride unchanged. If an override references a legacy code, it keeps resolving (the catalog row stays — see rule 5) until the tenant edits it through the editor; the editor already displays such rows honestly. Cleaning up orphan overrides is a separate owner-gated follow-up, explicitly NOT this migration.

5. **The legacy catalog rows are retired ONLY when nothing references them.** `tenant_role_overrides.permission_id` FKs to `permissions(id)` — deleting a referenced catalog row would cascade-delete a tenant's explicit override (the RLS-500 class of accidental destruction). The safe order: translate the default grants FIRST, then `DELETE FROM permissions p WHERE p.code IN (legacy set) AND NOT EXISTS (SELECT 1 FROM tenant_role_overrides o WHERE o.permission_id = p.id)`. Referenced legacy rows stay as dormant catalog entries: no default grant, only the tenant's own override — harmless and history-preserving.

6. **super_admin's additive completion (0006) is preserved** — the reconciliation never removes a super_admin grant.

7. **The RPCs are UNCHANGED.** `read_rbac_effective_matrix`, `save_rbac_matrix`, `current_user_permissions` resolve from the tables; the data underneath becomes one-vocabulary. No signature change, no new overload (the §15.32 CREATE OR REPLACE trap).

8. **The owner-review annex.** The full per-code mapping + drop list is extracted MECHANICALLY (the SQL diff of the 0001 seed's codes against the desktop enum — the same census method that produced ARCH-054's 24/41 counts) and recorded in the follow-up task's registry entry BEFORE the migration is written; every DROP is individually justified there. The five audited pairs in rule 3(a) are pre-approved (ARCH-054's own citation); the remainder is the annex's to justify. If any single code's semantics are genuinely ambiguous, it stays mapped-or-dropped per the rules above and the ambiguity is recorded in `unknowns.md` — never silently widened.

## Consequences

- `current_user_permissions()` returns only canonical codes for default grants; the editor's effective matrix equals `DEFAULT_ROLE_PERMISSIONS` + overrides with zero unexplained extras — the « N permissions serveur supplémentaires » note dies naturally.
- Effective permissions CHANGE for some roles — that is the point: the legacy grants were incoherent with the application's real gates. Every change is per-code documented in the annex; RLS and tenant isolation are unaffected; the t-588 enforcement-parity check re-runs green.
- Dormant catalog rows keep override history resolvable; a future owner-gated cleanup can retire them once no override references them.
- The migration is authored and locally verified ONLY (OPS-015/G2 — the local offline chain, zero remote egress); the live apply is owner-gated, exactly like 0006–0009.

## Bounded implementation and test plan (the follow-up task)

1. Extract the mechanical code census (0001 seed codes vs the desktop enum) into the registry entry as the annex; justify every map/drop.
2. Write `0011_rbac_default_matrix_vocabulary.sql` per rules 2–6.
3. Local-offline verification: the before/after per-role effective-matrix snapshots (the t-588 persona-matrix pattern extended with the legacy-translation cases: a teacher gaining `view_roster` as `view_students` translates; a role whose legacy grant drops; a tenant override on a legacy code surviving untouched; the super_admin invariants; the cross-tenant isolation personas); the census re-pin (catalog count 54 → 54 + 41-desktop − retired).
4. The desktop side is UNCHANGED (the enum, `DEFAULT_ROLE_PERMISSIONS`, the editor) — the divergence closes from the data side only; the t-588 suites re-run green.
5. Gates: `check:migrations` +1 (the new file only); tsc ×2; targeted eslint; build; the full battery. Live apply + packaged checks remain the owner-gated residual (TESTED, not VERIFIED, per definition-of-done).

Verification: this ADR is a documentation deliverable — no code changed. The vocabulary sets were re-derived at HEAD before writing (the 0001 seed's permission catalog at `supabase/migrations/0001_initial_consolidated_schema.sql:17017+` vs `src/core/rbac/permissions.ts` — the audited five pairs confirmed present on both sides; `tenant_role_overrides.permission_id` FK confirmed at `:14104`-region; the effective-matrix resolution confirmed in `current_user_permissions` at `:6110-6140`).
