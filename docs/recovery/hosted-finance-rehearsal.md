# Hosted Supabase rehearsal for El-Imtiyaz

**Hold production traffic.** Session 109 tested finance reads locally. No hosted database has been inspected or changed. Use one isolated candidate and synthetic families. Keep workbook loops, automated fixtures and fault injection on loopback.

## Before a hosted connection

1. Verify the exact Desktop, Website and schema commits in offline CI. Run the remaining T-661 interruption, packaged cache and older-backup recovery cases from the session 109 handoff. Confirm the candidate is separate from production and the quota-blocked project. Record the target reference privately.
2. Replace exposed credentials and confirm the old ones are revoked. Build both clients with explicit public values for the same candidate. For a development Desktop build use VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY and VITE_USE_SUPABASE=true. A packaged production build ignores these overrides and uses the factory project unless a valid backend profile governs it. Before launching, set SUPABASE_TARGET_URL and SUPABASE_TARGET_PUBLISHABLE_KEY in the operator environment. From elimtiyaz-desktop run `node scripts/prepare-cutover-profile.mjs` privately for a dry run. Use `--write --userData <isolated-profile-directory>` only for the dedicated candidate profile and verify that the launched client uses that directory. Keep the dry-run output private. Website uses NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY. Never ship an admin token or database password. Use fresh Desktop profiles and browser storage. Verify the resolved backend profile and actual request hosts before login. Stop on any fallback to another project.
3. Compare the candidate's schema and migration history with the canonical chain, including role grants, functions, policies, extensions, publication and storage. Confirm a recoverable backup and rehearse restoration separately. Stop on drift. The PG17 scratch projections are local test accommodations only. Do not replay 0001 on an existing schema or edit migration history to pass a check.
4. Deploy the compatible client error and recovery handling before enabling the database guard. Apply reviewed pending migrations only to the isolated candidate during the approved rehearsal. A missing function anchor in 0031 requires reviewing the actual definition.

## One read-only check after 0031

Run [hosted-finance-preflight.sql](../../elimtiyaz-desktop/scripts/schema-test/hosted-finance-preflight.sql) once in a new database owner session with no open transaction. Expect seven true results. Any error, timeout, missing result or false value blocks the rehearsal. The migration list is pinned to this release. It compares version numbers only. Inspect actual schema differences separately. The existing scripts/preflight-target.mjs release tool also checks catalog counts, RLS helpers and REST. Its remote lanes require a separate approved window. The 0031 reference measured on local PG17 is 103 public tables with RLS, 14 views, 5 materialized views, 11 buckets, 252 public and 26 storage policies, 178 public functions, 105 public triggers and one auth mirror trigger. Keep only the booleans and commit references.

## One bounded smoke test

Use two staff sessions in school A, a parent, and an unrelated school B. Verify sign-in, family visibility, one synthetic payment, its ledger and installment coverage, and its receipt. Compare Desktop and portal with the signed-off fixture. Confirm unrelated readers cannot see the family. Verify an interrupted synthetic import shows unavailable finances, review requires the correct file and authorized user, and completion restores matching amounts after refresh. Confirm school B stays available. Check the request count and stop on unexpected retries.

## Stop and recover

On mismatched totals, missing review, a leaked row, stale receipts or unexpected traffic, stop imports and cutover. Preserve checkpoints, offline queues and profiles. Keep the last known compatible deployment serving the original database. Do not mark a pending attempt complete to clear a warning. Reconcile in isolation from the verified backup and compare changes since backup before considering any restore. Record operator, time, commits, aggregate results and a go/no-go decision. A successful candidate test alone does not authorize a live switch.
