## Session 110 · 23 December 2026 · T-615 / T-640 TESTED locally

Build from Excel only. Do not restore an old database for this task. Desktop 3936594 fixes the duplicate projection. Builder 1e0a5d7 imports both editions separately and runs the same detector. See docs/recovery/excel-first-build.md.

The preview added a repeated 89,000 DZD to an existing 89,000 DZD. It also projected 169,000 DZD for a conflicting 80,000 DZD. Regression tests exposed both cases. The program now retains the original payment in projections and reports both amounts. AI assistance corrected the logic without editing receipts.

The program identified 652 common student, school year and payment field combinations. It excluded 197 exact matches and 455 different amounts from additions. The remaining 239 comparison entries include 21 possible duplicates and 218 new candidates. Keep the comparison tenant separate. No historical payment was promoted.

All three distinct workbooks were read after 31 migrations on empty local PGlite. The 14 sheets contain 3,206 populated source rows including 522 Arabic register rows retained in intake. The current edition has 741 families, 1,137 students, 2,198 payments, 3,342 ledger records and 5,956 installments. The comparison has 891 payments. Both replays preserved payment identity and amount and five table counts. An independent reopen confirmed 3,089 linked receipts. The comparison CSV contains 652 six-column records plus its header. Keep the private archive out of Git.

125 targeted Desktop tests passed. Three selected local PostgreSQL tests passed with 18 outside the filter. The workbook check covered 7,683 numeric cells and 22 totals. Type check, Desktop build and changed-file lint passed. This is local evidence only.

Next follow Investigation Archive/Handoffs/handoff-session-110.md. Require receipt evidence for changed amounts and a verified student mapping for the Arabic register. Hosted readiness remains open. Resume the anonymous and authenticated boundary checks from session 109 on local Supabase. No hosted writes or migration of local identities.
