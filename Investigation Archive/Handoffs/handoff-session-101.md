# Session 101 · 2026-12-14

PR #34 is merged. Explicitly dated ETAT sheets use the period guard even without the optional layout check. Leave prior-year posting disabled.

1. T-660. Inventory existing receipt and ledger identifiers by tenant and academic year. Prove a reversible mapping from persisted academic evidence. Preserve receipts, flag ambiguous rows and never infer the year from the payment date. Test identical student, field and amount across two years, retries within one year, corrections, archived balances and offline replay before allowing historical writes.
2. T-661. Expire one writer while a competing workbook changes amounts, then replay a stale offline edit. Require explicit review and compare SQL balances. Migration 0015 is a prerequisite for admission.
3. T-662. Apply 0016 on a disposable local stack. Save Arabic and English in the authenticated Desktop parent editor, restart, open a second workstation and repeat the import. Check student name edits and clearing in packaged Electron. Investigate legacy forms requiring missing birth dates or placeholder telephone numbers. No particular blocked field was named by the user.
4. Run full authenticated packaged imports, review 742 unverified findings and two outliers against source records, verify portal tenant isolation and finish custom tables. No production deployment was performed.
