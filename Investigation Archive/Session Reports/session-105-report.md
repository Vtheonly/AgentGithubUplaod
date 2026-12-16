# Session 105 · 2026-12-16

Started from Desktop 95ed248 and Website 76a3f11 using GitHub file and commit APIs. No local authenticated clone. CI used isolated checkouts. No hosted Supabase, deployment, RLS changes or financial policy changes.

## Verification blocker T-314

Runs 49831631521 and 49833661129 failed one Desktop test in workflow-event-bridge. December 16 is day one of T2. The two earlier absences were outside T2. Running the real terms.ts helper on Dec 16 yielded 1 qualifying date in UTC and Algiers, 0 in New York (UTC date-only parsing versus local midnight). Dec 23 yielded 3 in all three zones. c5aeb29 fixes the fixture clock only, keeps real timers and expands workflow paths. Date-only behavior west of UTC remains a separate observation.

## T-660

2430b62 extends scripts/ci/local-supabase-smoke.py. A temporary in-memory copy changes the ETAT sheet year only. This simulates 2025–26. The browser and Linux ASAR each opened the historical confirmation after two real current-period imports. A second authenticated session on the same account changed an existing family by REST. Both displayed “Les données ont changé”. SQL retained the new email and the five business signatures matched the post-edit pre-confirmation state. No proof against writes after the last snapshot read.

[Local readiness](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49837364062/job/153561310289) passed. Counts at import and repeat in both clients were 741 families, 1,137 pupils, 3,342 ledger entries, 2,198 payments and 5,956 installments. Origin and open amount matched for 634 families. Five retries across three accounts and a concurrent first import preserved totals. T-661 interruption left 500 installments visible. Fresh workstation recovery and repeat matched all five streams. Durable atomic visibility remains open.

## Workbook and pricing

Both original workbook hashes and the two CSV blobs matched the Session 83 reference. Session 92 checker passed 11 totals per workbook, 5,620 and 2,063 numeric cells, 1,139 and 390 named rows. Session 93 generated 15 variants per format. No claim of 30 SQL executions. Session 105 check-reductions.py found 791 of 804 and 315 of 319 positive-J rows with direct same-row subtraction. Other formulas and literals require individual review. See unknowns.md for L708 and L973. L647 computes 700,000 and L954 computes 2,645,000 after 5,000 off. Both match CSV. This does not confirm institutional intent.

Reviewed current Settings, registration, devis and PDF code and Session 104 synthetic receipt and statement images. ManagePricing controls catalogue creation/removal. The per-pupil negotiated amount reduces the first tuition tranche, with a zero floor. Sticker mode retains the individual gross quote while the family subtotal deducts the reduction. Both images show 95,000 DA paid, zero remaining, no separate reduction. Reprint equality was reported in Session 104. No new printing or UI changes.

## CI

## Session 105 · 2026-12-16 · T-314 fixed · T-660/T-661 TESTED · T-662 open

[CI 2430b62](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49837364062) passed both jobs with Website 76a3f11. c5aeb29 fixes the Dec 16 fixture. 6,511 Desktop passed, 11 skipped, 784 Website passed. Browser and ASAR rejected stale historical confirmation after an authenticated edit. Origin and open amount matched 634 families. Recovery from 500 visible installments passed. c862537 documents two cross-row discount references. See Investigation Archive/Handoffs/handoff-session-105.md for paired packaged editors, partial visibility, real historical restore and tariff decisions.


[Offline verification](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49837364062/job/153561309351) passed both builds, lint and typechecks including Electron, financial equivalence, migration guard, local personas and sibling parity. Public logs confirm the parity marker without exposing sample counts. Later changes concern evidence and docs only. No deployment or production readiness sign-off.
