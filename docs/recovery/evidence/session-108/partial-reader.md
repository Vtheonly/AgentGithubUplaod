# T-661 · independent reader · 19 December 2026

Observed on 4e7e101, disposable PGlite with the 29-file chain, loopback only. A synthetic payment initially worth 100 became 120 for the second staff member even though the checkpoint remained incomplete. No production accounts or files were used.

## Reproduction

1. Start a fresh local-pg.mjs disposable process. Use the synthetic setup from scripts/schema-test/t661-workbook-expiry.mjs through the first successful payment assertion. Use a separate scratch copy, because the committed regression intentionally rolls back its entire transaction.
2. As actor zero call begin_workbook_import. Set the request header with asStaff, track a fresh digest and change that single payment to 120. Commit and disconnect without completion or release.
3. Connect again as authenticated actor one in the same school. The authenticated role and claims must be local to the new transaction. Read the checkpoint with the same digest. Compare a direct tenant-filtered payment sum to the numeric amount sum from jsonb_array_elements(read_payments_collection()).
4. Observed incomplete true, direct 120, collection 120. Discard the process and its scratch database.

## Acceptance still required

A reader must see the previous complete snapshot or an explicit pending state. An empty array is unsafe because clients may report a zero balance. Desktop uses collection RPCs and a direct keyset fallback. Website portal queries use direct reads. Cover ledger, payments, installments, debt and receipt paths, cached and realtime state, as well as roster and year context. A recovery operator must retain access to the review data. Verify a different school continues operating. Repeat after completion and on cancellation. Migration 0029 protects the completion boundary only.
