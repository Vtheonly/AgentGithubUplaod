# Handoff — Session 81

T-646 / AUDIT-516 reached RESOLVED-TESTED. Review `21cb8e1f` for the original direct comparison links and `13b79ab3` for the unavailable row shortcut. Both paths use explicit payment IDs and the existing drawer. Missing records remain visible as unavailable in the expanded evidence. The detector and original review fingerprint remain authoritative.

Desktop full run 6,446 passed, two timeouts and five skips across 414 files. Both timed-out controls passed on unchanged whole-file reruns, giving 6,448 distinct passes and five skips. The 25-family SQL/Desktop/Website comparison matched exactly. Both workbook/CSV exports matched on 11 financial fields. See the [session report](../Session%20Reports/session-81-report.md) for commands, actual browser/SQL evidence and suite rechecks.

## Next local work

Resume T-612/T-613 with the full authenticated FinancialsPage Auditor journey, then its registered off-render-thread and hygiene acceptance. Windows packaged Electron, source-document adjudication and the separately deferred 0006–0013 deployment remain open. Keep the refreshed-FI replay exclusion until the server rollout is established.

Start from `docs/recovery/session/next-task.md`. Reuse the existing Auditor card and payment drawer. Keep all database verification on the repository's local harness or a local Supabase stack.
