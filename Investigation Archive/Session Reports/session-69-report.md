# Session 69 Report — T-639 executed (ADR-039), ARCH-054 executed (ADR-040), the ARCH-052 mock-aging lane verified-and-pinned

**Agent:** Z.ai autonomous engineering agent (GLM) — the owner's 2026-11-30 "AUTONOMOUS ENGINEERING AGENT — WORKING DELIVERY & VERIFICATION KICKOFF / Solve 5 tasks" directive.
**Base:** clean clone of `main` at the Session-68 closeout (`e85d35c7`); branch `main`; every verified increment pushed immediately (never force-pushed). The Website repo untouched (no shared contract changed — its parity suites run in the desktop battery).

## The 5-task mandate, delivered

| # | Task | Status | Evidence |
|---|---|---|---|
| 1 | **T-639 — execute ADR-039** (the placement-draft server store, CAS RPCs, and studio rewire) | **RESOLVED-TESTED** | registration `bbc9a60e` → migration `ab6d53a3` (the persona matrix 27/27) → the repository seam `57659546` (18 controls + the census 57→58) → the studio rewire `d2f334c4` (11 behavioral controls) → the closeout `9dae46cb` (the battery 6243/0/5, Layer-2 identical, the baseline moved) |
| 2 | **ARCH-054 — execute ADR-040** (the RBAC one-vocabulary reconciliation) | **RESOLVED-TESTED** | migration `0011` + the two-phase persona matrix ALL GREEN + the t-588 re-runs green + the annex (commit `8d8523ea`) |
| 3 | **The bounded ARCH-052/T-613 increment** (the mock aging-basis unification) | **RESOLVED-TESTED** (verification-and-pinning — the registered divergence is NOT reproducible on today's tree) | registration `d1cdaf27` → the 4-control pinning suite + the registries (`1a4428b6`) |
| 4 | **The verification lane** — the full battery over the session's final state, Layer-2 equivalence, the wire smoke, the census | **EXECUTED-TESTED** | 397 files (396/1 skipped), **6247 passed / 0 failed / 5 existing live skips**; Layer-2 GREEN baseline-identical (810/0/10 · 774/0/10/36 · 784/820 · 820/820, canonical 319/319); the wire smoke green; the census chain 11 files |
| 5 | **The closeout lane** — the registries, this report, the handoff, the baseline move | **EXECUTED** | this commit set |

## Task 1 — T-639 (ADR-039 executed end-to-end)

**Migration `0010_placement_drafts.sql`:** the `placement_drafts` table (the T-628/T-532 key triple `tenant+year+grade` as the PK, the 14-grade CHECK, `revision >= 1`, the owner profile, the T-628 v1 payload as jsonb) + RLS (staff select; **NO write policies and NO table write grants — the CAS RPCs are the only write lane, so the blind-overwrite class dies at the storage boundary**) + the CAS RPC trio: `upsert_placement_draft` (0 creates revision 1; N updates only on stored=N with ownership switching to the overwriter; a mismatch raises the dedicated **SQLSTATE `P0401`** carrying storedRevision/ownerName/savedAt in DETAIL; absent-row stale writes refuse — never a resurrection; the structural payload gate 22023), `read_placement_draft` (revision + the owner's DISPLAY NAME + savedAt), `clear_placement_draft` (the same CAS; absent = the idempotent success the finalize path needs) — all gated INSIDE on `manage_school_years` with tenant/actor resolved server-side; every accepted save/clear audited (« brouillon de constitution des classes »). **The persona matrix `t639-placement-draft-rpc.mjs` 27/27 GREEN** on the local offline chain.

**The seam:** the `PlacementDraftRepository` domain contract (`PlacementDraftPayload` = the T-628 v1 shape as the domain-side authoritative type — the feature module's zod validator is its runtime half, ONE schema) + the Supabase twin (P0401-with-DETAIL → the conflict OUTCOME, never an Err) + the pure in-memory mock twin (the injectable actor resolver) + the composite wiring (the 58th slot, the t-550 census re-pinned 57→58). 18 controls.

**The studio rewire:** server-first restore with the epoch cancellation; a diverging local cache LOSES the display and is OFFERED through the Garder/Recharger conflict (ADR rule 8 — nothing discarded silently); the one-time migration import (idempotent by construction); the offline fallback with unknown revision (rule 7 — reconnect can only create-or-conflict); local-first saves through **the coalescing pump** (one round-trip in flight, latest op wins — the rapid-burst create/create race the first t-532 run caught is structurally impossible; an unchanged re-save skips the round-trip so a remount does not bump the revision; the pump stops on a surfaced conflict); finalize/reset clear the server draft through the same CAS (a stale clear retries once with the stored revision, then surfaces honestly); the reprise banner names the saving clerk; the plain-French conflict alert (no raw ids, no revision numbers). 11 behavioral controls + the t-532/t-370 harnesses isolated with a fresh in-memory twin per mount.

## Task 2 — ARCH-054 (ADR-040 executed)

**Migration `0011_rbac_default_matrix_vocabulary.sql`:** the measured annex (68 legacy grants across the 24 legacy codes — MEASURED on the applied chain, the 0001 file carries more than one insert shape) → FOUR narrow-only translations (`push_homework→assign_homework`, `settle_expense→settle_expense_proof`, `log_releve→view_releve`, `view_workforce→view_personnel` — every holder already held the canonical code; two landed as additions, two were the DO NOTHING no-op) → the legacy default grants' exit (incl. the two audited pairs **REJECTED by rule 3(b)**: `view_students` would have silently re-opened the CRM to every teacher against T-234/RBAC-300; `assign_tasks` would have widened buyer/support_staff/teacher into task management) → the catalog retirement ONLY where no tenant override references the row (the FK cascade trap). `tenant_role_overrides` NEVER touched; the desktop source byte-unchanged; the RPCs unchanged. **The census: catalog 95→71, grants 186→120, super_admin = exactly the 71 desktop codes.**

**Verification:** `arch054-rbac-vocabulary.mjs` — Phase A (16 after-state persona checks incl. the editor's `read_rbac_effective_matrix` and the idempotent double-run) + Phase B (the chain through 0010 → the before/after snapshots: 11 per-role EXACT-delta checks + the override-dormancy path — a seeded `view_students` override survives with its catalog row DORMANT). The re-pinned `t588-rbac-matrix-rpc.mjs` ALL CHECKS PASSED; the t-588 vitest suite 13/13; the t-575 migration-list pin re-aligned 10→11.

**Discovered + registered in unknowns.md:** the 0001 default matrix ALSO grants the teacher `view_roster`/`view_academics` directly (canonical codes — a PRE-EXISTING server-wider-than-desktop divergence outside 0011's legacy-only scope; the owner can deny through the editor or schedule a default-matrix alignment task).

## Task 3 — the ARCH-052 mock-aging lane (the honest outcome)

The RED controls were written FIRST (recovery-rules 12) and came out **GREEN on the pre-change tree**: `computeAccountBalance`'s as-of filter (`isAtOrBefore(e.at, now)`) already excludes future-dated charges from every balance and T-353's year scoping fences the window — the mock already implements the DATA-046 basis. No behavior change was made (a "fix" would have been a change for its own sake). The delivered increment: the 4-control pinning suite (the à-échoir parent; the mixed parent; the documented mixed-ACCOUNT residual matching the Supabase twin's installment-level semantics; the year-window scoping) — pinning the exact basis the BUG-074 `overdueOnly` lineage filter replays.

## Gates (the session's final state)

- **The full battery in 5 chunks: 397 files (396 passed / 1 skipped), 6247 passed / 0 failed / 5 existing live skips** (Session-68 6214 + T-639 +29/+2 files + ARCH-052-pinning +4/+1 file, all accounted).
- **Layer-2 equivalence GREEN baseline-identical** (810/0/10 · 774/0/10/36 · 784/820 · 820/820, canonical 319/319) — the financial engine untouched by every task (verified, not assumed).
- Renderer + Electron tsc 0 throughout; builds 23.00 s; full lint 0 errors / 1390 warnings (the unchanged baseline).
- `check:migrations`: +2 this session (0010 + 0011 — the append-only chain is 11 files); migrations 0001–0009 byte-untouched.
- The local offline census: chain 11 files / 2469+21 stmts · tables 101 · functions 165 · policies 246 · indexes 518 · **catalog 71 · rolePermissions 120**; the wire smoke green (collect_and_allocate_payment / receipts / RLS tenant isolation).
- **Zero remote Supabase traffic** (the PGlite harness, 127.0.0.1 only — OPS-015/G2 honored). The Website repo untouched.

## Honest residuals (TESTED, not VERIFIED, per definition-of-done)

1. **Migrations 0010 + 0011 are authored and locally verified ONLY** — the live apply on `gvuvibcsfjhwcjikgxql` joins 0006–0009 in the owner-gated OPS-015 window.
2. The packaged-Electron manual pass of the studio surfaces (the conflict modal, the reprise banner) and the RBAC editor's one-vocabulary display.
3. The T-587/T-612 pricing-basis stage (the §16 remainder's year threading / per-year pricing) was DELIBERATELY deferred: it is a whole-engine redesign that did not fit this session's remaining budget after the two ADR executions — an honest scope call, not a silent drop (see the handoff's queue).

## Commits (all pushed to origin/main)

`bbc9a60e` (T-639 registration) → `ab6d53a3` (migration 0010 + the persona matrix) → `57659546` (the repository seam + the census 58) → `d2f334c4` (the studio rewire + the 11 controls) → `9dae46cb` (the T-639 closeout + the baseline move) → `8d8523ea` (ARCH-054: migration 0011 + the persona matrix + the registries) → `d1cdaf27` (the task-3 registration) → `1a4428b6` (the ARCH-052 pinning + the closeout) → this closeout commit.
