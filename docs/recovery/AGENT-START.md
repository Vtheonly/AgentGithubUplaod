# El-Imtiyaz · Start here before the next change

**24 December 2026 · Production on hold.** First action for the next engineer — reproduce the interrupted installment recovery in [work item 1](OFFLINE-WORK.md#1-recover-an-interrupted-workbook). If the required stack is unavailable, instrument the failing path, preserve the failing test, then work on the independent queue-loss case in item 2. Record which evidence is missing.

## Copy this assignment into a fresh agent session

> Continue El-Imtiyaz on the current main branches of Vtheonly/AgentGithubUplaod and Vtheonly/elimtiyaz-website. Start with AGENTS.md and docs/recovery/AGENT-START.md in the Desktop repository. Read the latest session handoff and CI logs, then execute the earliest unverified item in docs/recovery/OFFLINE-WORK.md. Use docs/recovery/RELEASE-GATES.md to judge completion. Check for newer evidence before reopening a task. Implement the fix, reproduce the failure first when possible, test it and record the exact commands and results. Continue independent work when a business decision or test environment blocks one item. Preserve French clerk-facing language, RLS, existing domain rules and original workbooks. No dedicated school server, permanent internet or always-on workstation. Desktop needs real local storage on every PC, first setup from an authorized transfer or online login, and safe reconciliation. Website stays on hosted Supabase. Use disposable local databases for testing. Never include credentials or private school records in Git, chat or CI logs. Do not touch hosted data, change production configuration or deploy as part of this assignment. Follow the established commit and handoff process. End with verified SHAs, failures and the first concrete next step.

## Read in this order

1. [Operating manual](../../AGENTS.md), [recovery rules](recovery-rules.md), [definition of done](definition-of-done.md), [source of truth](../architecture/source-of-truth.md). Check the relevant domain rules and accepted decisions. The [local-first blueprint](../../Investigation%20Archive/Local-First%20Architecture/LOCAL-FIRST-BLUEPRINT.md) and supersession drafts are design inputs. Record any accepted departure from existing receipt or financial rules in an ADR.
2. [Latest task notes](session/next-task.md), [state](session/SESSION-STATE.md), [handoffs](../../Investigation%20Archive/Handoffs), [task registry](task-registry.md), [problem registry](problem-registry.md). Search by task and problem ID. A historical IN_PROGRESS heading alone is insufficient evidence.
3. [Ordered implementation work](OFFLINE-WORK.md), [remaining cross-product work](REMAINING-TASKS.md), then [test and release gates](RELEASE-GATES.md). The numbered work items below are sequencing aids, not new registry IDs.

## Known baseline to verify on arrival

| Evidence | What it supports | What remains open |
|---|---|---|
| Desktop 2a122c2, handoff 371e293 | Encrypted directory in IndexedDB. Authorized roster download or encrypted file setup, address and profession proposals, manual exchange and per-field publication. Two Chromium contexts converged after a conflict and replay. | [Directory guide](offline-directory.md). The password unlocks the entire copy. No verified sender, general offline login, full local backend, automatic peer transport or financial posting. |
| Desktop 5fd9ebd | A failed comparison stops a drain. Recognized quota refusal pauses automatic queue retries for 15 minutes. | Sign-out loss, process restart, other network paths, partial batch commits and receipt recovery still need proof. |
| Website dc46194 | Hosted Supabase remains the backend. A 500-event test produced two invalidations for one subscription. Restricted REST GETs back off for 15 minutes. | Production bytes, concurrent clients, reconnect, non-GET RPC traffic and stale indicators remain unmeasured. |
| Desktop b8d83f3 · [CI 51567112052](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/51567112052) | Migration 0032 tightened finance access. Offline job passed. Local Supabase job failed in the workbook termination case. | No passing replacement established by this handoff. Check both job conclusions on the actual candidate. |

Session 113 recorded 102 focused Desktop tests and 785 Website tests passed with one Website skip. These counts are historical. Never use them as results for a newer tree. Session 114 is documentation only.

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
