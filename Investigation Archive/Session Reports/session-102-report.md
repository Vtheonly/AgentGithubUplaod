## Session 102 final checks · 2026-12-14

Application revision 2431d4c, Website f7a4cae. Both jobs in [offline CI 49311222826](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49311222826) passed. Desktop 6,493 passed and 10 skipped, Website 783 passed. Both builds, lint, typechecks and financial equivalence passed. Local Supabase registered 20/20 migrations with the documented PG15 compatibility projection. Authenticated browser and Linux ASAR repeat imports preserved all five business streams. Five retries across three accounts, competing first imports, stale confirmation and interrupted recovery passed. The separate native workbook run passed 19/19 through 0020. Screenshots are under docs/recovery/evidence/session-102.

T-660 remains IN_PROGRESS for posting historical years. Keep that path read-only. T-661 and T-662 changes are TESTED within the recorded scope. The portal read test passed for six identities and two tenants on local PostgreSQL. Remaining checks include mixed-version clients, reconciliation of unversioned queues after restore, two authenticated packaged editors after restart, and institutional review of the missing catalogue, date flags and source quotes. No production changes.

# Session 102 · 2026-12-14 · continuous verification

## Checkpoint 1 · history reconciliation
Desktop fcbb516 includes 8d86665 (admission), 015f18f (historical inspection), 48360f5 (expiry tests), 2c792b4 (PR 34) and the T-662 editor work. The Session 100 branch tip is an ancestor of main. CI run 49249579065 passed on fcbb516. Website 1894b16 retains the due-date fix. Both checkouts started clean. Repeated handoffs describe partial acceptance, not evidence of a reverted merge.

Track T-660 year identity, migration and posting, T-661 divergent replay, T-662 editing, audit evidence, authenticated packaged imports, portal isolation and custom tables here. Keep historical posting blocked while ambiguous legacy matches remain.

## Checkpoint 2 · SQL evidence for T-660 and audit

The integration audit passed an empty debt summary list. Reproducing that input gave 741 unavailable balances and one absent price catalogue. Supplying all 741 independent compute_parent_summary balances on local PostgreSQL 19 yielded 2,995 reconciled, 137 future-dated payment conflicts, 1 unverified catalogue, 2 outliers and zero confirmed mismatches, duplicate events or unjustified amounts. This is an audit harness correction. Do not mark future payments as settled or invent a missing catalogue. Annual quotes of 630,000 vs 270,000 DZD and 2,620,000 vs 240,000 DZD require source confirmation before changing a family account.

Original import census before year attribution work found 2,198/2,198 payments without academic_year_id, 5,956/5,956 installments with it and 3,342 bulk ledger entries. A due date or a collection date alone cannot authorize a backfill.

## Checkpoint 3 · T-662 and portal
Website f7a4cae separates query caches by user, family, tenant and sign-out. Obsolete profile responses are ignored. Provider tests reproduced a late reply and simulated account switches. Typecheck, lint, npm test (782 passed, 1 skipped) and local Next build passed. Authenticated tenant isolation still needs operational proof.

Desktop respects unchanged legacy contact placeholders and missing dates on unrelated edits. Changing a phone or clearing an existing birth date still invokes validation. Two academic tables and the financial audit now have keyboard scroll regions and tabular figures. 49 focused tests passed including the rendered student form with no date, and npx tsc --noEmit passed. Check visual clipping and parent edits in the authenticated package.

## Checkpoint 4 · T-660 evidence on write and Electron acceptance

The already validated dated ETAT import now resolves the three official anchors before business writes. It persists academic_year_id on new payments and academicYearId in ledger metadata. Existing receipt numbers and source keys remain unchanged. Native PostgreSQL 19 with the repository prologue and migrations except unavailable pgjwt passed all 16 real workbook tests including 2,198 payment, 3,342 ledger and 5,956 installment year checks. Both original Excel/CSV exports matched. 634 origin comparisons and 25 Website/Desktop/SQL comparisons passed. 51 focused checks, typecheck and build passed. This does not backfill mixed legacy data or authorize historical posting.

The local Supabase CI now also exercises a Linux Electron ASAR on loopback using a disposable account. Python compilation, Electron compilation and ASAR inspection passed locally. Await runtime results separately. The login-only Windows smoke is distinct.

## T-661 IN_PROGRESS · offline replay

Source inspection found that migration 0005 ignores the duplicate queue audit insert but then applies the business operation again. The fallback also switches to separate RPCs after a batch error. Test a lost acknowledgement, a later correction, divergent duplicate payloads and a newer import reservation. Keep ordinary non-workbook dispatch intact.

## Checkpoint 5 · T-661 TESTED

0017 locks tenant admission for workbook batches, ignores identical already-synced mutations and rejects changed payloads or older queue timestamps after a new admission. Single-item workbook retries also use the guarded RPC. The original dispatcher remains internal. Native t661-workbook-expiry.mjs passed with authenticated staff, different tenants, a replacement writer, lost acknowledgement, changed replay, a stale queued mutation and denial of direct internal RPC access. 120 focused tests passed. This protects known receipts of sync operations, not all arbitrary edits. New unseen offline mutations still depend on workstation clock quality. A server revision is needed for clock skew and changes made after a workstation went offline. Earlier admissions before this migration have no timestamp.

## Checkpoint 6 · ADR-030 correction and evidence-limited migration

Correction to checkpoint 4. The payment-made year and workbook period are distinct. Do not deploy the intermediate 68c9cbf or 08c9030 clients. 0018 adds a tenant-constrained import_academic_year_id, leaves academic_year_id alone and uses the explicit import period for coverage. The backfill matched 2,198 of 2,198 local business rows with a period-bearing ledger twin (opposite signed amounts, exact owner, field, method, status and receipt). Second pass changed zero rows. An amount discrepancy blocked a link. Receipt signature and sum stayed identical. This test clears the period on a fresh workbook import. Older rows with no independent ledger period evidence remain null. No blanket historical migration.

Native 16/16 checks and focused backfill passed separately. 119 focused tests and typecheck passed. The first authenticated package run timed out after the browser recovery checks passed. Detect the ASAR target before attaching and log only safe stage and line numbers.

## Checkpoint 7 · 5849c1e

Separate workbook-year keys passed the two-period rollback exercise and full PDF census. Historical posting stays disabled. Run 49260859469 passed authenticated packaged import, retry and stale confirmation, both builds, financial parity and 783 Website tests. One Desktop failure reproduced in t-420-honest-bulk-errors. The harness rejected the new ledger period selection before the intended write. Updated the exact select expectation. All five cases plus three key tests passed.

## Checkpoint 8 · Payment grid and T-661 clock skew

99336d4 aligns payment names and contextual menus, simplifies Excel receipts, and standardizes shared toolbar placement, cell spacing and action buttons. 196 focused tests passed. Chromium mounted the payment tab with sample records and inactive detail drawers. At widths 1440, 1024 and 740 the menu columns aligned across names, the document did not overflow and Enter invoked the payment handler. At 740 the table scrolled inside its own region. This is component evidence, not a full packaged visual review.

A second authenticated replay probe on migrations 0001–0018 reproduced an overwrite of a later correction with a new queue ID and a device date in 2099. The current workbook queue is created only when Supabase is unconfigured and has no authoritative base revision. Migration 0019 rejects unseen offline workbook rows after any recorded admission even if the client clock is ahead. This deliberately includes legitimate later offline copies. Reopen the workbook for a connected preview and resolve the queued copy separately. Identical acknowledged retries remain no-ops. Ordinary sync keeps the previous dispatcher. The native expiry script passed through 0019, including changed payload, clock skew, cross-tenant independence and stale release. npm run check:migrations passed. No deployment.

## Checkpoint 9 · T-661 payment dispatch

The authenticated financial replay probe exposed SQLSTATE 42883 before its first payment. Migration 0005 called the import RPC positionally without the optional cheque and bank transfer arguments. Migration 0020 switches that single call to named parameters in the existing internal dispatcher, stops on unexpected definitions and leaves the public wrapper, grants and RLS intact. Fresh native PostgreSQL through 0020 passed the enhanced t661-workbook-expiry.mjs. A conflicting second mutation rolled back a tentative payment and queue acknowledgement. A later correction survived an exact retry, a changed amount and a new receipt with a fast client clock. All business operations used authenticated roles. This is per-batch atomicity. It does not establish full workbook atomicity across separate requests. The append-only migration guard passed for 20 files.

## Checkpoint 10 · T-662 draft preservation

Live parent and student observables previously reseeded an open editor during refresh. Both now keep the original record while the dialog stays open. A changed revision leaves the draft readable, warns the clerk, and blocks save. The repository compares the original server updated_at in the UPDATE itself and reads the returned record. The optional revision applies to these forms. Other callers are unchanged.

67 focused tests passed, including a rendered student refresh that leaves the draft visible. Two T-662 real-workbook tests passed in a separate local PG run through 0020. For each of parents and students the first conditional update affected one row, the second with the old timestamp affected zero and SQL retained the first value. The complete 18-test workbook suite also passed on 0020 before adding this check. No claim of two packaged editor windows or every possible editable field.

## Checkpoint 11 · 20 migrations and CRM follow-up

Combined native test run passed 19/19 in 229.51 seconds on 0020. Local stack CI 151712931558 registered 20/20 and passed browser and packaged authenticated import, repeat, stale confirmation, failure recovery and concurrent admission. The separate deployment preflight test pinned 18 migration filenames. Reproduced one failure with 51 passes and added both exact new names. 52/52 now pass. The edit response uses server fields without dropping separately embedded documents and academic histories. Two repository tests passed. Final Desktop typecheck and Vite production build passed with existing chunk warnings. No remote database operations.

## Checkpoint 12 · portal isolation on local PostgreSQL

The Website cache and late-response checks are complemented by node scripts/schema-test/t662-portal-isolation.mjs on the disposable native database through 0020. Two families shared one tenant and a third used a separate tenant. Six distinct authenticated parent and student identities were exercised in succession on the same connection, then the initial pair was revisited. Unfiltered ordinary reads returned exactly the linked family and student. Parents saw only their own receipt. Student identities saw no payment rows. Fixtures rolled back. No RLS changes. This scope excludes storage objects, realtime channels, chat and other portal endpoints.

## Checkpoint 13 · final regression

One native title census failure in dfea020 was corrected by using the shared TooltipHint for both payment names. All 81 targeted tests passed and the component checks were repeated. The green combined run above supersedes earlier intermediate failures. The final documentation commit contains no runtime changes.
