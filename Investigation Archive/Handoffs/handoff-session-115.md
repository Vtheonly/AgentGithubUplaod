# Session 115 → next engineer

Open [the assignment](../../docs/recovery/AGENT-START.md), [ordered work](../../docs/recovery/OFFLINE-WORK.md) and [release checks](../../docs/recovery/RELEASE-GATES.md).

The T-661 evidence instrumentation is on main: b952c33e diagnostics, 338cbfb7 offline-gate annotations, 64cf46df smoke annotations, 8b9a7e13 transcription repair. Read the check-run annotations of the run triggered by 8b9a7e13 — not the 64cf46df run, whose smoke script still contained the five corrupted lines. Job logs require sign-in; annotations are the anonymous channel (check-runs/{id}/annotations; open a readout branch and pull request like session-115-ci-readout / PR #35 if run identifiers are needed).

From the failure_dump phase and exception line in those annotations, decide the fresh-workstation recovery fix at scripts/ci/local-supabase-smoke.py. Keep both retry signature assertions.

Record when git access is available: the T-662 TESTED entry in docs/recovery/task-registry.md and the SESSION_LOG.md session-115 line — the contents-API channel used from this environment cannot carry the 1.7 MB registry or the 182 KB log. Keep the school operational without a dedicated LAN server. Preserve Website on remote Supabase. No production or hosted action was taken or authorized by this handoff.
