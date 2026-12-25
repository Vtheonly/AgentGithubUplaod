# Session 115 · 25–26 December 2026 · T-661 CI evidence instrumentation

Run [51828376235](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/51828376235) (commit b952c33e) failed both jobs: offline-verification, the first run after the T-662 merge (check run 160231208377), and local-supabase-readiness at the smoke step "Verify real local Auth and authenticated REST" (check run 160231208590). Actions job logs now require sign-in on this public repository and the public check-run annotations carried only a generic exit code, so the inner failing assertion was unreadable to anonymous evidence tooling.

Four main commits answer that:

- b952c33e — per-phase instrumentation of scripts/ci/local-supabase-smoke.py: 12 phase markers, four failure_dump sites and the t661_exception_summary redaction helper, all under the [T661-DIAG] prefix.
- 338cbfb7 — failing offline-verification gates, failing suite paths and vitest aggregate counts republished as public check-run annotations.
- 64cf46df — the smoke failure_dump sites, per-case failures and the final failure handler also emit one-line ::error:: workflow commands: gated to GITHUB_ACTIONS, single line, 480-character cap, 10-message budget, same redaction contract; the printed log lines stay byte-identical.
- 8b9a7e13 — transcription repair of 64cf46df (five lines: two expect parenthesizations, two SQL returning-clause spacings, one dead writestr branch); the file is byte-identical to the locally verified patch, py_compile clean.

The evidence run is the one triggered by 8b9a7e13; the 64cf46df run's smoke script still contained the corruption, which would falsely fail the durable-batch-recovery and clerk-cancellation cases. Annotations are readable anonymously at /check-runs/{id}/annotations; run identifiers were previously obtained through the session-115-ci-readout branch and PR #35.

Still open at close: reading the 8b9a7e13 annotations and the T-661 fix itself. The T-662 TESTED registry entry and the SESSION_LOG session-115 line remain unrecorded: docs/recovery/task-registry.md (1.7 MB) and Investigation Archive/SESSION_LOG.md (182 KB) cannot be republished safely through the contents-API channel this environment uses; they need the m2-seed-sim git path. No application code changed in this session. No production or hosted action was taken.
