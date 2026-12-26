# El-Imtiyaz · Start here before the next change

**26 December 2026 · Production on hold.** Read the [session 116 report](../../Investigation%20Archive/Session%20Reports/session-116-report.md) and [handoff](../../Investigation%20Archive/Handoffs/handoff-session-116.md). Continue [work item 1](OFFLINE-WORK.md#1-recover-an-interrupted-workbook) with ordinary cached finance views during and after pending recovery. Then test [outbox backup and restore](OFFLINE-WORK.md#2-preserve-queued-work-across-sign-out-and-restore). Keep the working recovery and sign-out checks in place.

## Copy this assignment into a fresh agent session

> Continue El-Imtiyaz on the current main branches of Vtheonly/AgentGithubUplaod and Vtheonly/elimtiyaz-website. Start with AGENTS.md and docs/recovery/AGENT-START.md in the Desktop repository. Read the latest session handoff and CI logs, then execute the earliest unverified item in docs/recovery/OFFLINE-WORK.md. Use docs/recovery/RELEASE-GATES.md to judge completion. Check for newer evidence before reopening a task. Implement the fix, reproduce the failure first when possible, test it and record the exact commands and results. Continue independent work when a business decision or test environment blocks one item. Preserve French clerk-facing language, RLS, existing domain rules and original workbooks. No dedicated school server, permanent internet or always-on workstation. Desktop needs real local storage on every PC, first setup from an authorized transfer or online login, and safe reconciliation. Website stays on hosted Supabase. Use disposable local databases for testing. Never include credentials or private school records in Git, chat or CI logs. Do not touch hosted data, change production configuration or deploy as part of this assignment. Follow the established commit and handoff process. End with verified SHAs, failures and the first concrete next step.

## Read in this order

1. [Operating manual](../../AGENTS.md), [recovery rules](recovery-rules.md), [definition of done](definition-of-done.md), [source of truth](../architecture/source-of-truth.md). Check the relevant domain rules and accepted decisions. The [local-first blueprint](../../Investigation%20Archive/Local-First%20Architecture/LOCAL-FIRST-BLUEPRINT.md) and supersession drafts are design inputs. Record any accepted departure from existing receipt or financial rules in an ADR.
2. [Latest task notes](session/next-task.md), [state](session/SESSION-STATE.md), [handoffs](../../Investigation%20Archive/Handoffs), [task registry](task-registry.md), [problem registry](problem-registry.md). Search by task and problem ID. A historical IN_PROGRESS heading alone is insufficient evidence.
3. [Ordered implementation work](OFFLINE-WORK.md), [remaining cross-product work](REMAINING-TASKS.md), then [test and release gates](RELEASE-GATES.md). The numbered work items below are sequencing aids, not new registry IDs.

## Known baseline to verify on arrival

| Evidence | What it supports | What remains open |
|---|---|---|
| Desktop 23904bf5 · [Windows a229f60b](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/51870646500) | Encrypted directory setup, explicit draft and publication decisions, narrow screens and locking. The disposable ASAR opened local setup before login and returned to sign-in. | [Directory guide](offline-directory.md). An unlocked copy exposes the complete directory. Independent account setup, verified sender, full offline posting and automatic peer transfer remain open. |
| Desktop 85cb0a4c · [Recovery](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/51869273952) | Both jobs passed. Two retries preserved all five business streams in all five interruption cases. Authorized read outcomes are separate from ordinary finance health. | Complete the per-view unavailability, reconnect and independent school checks. Preserve the 0032 access restrictions. |
| Desktop cd78a66f · [Queue](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/51870450557) | Both jobs passed. Sign-out preserves pending work. Settings and queue actions follow actor and school. The [five-profile drill](evidence/session-116/README.md) verified lost-reply replay for synthetic workbook parent inserts. | Verify protected restore, backend and device scoping, non-workbook operations and physical workstations. |
| Website dc461947 | Hosted Supabase remains the backend. A 500-event test produced two invalidations for one subscription. Restricted REST GETs back off for 15 minutes. | Production bytes, concurrent clients, reconnect, non-GET RPC traffic and stale indicators remain unmeasured. |

Use counts from the appropriate commit in the session report. The archive records earlier failures and the first 37/37 and 190/190 sign-out results separately.

## Working agreement for every agent

- Keep both repositories as real sibling directories named AgentGithubUplaod and elimtiyaz-website. Record each branch, HEAD, origin/main and working tree. Fetch before edits, fast-forward clean trees only and preserve unrelated work. Check what a push triggers before publishing. Use connected GitHub access. Never reuse secrets pasted in old chats.
- Mark the chosen item IN_PROGRESS in the task registry and next-task notes. Find existing producers, consumers, migrations and tests first. Keep a failing regression, then implement the smallest complete fix. Use one coherent source of truth. Avoid unrelated cleanup and the historical duplication sweep.
- Keep commits small. Use Task, Change, Reason, Verified and Next in each message. Inspect staged files, whitespace and secret scans. Push authorized commits without force, compare remote and local SHAs, check CI on the exact SHA and record any unrun jobs. Keep private test outputs outside both repositories.
- Update the problem and task registries, change log, session state and next task. Add a numbered report and handoff under Investigation Archive, update SESSION_LOG.md and keep this starting point current. Use TESTED while physical, hosted or packaged checks remain outstanding. Do not count one task twice because several related tests passed.

### Handoff template

    Session and date
    Desktop / Website / schema SHAs and migration range
    Task and problem IDs, user-visible symptom and affected roles
    Reproduction, expected vs actual, root cause or explicitly unproven hypothesis
    Changed paths and invariant preserved
    Commands, fixtures, device profiles, pass / fail / skip counts, CI URLs
    SQL, workbook, both client and receipt comparisons where applicable
    Quota bytes / requests, pending work, conflicts and recovery evidence
    Unrun checks, decisions needed, hosted changes if separately authorized
    First next action with file, function, test and expected outcome
