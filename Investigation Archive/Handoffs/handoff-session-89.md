# Session 89 handoff

Check offline-verification.yml on the Session 89 smoke commit. Require the fresh login readback success line and inspect the independent regression job separately. If green, run authenticated FinancialsPage import and re-import, inspect both payment drawers, force a failed save and retry, then reload persisted evidence. Preserve refreshed FI and tenant isolation. See session-89-report.md for local checks. TEST-511/T-612/T-613 remain open.
