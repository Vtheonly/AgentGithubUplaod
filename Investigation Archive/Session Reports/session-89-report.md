# Session 89 — TEST-511 / T-612 / T-613 (2026-12-12)

[Session 89 run 49016725413](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49016725413) passed on dc7ccdb. Local Supabase staff insert, change, retry and fresh-login readback passed in both tenants (150768487172). Independent offline regression passed (150768487441). Next check the authenticated FinancialsPage workbook import/re-import, both payment drawers and rendered failed-save retry. TEST-511/T-612/T-613 remain open.

Baseline Desktop 815d4e3, Website 6d22754. Staff smoke previously read only seeded reviews. It now submits a new shared finding independently through each staff login using the repository conflict target, changes deferred to reviewed, retries, requires a stable distinct ID per tenant and checks the complete submitted fields after fresh sign-in. No app, schema, policy or financial rule change.

Local checks passed in both apps with tsc --noEmit and npm run build. Website vitest run --maxWorkers=2 passed 775 tests (its Vitest rejected --minWorkers). Desktop vitest run t-644 t-638 t-613-auditor t-612-charge real-workbook passed 126. Desktop vitest run real-excel-import.test real-excel-import-2027 real-excel-multiversion passed 29. Python openpyxl and csv counts and last occupied rows agreed across six exported sheets. Nonblank counts were 404/20/184/26 for Suivis and 1288/671 for 2027-2026. This measures shape only. A synthetic Python harness accepted correct writes and caught ID churn, missing rows and foreign rows.

No remote database access. Rendered import, payment drawers, parent parity, packaged Windows and financial reconciliation remain open.
