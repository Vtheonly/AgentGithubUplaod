# Fresh database from all Excel sources

**Keep the live school intact during rehearsal.** Build a separate candidate and verify it before considering a cutover. The Desktop purge removes student and family data. It preserves staff and academic settings. Excel cannot recover edits made only in the app.

Do not commit both financial workbooks to one school. In a disposable local test on 27 December 2026, both import orders failed during installment reconciliation. With the current workbook first, the failed second import left 239 additional payments. If a mixed import fails, stop and inspect the persisted records before retrying. Discard a disposable mixed candidate and rebuild it from clean inputs.

Use `2027-2026.xlsx` for the operating ledger. Keep `Suivis clients  2026_2027.xlsx` separate for comparison and check changed amounts against receipts. The Arabic register is preserved as source rows only. Review student identities separately.

## First disconnected workstation

See the [Windows guide](windows-hors-ligne.md). Add `--recipient <file>` to the builder command below. Transfer only `ecole.eibase` and verify the sender code separately. Keep the database dump, originals and comparison report private.

## Build and inspect a candidate

Session 110 supersedes the older-database restore path for the new school database. All source data comes from the Excel directory. No previous database credentials or records are needed. Keep the generated directory outside the Git checkout.

From elimtiyaz-desktop with its locked dependencies installed, choose a new private directory.

```sh
node --import=tsx scripts/build-excel-database.mjs "$HOME/El-Imtiyaz-Excel-110"
node scripts/inspect-excel-database.mjs "$HOME/El-Imtiyaz-Excel-110"
```

The builder runs the local migration chain, records workbook checksums, catalogs every sheet and stores populated rows in the private intake schema. It uses the application import engine and local PostgreSQL repositories with authenticated tenant scopes. T-433 and T-615 designate 2027-2026.xlsx as the reference, with Suivis clients kept in a comparison tenant. The Arabic student register remains available by original sheet and row. It has no approved CRM identity mapping. An added ETAT edition needs an explicit source role before the build can publish.

The payment comparison invokes the same analyzer as the Desktop preview. It compares the earlier workbook against the current ledger using the current import year. It records matching student and field identities, amounts and source lines. An exact replay contributes no extra money. Different amounts remain visible for receipt review. Other potential duplicates use the existing ADR-038 evidence rules. A match on amount alone never authorizes dropping a payment. For AI-assisted correction, use aggregate results and synthetic regression cases to fix program logic, then generate a new database and verify both imports. Never infer a real payment adjustment from a proposed code correction.

Use intake.current_payments for reference receipts. Joining both editions without filtering would inflate results. Check intake.overlaps, intake.review and the private CSV before any promotion. Both imports are repeated, and the builder rejects changes to counts or payment identity and amount on replay. It verifies exactly one matching payment ledger entry per receipt. The produced PGlite archive has disposable local Auth identities. Do not deploy the archive or copy these identities to hosted Supabase. Use the hosted rehearsal guide with a clean candidate when approved.
