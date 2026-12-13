# Session 93 · ETAT operational controls

Run from the Desktop directory against disposable local databases only. Keep all copies and raw logs private. Use an unused destination outside the repository. The generator requires Python and lxml. The CSV oracle also requires openpyxl.

```sh
python ../docs/recovery/evidence/session-92/check-workbooks.py
python ../docs/recovery/evidence/session-93/variants.py /tmp/etat-private
ETAT_ORIGIN_CENSUS=1 ETAT_VARIANTS=/tmp/etat-private npx --no-install vitest run real-excel-import-local-pg t-661
npx --no-install vitest run real-excel-multiversion t640 t-638
```

Use the 2026–2027 period for these dated files. The September rollover guard intentionally rejects them outside their period. To test a different year, use dated records and the corresponding local academic calendar. Never rename a historical sheet to bypass the check.

Each layout has 15 controls. The generator changes the worksheet XML inside copies. Other ZIP parts keep their original bytes except the workbook title in the year mismatch case. Each source is compared byte for byte with its original contents and its SHA-256 is printed. Formula caches are not recalculated. The added family is an identity mutation of a real record. Keep these files out of Git.

| Case | Expected behavior |
|---|---|
| repeat | Same bytes and stable database counts and totals |
| reordered, duplicate, removed | Preserve previously booked rows and totals |
| changed, conflict | Keep booked amounts and surface the extra conflict |
| additional | One extra payment of 400 DZD in a previously empty field and no second posting on repeat |
| added, overlap | One new family, one new student and stable totals on retry |
| missing, invalid | Block row 2 in preview |
| header, older-year | Reject before opening the storage transaction |
| unsupported, truncated | Reject invalid workbook bytes |

The optional full origin RPC census took about ten minutes before 0014 and 8.5 seconds after indexing on the local WASM backend. The opt-in PostgreSQL test uses the expanded grid, authenticated staff role, actual repository adapter and SQL. Each variant gets a test-only outer transaction to restore the same baseline. That transaction isolates the test and says nothing about rollback across the application's separate requests. Real multi-version and workstation tests cover interruption and replay independently. The native Supabase browser workflow is in scripts/ci/local-supabase-smoke.py.

## Clerk rules and current limits

A preview row is a candidate. The preview does not yet distinguish all inserts from updates. The financial conflict engine compares source cells with existing records. An unchanged amount on the same identity is preserved. A different amount is held for review. Absence does not delete an existing payment. Equal amounts for different students or source fields cannot establish a duplicate. Do not assume every new payment for a family belongs in the same source cell.

The clerk workflow requires the supported layout, an explicit period in the ETAT sheet name and an available comparison for populated ETAT records. Before confirmation the application refreshes the roster, payments and schedules, and compares a digest scoped to the user and tenant. Any difference requires a fresh preview. All three official tuition dates must resolve to the same year ID, which participates in the digest. The check is intentionally conservative. It does not serialize writers, cover all ledger or calendar edits, or prevent changes after the refresh. An interrupted import can have durable batches. Inspect the register and replay the same source under supervision before making manual corrections.

Origin is the academic year of the earliest still-open obligation, ordered by due date and then ID. Pending and paid amounts reduce the open amount. The saved installment year takes priority over an edited due date when its year row is available. Settling the oldest obligation can advance the displayed origin without rewriting its history. Registration, collection and the academic year currently selected are independent concepts. Calendar fallback uses inclusive UTC dates, latest starting matching window, then July convention. Workbook tuition anchors roll over in September. These are separate rules. Missing saved identifiers and inaccessible archived year rows still need review.
