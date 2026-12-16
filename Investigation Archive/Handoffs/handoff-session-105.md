# Handoff after Session 105

## Session 105 · 2026-12-16 · T-314 fixed · T-660/T-661 TESTED · T-662 open

[CI 2430b62](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49837364062) passed both jobs with Website 76a3f11. c5aeb29 fixes the Dec 16 fixture. 6,511 Desktop passed, 11 skipped, 784 Website passed. Browser and ASAR rejected stale historical confirmation after an authenticated edit. Origin and open amount matched 634 families. Recovery from 500 visible installments passed. c862537 documents two cross-row discount references. See Investigation Archive/Handoffs/handoff-session-105.md for paired packaged editors, partial visibility, real historical restore and tariff decisions.


Read ZAI-after-session-102.md, ZAI-start.md and the Session 105 report. Retain all Session 104 acceptance checks except those explicitly covered. Use only loopback data and authenticated clients with RLS. Keep private workbooks out of logs.

1. T-662. Extend verify_package in scripts/ci/local-supabase-smoke.py to run two independent user-data directories. Verify same and different accounts, draft preservation, refusal, refreshed save, restart and reimport for language, phone, middle name and missing birth date. Object download, realtime and narrow payment controls still need direct checks.
2. T-661. The controlled 500-row interruption is recoverable but visible. Persist incomplete state across process death and cancellation. Protect intervening edits. Restore a real older backup with a newer IndexedDB queue, require a new preview and verify SQL after drain.
3. T-660. historical_preview_race now tests stale rejection during final confirmation. Add real historical backup evidence, mixed clients, post-read race and immutable receipt/ledger comparisons. Do not treat a shifted sheet as historical evidence.
4. Review L708 and L973 with the school and see docs/recovery/unknowns.md for overflow and sticker decisions. Test configured 1AP through registration, collection and portal. Reconcile 137 date warnings against a fixed date. No tariff changes authorized.
