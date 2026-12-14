# Session 101 · T-662 TESTED · T-660/T-661 open

PR #34 merged at 2c792b4 after run 49201388518 passed both jobs. Dated ETAT validation is mandatory. Historical posting remains blocked.

The student editor omitted the second given name. Both editors rebuilt imported display names on unrelated changes. Parent language was discarded by the repository and absent from SQL. The editors now preserve untouched names. Migration 0016 stores French, Arabic or English on creation, keeps the saved preference on repeat imports and defaults existing rows to French. Earlier discarded choices cannot be recovered from this column.

Desktop typecheck and Vite build passed, 80 focused tests passed, 634 origin comparisons and 25 cross-app SQL comparisons matched. See the session report for the test boundary. Next map year-specific receipt and ledger identities, then test divergent offline replay and authenticated packaged editing.

## Local evidence

- Desktop ran npx tsc --noEmit, npx vite build and npm run check:migrations. Existing Rollup circular chunk warnings remain.
- npx vitest run t-662-person t-661-preview t-575-preflight-target t-407-t401 passed 80 tests including the rendered student editor and mock store. React act warnings remain.
- python docs/recovery/evidence/session-92/check-workbooks.py compared 1,139 and 390 named rows, 5,620 and 2,063 numeric cells and 11 totals for each workbook. Session 93 variants.py generated 15 copies per format outside git.
- The first PGlite run could not load the symlinked portal module. A real sibling checkout at 1894b16 restored the 25-family comparison. No Website source changes.
- The SQL test uses a disposable parent and one imported student inside a rolled-back transaction. It checks English on create, an Arabic correction followed by a French default re-import, and adding and clearing the middle name. It does not simulate a packaged login. See handoff-session-101.md for remaining checks.
- ETAT_ORIGIN_CENSUS=1 npx vitest run real-excel-import-local-pg passed 13 with 2 variant checks skipped on PGlite. Native PostgreSQL 19 on loopback with the repository compatibility prologue, all 16 migrations and the documented pgjwt omission passed 15/15 with ETAT_VARIANTS enabled. Reordered, removed and duplicate cases preserved totals. The extra 400 payment applied once. Changed and conflicting copies each reported three conflicts. Added and overlapping records stayed stable on retry. Historical previews left balances unchanged. The auditor still reports 742 unverified and two outliers.
