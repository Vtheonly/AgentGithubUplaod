## Owner clarification after Session 102 · OPEN · documentation only

Read [the ZAI engineering brief](ZAI-after-session-102.md) before continuing. It supersedes earlier references to a missing institutional catalogue. Settings already exposes a price matrix. The isolated audit omitted active and per-year pricing inputs. Availability and correctness for each relevant year must be tested separately. The previous one unverified finding remains open.

Use the brief for execution order and evidence requirements. The owner requested investigation before changes to reductions. No new feature or production change was made in this handoff.

## Session 102 final checks · 2026-12-14

Application revision 2431d4c, Website f7a4cae. Both jobs in [offline CI 49311222826](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49311222826) passed. Desktop 6,493 passed and 10 skipped, Website 783 passed. Both builds, lint, typechecks and financial equivalence passed. Local Supabase registered 20/20 migrations with the documented PG15 compatibility projection. Authenticated browser and Linux ASAR repeat imports preserved all five business streams. Five retries across three accounts, competing first imports, stale confirmation and interrupted recovery passed. The separate native workbook run passed 19/19 through 0020. Screenshots are under docs/recovery/evidence/session-102.

T-660 remains IN_PROGRESS for posting historical years. Keep that path read-only. T-661 and T-662 changes are TESTED within the recorded scope. The portal read test passed for six identities and two tenants on local PostgreSQL. Remaining checks include mixed-version clients, reconciliation of unversioned queues after restore, two authenticated packaged editors after restart, and institutional review of the missing catalogue, date flags and source quotes. No production changes.

# Session 102 · 2026-12-14 · Desktop b7e4707 · Website f7a4cae

T-660 IN_PROGRESS. Year-specific keys and evidence-only migration TESTED. Previous years remain inspection-only. T-661 TESTED for admission, expired replay and payment dispatch. T-662 TESTED for parent/student drafts and conditional writes. No production deployment.

The earlier PR 34 and admission work are ancestors of this line. Keep migrations 0015–0020 together. Do not deploy an intermediate client. Read Investigation Archive/Session Reports/session-102-report.md and Investigation Archive/Handoffs/handoff-session-102.md before changing import behavior.

1. Keep historical posting closed until unassigned receipts can be resolved with independent evidence. Prove there are no changes to current enrollments, contact data, installments or assignments when posting an older file. Verify mixed-version clients before rollout.
2. An offline workbook without a server revision requires a fresh preview after admission. Test explicit reconciliation of the old queue after restore. Do not silently drain or delete the rejected entries. Verify recovery across multiple committed batches.
3. Check parent language and student edits in two authenticated packaged windows including restart. Verify portal authorization with independent tenants. The cache isolation tests do not establish database isolation.
4. Obtain the institution-approved year-specific pricing catalogue and review both unusual source quotes and the 137 date warnings. Do not amend balances from a price comparison alone.

Reproducible checks and boundaries

- python docs/recovery/evidence/session-92/check-workbooks.py matched 1,139 and 390 named rows, 5,620 and 2,063 numeric cells and eleven totals per export. session-93/variants.py generated 30 private copies. Thirteen expanded cases exercised against populated SQL. Do not commit private copies.
- Disposable PostgreSQL 19, scripts/schema-test/0000_local_compat.sql and migrations through 0020 excluding unavailable pgjwt. Use LOCAL_PG_REUSE=1 LOCAL_PG_PORT=55499 ETAT_ORIGIN_CENSUS=1 ETAT_VARIANTS=<private directory> npx vitest run real-excel-import-local-pg. All original 18 checks passed. The additional conditional-write case and language test passed in a separate T-662 run.
- Reimport preserved 741 parents, 1,137 students, 2,198 payments, 3,342 ledger rows and 5,956 installments. 634 of 634 origins and all 25 sampled SQL/Desktop/Website balances agreed. The two-period simulation used an isolated clock and rolled back. It does not authorize historical posting.
- node scripts/schema-test/t661-workbook-expiry.mjs passed wrong actor, expired admission, independent tenant, lost response, stale amount, duplicate and batch rollback probes. The new dispatch regression initially failed with SQLSTATE 42883. Migration 0020 uses named payment parameters and stops if the installed call differs.
- 209 UI and finance checks, 67 editor checks and two repository revision tests passed separately. 4d54068 guards edits by exact updated_at. b7e4707 retains embedded student history and documents on save. Component screenshots and boundaries are in docs/recovery/evidence/session-102.
