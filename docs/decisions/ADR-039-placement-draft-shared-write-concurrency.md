# ADR-039 — Placement drafts are staff-shared, revision-fenced, and server-persisted

Status: Accepted, 2026-11-30 (T-637 / the C-25 remainder; T-628 established the validated v1 device-local shape — this ADR decides the shared-write and concurrency contract that precedes any synchronization work).

## Context

The Class Placement Studio's working state — the student→class assignment map, the drafted sections, the existing-class patches, and the target year/grade selections — is pre-commit working state, NOT a committed constitution. Today it is persisted DEVICE-LOCALLY only (`src/features/academics/placement/placement-draft-storage.ts`: the `el-imtiyaz:placement-draft:` prefix, one key per `tenant:targetYearCode:targetGradeLevel`, version 1, the T-628 zod-validated shape, re-validated on restore against the live candidate pool and classes). The authoritative placement remains the server rows written by `finalizePlacements` (the atomic commit), and finalize/reset clear the draft.

Three defects of that shape block reliable multi-clerk operation:

1. **The key is USER-BLIND.** Two clerks using the same device share one key and silently last-write-win each other on every mutation — the exact forbidden class (recovery-rules: never silently last-write-win another clerk's draft).
2. **The draft is device-invisible.** Across devices, clerk B cannot see or continue clerk A's formation work; the promotion cycle's review step cannot see who last touched the working state.
3. **No revision or ownership metadata exists.** A stale tab left open can overwrite a newer draft with an older working state; nothing records who saved what or when (no audit trail on the working state ahead of the review).

The tenant seam precedent exists: `system_settings` (migration 0007, staff-gated RPCs, tenant-scoped) and `tenant_role_overrides` (0006, transactional diff-write, fail-loud SQLSTATE codes). Migrations are append-only; the next free number is **0010**.

## The decision

1. **Staff-shared, not user-private — DERIVED, with one escalated product check.** (a) The v1 key shape is already `tenant+year+grade` — NOT user-scoped: the existing contract is a shared working state per grade team, and user-private would be a silent semantic change of a shipped contract. (b) The Batch Promotion Cycle contract (source-of-truth) is a REVIEW workflow — the group/class draft is the human-review unit; a private draft cannot be reviewed. (c) The tenant is one school with a small staff: the collaboration scenario is continuation, not parallel competition. **Escalation:** if the owner prefers private per-clerk drafts, only the read filter and the conflict wording change (an `owner_profile_id` column + policy); the identity triple, the CAS write, the migration strategy and the seams below hold unchanged — this is the ONE genuinely unresolved product choice, recorded here rather than silently decided.

2. **Identity.** ONE draft per `(tenant_id, target academic year, target grade level)` — the existing key triple becomes a DB unique constraint. Every revision records `owner_profile_id` (the saving clerk), `saved_at`, and a monotonically increasing `revision`.

3. **Storage — migration `0010_placement_drafts` (next free number, append-only).** Table `placement_drafts(tenant_id uuid, academic_year_code text, grade_level text, revision bigint not null, owner_profile_id uuid, payload jsonb not null, saved_at timestamptz, updated_at timestamptz)` + `PRIMARY KEY (tenant_id, academic_year_code, grade_level)` + a CHECK on `grade_level` against the canonical grade vocabulary. The payload IS the T-628 validated v1 shape (the `version` field travels inside the jsonb; the parser is reused verbatim as the payload validator — no second schema).

4. **RLS (never weakened to make a test pass).** Row visibility: `tenant_id = current_tenant_id()` for every policy. Read: staff roles that can open the studio. Write: gated by the SAME permission the studio UI already gates on (`manage_school_years`) — checked INSIDE the write RPC (never trusting a client-supplied role), mirroring 0007's staff-gated pattern. No `SECURITY DEFINER` that bypasses the tenant check; where SECURITY DEFINER is used for the RPC body, it re-derives the tenant from `current_tenant_id()` and the caller from `auth.uid()` (the §15.18 discipline: never trust `p_user_id`/`p_tenant_id`).

5. **The write path — compare-and-swap, never blind overwrite.** ONE RPC `upsert_placement_draft(p_year, p_grade, p_expected_revision, p_payload)`: `p_expected_revision = 0` creates; `N` updates ONLY when the stored revision equals `N`, returning the new revision; a mismatch raises a typed, fail-loud error (a dedicated SQLSTATE-class code) carrying the stored revision and owner. `read_placement_draft(p_year, p_grade)` returns the row + revision. ONE RPC `clear_placement_draft(p_year, p_grade, p_expected_revision)` (finalize/reset clear the draft — same CAS). The mock twin mirrors the same semantics in memory (the twin discipline).

6. **Conflict behavior — surfaced in French, never silent.** On a revision mismatch the studio shows a minimal, plain-French choice: « Ce brouillon a été modifié par {nom de l'agent} le {date}. Garder votre version (remplacer) ou recharger la sienne ? » — Garder = overwrite with the new revision (ownership switches to the overwriter); Recharger = discard the local working state and load the stored one. The T-628 shape validation AND the live-pool re-validation run on EVERY restore regardless of source (a restored server draft is exactly as untrusted as a restored local one).

7. **Offline recovery.** The localStorage layer becomes the OFFLINE CACHE of the server draft (same validated shape, same single prefix — the C-25 boundary rule "device-local = one canonical constant each" is preserved): saves write locally first (work is never lost), then sync with the revision fence; on reconnect a stale local revision triggers the conflict wording, never an overwrite. A local draft that never synced stays readable.

8. **Migration of existing drafts (preserve current unsaved work).** On first studio open after the upgrade, the existing localStorage draft for the current context imports as revision 1 owned by the importing user, then the local key is removed (one-time, idempotent). If a server draft already exists for the same context, the server draft wins and the local copy is offered through the conflict wording instead (nothing is discarded silently).

9. **Canonical seams.** A `PlacementDraftRepository` domain contract (`read / upsert / clear`) with the mock and Supabase twins; the studio hook consumes ONLY the repository; `finalizePlacements` is UNCHANGED (the draft stays pre-commit state; the atomic commit, its validation and its audit remain the existing canonical path — ADR-002 discipline). Every draft save writes a `write_audit_log` entry (actor + reason « brouillon de constitution des classes ») — the canonical §7.6 trail.

## Consequences

- The same-device blind overwrite dies (CAS + visible ownership); cross-device continuation works; the promotion-cycle review sees who last touched the working state and when.
- The studio UI gains: the owner + saved-at line beside the existing restored-draft info, and the two-choice conflict modal (French, minimal clutter — no raw ids, no revision numbers in the clerk-facing text).
- `placement-draft-storage.ts` shrinks to the offline-cache + validator role (no behavior fork: both sources deserialize through the same parser).
- The migration is authored and locally verified ONLY (OPS-015/G2 — the local offline chain, zero remote egress); the live apply is owner-gated, exactly like 0006–0009.

## Bounded implementation and test plan (the follow-up task)

1. Migration `0010` + the three RPCs + RLS, verified on the local offline chain (the PGlite census + a persona matrix copied from the t-627/t-588 patterns: staff read/write, parent/student denied, cross-tenant denied, unauthenticated denied).
2. The `PlacementDraftRepository` contract + both twins (the mock twin with the in-memory CAS).
3. The studio hook rewire (save effect → repository with local-first cache; restore → repository with local fallback; the conflict modal; the one-time migration import).
4. RED→GREEN coverage: the concurrent-write CAS matrix (create/create, N/N+1 stale, N/current), the stale-restore conflict wording, the migration import (server-wins + local-offered), the offline save→reconnect sync, tenant-isolation personas, and the existing t-532/t-370 placement regression suites.
5. Gates: `npx tsc --noEmit` + `npx tsc -p electron/tsconfig.json --noEmit` 0; targeted eslint 0 errors; `vite build`; `check:migrations` +1 (the new file only); the full battery; the real-Excel import/re-import parity suites (the placement path must not touch them — a regression there is a fence violation). Packaged/rendered checks remain the standing owner-gated residual (TESTED, not VERIFIED, per definition-of-done).

Verification: this ADR is a documentation deliverable — no code changed. The current lifecycle was re-read at HEAD before writing (placement-draft-storage.ts:1-80 — the prefix, the key triple, the v1 zod shape; use-class-placement-studio.ts:95-150 — the restore gate, the pendingValidation commit discipline, the restoredDraftInfo display; academic-repository — the finalizePlacements seam; migrations 0006/0007 — the tenant-scoped RPC precedents; the next free migration number 0010 confirmed against the chain).
