## Session 117 · 27 December 2026 · Production hold

[Report](../../../Investigation%20Archive/Session%20Reports/session-117-report.md) · [Handoff](../../../Investigation%20Archive/Handoffs/handoff-session-117.md) · [Twelve groups](../REMAINING-TASKS.md)

Desktop cbdddb3, Website main dc46194 with review commit e70f7df, Android 2367189. Windows upgrade and five simulated profiles passed. Start with controlled adjudication of isolated outbox revisions and disconnected authorization. Preserve provisional receipts and never replay an archived payload automatically.

## Session 116 · 26 December 2026 · Production hold

[Session report](../../../Investigation%20Archive/Session%20Reports/session-116-report.md) · [Current priorities](next-task.md) · [Release gates](../RELEASE-GATES.md)

Desktop 23904bf5 corrected the offline directory. Both CI jobs passed on 85cb0a4c for interrupted recovery and on cd78a66f for the queue fixes. a229f60b verified signed-out directory access in a disposable Windows build. The sequential [five-profile simulation](../evidence/session-116/README.md) recovered 255 unique synthetic records after losing five replies.

Website dc461947 and schema 0001–0032 stayed unchanged. The school database rehearsal rebuilt all three workbook inputs into a private disposable database. Comparison records remained separate. Production and hosted configuration were untouched. The testing status applies only to the scenarios recorded in the report.

## Session 114 · 24 December 2026 · Production hold

[Current agent assignment and release checklist](../AGENT-START.md). Start with T-661 recovery after termination at 500 installments, then sign-out queue loss. T-599 and T-601 remain partial. Desktop must work without a dedicated school server. Keep Website on remote Supabase. Documentation only in session 114. Earlier instructions below are historical wherever priorities differ.

## Session 113 · 24 December 2026 · T-599 / T-601 partial · T-595 TESTED locally

Desktop 2a122c2 adds an encrypted directory with offline file setup, authorized download and manual conflict resolution. Chromium restart and two-profile replay passed. Website dc46194 coalesces bursts and backs off restricted REST GETs. Desktop 102 focused tests and Website 785 passed. Keep the portal remote. No dedicated LAN server. Production remains on hold for T-661 recovery, local finance, account isolation and packaged checks. See Investigation Archive/Handoffs/handoff-session-113.md.

## Session 112 · 24 December 2026 · T-661 / T-619 TESTED locally

5fd9ebd blocks unchecked pushes after conflict read errors and pauses automatic queue retries for 15 minutes on cloud restriction. 116 focused tests passed. Production hold remains. CI 51567112052 failed fresh workstation recovery after termination at 500 installments. T-599 / T-601 local and relay profiles are still mock. Address sign-out queue loss and offline exchange before release. See Investigation Archive/Handoffs/handoff-session-112.md.

## Session 111 · 24 December 2026 · T-661 / T-575 TESTED locally

Desktop b8d83f3 adds migration 0032. The previous preflight accepted anonymous grants on eight finance readers and three tables. No disclosure of business records was demonstrated. Local SQL denied anonymous reads, protected private workbook state and detected all three grant regressions. The portal isolation and queue recovery probes passed. Excel and CSV matched on 7,683 cells and 22 totals.

Hold production. See Investigation Archive/Handoffs/handoff-session-111.md for the remaining Supabase, client recovery and receipt checks. Preserve the two workbook editions separately and keep the Arabic register in intake until identities are verified.

## Session 110 · 23 December 2026 · T-615 / T-640 TESTED locally

Build from Excel only. Do not restore an old database for this task. Desktop 3936594 fixes the duplicate projection. Builder 1e0a5d7 imports both editions separately and runs the same detector. See docs/recovery/excel-first-build.md.

Next follow Investigation Archive/Handoffs/handoff-session-110.md. Require receipt evidence for changed amounts and a verified student mapping for the Arabic register. Hosted readiness remains open. Resume the anonymous and authenticated boundary checks from session 109 on local Supabase. No hosted writes or migration of local identities.

## Session 109 · 23 December 2026 · T-661 / T-575 TESTED

[CI 51333806698](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/51333806698) passed both jobs on b896f93 with Website 9f28af7. Desktop 6,539 passed and 11 skipped. Website 785 passed. Both builds, type checks, lint, equivalence, local personas and portal probes passed. Disposable PG15 registered 31/31 migrations with the documented scratch projections, passed 7/7 preflight checks and 5/5 publication entries. Local Auth, REST, first-import race, cancellation and forced termination after the first ledger, payment and installment batches recovered all five streams on retry. Packaged Linux Electron passed. No hosted access, Windows package acceptance or full parent browser walkthrough. T-661 remains open for coverage beyond these scenarios and physical restore.

Next follow Investigation Archive/Handoffs/handoff-session-109.md. Keep hosted readiness in each handoff. Verify anonymous and authenticated boundaries, realtime, roster/year reads and recovery after restoring a prior database with newer queued edits before any hosted test.

Desktop f4e7b59 and Website 9f28af7 address the session 108 payment leak. Migration 0031 rejects pending direct finance reads and eight owner-executed readers. Separate review caches keep unfinished amounts out of ordinary preview reads. The portal withholds unavailable balances and statements. Local PG17 confirmed rejection after a committed write and disconnect. All three 500-row interruption runs recovered exact five-stream counts. Excel/CSV matched 7,683 numeric cells and 22 totals, 741 SQL balance comparisons, 25 families across both clients, 634 origin matches. T-661 remains P0 for remaining consumers and physical restore.

0278ff8 added the read-only candidate check and rehearsal guide. 3554a51 corrected the CI chain pin. b896f93 corrected the Windows preflight from five migrations to the full 31, including sequence validation. 109 profile and target tests passed. No remote Supabase work. Keep production on hold. See Investigation Archive/Session Reports/session-109-report.md and docs/recovery/hosted-finance-rehearsal.md.

## Session 108 · 19 December 2026 · f32be10

[Combined verification 50480738216](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/50480738216) passed both jobs on f32be10073ced0a7bec8220c1d8afdf64c2e2604. Desktop 6,537 passed and 11 skipped, Website 784 passed, combined 7,321 passed. Both builds, type checks, lint, migration guard, financial equivalence, local personas, portal probes and packaged checks passed. No production deployment or readiness claim.

T-661 remains P0. Another authenticated reader saw incomplete payments via direct and collection reads. Keep recovery review available and guard every final consumer. T-662 financial request isolation, T-664 SEC-119 and UI-322 late-day correction tested. Twelve reviewed residual rows including Android and packaged verification, not an exhaustive count. See docs/recovery/REMAINING-TASKS.md and Investigation Archive/Handoffs/handoff-session-108.md.

## T-434 / UI-322 · TESTED · 19 December 2026

A settled January 1 row caused 30 days late instead of 10 on a January 21 debt at January 31. Both cards retain the full due range and derive the hint from the first owing date at the evaluation clock. 125 tests and TypeScript passed. No change to amounts. Next packaged verification and T-661.

## T-664 / SEC-119 · TESTED · 19 December 2026

0030 narrows legacy family registration and backup expiration to authorized callers per permissions.ts. Reproduced inherited anonymous execute. Explicit grants preserve authenticated and scheduler callers. Role, tenant and actor tests plus 63 layout and preview checks passed. Next verify CI and resume T-661.

## T-662 / T-432 PERF-509 · TESTED · 19 December 2026

Concurrent financial reads shared by RPC name alone crossed clients. Scope by client, user and school and reject late results after a switch. Three new failures reproduced, 47 tests passed after repair. T-661 remains P0. Independent staff read a partial payment via direct SQL and RPC. See evidence/session-108/partial-reader.md.

## T-661 · completed attempts · TESTED · 19 December 2026

A delayed payment write was accepted after completion before lease release. 0029 extends the 0015 admission guard and 0023 tracking. Late year and payment changes now fail with 55000, the checkpoint and amount stay unchanged, and a fresh reservation works. Local 29-migration probes and 63 tests passed. Next independent partial-reader and restore coverage.

## Session 108 · 19 December 2026 · b1bfe42

T-662/T-663 and TEST-511 verified on disposable CI. T-406 contact activation and T-544 expense access passed. T-532, DATA-021 and SCHED-108 tested. T-661 process recovery and cancellation passed, partial visibility and physical restore remain P0. T-660 fixed-clock diagnosis complete, tariff decisions pending. T-659 custom screens remain. See docs/recovery/REMAINING-TASKS.md and Investigation Archive/Handoffs/handoff-session-108.md. Next reproduce partial visibility with a second reader.

## SCHED-108 · T-408 follow-up · TESTED · 19 December 2026

Unchanged weekly deficit blocked draft adjustments. Both repositories now retain every hard check except unchanged draft coverage. Refuse failed Supabase validation reads. Red before, 141 timetable tests passed including alternate slot readback, unchanged deficit and collision refusal. Authenticated native readback pending. Next T-661.

## DATA-021 · TESTED · 2026-12-19

Club enrollment and both therapy charge previews now use the authenticated school instead of a fixed mock tenant. Three source guards failed before the change. All 80 preview, ledger, club and therapy checks passed. No price, posting or historical data change. Next verify packaged school switching.

## Session 108 · 2026-12-18 · dfa31f0

T-406 CHAT-100 IN_PROGRESS. Next exercise automatic contact activation through ADR-012 and authenticated replies. T-661 incomplete-state protection and T-662 live delivery remain open. See REMAINING-TASKS.md for six reviewed streams and uncertainties. Run 50284598845 passed both jobs including T-659, T-663 and the 25-migration chain. T-660 fixed-date census reproduced 137 warnings. No discount policy or production change.

## Session 108 · T-663 / IMPORT-123 / TEST-511 · 2026-12-18

IN_PROGRESS. Registration below supersedes the sidecar's assumptions about the push. 0022 was already present but the T-575 layout pin was absent. a32650e restores 52/52 after a reproduced 51/52. a2f0524 enforces six-identity RLS and placeholder preservation on disposable PGlite (both passed locally). cf6a0a8 adds packaged contact edits and replay. 331b0b7 adds authenticated attendance downloads and payment delivery. Inspect [CI](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/50280454918) before closure. Check student-document policy intent separately. No storage grants changed on the platform.

T-542 / SEC-120 and T-543 / UI-351 IN_PROGRESS. Current search permissions prefilter repository calls but shared history and late responses can cross account boundaries. Sidebar still uses inline denial rows and gates the personal workspace behind directory access. Verify restricted workers, directory protection and session switches. T-544 / UPLOAD-105 attachment expansion deferred per T-545.

## Session 107 · COMPLETE · 2026-12-16 · 5fad65e verified

Run 49869176689 both jobs SUCCESS. Next: T-662 portal boundaries (documents, chat, storage, realtime + parent language/phone packaged edits), then T-661 durable incomplete state and whole-workbook atomicity, then T-660 fixed-as-of-date census and historical evidence. See docs/recovery/REMAINING-TASKS.md.

## Session 105 · 2026-12-16 · T-314 fixed · T-660/T-661 TESTED · T-662 open

[CI 2430b62](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49837364062) passed both jobs with Website 76a3f11. c5aeb29 fixes the Dec 16 fixture. 6,511 Desktop passed, 11 skipped, 784 Website passed. Browser and ASAR rejected stale historical confirmation after an authenticated edit. Origin and open amount matched 634 families. Recovery from 500 visible installments passed. c862537 documents two cross-row discount references. See Investigation Archive/Handoffs/handoff-session-105.md for paired packaged editors, partial visibility, real historical restore and tariff decisions.

## Session 104 · 2026-12-16 · T-660, T-661, T-662

Desktop through a4b485a, Website 76a3f11. T-660 historical review and T-661 recovery probes TESTED. T-662 portal lifecycle and printed tables TESTED. Pricing and final wording checks are tracked in the session report. Operational acceptance remains open.

Next, verify historical confirmation after another workstation edits a family, and run two packaged editors through restart. Preserve the same-account and distinct-account cases. Track partial imports across process death and require a fresh preview before reconciliation. Do not infer a discount overflow rule. See Investigation Archive/Handoffs/handoff-session-104.md.

# Session 103 · 2026-12-14 · Desktop 8163d9f3 · Website f7a4cae (unchanged)

The pricing/discount/receipt investigation (S103) established the current behavior before any change: the Settings discounts catalogue is inert for charges, the negotiated remise is per-student and subtracted once, the actual receipt shows net only. The 100k+5k contract and the sticker-mode family-subtotal discrepancy are pinned as tests. T-660 gained the explicitly confirmed historical posting lane (21/21 local offline suite: installments 5,956->11,912 with historical-year rows, current books byte-identical, idempotent). T-661 gained the queue-reconciliation-after-restore SQL proof. Cross-app parity ran with the sibling Website checkout: SQL/Desktop/Website 25 families exact. Discount policy unchanged pending owner decisions. No production access.

## Session 102 final checks · 2026-12-14

Application revision 2431d4c, Website f7a4cae. Both jobs in [offline CI 49311222826](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49311222826) passed. Desktop 6,493 passed and 10 skipped, Website 783 passed. Both builds, lint, typechecks and financial equivalence passed. Local Supabase registered 20/20 migrations with the documented PG15 compatibility projection. Authenticated browser and Linux ASAR repeat imports preserved all five business streams. Five retries across three accounts, competing first imports, stale confirmation and interrupted recovery passed. The separate native workbook run passed 19/19 through 0020. Screenshots are under docs/recovery/evidence/session-102.

T-660 remains IN_PROGRESS for posting historical years. Keep that path read-only. T-661 and T-662 changes are TESTED within the recorded scope. The portal read test passed for six identities and two tenants on local PostgreSQL. Remaining checks include mixed-version clients, reconciliation of unversioned queues after restore, two authenticated packaged editors after restart, and institutional review of the missing catalogue, date flags and source quotes. No production changes.

# Session 102 · 2026-12-14 · Desktop b7e4707 · Website f7a4cae

T-660 IN_PROGRESS. Year-specific keys and evidence-only migration TESTED. Previous years remain inspection-only. T-661 TESTED for admission, expired replay and payment dispatch. T-662 TESTED for parent/student drafts and conditional writes. No production deployment.

The earlier PR 34 and admission work are ancestors of this line. Keep migrations 0015–0020 together. Do not deploy an intermediate client. Read Investigation Archive/Session Reports/session-102-report.md and Investigation Archive/Handoffs/handoff-session-102.md before changing import behavior.

Reproducible checks and boundaries

- python docs/recovery/evidence/session-92/check-workbooks.py matched 1,139 and 390 named rows, 5,620 and 2,063 numeric cells and eleven totals per export. session-93/variants.py generated 30 private copies. Thirteen expanded cases exercised against populated SQL. Do not commit private copies.
- Disposable PostgreSQL 19, scripts/schema-test/0000_local_compat.sql and migrations through 0020 excluding unavailable pgjwt. Use LOCAL_PG_REUSE=1 LOCAL_PG_PORT=55499 ETAT_ORIGIN_CENSUS=1 ETAT_VARIANTS=<private directory> npx vitest run real-excel-import-local-pg. All original 18 checks passed. The additional conditional-write case and language test passed in a separate T-662 run.
- Reimport preserved 741 parents, 1,137 students, 2,198 payments, 3,342 ledger rows and 5,956 installments. 634 of 634 origins and all 25 sampled SQL/Desktop/Website balances agreed. The two-period simulation used an isolated clock and rolled back. It does not authorize historical posting.
- node scripts/schema-test/t661-workbook-expiry.mjs passed wrong actor, expired admission, independent tenant, lost response, stale amount, duplicate and batch rollback probes. The new dispatch regression initially failed with SQLSTATE 42883. Migration 0020 uses named payment parameters and stops if the installed call differs.
- 209 UI and finance checks, 67 editor checks and two repository revision tests passed separately. 4d54068 guards edits by exact updated_at. b7e4707 retains embedded student history and documents on save. Component screenshots and boundaries are in docs/recovery/evidence/session-102.

# Session 101 · T-662 TESTED · T-660/T-661 open

PR #34 merged at 2c792b4 after run 49201388518 passed both jobs. Dated ETAT validation is mandatory. Historical posting remains blocked.

The student editor omitted the second given name. Both editors rebuilt imported display names on unrelated changes. Parent language was discarded by the repository and absent from SQL. The editors now preserve untouched names. Migration 0016 stores French, Arabic or English on creation, keeps the saved preference on repeat imports and defaults existing rows to French. Earlier discarded choices cannot be recovered from this column.

Desktop typecheck and Vite build passed, 80 focused tests passed, 634 origin comparisons and 25 cross-app SQL comparisons matched. See the session report for the test boundary. Next map year-specific receipt and ledger identities, then test divergent offline replay and authenticated packaged editing.

# Session 99 · 2026-12-14 · T-661 TESTED · T-660 and T-659 IN_PROGRESS

Final offline CI 151319023473 passed at 303e5ad. Desktop 6,471 passed and 9 skipped, Website 781 passed, both builds and financial equivalence passed.

8d86665 adds migration 0015 tenant admission, scoped writer tokens and revalidation. Local Supabase job 151313967102 passed one winner, explicit refusal without business mutations, fresh retry and interrupted recovery with all five SQL signatures. Native PostgreSQL passed 5 competing same-account clients, 634 origins, 25 sampled Website/Desktop families and 13 expanded variants. d94bd92 adds ledger amount recheck and defers queue drain until release. 303e5ad stops dependent writes on errors. Browser job 151319023708 repeated the acceptance successfully on that revision. Native PostgreSQL passed all 14 controls and the 48360f5 expiry and cross-tenant probe.

707d203 improves two custom finance tables. Windows ASAR login form passed job 151316608660 at d78680b. 015f18f enables historical inspection in both grids, with unchanged database totals. Posting stays blocked until year-specific ledger and payment identities can be migrated safely. No production deployment.

Next test lease expiry with divergent imports and queued edits. See Investigation Archive/Handoffs/handoff-session-99.md and Session Reports/session-99-report.md.

# Session 98 · 2026-12-14 · T-661 IN_PROGRESS

47d0730 and 1a840e7 preserve identities once financial writes start. 94018a5 refines two Excel review tables. [Loopback job 151294923640](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49181406349/job/151294923640) on 47d0730 confirmed recovery after 500 installments. All four other SQL signatures survived. A fresh same-account workstation and second retry both matched all five control signatures including 5,956 installments. The job FAILED the separate two-writer first import. Payment, ledger and installment POSTs hit 23505 with 2,000/5,956 installments. Other signatures matched. No proof of permanent loss or parent creation failure.

Local SQL passed 12 workbook checks including 634/634 origins, 13 expanded variants and reschedule/settle/rollback. SQL/Desktop/Website matched 25 sampled families. Both builds passed. See session-98-report.md for exact commands, earlier failures and limits. No online testing.

Next inspect [94018a5 CI](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49181726787) including narrow preview and offline suite. Implement tenant-scoped database admission with a distinct attempt per workstation and stale-write fencing, revalidate after admission, test safe rejection and retry, concurrent ordinary edits and queued replay. Keep the strict race gate. T-659 wider visual and packaged checks, T-660 historical selection and TEST-511 remain open.

# Session 97 — T-661 IN_PROGRESS — 2026-12-14

Registered ee6bb52 and 73f445f; regression implementation ad14d0c pushed to main. Added a separate native authenticated recovery case using the original expanded workbook in a new disposable tenant: pass the first installment POST, abort later installment POSTs, require interrupted/partial UI and no success, close the workstation, require exactly 500 persisted installments and the other four normalized SQL signatures equal to the sequential control. Retry twice with the same account in independent browser storage; require all five signatures equal to the sequential control on both attempts. Existing two-writer first-import assertions are unchanged; both scenarios are attempted even when either fails, and either failure fails the job. This deliberately exercises the current durable-chunk contract, not global rollback.

[Loopback CI run 49180223440](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49180223440) was queued at inspection. No new pass or runtime verification claimed. Local container cannot clone (GitHub DNS), and Docker, psql and Supabase CLI are unavailable. Connected GitHub API was used for incremental main commits; no working-tree git status could be established. No application/SQL/RLS changes, no production traffic, no status promotion; Website untouched. The previous native race remains failed, and the actual import admission/fencing implementation is still outstanding.

Next: read both case outcomes and the offline regression on the exact test commit. If recovery fails, isolate the first mismatched stream or terminal state before changing business rules. Implement authoritative tenant-scoped admission/fencing or transactional write boundary with stale preview revalidation, interruption and same-account independent workstation protection. Do not mistake import-only serialization for protection against ordinary edits or offline replay; cover those separately. Preserve first-booked T-640, T-641 coverage, refreshed-FI exclusion and all Session 90 release gates. T-660 historical periods, TEST-511 portal isolation and T-659 narrow/custom table UI remain open.

## Session 95 — completed independent regression evidence

[Run 49162960705 offline job 151235923083](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49162960705/job/151235923083) completed SUCCESS on the prior race-test commit. Desktop 6,464 passed / 8 skipped (416 files passed, one skipped); Website 781 passed (62 files). Desktop renderer and Electron types, lint, build, migration guard, financial equivalence, local personas, sibling Website parity output, Website types, lint and build all passed (exit 0). These are the independent loopback-only regression results, not a successful native first-import acceptance. T-661 remains IN_PROGRESS. No fresh verification of diagnostic commit 3bcef45 yet.

## Session 95 checkpoint — T-661 remains IN_PROGRESS (2026-12-13)

[Native Session 94 job](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49162960705/job/151235923348) FAILED at 9b28c77 after both authenticated first imports reached the write boundary (21:02:51Z); final AssertionError at 21:03:46Z did not name the failed assertion. Before that, projected local PG15 chain, renderer build, Auth/REST, exact payment drawers/retry, original expanded workbook and identical repeat passed. Five counts 741/1137/3342/2198/5956, four sums and normalized signatures stable on repeat; stale preview rejected; five existing-FI retries across three accounts passed; 634 origins and balances matched in 7.57s. This does not establish first-import safety. Offline suite job 151235923083 still running at checkpoint.

Registered c64a1a8, diagnostic implementation 3bcef45. Same native browser race retains every strict assertion; adds fixed phase labels, per-client mutation endpoint/method/status/allowlisted SQLSTATE counts, terminal UI flags and five SQL count/signature equality verdicts. No rows, hashes, request/response bodies, identifiers or credentials printed. [Diagnostic rerun 49164552204](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49164552204) allocated both jobs, no new result at checkpoint. The local container lacks Docker/psql/Supabase CLI and github.com DNS, so no local checkout/build or test execution here. No app/SQL/RLS or production change, no status promotion.

Next read native rerun logs, identify confirmed failure rather than guessing from the existing SELECT-then-INSERT parent RPC or financial preflight races. Reproduce with isolated authenticated test, then fix the canonical boundary and retain strict database reconciliation. Keep divergent previews, durable-batch failure/retry, historical periods, same-account separate workstations and parent portal boundaries open. Preserve T-640/T-641, refreshed FI exclusion, migration 0014 release planning and all six Session 90 gates. T-659 remaining custom/narrow tables and T-660 historical selection stay queued.

## Session 94 checkpoint — T-661 IN_PROGRESS (2026-12-13)

Registration eb87b3e; native race test 9b28c77. [Loopback Actions run](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49162960705) was in progress at closeout; no new test result or application fix claimed. The test opens the original expanded workbook in two isolated authenticated super-admin browser contexts in a new disposable tenant, checks empty business streams after both previews, holds both first parent RPC write requests, then releases them. Five normalized SQL stream signatures compare the result and identical retry to the independent sequential control: parent/child relationships, grade, ledger/payment facts, installment coverage, dates and saved years. Signatures omit surrogate IDs, generated receipt numbers and execution timestamps across tenants and are not an independent workbook oracle. Neither hashes nor raw row details are logged. This is a deliberately strict acceptance gate; a failure requires investigation, not relaxation of assertions. No production or RLS changes. Current container cannot clone or run the application stack; CI has started but is not yet evidence of passing tests.

Next inspect the native job, distinguish harness failures from data failures, then implement a bounded RED/GREEN repair if needed. Test divergent previews, interruption between committed batches and retry, year/tenant identity, same-account independent desktops and cross-client synchronization. Support three to five staff on separate workstations with central Supabase as authority and explicit stale-write/conflict protection. Keep T-640 first-booked amounts, T-641 coverage refresh, refreshed-FI exclusion and all six Session 90 release gates. T-660 historical years, TEST-511 parent isolation and T-659 custom/narrow table acceptance remain open.

## Session 93 — 2026-12-13

T-659, T-660 and T-661 partially TESTED. Native loopback acceptance passed at 3f08d93, including the 634-family origin census in 7.02 seconds, repeat workbook and five concurrent retries. Calendar refresh and missing-window protection at f9f6e1e passed focused local checks. See Investigation Archive/Handoffs/handoff-session-93.md and docs/recovery/evidence/session-93/README.md.

Next T-661. Race two first imports and divergent changes after both previews. Keep RLS enabled. Verify failed batch recovery and identity by tenant and academic year. Then T-660 historical selection and TEST-511 parent boundaries. Preserve all six Session 90 release gates. Include migration 0014 in future release planning. Local test databases only.

## Session 92 — 2026-12-13

T-653 through T-658 (UI-358 through UI-363) RESOLVED-TESTED. Desktop 6,457 passed and five skipped. Website 779 passed. Both builds and typechecks passed. [Offline CI](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49089588713) includes authenticated repeat import and both exact payment links. See session-92-report.md and handoff-session-92.md.

Resume T-612/T-613 on imported findings, then TEST-511 parent boundaries. All six Session 90 acceptance gates remain. Preserve the refreshed FI exclusion.

## Session 91 — 2026-12-12

T-651 and T-652 RESOLVED-TESTED. [Authenticated acceptance](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49025693446/job/150797543517) passed both exact payment rows, optional drawers, draft returns, retry and real workbook re-import. See session-91-report.md and handoff-session-91.md.

Resume T-612/T-613 on the imported tenant and parent portal. The six Session 90 acceptance checks remain separate. Preserve the refreshed FI exclusion.

## Session 90 — 2026-12-12

[Local stack and regression evidence](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49022317730) on 18200f7. Actual signed-in Desktop staff opened both synthetic payment drawers and retried the same review after a controlled failure. Fresh login readback passed. In a separate disposable tenant, 2027-2026.xlsx was imported twice via the CRM. Five counts and four financial sums were unchanged. See session-90-report.md and handoff-session-90.md for boundaries and six remaining acceptance checks.

T-612 / T-613 remain IN_PROGRESS. Next use the imported tenant for rendered Auditor findings and reopen checks, then the parent portal and family isolation. Keep the Windows, source adjudication and release checks separate. Preserve refreshed FI exclusion.

## Session 89 — TEST-511 / T-612 / T-613 IN_PROGRESS (2026-12-12)

[Session 89 run 49016725413](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49016725413) passed on dc7ccdb. Local Supabase staff insert, change, retry and fresh-login readback passed in both tenants (150768487172). Independent offline regression passed (150768487441). Next check the authenticated FinancialsPage workbook import/re-import, both payment drawers and rendered failed-save retry. TEST-511/T-612/T-613 remain open.

Staff smoke previously read only seeded reviews. Added two-tenant upsert, retry and fresh-login checks. Both typechecks and builds passed, Desktop 155 focused and Website 775 tests passed. Six CSV sheet counts matched populated workbook rows. See session-89-report.md and handoff-session-89.md.

# Session 87 CHECKPOINT — PG15 local compatibility run launched (2026-12-12)

Completed run 48839280070 independent job GREEN: Desktop 6448 passed/0 failed/5 skipped, Website 775/0, both builds/types/lints, migration guard, financial equivalence/persona and real sibling Website parity. Blank Supabase healthy; PG150008 and pgjwt available. Actual named NOT NULL probe rejected 42601; unchanged canonical 0001 also rejected 42601. This is a confirmed PG15 bootstrap incompatibility, not evidence of a production calculation defect.

Registered 9c1e14a. Implementation 54f014b: CI-only fail-closed projection of exact SHA-pinned immutable 0001. Source analysis independently matched 917 redundant named NOT NULL lines to existing same-table inline NOT NULL columns; 99 RLS tables, 62 FORCE RLS tables, 264 policy IDs in source. The runner checks seven projection controls, source/successor bytes, actual PG15 catalog enforcement and baseline policy/RLS identifiers; applies projected 0001 atomically via local psql (self-registration retained), then unchanged successors via CLI, checks 13 registrations and attempts real Auth/REST. No canonical migration/app source, RLS or production changes. The PG15 projection is intentionally NOT byte-identical canonical fresh deployment; named PG18 catalog constraint metadata is absent by design in PG15. A production fresh-deployment strategy remains separate.

[Run 48906818410](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/48906818410) started; both jobs allocated and hub checkout succeeded, CLI/sibling setup in progress at checkpoint. New projection and runtime catalog/chain/Auth gates not yet executed or claimed green. Next inspect actual results; repair only confirmed local issues without weakening RLS or editing applied migrations. T-612/T-613 and TEST-511 remain open. Full authenticated FinancialsPage import/re-import, exact payment links/review retry, parent/foreign-tenant isolation and actual UI parity still pending. Preserve refreshed-FI exclusion, separate Windows/source/remote rollout and defer broad dedup.

---

# Session 87 ACTIVE — TEST-511 PostgreSQL 15 compatibility acceptance (2026-12-12)

Owner approves starting the remaining functional work. Run 48839280070: independent offline job GREEN (Desktop 6448/0/5, Website 775/0, both builds/types/lints, equivalence/persona/real sibling parity); actual blank local Supabase healthy; PG150008, pgjwt available, named NOT NULL probe and canonical 0001 both fail SQLSTATE 42601. Auth/REST skipped. Source analysis: 917 named table NOT NULL constraints in 99 public tables, all duplicate inline NOT NULL columns. Existing migration immutability rule §15.83b does NOT justify in-place editing: 0001 is known to apply on PG18; no claim it applied nowhere.

Bounded TEST-511 increment registered BEFORE CI code: test a fail-closed PG15 scratch-only compatibility projection of the exact pinned 0001; remove ONLY redundant named table NOT NULL declarations after confirming same-table inline NOT NULL. All other bytes/migrations unchanged. Run actual PG15 catalog nullability proof plus full chain and Auth/REST smoke. Label this explicitly as projected local schema, not byte-identical canonical migration execution or a production deployment repair. Preserve RLS, SQL semantics, production and refreshed-FI exclusion; no remote credentials or traffic. If additional errors arise, diagnose and keep gate open; full authenticated application acceptance T-612/T-613 still separate.

---

# Session 86 CHECKPOINT — independent gates pass; CI retry running (2026-12-11)

[Run 48832910272](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/48832910272) completed: full Desktop 6448 passed/0 failed/5 skipped, 414 files; Website 775 passed/0 failed, 62 files; Desktop renderer/Electron types, Desktop build, both lints, Website types, migration guard, financial equivalence, persona probe and sibling Website parity output all green. Website build exit 1 and stack startup exit 1 (80 GB free, no reported disk exhaustion). Original public output suppression left underlying failure messages unclassified; no Auth/REST smoke ran.

Registered continuation a964014; CI implementation 8151cd7 separates blank-stack readiness and unchanged migration apply, probes PostgreSQL syntax/extension, emits only safe diagnostic categories/SQLSTATEs, and provides a Google Fonts-only HTTPS build bridge while keeping all tests loopback-only. Source inspection: 917 table-level NOT NULL constraints in canonical 0001, generated with PG18 syntax, target PG15; pgjwt appears only in extension creation/schema comment in that file. This is a compatibility risk, not yet the reproduced CI error. No canonical migration, RLS or app code changed. [Retry 48839280070](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/48839280070) both jobs in progress at checkpoint, setup/checkouts and isolated migration copy passed; no new test outcome yet. TEST-511, T-612/T-613 remain open. Inspect retry results; do not mutate applied migrations or bypass RLS. Full authenticated staff/parent/tenant FinancialsPage and review journey still pending.

---

# Session 86 ACTIVE — TEST-511 hosted CI failure isolation (2026-12-11)

Run 48832910272 completed: Desktop 6448/0/5, Website 775/0, both typechecks/lints, Desktop build, migration guard, financial equivalence, persona probe and sibling Website parity passed. Website build and stack startup failed; original public log suppression hid exact causes. Docker overlay2 had 80 GB free after failure, unlike Session 82. Source observations (hypotheses, not reproduced causes): Website next/font/google fetches fonts at build time; canonical 0001 contains PostgreSQL 18 table NOT NULL constraint syntax while copied stack targets PostgreSQL 15. Selected TEST-511 continuation: allow only Google Fonts HTTPS during build via a restricted bridge (all test execution remains loopback-only), safe diagnostic classification, separate blank-stack startup from application migration, exact SQL compatibility probe and unchanged migration application. No app/schema/RLS or remote Supabase changes. Keep T-612/T-613 open pending actual authenticated page acceptance.

---

# Session 85 CHECKPOINT — hosted verification running (2026-12-11)

TEST-511 hosted runner attempt registered at 168a9e2; workflow implementation 62953e4. [Actions run 48832910272](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/48832910272) was in progress at checkpoint. Both jobs were allocated; both repository checkouts and Node setup succeeded in offline-verification, dependency installation in progress. The full-stack job checkout, CLI setup, isolated project initialization and unchanged migration copy succeeded; stack startup in progress. No application tests or Auth smoke outcome yet. No final acceptance, app code, RLS or canonical migration change; T-612/T-613 remain open. No supplied production credentials used. Next inspect completed job statuses and address actual failure if any, then execute the full authenticated FinancialsPage journey; readiness alone is not acceptance. Keep FI exclusion and deferred gates.

---

# Session 85 ACTIVE — TEST-511 GitHub Actions runner preflight (2026-12-11)

Owner explicitly requests Docker-free testing or GitHub Actions. Selected infrastructure-only increment under TEST-511: independent offline PGlite/app gates on a hosted runner, plus a separate disposable full-stack startup/Auth/REST smoke. Preserve all canonical migrations and RLS; no remote Supabase credentials or traffic; no financial or app code change. Public CI logs must not expose workbook row identities, financial detail, or local credentials; no raw test artifacts published. Neither smoke nor PGlite counts as full authenticated FinancialsPage acceptance. T-612/T-613 remain open. Register before CI implementation; record actual Actions result or permission blocker.

---

# Session 84 CLOSEOUT — TEST-511 remains BLOCKED_INFRASTRUCTURE (2026-12-11)

Connected GitHub reads confirm remote main hub `4f1d6f3e58ad26440f4d30714c83eb25360bdfa7`, Website `6d22754ad805a94450e0e08c7bb1923a818777a7`. Fresh runtime preflight: GitHub DNS and git ls-remote fail, no checkout, no Docker/Podman/Supabase CLI/psql; overlay has 30G free (not a certified Docker capacity). No app/SQL/workbook tests rerun, no app changes, no remote Supabase requests. T-612/T-613 remain open; no status promotion.

Next: provision actual checkout/Docker runner, local-only config (Website env.ts has production defaults; copied Supabase config needs isolated callbacks), block remote app traffic, then complete authenticated FinancialsPage import/re-import, exact payment drawers, review persistence/retry, tenant/parent isolation and Desktop/Website parity. Follow Session 82/83 handoffs; preserve FI exclusion and separate deferred gates. See Session 84 report/handoff.

---

# Session 83 CLOSEOUT — T-612/T-613 authenticated gate still BLOCKED_INFRASTRUCTURE (2026-12-11)

Fresh source check at hub `3b435cb6ddd17971a9f8fbd10aab527729472a04`, Website `6d22754ad805a94450e0e08c7bb1923a818777a7`: both original XLSX/CSV pairs independently parsed; 1,139 and 390 named rows, 22/22 numeric-cell counts and integer-cent sums match exactly, also matching Session 82 evidence. Cached workbook values, not a formula recalculation or identity-adjusted ledger; no app/SQL acceptance claimed.

This execution runtime cannot resolve github.com for git clone (fatal: Could not resolve host: github.com); docker, supabase and psql are absent from PATH. Connected GitHub API reads work; neither repository exposed .github/workflows at the pinned refs (404), and workflow-list API was unavailable through the connection. No local working tree or app baseline run, no authenticated journey, no application changes, no remote Supabase requests. TEST-511 remains blocked and T-612/T-613 stay open.

**Next:** provision a network-enabled checkout runtime with adequate Docker storage; use isolated local Supabase, healthy PostgreSQL/Auth/PostgREST/Storage/Realtime, then the actual authenticated FinancialsPage import/re-import, exact payment links, persisted reviews/failure-retry and tenant/parent isolation plus Desktop/Website parity. Run baseline and final app gates, register any reproduced defect before code. Only then resume off-render-thread/hygiene. Preserve FI exclusion; Windows, source adjudication and remote rollout remain separate. No broad cleanup.

See Session 83 report/handoff and `docs/recovery/evidence/session-83/workbook-csv.json`.

---

# Session 82 CLOSEOUT — T-612/T-613 authenticated gate BLOCKED_INFRASTRUCTURE (2026-12-10)

TEST-511: actual Supabase stack image unpack exhausted the 7.9 GiB VFS runtime despite optional services excluded; no services started or authenticated journey ran. Isolated CLI/config/all 13 unchanged migration copies prepared; owned startup/images cleaned. No remote Supabase testing, app source, schema, RLS or financial data changes. Registration `42c06191`; readiness evidence `a03164b9`.

Independent checks passed: one full Desktop run **6,448 passed / 0 failed / 5 existing skips, 414 files, 509.33s**; no timeout edits or reruns. Both builds/types/lint (Desktop 1,398 existing warnings), Website 775, append-only13/152/+0. Local PGlite SQL workbook suites21/21, two-server isolation1/1, persona checks16/16, all G-DETECT42; 356,222,800 DZD, all2,198 exports, exact25-family SQL/Desktop/Website parity. Both workbook/CSV pairs matched11 columns. Financial equivalence zero discrepancies; sanity820/820,canonical319/319. These checks do not close Auth/REST acceptance.

**Next:** provide greater local Docker storage capacity, require healthy Auth/PostgREST/PostgreSQL/Storage/Realtime, then actual staff sign-in and full FinancialsPage import/re-import/payment drawers/persisted reviews plus parent/foreign-tenant isolation. Do not substitute fixture/PGlite auth claims. Off-render-thread work follows that gate. Windows, source-document adjudication and remote0006–0013 rollout stay separate; preserve FI replay exclusion. T-646 direct payment links are already on main.

See Session 82 report/handoff and `docs/recovery/evidence/session-82/`.

---

# Session 82 ACTIVE — T-612/T-613 authenticated Auditor journey (2026-12-10)

IN_PROGRESS before application/config changes. Implement the approved plan: disposable local Supabase Auth/PostgREST/PostgreSQL stack, canonical migrations unchanged, actual staff sign-in and FinancialsPage Auditor/import/re-import/payment-detail/review journey, parent/foreign-tenant isolation and Desktop/Website parity. Runtime-only local configuration/credentials; block remote application traffic. Reuse existing repositories and engines; register any reproduced defect before repair. No worker/performance work, remote rollout, RLS weakening, financial remediation or bulk cleanup. If required local services cannot be provisioned, record the exact blocker; existing fixture/PGlite evidence is not a substitute for authentication acceptance.

---

# Session 81 CLOSEOUT — T-646 / AUDIT-516 RESOLVED-TESTED (2026-12-10)

The existing exact-ID comparison links at `21cb8e1f` now share their availability check with the original row shortcut (`13b79ab3`). The added regression failed on the baseline and passed after the change. Focused Auditor controls 52/52 and workbook-backed Chromium actual drawer click-through passed.

Desktop full run 6,446 passed, two timeouts and five skips across 414 files. Both timed-out controls passed on unchanged whole-file reruns, giving 6,448 distinct passes and five skips. Both builds, TypeScript and lint passed; Website 775/775. Two workbook/CSV pairs matched on 11 fields each. Local SQL 21/21 after the full-file recheck; 356,222,800 DZD projected charges, all 2,198 exports, exact SQL/Desktop/Website parity for 25 families. Financial equivalence had zero discrepancies.

Resume T-612/T-613 with the full authenticated FinancialsPage Auditor journey, then its registered off-render-thread and hygiene acceptance. Windows packaged Electron, source-document adjudication and the separately deferred 0006–0013 deployment remain open. Keep the refreshed-FI replay exclusion until the server rollout is established.

[Session report](../../../Investigation%20Archive/Session%20Reports/session-81-report.md) · [Handoff](../../../Investigation%20Archive/Handoffs/handoff-session-81.md).

---

# Session 81 ACTIVE — T-646 / AUDIT-516 direct payment inspection (2026-12-09)

IN_PROGRESS before application code. Owner request: inspect every payment named in an Auditor comparison directly, including both sides of a suspected duplicate. Reuse FinancialsPage's existing onOpenPayment → paymentDetailId → PaymentDetailDrawer path; preserve the open finding/search/page underneath. Resolve targets only from explicit payment references/record ids, deduplicate them, use human labels, and make missing records honest. No tab redirect/manual search, detector/fingerprint/financial/RLS/schema/Website change. Required: regression tests for all matched targets, real drawer integration, workbook-backed Chromium click-through and final local verification. Prior standing T-612/T-613 acceptance work resumes after this owner-requested increment.

---

# Session 80 CLOSEOUT — T-645 / AUDIT-515 RESOLVED-TESTED (2026-12-09)

Registration `ff941a5e` → implementation `ff9b2923`: shared-receipt findings use plain French names/dates/amounts/payment labels; raw references and original evidence stay in closed support details. Display projection only: original detector report, ids/counts/severity, review payload/fingerprint/suppression and financial inputs preserved. Visible-title/pupil search and receipt lookup work. Nine new regressions; focused 46 distinct controls. Actual Chromium clean+expanded views at 1024/1280/1920: no overflow, no raw refs outside support, originals accessible, successful retry saves one review with the original fingerprint, zero page errors/external requests.

Final single full run: **6,439 passed / 0 failed / 5 existing skips, 413 files**, 536.99s, 2 workers; no timeout edits or serial recheck. Both builds/types/lint; Website 775; local SQL 21/21; 356,222,800 DZD oracle; all 2,198 exports; actual 25-family SQL/Desktop/Website parity exact; equivalence zero discrepancies,sanity 820/820,canonical 319/319. Session80 report/handoff and evidence/session-80 carry commands/screenshots/limits.

**Next local work: T-612/T-613's remaining authenticated FinancialsPage Auditor journey and off-render-thread/hygiene acceptance.** Do not duplicate completed G-DETECT gates/student projection/T-644/T-645. Windows package, source-document adjudication and T-642/SYNC-306 rollout with 0006–0013 remain deferred; keep the FI exclusion. No remote Supabase access, financial correction, RLS/migration change or bulk cleanup. TESTED maximum; isolated-card Chromium is not full authenticated-page/Windows/live verification.

---

# Session 80 ACTIVE — T-645 / AUDIT-515 (2026-12-09)

IN_PROGRESS before code. Shared-receipt Auditor display only: plain French names/dates/payment labels/amounts; raw references and original evidence in collapsed support. Preserve the engine report, finding ids/counts/severity, original evidence fingerprints and review suppression. Existing canonical formatters/models reused; no financial/RLS/migration change, Website mutation, remote DB access or bulk cleanup. Baseline source is clean Session-79 closeout44b0173f; focused baseline and final full verification will be run here.

---

# Session 79 CLOSEOUT — T-644 / AUDIT-514 RESOLVED-TESTED (2026-12-09)

Pushed implementation `ecf7a1a5` (registrations `8697dbdf`, `b7b16c2f`): Auditor decisions/notes survive failed saves, in-flight controls freeze and overlapping saves are blocked; success alone clears the draft. Five RED→GREEN tests; focused 25/25; actual Chromium workbook-backed card at 1024/1280/1920 zero overflow; failure→retry persists one review without changing financial inputs. This is isolated-card acceptance, not full authenticated-page/Windows/live signoff.

Final DISTINCT coverage 6,430 passed/0 unresolved failures/5 skips, 412 files: parallel raw 6,428/2 timeouts/5, both whole timeout files then serial 41/41; no test weakening. Website 775; both builds/types/lint; local SQL 21/21; charge oracle 356,222,800 DZD; all 2,198 payment exports; actual SQL/Desktop/Website 25-family parity exact; equivalence zero discrepancies, 820/820 sanity, 319/319 canonical. Full commands and limits: Session 79 report/handoff + evidence/session-79.

**Next local unit: T-645 / AUDIT-515**, the shared-receipt finding strings' technical-identifier leak (reproduced by a labelled duplicate, never asserted of original workbook). Then T-612/T-613 remaining authenticated/off-thread/Windows/source-document acceptance. T-642 deployment/client FI enablement remains deferred with 0006–0013; keep its exclusion. No remote DB traffic, financial correction, RLS/migration change or bulk cleanup. Calendar 2026-2027 already exists; stale DATA-063 note is not a new code defect.

---

# Session 79 ACTIVE — T-612/T-613 rendered Auditor acceptance (2026-12-09)

IN_PROGRESS before application changes. Continue the existing Auditor acceptance lane: render the actual card with real-workbook imported streams, inspect filtering/evidence/review persistence at desktop viewports, reproduce defects before repair, and recheck real local PostgreSQL import/re-import plus actual sibling Website financial parity. No remote Supabase traffic, migration rollout, historical correction or bulk cleanup. Windows/native Kotlin and source-document adjudication remain separate. Session-78 calendar note is stale at current source (2026-2027 is present); do not change the seed speculatively.

---

# Session 78 CLOSEOUT — T-642 backend + T-643 offline harness TESTED (2026-12-03)

Pushed implementation165b190 (FI registration retry identity, new migration0013) and15937f5 (local PostgreSQL lifecycle isolation). Registrationfc510a7. T-640/SYNC-305 and the student projection were already present at session open; no duplicate implementation.

Final disjoint coverage:411 files,6425 passed/0 unresolved failures/5 existing skips. The core sweep initially had one stale migration inventory assertion; updated to include0013 and its whole52-test file reran green. SQL suites concurrently21/21; real two-server harness regression1/1; sync/import neighborhood78/78; persona/1501-student RLS matrix16/16. Charge oracle356222800 DZD exact,2198 payments exported completely,25-family SQL/Desktop/actual Website parity exact. Website775/775; both app builds/types/lint; Layer-2 zero discrepancies,820/820 sanity and319/319 canonical. See Session-78 report for exact commands, counts and launcher workaround.

**Next:** T-642 migration deployment in the deferred0006–0013 window BEFORE lifting the client refreshed-FI exclusion; T-612 rendered Auditor acceptance and Windows package checks/source-document adjudication. No remote DB traffic, historical financial repair or RLS change. TESTED maximum; SYNC-306 client enablement remains OPEN. Do not reimplement0012 student projection. T-643 concurrency blocker is repaired.

---

# Session 76 CLOSEOUT — Auditor evidence repairs TESTED (2026-12-03)

T-612/T-613 bounded owner continuation delivered; AUDIT-512/513 repaired. Commits d4c93a3 →4b4e9dd →37f9a31 plus final evidence closeout. Final Desktop 6,416 passed/0 failed/5 existing live skips (409 files); Website 775; both builds/types/lint; original-workbook SQL 6/6 incl complete persisted Auditor; local role/1501-row matrix16/16; multi-version 12/12; exact 356222800 DZD charge projection and 25-family SQL/Desktop/actual Website parity; equivalence zero discrepancies. Complete remaining-finding/source-row classifications in evidence/session-76. BERDAI Q840 source discrepancy92000 DZD is not inferred loss; TASLGHOUA394000 carried debt no longer called inflated annual tuition. No financial record changed or remote DB traffic.

**Next:** actual rendered/Windows Auditor acceptance and operational source-document adjudication; T-612's registered execution/hygiene remainder stays open. T-640's IndexedDB backup/restore/repeated-sync queued-snapshot proof remains the separate functional queue head. Migration0012 is local-only; old-reader fallback tested; coordinate with the existing deferred0006–0011 apply window. No blanket closure of every Auditor task or every production finding. See Session76 report/handoff for precise commands and evidence limits.

---

# SESSION STATE — Session 75 CLOSEOUT (2026-12-03)

Agent: Codex. Base: hub cfb63c8, Website 6d22754, both clean main at open. T-641 / IMPORT-122 RESOLVED-TESTED. Registration de36a12; implementation 3648b71; SQL/Desktop/actual Website tranche evidence 73422a0.

Final Desktop 6,395/0/5, 408 files (407 passed / 1 skipped). Both typechecks 0; build 26.05 s; full lint 0 errors, 1,397 warnings; migrations +0. Website 775 tests + lint/build pass. Real workbook oracles exact (356,222,800 DZD charges), 25-family SQL/Desktop/Website parity, both workbooks individually G-DETECT-1 green, affected remaining 115,000 DZD across SQL/Desktop/Website. Equivalence zero discrepancies, 820/820 sanity and 319/319 canonical.

All DB execution local offline; no production config/account/schema/RLS mutation. No UI screen changed. TESTED maximum pending packaged/rendered/live checks. Next T-640 backup/restore + repeated-sync and queued-payload proof, then students projection. Full evidence and safety boundaries in Session 75 report and handoff.

---

# Session 74 — T-640: the multi-version Excel import reconciliation COMPLETE (2026-12-01)

**Agent:** Z.ai autonomous engineering agent (GLM) — the owner's autonomous delivery & verification directive. ONE RUN: the registration `67f4f57` → leg 1 (the commit-time reconciliation verdicts + the unit suite, `a4b800f`) → leg 2 (the E2E multi-version suite + the registries, `37e78c9`) → TEST-506 (the t-596 November time-bomb the battery surfaced, `1fd544a`) → this docs closeout. Base: the clean clone at `2ae165b` (Session-72's registration HEAD), branch `main`, incremental verified pushes. Website repo cloned clean, verified UNTOUCHED (no shared contract changed).

## Selected task (the owner's 2026-12-01 T-625/T-626 follow-up mandate)

| # | Task ID | Card | Status |
|---|---|---|---|
| 1 | T-640 / IMPORT-121 | The multi-version Excel import reconciliation: commit-time verdicts + the permanent E2E suite | RESOLVED-TESTED |
| 2 | TEST-506 | The t-596 numbers-equal November time-bomb (battery-discovered, pristine-main attribution; converged with the parallel TEST-508) | DUPLICATE — resolved by TEST-508 |
| 3 | IMPORT-122 | The tranche-schedule view lags after an additional-payment import | REGISTERED OPEN (the bounded follow-up) |

## The one-line state

The import commit path now CLASSIFIES every already-present financial identity by amount (`existing_same` silent no-op vs `existing_conflict` surfaced in plain French + recorded in the EXISTING payment_conflict_reviews lane — never auto-overwritten per ADR-038); the repository seam carries the amount twins in all three repository layers (fail-closed); the permanent 11-test E2E suite pins the owner's full multi-version scenario matrix against the T-625 local offline Postgres with an independent first-wins oracle matching the DB to the dinar; the full battery 6 313/1/5 with the one failure being the pre-existing t-596 time-bomb (verified at pristine main; independently fixed by the parallel Session-72's TEST-508 — the convergence recorded); zero remote egress; no SQL/RLS change; the Website repo untouched.

## Verification summary

tsc (renderer + electron) 0 · vite build 24.02 s · check:migrations +0 · t-640 unit 16/16 · t-640 E2E 11/11 · the import neighborhood 51/51 + T-626 5/5 + the mock layer 37/37 · the full battery 6 313 passed / 1 failed (TEST-506, pre-existing at `2ae165b`) / 5 skipped — after the fix 3/3. Evidence: `Investigation Archive/Session Reports/session-73-report.md` + `docs/recovery/change-log.md` (the Session-73 entry).

## Handoff

`Investigation Archive/Handoffs/handoff-session-73.md` — the queue head: IMPORT-122 (the post-flush tranche refresh) → the backup/restore workstation legs → the resumed G-DETECT-1..4 gates.


---

---

---

# Session73 — the G-DETECT-4 acceptance-gate census COMPLETE (2026-12-01)

**Agent:** Z.ai autonomous engineering agent (GLM) — the owner's autonomous delivery & verification directive. ONE RUN: the registration 8c36a66 → the gate census suite + the baseline move 41127cf → this docs closeout. Base: the clean clone at `1f8118f` (Session-72's HEAD), branch `main`, incremental verified pushes (never force-push). Website repo cloned clean, verified UNTOUCHED.

## Selected tasks (the Session-72 closeout's queue head — the fourth acceptance gate)

| # | Task ID | Card | Status |
|---|---|---|---|
| 1 | G-DETECT-4 (§16.3) + T-613's light-theme remainder | the light theme + exports acceptance gate (the full-light inspector/console census + the ≥100-row WinAnsi-safe exports) | RESOLVED-TESTED (41127cf) |

## Final state (the gate green, local offline only)

- The full battery in 4 chunks 405 files (404 passed / 1 skipped), **6345 passed / 0 failed / 5 existing live skips** (S72 6332 + 13 measured — the new gate suite); Layer-2 equivalence GREEN baseline-identical; both tsc 0; build 23.29 s; targeted eslint 0 errors 0 warnings (the new file warning-free); check:migrations +0; the measured baseline moved to 405/6345.
- ZERO production-code change (a test-only census increment); no SQL/migration/RLS change; the Website repo untouched; zero remote Supabase traffic.
- TESTED (not VERIFIED): the packaged/rendered passes + the 0006..0011 live-apply window remain owner-gated (OPS-015).
- **ALL FOUR §16 acceptance gates (G-DETECT-1..4) are complete at the local offline level** — the §16 remainder is now the bounded `read_reconcile_inputs` students-projection increment + the owner-gated window.

# Session72 — the G-DETECT-1/2/3 acceptance gates COMPLETE (2026-12-01)

**Agent:** Z.ai autonomous engineering agent (GLM) — the owner's autonomous delivery & verification directive. ONE RUN: the registration 2ae165b4 → the G-DETECT engine + three gate suites abebd8b7 → the TEST-508 defuse 84092afc → this docs closeout. Base: the clean clone at `9361f42f` (Session-71's HEAD), branch `main`, incremental verified pushes (never force-push). Website repo cloned clean, verified UNTOUCHED.

## Selected tasks (the Session-71 closeout's queue head — the four G-DETECT acceptance gates, first three this session)

| # | Task ID | Card | Status |
|---|---|---|---|
| 1 | G-DETECT-1 (§16.3) | zero false-positive findings per real workbook INDIVIDUALLY | RESOLVED-TESTED (abebd8b7) |
| 2 | G-DETECT-2 (§16.3) | the adversarial planted-error corpus 100 % detected, correct attribution | RESOLVED-TESTED (abebd8b7) |
| 3 | G-DETECT-3 (§16.3) | the canonical-bases census — verify + close | RESOLVED-TESTED (abebd8b7) |
| 4 | G-DETECT-4 (§16.3, QUEUED) | the light theme + exports pass (+ T-613's light-theme remainder) | QUEUED → the Session-73 queue head |
| + | TEST-508 (discovered) | the t-596 month-boundary time bomb | RESOLVED-TESTED (84092afc) |

## Final state (all gates green, local offline only)

- The full battery in 4 chunks 404 files (403 passed / 1 skipped), **6332 passed / 0 failed / 5 existing live skips** (S71 6303 + 29 measured — the three new gate suites); tsc 0; build 26.01 s; targeted eslint 0 errors (the new files warning-free); check:migrations +0.
- Zero remote Supabase traffic; no SQL/migration/RLS change; no payment-conflict.ts change (the explored near-miss guard REVERTED — the t-638 preview pin proved distinct source cells can be the SAME obligation, V2+SEPTEMBRE = tranche 1 twice); the Website repo untouched.
- TESTED (not VERIFIED): the packaged/rendered passes + the 0006..0011 live-apply window remain owner-gated (OPS-015); no Layer-2 rerun (no shared contract changed).

# Session71 — three §16 increments COMPLETE (2026-12-01)

**Agent:** Z.ai autonomous engineering agent (GLM) — the owner's autonomous delivery & verification directive. ONE RUN: the registration db8367d4 → task 1 (check-7bis year threading, 1cac4489) → task 2 (the dual-reconciler unification, 6c6dfc09) → task 3 (the Student360Modal targeted fetches, 32437802) → this docs closeout. Base: the clean clone at `f949eb28` (Session-70's HEAD), branch `main`, incremental verified pushes (never force-push). Website repo cloned clean, verified UNTOUCHED.

## Selected tasks (the Session-70 queue head + §16 verified-live defects)

| # | Task ID | Card | Status |
|---|---|---|---|
| 1 | T-612 §16.1.1 (the check-7bis lane) | the year threading of the FI-payment compliance | RESOLVED-TESTED (1cac4489) |
| 2 | T-612 §16.1.6 | the dual-reconciler unification (the shared two-form charge resolution) | RESOLVED-TESTED (6c6dfc09) |
| 3 | T-613 §16.2.5 | the Student360Modal targeted on-open fetches | RESOLVED-TESTED (32437802) |

## Final state (all gates green, local offline only)

- The full battery 401 files (400 passed / 1 skipped), 6303 passed / 0 failed / 5 existing live skips; Layer-2 equivalence GREEN baseline-identical; renderer + electron tsc 0; build 26.76 s; targeted eslint 0 errors; check:migrations +0.
- Zero remote Supabase traffic; no SQL/migration/RLS change; the Website repo untouched.
- TESTED (not VERIFIED): the packaged/rendered passes + the 0006..0011 live-apply window remain owner-gated (OPS-015).

# Session70 — the five §16 increments COMPLETE (2026-11-30)

**Agent:** Z.ai autonomous engineering agent (GLM) — the owner's 2026-11-30 autonomous delivery & verification directive (5 distinct engineering tasks; testing/docs/commits/pushes are components, not tasks). TWO RUNS: the Session-70 first run delivered tasks 1-3 (registration 428dc092 → 9598ed73 → a1672dac → 2b7d2cc2, all pushed); the closeout run (this record) delivered tasks 4-5 + the full lane closeout (e9bc2fcf → cdcae94c → da6a30e2 + this docs set).

**Base:** the first run's clean clone at `f0c8511e`; the closeout run re-cloned clean at `2b7d2cc2` (the first run's HEAD), branch `main`, incremental verified pushes (never force-push). Website repo cloned clean at `6d22754`, verified UNTOUCHED (no shared contract change).

## Selected tasks (the Session-69 queue head + §16 verified-live defects)

| # | Task ID | Card | Status |
|---|---|---|---|
| 1 | T-587 (Session-70 task 1) | the pricing-basis stage: year-attributed basis, autiste branch, grade-at-record, « Base tarifaire » banner, t-529 two-era extension | **RESOLVED-TESTED** (9598ed73) |
| 2 | Session-70 task 2 (T-612 bounded) | the symmetric FI deviation tolerance (§16.1.3 first gate) | **RESOLVED-TESTED** (a1672dac) |
| 3 | Session-70 task 3 (T-612 hygiene) | the `studentByCode` duplicate guard (§16.1.7) | **RESOLVED-TESTED** (2b7d2cc2) |
| 4 | Session-70 task 4 (T-613 bounded) | the « Paiement moyen » population fix (§16.2.5) | **RESOLVED-TESTED** (e9bc2fcf + da6a30e2) |
| 5 | Session-70 task 5 (T-613 bounded) | the analytics locale/formatter unification (§16.2.5) | **RESOLVED-TESTED** (cdcae94c) |

## Session gates (the closeout run's measurements)

- `npx tsc --noEmit` 0 (renderer) · `npx tsc -p electron/tsconfig.json --noEmit` 0.
- The full battery in 5 chunks: **399 files (398 passed / 1 skipped), 6275 passed / 0 failed / 5 existing live skips** — the registered baseline move (S69 6247 + tasks 1-3 +16 + tasks 4-5 +12; the tasks 1-3 delta measured by the worktree run of their four touched files at f0c8511e: 95 → 111).
- Layer-2 equivalence GREEN baseline-identical (810/0/10 · 774/0/10/36 · 784/820 · 820/820, canonical 319/319) · `vite build` 23.68 s · targeted eslint 0 errors (new files warning-free) · `check:migrations` +0.
- RED proofs on record for all five cards (the git-stash round-trips; tasks 4-5's captured verbatim in the closeout commit bodies).

---

# Session69 final state — 2026-11-30

The owner's 5-task mandate delivered TESTED (T-639 + ARCH-054 + the ARCH-052 pinning + the verification lane + the closeout lane; commits bbc9a60e/ab6d53a3/57659546/d2f334c4/9dae46cb/8d8523ea/d1cdaf27/1a4428b6 + this closeout, all pushed immediately). T-639: ADR-039 executed end-to-end — migration 0010_placement_drafts (the CAS RPC trio with the dedicated SQLSTATE P0401, the manage_school_years gate INSIDE, the audited saves, RLS with NO write policies and NO table write grants — the RPCs are the only write lane) + the PlacementDraftRepository seam (both twins; the 58th census slot) + the studio rewire (the server-first restore, the Garder/Recharger conflict, the one-time migration import, the coalescing pump, the CAS clears; finalizePlacements untouched). ARCH-054: ADR-040 executed — migration 0011_rbac_default_matrix_vocabulary (the four narrow-only translations; the two audited pairs view_students/assign_tasks REJECTED by rule 3(b) — T-234's CRM lock and the task-management scope would have been silently widened; the dormant-catalog retirement; overrides untouched; catalog 95→71, grants 186→120, super_admin = the 71 desktop codes). ARCH-052's mock-aging lane: VERIFIED-CONFORMANT and PINNED (the registered divergence is not reproducible — the as-of balance filter + T-353 scoping already implement DATA-046; 4 regression controls). Gates: the full battery 397 files (396/1 skipped), 6247 passed / 0 failed / 5 existing live skips (the baseline moved); Layer-2 equivalence GREEN baseline-identical; both tsc 0; build 23.00 s; full lint 0 errors / 1390 warnings; check:migrations +2 (0010+0011 — the chain 11 files); the local offline census green on every axis (catalog 71 · grants 120 · tables 101 · functions 165) + the wire smoke green. No financial-path change; the Website repo untouched; zero remote Supabase traffic. **Next: the T-587/T-612 pricing-basis stage (the §16 remainder's first bounded card), then the §16 remainder; the owner-gated window applies 0006–0011 together + the packaged passes; the owner decision in unknowns.md (the 0001 teacher view_roster/view_academics grants).** Do not silently last-write-win a placement draft, add placement_drafts write grants, reintroduce a legacy permission code, or touch tenant_role_overrides from a migration.

---

# Session68 final state — 2026-11-30

The owner's 5-task mandate delivered TESTED (SCHED-118 + the BUG-074 bounded T-613 increment + ADR-039 + ADR-040 + the lane closeout increment; commits b7f3f4b/1e22ffe/a82cf59/3c9d8d1/021910f/ad95ca6 + this closeout, all pushed immediately). SCHED-118: the refused generation's canonical reasons persist in a dismissible plain-French panel with preparation-derived correction routes (RED 15/15 → GREEN; the reader + 9 behavioral controls). BUG-074: the three inspector trigger seams replay their sourceValue's basis (overdueOnly / the shifted window / the GPA<10 count; RED 4+3 pins → 7/7). T-637 → ADR-039 (staff-shared revision-fenced placement drafts; T-639 registered). ARCH-054 → ADR-040 (the one-vocabulary reconciliation; migration 0011 follow-up). Gates: full battery 394 files (393/1 skipped), 6214 passed / 0 failed / 5 existing live skips (baseline moved, +22 all accounted); Layer-2 equivalence baseline-identical; both tsc 0; builds 22.75/23.84 s; eslint 0 errors (warning baselines re-verified); check:migrations +0; the local offline census green on every axis + the wire smoke green. No SQL/migration/RLS/financial changes; Website untouched; zero remote Supabase traffic. **Next: T-639 (ADR-039's implementation) or the ARCH-054 reconciliation (0011), then the §16 remainder (T-612/T-587/T-613).** Do not reintroduce the wall-of-text toast, parallel KPI derivations, or silent draft overwrites.

---

# Session67 final state — 2026-11-30

SCHED-117 (T-404/T-409/T-410/T-441 contextual-hours setup reachability increment) RESOLVED-TESTED. Registered OPEN before code (45178f2c) → fixed (5ee2f419), RED controls 16 failing → 17/17 green (the 17th = the preserved-fallback pin, green before and after by design). The contextual level/year weekly hours (`subject_configurations.weekly_hours`) are now the reachable default of every per-class curriculum surface: both teacher-assignment shortcuts and the class-subjects modal derive `weeklyHours` from the canonical resolver (2 only the no-context fallback), the modal prefills heures+coefficient on subject select and refuses invalid volumes in French, and the promised « Programme du niveau » is displayed in the empty case. ONE canonical `timetablePreparationSummary` at the academic-inputs assembly site (the SAME requirement projection + the SAME input-violation predicates as the generation gates; null configuration skips only the representability axis) rewires the year-drawer readiness tiles (active rooms counted, NEW « Programme des classes » tile, « EDT publiés » wording) and the timetable empty state (the same numbers + the « Préparer les classes » route); `observeAllClassSubjects()` joined the SubjectRepository contract + both twins (no new read path). Full battery 391 files (390 passed / 1 skipped), 6192 passed / 0 failed / 5 existing live skips; Layer-2 equivalence baseline-identical; both tsc 0; build 25.34 s; targeted eslint 0 errors; check:migrations +0; the t-591 guard's allowlisted attendance window re-aligned after the line shift and re-verified green; baseline moved. No SQL/financial/RLS changes; Website repo untouched; no remote Supabase traffic. **Next: the Session-64 lane remainder (persistent structured diagnostics surface → rendered/local-SQL closeout), then T-637 → ARCH-054 → T-612/T-587/T-613.** Do not reintroduce the `weeklyHours: 2` literals, build a parallel KPI derivation, or silently manufacture volumes.

---

# Session65 final state — 2026-11-29

SCHED-115 (T-404/T-441 scoped preflight/pins increment) RESOLVED-TESTED. Registered OPEN before code (c8b6f0e) → fixed (7253d35), RED controls 9 failing → all green. Gate 1 placement math scoped to regenerateClassIds with locked+carried pins as coverage + occupancy (the solver's own semantics); both repositories analyze the assembled scoped problem (the pin diagnostics now fire from the real path); Gate 2 says « Génération incomplète — aucune impossibilité mathématique n'a été détectée… » with the toast title following the same split. Full battery 388 files (387 passed / 1 skipped), 6159 passed / 0 failed / 5 existing live skips; Layer-2 equivalence baseline-identical; both tsc 0; build green; eslint 0 errors; check:migrations +0; baseline moved. No SQL/financial/RLS changes; Website repo untouched; no remote Supabase traffic. Input-violation scoping design question in unknowns.md. **Next: the Session-64 lane remainder (editable time grid → contextual-hours reachability → persistent diagnostics surface → rendered/local-SQL closeout), then T-637 → ARCH-054 → T-612/T-587/T-613.** Do not rebuild a second engine or weaken the three gates.

---

# Session63 final state — 2026-11-29

Owner lettermark removal / borderless auth continuation TESTED. Desktop 385 files (384 passed / 1 skipped), 6143 passed / 0 failed / 5 existing live skips; Website 62 files / 775 passed / 0 failed. Both types/lint/builds, Electron/append-only and actual real workbook/local-PG suites green. Complete rendered auth/sidebar/theme/reduced-motion/missing-image matrix plus built portal inspected. Original asset/engine/auth/financial/SQL unchanged; native icons deliberately replaced. No remote Supabase traffic. Workspace-interrupted census superseded by final complete run; report/handoff63 and evidence/session-63/final-summary.json. All increments pushed. Packaged/deployed signoff manual. **Next T-637 → ARCH-054 → separate T-612/T-587/T-613 year/pricing/trigger/debt-basis remainder.** Do not duplicate completed UI work or restore initials.

---

# Session63 final-gate recovery — 2026-11-29

Owner UI implementation and actual rendered matrix are complete and pushed (hub3f14fc06 / Website6d22754). Workspace restart interrupted the prior full census before final report; no full pass claimed. Restored exact source, rerunning final gates. Existing T-530/T-531/T-589 continuation remains IN_PROGRESS pending measured completion; do not redo UI. Baseline unchanged. Next T-637 after closeout.

---

# Session 62 final state — 2026-11-29

Startup/login/placeholder refinement delivered TESTED under existing T-530/T-531/T-589. Desktop 385 files (384 passed / 1 skipped), 6141 passed / 0 failed / 5 explicit T-094 live skips; Website 62 files / 774 passed / 0 failed. Both apps types/lint/build and Electron compiler green. Actual theme/reduced-motion/responsive Chromium + built public portal inspected; full battery includes real workbook and local PostgreSQL re-import/parity checks. No remote Supabase access or financial/auth/engine/SQL changes. Final evidence/report/handoff62; all increments pushed immediately. Packaged/deployed acceptance remains manual. **Next bounded queue T-637 → ARCH-054 → separate T-612/T-587/T-613 engine/year/pricing/trigger/debt-basis remainder.** Previous Dashboard/Payment work remains delivered; do not duplicate it.

---

# Session 61 final state — 2026-11-29

Dashboard + Payment/statistics refinement TESTED and all increments pushed. Complete measured evidence: final-summary.json under docs/recovery/evidence/session-61; report/handoff61. Desktop 384 files/6138 pass/0 fail/5 live skips; Website 62/773 pass; both builds/types/lint, rendered matrix and exact local workbook/25-family SQL/Desktop/Website parity GREEN. No application/financial rule changes after bc346c9; verification support through 3767fb3. No remote access or migration changes. Packaged/portal/live checks and separate detector year/pricing/trigger/debt-basis remain open. Next queue T-637 → ARCH-054 → separate diagnostics remainder.

---

# Session 61 active verification — 2026-11-29

Owner Dashboard + Payment refinement continues under the existing tasks. Application source pushed at bc346c9; rendered/test support through db5d377. Final/expanded Chromium, both builds/types/lint green. Initial census sole T-512 wait race corrected; full seven-case suite green, fresh whole census underway. See session-61-report and handoff-session-61 for exact remaining local gates. Baseline not advanced, no remote Supabase access.

---

# SESSION STATE — Session 60 immediate push checkpoint (2026-11-29)

Owner requested immediate persistence. All implementation is committed and pushed; Dashboard/Payment scope remains IN_PROGRESS until the final verification described in handoff-session-60.md. No Website source changes and no remote Supabase writes. See session-60-report.md for exact evidence, intermediate failures, repairs and remaining checks.

---

# SESSION STATE — Session 58 closeout (2026-11-28)

Agent: Codex. Fresh clean main bases: hub `804180a2678ec74d88eda41e074910cb7077fb37`, Website `f93d7642e43c5c17cef7e75022f327dd526eaaa9`. Final application source: hub `fcc28d79`, Website `d0bbc6991d86fbea061383d762690fe402d1adbd`; all delivery commits pushed incrementally.

| Task | Delivered result | Status |
|---|---|---|
| T-628 / BUG-078 | Validated placement draft shape/context | RESOLVED-TESTED |
| T-629 / BUG-079 | Layout stale-read/reset/save lifecycle and fallback wording | RESOLVED-TESTED |
| T-630 / BUG-080 | Exact selected-period revenue Excel/PDF population | RESOLVED-TESTED |
| T-631 / BUG-081 | Portal cancellation/reversal parity | RESOLVED-TESTED |
| T-632 / BUG-073 export increment | Complete shared inspector exports and concise clerk-facing details | RESOLVED-TESTED |
| T-633 / TEST-506 | Website fixture typing gate | RESOLVED-TESTED |
| T-634 / BUG-082 | Canonical SQL collision protection, new migration 0008 / ADR-037 | RESOLVED-TESTED |
| T-635 / BUG-083 | Local calendar due dates across timezones | RESOLVED-TESTED |
| T-636 / TEST-507 | Twelve baseline lint errors removed | RESOLVED-TESTED |

**Final frozen-source execution:** Desktop 379 files (378 passed / 1 skipped), 6,040 passed / 0 failed / 5 skipped (534.49 s); Website 62 files / 773 passed. Renderer/Electron/Website tsc 0; both builds passed; Desktop lint 0 errors / 1,380 existing warnings, Website lint 0 errors. Measured baseline +27 tests / +3 files registered. No old migration edited.

**Real-data verification:** WB2 projection = DB 356,222,800 DZD (raw 356,882,800; documented merge gap 660,000), WB1 raw = projection = DB 113,503,800 DZD. Both double-imported, stable counts/zero rejected; zero-tolerance mapped payment sums. SQL/Desktop/actual sibling Website engine exact for 25 real families; real 2,198-payment PDF/XLSX population complete. Offline chain census/security intact; collision 10/10 twice + SQL 4/4; backend 282 passed / 38 app-layer skips / 0 errors; sync 21/21; sanity 820/820 and canonical 319/319, tier-4 784 equivalent + 36 skips, zero discrepancies.

**Candid limits:** No remote Supabase calls/apply. Full Docker/Supabase API stack unavailable; PGlite/real PostgreSQL migrations and authenticated SQL/RLS exercised. Production 0006–0008 and packaged/rendered live flows remain pending (OPS-015); TESTED, not VERIFIED. The earlier 240,000 workbook deficit is an unresolved historical observation, not conclusively attributed or remotely repaired. Unified tsx wrapper IPC failed; same tools ran via node --import tsx. Vercel status success is deployment metadata only.

**Next:** T-637 OPEN (C-25 shared placement draft write/concurrency contract), ARCH-054 ADR, then T-612/T-587/T-613 remainder. See session-58-report.md, handoff-session-58.md and next-task.md for exact commands, failed controls, boundaries and priorities. Previous sessions preserved below.

---

# SESSION STATE — Session 57 (2026-11-28)

> Successor note: this file now tracks Session 57 (the C-25 follow-up trio — T-627). The Session-56 record below is preserved verbatim.

## Current agent identity (Session 57)

- **Agent:** Z.ai autonomous engineering agent (GLM) — the owner's 2026-11-28 "AUTONOMOUS ENGINEERING AGENT — WORKING DELIVERY & VERIFICATION KICKOFF" directive (resumed run: the prior run of this session landed leg 1 through the GitHub API during a tool outage; this run completed legs 2–3 from a fresh clone).
- **Base:** clean clone of `main` at the Session-56 closeout; branch `main`; pushed after each verified leg (never force-pushed).
- **Scope honored:** the 6,450-group deduplication backlog + the Pass-3 cleanup lane (T-621..T-624) NOT touched; the bounded unit = T-627 (the Session-56 queue head per handoff-56), executed against the LOCAL OFFLINE harness with ZERO remote egress (OPS-015/G2).

## Selected tasks (this session)

| # | Task ID | Card | Status | Evidence |
|---|---|---|---|---|
| 1 | T-627 | the C-25 follow-up trio: ai-config (non-secret half) + backup-scheduler-enabled + custom-themes → system_settings + SEC-121 | **RESOLVED-TESTED** | commits `56135bb` + `303e884` + the leg-3 closeout; the t627 persona matrix 22/22 · the census (all axes = the audit of record) · the t-627 suite 21/21 · the full battery POST-PUSH 6,013/0/5 · tsc ×2 0 · build 22.73 s · the registered baseline move |

## Task status log

- (2026-11-28) T-627 registered IN_PROGRESS in the task registry with the full contract BEFORE any code change; SEC-121 (the ungated upsert_setting/upsert_secret_setting pair) registered in the problem-registry — the in-lane discovery of the write-path design. [prior run]
- (2026-11-28, leg 1) Migration 0007 + the t627 persona script authored + pushed through the GitHub API during the tool outage (commit 56135bb); the script's FIRST execution deferred to the resumed run. [prior run]
- (2026-11-28, resumed) **The pending gate executed for the first time — 2 real defects caught + repaired in-lane:** (1) the max(jsonb) DOA defect in read_public_settings (§15.83b in-place repair, probed before the edit); (2) the script's JSON.stringify comparison (jsonb key-order false negative — repaired to deep-equality). The matrix then GREEN 22/22.
- (2026-11-28, leg 2) The client seam delivered (the domain contract + both twins + the composite wiring 55→56 + the ARCH-001 aiConfig retirement + the tenant overlay + the scheduler/theme legs + the census bumps + the t-627 suite 21/21) — commit 303e884, pushed, then the post-commit battery re-verified GREEN.
- (2026-11-28, leg 3) The docs closeout: task-registry (T-627 → RESOLVED-TESTED) + problem-registry (SEC-121 → RESOLVED-TESTED) + change-log + settings-stores.md (the register item 1 → DONE) + the registered baseline move (5,722 → 6,013, citing T-627 + the absorbed S45..S56 drift) + next-task.md (the Session-57 closeout + the Session-58 queue head) + handoff-57 + this record.

## Verification discipline (this session's gates, all green)

- `npx tsc --noEmit` 0 (renderer) · `npx tsc -p electron/tsconfig.json --noEmit` 0 · `npm run build` 22.73 s.
- `node scripts/schema-test/t627-tenant-public-settings-rpc.mjs` **22/22** on the fresh repaired chain.
- `node scripts/schema-test/local-pg.mjs census` — every axis = the audit of record (functions 162 [+2 RPCs], systemSettings 54 [+3 seeds]).
- The t-627 suite 21/21 · the neighborhoods green (t-550/t-301/t-505/t-588×3/t-581/t-415/t-423/t-583/route-access/t-546/ai-310/ai-311/t-585/agent-architecture).
- The full battery POST-COMMIT-PUSH, in chunks: **376 files (375 passed + 1 skipped) / 6,013 passed / 0 failed / 5 skipped** (the pre-commit run's only 4 failures were the append-only guards' documented detection of the 0007 DOA in-place repair — re-verified green post-push).
- OPS-015/G2: ZERO remote Supabase traffic (the harness is in-memory, 127.0.0.1 only); migration 0007 NOT live-applied (the owner window — same as 0006).

---

# SESSION STATE — Session 56 (2026-11-28)

> Successor note: this file now tracks Session 56 (the T-588 settings-unification lane). The Session-55 record below is preserved verbatim.

## Current agent identity (Session 56)

- **Agent:** Z.ai autonomous engineering agent (GLM) — the owner's 2026-11-28 continuation directive ("Make Desktop + Website Work Accurately Now — Working Delivery & Verification Kickoff").
- **Base:** clean clone of `main` at `18e8475c` (the Session-55 closeout); branch `main`; push after the verified unit; never force-push.
- **Scope honored:** the 6,450-group deduplication backlog NOT touched; the bounded unit = T-588 (the queue head per the Session-55 closeout), executed against the LOCAL OFFLINE harness with ZERO remote egress.

## Selected tasks (this session)

| # | Task ID | Card | Status | Evidence |
|---|---|---|---|---|
| 1 | T-588 | the settings 8-store unification (BUG-017/031/043, DEAD-018, ARCH-038, C-25) | RESOLVED-TESTED | migration 0006 + the RbacRepository seam + the editor rewire + the boundary map; full battery 5,992/0/5; census + 23/23 RPC checks on the local offline DB |
| 2 | BUG-077 | the consecutive-capitals mapper drop (discovered in-lane) | RESOLVED-TESTED | registered + fixed; the value-keyed PERMISSION_BY_CODE map |
| 3 | ARCH-054 | the legacy-vocabulary default matrix (discovered in-lane) | OPEN (registered) | the deliberate T-588 scope fence; the follow-up register |

## Verification discipline (this session's gates, all green)

- `npx tsc --noEmit` 0 (renderer) · `npx tsc -p electron/tsconfig.json --noEmit` 0 · `npm run build` 23.19 s.
- Full battery in chunks: **5,992 passed / 0 failed / 5 skipped** (S55's 5,968 + the 24 new T-588 tests).
- Local offline: census (permissions 95 · rolePermissions 186 · functions 160 · every other axis = the audit of record) + `t588-rbac-matrix-rpc.mjs` 23/23 (incl. the enforcement-parity check).
- OPS-015/G2: ZERO remote Supabase traffic.

## Task status log

- (2026-11-28) T-588 registered IN the task-registry with the full contract (the S54 selection finally executed) → RESOLVED-TESTED (this session's commit; the evidence in the registry entry).
- (2026-11-28) BUG-077 registered (problem-registry) + fixed in-lane; ARCH-054 registered OPEN.
- (2026-11-28) The stale queue pointer corrected in next-task.md (T-590/T-591 were already RESOLVED-TESTED in S35 — the S54/S55 pointers carried the dead selection forward).
- (2026-11-28) The Session-56 closeout written to next-task.md + change-log; the queue head for Session 57: the C-588 follow-up trio (see next-task.md).

---

# SESSION STATE — Session 55 (2026-11-28)

> Successor note: this file now tracks Session 55 (the local-offline-testing lane). The Session-54 record below is preserved verbatim.

## Current agent identity (Session 55)

- **Agent:** Z.ai autonomous engineering agent (GLM) — the owner's 2026-11-28 continuation directive ("Make Desktop + Website Work Accurately Now — Verify Old Problems & Test Against Local Offline Supabase").
- **Base:** clean clone of `main` at `e6e8ebc4`; branch `main`; immediate push after each verified unit; never force-push.
- **Scope honored:** the 6,450-group deduplication backlog NOT touched (T-621..T-624 untouched); the bounded batch = the owner's Step 2 (mandatory local offline Supabase testing + the real-Excel import/re-import verification).

## Selected tasks (this session)

| # | Task ID | Card | Status | Evidence |
|---|---|---|---|---|
| 1 | T-625 | the local offline Supabase harness (`scripts/schema-test`) | RESOLVED-TESTED | commit `855f0c55`; census = the audit of record on every axis; wire smoke green |
| 2 | T-626 | the real-Excel import + re-import E2E against the local offline DB | RESOLVED-TESTED | suite 4/4; re-import = pure no-op; totals oracle to the dinar; backend_runner 282/38/0; sync_round_trip 21/21 |
| 3 | TEST-505 | the t-591 time-bomb fixture (registered + fixed in-lane) | RESOLVED-TESTED | pristine-main attribution ×3; 18/18 after |

## Verification discipline (this session's gates, all green)

- `npx tsc --noEmit` 0 (renderer) · `npx tsc -p electron/tsconfig.json --noEmit` 0 · `npm run build` 24.03 s.
- Full battery in chunks: 5,968 passed / 0 failed / 5 skipped.
- OPS-015/G2: ZERO remote Supabase traffic (the harness is in-memory, 127.0.0.1 only).

## Task status log

- (2026-11-28) T-625 registered IN_PROGRESS → RESOLVED-TESTED (commit `855f0c55`, pushed, remote verified).
- (2026-11-28) T-626 registered IN_PROGRESS → RESOLVED-TESTED (this session's closeout commit; the full evidence in the task-registry entry).
- (2026-11-28) TEST-505 registered (problem-registry) + fixed test-side (the t-591 anchor).
- (2026-11-28) The Session-55 closeout written to next-task.md + change-log; the queue head for Session 56: T-588 → T-590 → T-591.

---

# SESSION STATE — Session 54 (2026-11-24)

> **Purpose of this folder:** the per-agent session-isolation record (created Session 54, 2026-11-24, per the owner's session-isolation directive). `docs/recovery/session/next-task.md` (relocated here from `docs/recovery/next-task.md` via `git mv` — history preserved) carries the v2.3 AUTONOMOUS HANDOFF & NEXT-TASK QUEUE; `SESSION-STATE.md` tracks the CURRENT agent's identity, scope, ownership, and task states. Historical session archives stay in `Investigation Archive/`.

## Current agent identity

- **Agent:** Z.ai autonomous engineering agent (GLM) — session kickoff per the owner's standing autonomous-development directive.
- **Session number:** 54 (successor to the Session-53 closeout at `c1511287`).
- **Base:** clean clone of `main` at `c1511287`; branch discipline: work on `main` only, immediate push after each completed task, never force-push.

## Assigned session scope

- **Platform scope:** `elimtiyaz-desktop/` (Electron + React + Vite app) + the canonical `elimtiyaz-desktop/supabase/` backend + this repo's `docs/` governance tree. No Android/website repo work this session.
- **Data governance:** old Supabase project `vebfehrpzajhstyhinnw` is quota-dead (402 `exceed_egress_quota`); the new project `gvuvibcsfjhwcjikgxql` is the target backend. Live DB applies / EF deploys remain owner-gated per the egress charter (OPS-015) — new migrations are authored and locally verified only.
- **Census at session open (Session-53 closeout):** 55 task cards solved since G0 · 73 open · 127 registered. Baseline fully green: 5,853 passed / 0 failed / 5 skipped; tsc 0 (renderer + electron).

## Selected tasks (the queue head per handoff-53 + EXECUTION-PLAN §4)

| # | Task ID | Card | Status | Evidence |
|---|---|---|---|---|
| 1 | T-588 | settings 8-store unification (BUG-017/031/043, DEAD-018, ARCH-038, C-25) | SELECTED | — |
| 2 | T-590 | dashboard server-side aggregation (E7A-1) | SELECTED | — |
| 3 | T-591 | targeted projections + keyset pagination (E7A-2) | SELECTED | — |
| 4 | (4th independent card per §2 sequencing — decided after tasks 1–3 land) | — | SELECTED | — |

## Files being modified / owned (session ownership)

- `docs/recovery/session/` (this folder + `next-task.md` after the relocation)
- `AGENTS.md` (§13/§17 path updates for the relocation)
- `Refactoring Unified/EXECUTION-PLAN.md`, `docs/agents/git-workflow.md`, `docs/agents/workflow.md`, `docs/recovery/definition-of-done.md` (live path updates)
- Task-scoped implementation files under `elimtiyaz-desktop/` — enumerated per task in the commit bodies.

## Verification discipline (from handoff-53)

- Full battery in chunks, run inline (background processes do not survive between tool calls): domain/core/cross-platform → infrastructure → features+perf+security+shared+integration+app → ai → ui.
- `npx tsc --noEmit` 0 errors required after every task (renderer + electron tsconfigs).
- No test may be claimed green without executing it.

## Outstanding issues / rules honored

- Live EF deploy (workflow-scheduled-runner) + live migration applies: OWNER-GATED (egress charter) — code-side verification only.
- Never stage/commit another agent's uncommitted work; stage specific files.
- Statuses recorded truthfully in `docs/recovery/task-registry.md` with evidence; the census re-counted at closeout.

## Task status log (updated as tasks complete — push follows each entry)

- (2026-11-24) Session isolation established: `docs/recovery/session/` created; `next-task.md` relocated; live references updated (AGENTS.md §13/§17, EXECUTION-PLAN §0/§0.1/§3-Step1, definition-of-done, git-workflow, workflow).
