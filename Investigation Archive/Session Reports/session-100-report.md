# Session 100 · T-660 continuation · IN_PROGRESS

Base: 76d7966703915d74c652b2a9319d1ab1c50b1b0c. No production database access.

## First bounded increment

The existing T-660 historical protection in ImportEngine.importFile is conditional on the caller supplying checkEtat. A direct caller selecting a recognized ETAT sheet with an explicitly dated historical period can otherwise reach storage with year-blind receipts and ledger keys. This is a source-level finding, not yet reproduced in a running test. Preserve the strict clerk layout validation; apply the same period validation to explicitly dated ETAT sheets even without that option. Untitled/undated generic fixtures retain their existing behavior in this increment. Add regression controls for omitted/false/true checkEtat and historical dry-run/commit, mixed and future periods. Keep posting blocked pending canonical year identities and backfill.

## Remaining T-660 acceptance

Explicit workbook academic year separate from collection timestamp; persisted year evidence for legacy keys; no guessing from a collection date; preserve original receipt numbers and audit references unless a tested migration plan proves a safe mapping. Same student/field/amount across two years; same-year retry; differing amounts produce review; archived schedules, offline queue, portal and SQL parity. No historical posting until all pass. T-661 divergent expiry/offline replay and edit persistence are separate follow-ups.

## Verification boundary

GitHub connector reads/writes are available, but this environment cannot resolve github.com for git clone and has no PostgreSQL/Docker executable. Work on a review branch; no full suite or database verification claim. Do not merge without offline CI and local Auth/REST verification.

## Follow-up · TESTED for the dated ETAT guard only

Run 49201388518 passed offline verification and local Supabase Auth/REST at 2c792b4. PR #34 fast-forwarded main from 76d7966 to this exact head. The 11 preview tests also passed locally in Session 101. T-660 remains open for migration and historical posting.
