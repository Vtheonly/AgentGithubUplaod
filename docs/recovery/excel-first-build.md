## First disconnected workstation

See the [Windows guide](windows-hors-ligne.md). Add `--recipient <file>` to the builder command below. Transfer only `ecole.eibase` and verify the sender code separately. Keep the database dump, originals and comparison report private.

# Fresh database from all Excel sources

Session 110 supersedes the older-database restore path for the new school database. All source data comes from the Excel directory. No previous database credentials or records are needed. Keep the generated directory outside the Git checkout.

From elimtiyaz-desktop with its locked dependencies installed, choose a new private directory.

```sh
node --import=tsx scripts/build-excel-database.mjs "$HOME/El-Imtiyaz-Excel-110"
node scripts/inspect-excel-database.mjs "$HOME/El-Imtiyaz-Excel-110"
```

The builder runs the local migration chain, records workbook checksums, catalogs every sheet and stores populated rows in the private intake schema. It uses the application import engine and local PostgreSQL repositories with authenticated tenant scopes. T-433 and T-615 designate 2027-2026.xlsx as the reference, with Suivis clients kept in a comparison tenant. The Arabic student register remains available by original sheet and row. It has no approved CRM identity mapping. An added ETAT edition needs an explicit source role before the build can publish.

The payment comparison invokes the same analyzer as the Desktop preview. It compares the earlier workbook against the current ledger using the current import year. It records matching student and field identities, amounts and source lines. An exact replay contributes no extra money. Different amounts remain visible for receipt review. Other potential duplicates use the existing ADR-038 evidence rules. A match on amount alone never authorizes dropping a payment. For AI-assisted correction, use aggregate results and synthetic regression cases to fix program logic, then generate a new database and verify both imports. Never infer a real payment adjustment from a proposed code correction.

Use intake.current_payments for reference receipts. Joining both editions without filtering would inflate results. Check intake.overlaps, intake.review and the private CSV before any promotion. Both imports are repeated, and the builder rejects changes to counts or payment identity and amount on replay. It verifies exactly one matching payment ledger entry per receipt. The produced PGlite archive has disposable local Auth identities. Do not deploy the archive or copy these identities to hosted Supabase. Use the hosted rehearsal guide with a clean candidate when approved.
