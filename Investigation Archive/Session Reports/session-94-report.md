# Session 94 — T-661 concurrent first-import acceptance checkpoint

13 December 2026. **IN_PROGRESS; no new application fix or production readiness claim.**

## Baseline and scope

Hub main started at bc7cbcfe32d1e6627a41dbfa2a52335221c20fb0; Website main at 1894b161dc4fbe69a3cd7bdd1dea8a230b414e4e. Session 93 recorded 6462 Desktop tests passed (7 skipped), 781 Website tests passed, 634 origin/balance comparisons matched and five concurrent existing-FI retries. Those are prior-session results. The handoff explicitly calls for competing first imports and divergent reviewed versions.

This session registered T-661 before code at eb87b3e720bb3a65a483922ab1e6d7c13e30ff6d. Test-only commit 9b28c772c77e36adb242e92414bb08669370f65e extends scripts/ci/local-supabase-smoke.py. No business logic, migrations, production data or credentials changed; Website is untouched. Existing canonical upsert_parent_from_import caller and schema columns were inspected.

## New executable control (pending)

- Preserve the existing sequential native renderer import/re-import, stale preview, registration retry and aging checks.
- Compare five normalized SQL row-multiset signatures rather than only totals; preserve parent and child associations, grade, financial amount/type/date/status, installment coverage and saved year. Exclude surrogate UUIDs, generated receipt IDs and time-of-execution noise across tenants. This comparison detects differences against a sequential control; it does not replace the prior independent workbook and CSV oracle or prove exact source-ID equality.
- Two separate browser contexts, distinct real local Auth staff accounts, same new tenant and original workbook; both previews must complete without writes. Hold their first parent RPCs until both have reached the write boundary; then release, require clean completion, compare signatures, retry through the renderer and compare again.
- Owner SQL is limited to disposable tenant/account fixture setup and independent readback. Application requests use local Auth and RLS. No raw workbook data or response bodies added to logs.

[Actions run 49162960705](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49162960705) started on the test commit; both jobs were allocated and local project initialization passed. At closeout neither job had completed and the new test had not run. Do not mark T-661 TESTED based on this checkpoint.

## Constraints and follow-up

Fresh runtime had no repository checkout, Docker, psql or Supabase CLI; git ls-remote failed GitHub DNS resolution. Connected GitHub enabled exact remote ref commits, not a clean local git-status or native execution claim. Existing CI uses isolated loopback Supabase and PG15 scratch projections, not a production deployment. No fresh typecheck, builds, workbook oracle or parity results in this session. Inspect the run and isolate any harness error before claiming a product defect. Then add the divergent-preview and durable-batch interruption/recovery control, including an ambiguous conflict with the first booked value preserved, tenant/year identity and independent same-account sessions. Do not promise global rollback across durable batches.

Keep the central database authoritative for 3–5 staff using different desktops and accounts, sometimes simultaneously or with the same account. Local offline test mode is not permission to build divergent independent financial ledgers. Revisit T-660 historical-year selection and TEST-511 parent visibility, then T-659 narrow window/custom table review. Preserve all six Session 90 release gates, T-640/T-641, and migration 0014 release planning with the refreshed-FI exclusion. Production remains untouched.
