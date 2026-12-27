## Session 117 · 27 December 2026 · Production hold

[Twelve acceptance groups](REMAINING-TASKS.md) · [Verification report](session-117-report.md) · [Windows instructions](windows-hors-ligne.md)

The current Windows evaluation supports manual encrypted exchange during an outage. Preserve the completed recovery checks. The next priorities are independent offline authorization, conflict adjudication and idempotent posting. Use disposable fixtures and no production credentials. Android navigation was authorized and tested. Older instructions below are historical where superseded.

# Ordered implementation work for Desktop and Website

Read [the current baseline](AGENT-START.md) first. This is a proposed execution order. Keep unresolved work visible even when a later independent test can run. Paths beginning with src, electron, scripts/schema-test or supabase are relative to elimtiyaz-desktop unless otherwise stated.

## 1. Recover an interrupted workbook

**P0 · T-661 / T-640 · Recovery tested, ordinary reader coverage still open.** Session 116 verified the interrupted workbook in [CI 51869273952](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/51869273952) and [CI 51870450557](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/51870450557). The older [installment timeout](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/51567112052/job/159376392444) was intermittent. The logs establish where that retry timed out. They do not identify a unique root cause.

1. Retain the sanitized phase evidence in [local-supabase-smoke.py](../../scripts/ci/local-supabase-smoke.py). Keep raw traces private. A failure must identify the phase, terminal state, admission and checkpoint counts.
2. Preserve controlled failure, clerk cancellation and real process death. Settle the held request only after writer death. Wait for actual admission release before closing the recovered context.
3. At 500 ledger, payment and installment rows, verify recovery on a fresh workstation and a second identical retry. Compare all five signatures, exactly one completed checkpoint and no active lease after each. Keep wrong file, wrong school, expired writer and unauthorized review checks. Never mark completion manually or weaken a deadline or assertion.
4. While pending, test empty results, cached views, PDFs, receipts, dashboards, reports, reconciliation, roster/year context, all finance readers, realtime and reconnect. Ordinary readers see unavailable data. They must never see partial totals or a false zero. Keep authorized review isolated. Verify a second school stays available and the first ordinary read after completion is correct.

## 2. Preserve queued work across sign-out and restore

**P0 · T-661 / T-662 · Sign-out preservation tested, full outbox protection still open.** Sign-out now preserves the durable queue. In cd78a66f, Settings and the resolver share the current operator and school scope. Session changes stop subsequent requests. Each acknowledged batch commits separately. Keep the [restart drill](https://github.com/Vtheonly/AgentGithubUplaod/tree/1160780ddbde00b8672928ed8594c1be74ffb7ef/docs/recovery/evidence/session-116/README.md) and `src/tests/infrastructure/t-662-signout-queue-preservation.test.tsx`. Continue in `src/infrastructure/backup` and `src/infrastructure/sync`.

- Scope durable mutations and caches by backend identity, school, user and device. Persist an operation ID, original revision, payload, dependencies, attempts, status and acknowledgement. Clear visible state and lock private storage on logout. Preserve outstanding work for the authorized owner. Quarantine ambiguous legacy entries for review. Explicitly test the existing placeholder-tenant and system-actor branches.
- Make the business mutation and outbox entry atomic. Reject a success toast on storage failure, memory fallback, disk full or interrupted commit. Revalidate account and tenant after awaits and before every batch. Keep failed, pending and conflicted entries recoverable. Avoid retrying already committed chunks after a later failure.
- Exercise the same and different accounts across 3–5 profiles. Kill before commit, after commit, after remote acceptance before local acknowledgement and during resolution. Test 402, 429, 5xx, lost connection and revoked access separately. Retry transient failures with bounded backoff. Never treat unavailable comparisons as permission to overwrite.
- Restore an older **disposable** backup with newer local edits. Preserve queues and tombstones, include queued workbook payloads in protected backups, detect stale generations and require review. Restore drill only. Build the new school database from Excel.

## 3. Implement the actual offline backend and first login

**P0 · T-599.** Inspect `electron/backend-profile-contract.cts`, `electron/backend-profile.cts`, `src/infrastructure/backend/ports.ts`, `src/app/providers/repository-provider.tsx`, auth startup, direct Supabase consumers and `src/infrastructure/offline`. The local and relay profile declarations do not implement production repositories. Keep the directory usable until a tested upgrade path exists.

1. Inventory each repository method and direct RPC, storage, auth, realtime and background call. Track read, write, permission, offline behavior, local transaction, sync mapping and test per method. Cover identity, CRM, academics, workforce, finance, settings, notifications, media, audit and backup. Label connected-only capabilities clearly. A successful mock or empty response is not proof.
2. Evaluate the existing PGlite integration as an embedded engine using packaged Windows tests. Decide the storage owner, single-writer locking, migrations, encryption, key custody, backup and restore in an ADR. Keep trusted database access out of untrusted renderer code. Use narrow validated IPC if hosted in Electron main. Reuse canonical domain calculations. Never ship the scratch test prologue, fixture users or a privileged Supabase key.
3. Implement a versioned local database per authorized school profile. Apply schema upgrades atomically with pre-upgrade backup and recovery. Wire real repositories, subscriptions and local indexing. Boot with DNS blocked and no cloud probes on the critical path. An unreadable database must prompt recovery, never silently open mock or an empty replacement.
4. **Online enrollment.** Authenticate once, verify membership and capabilities, then download only authorized data with a consistent snapshot boundary, resumable pages and a change cursor. Verify counts, references and integrity in staging. Apply changes after the boundary before enabling the profile. Abort safely on interrupted download or account switch.
5. **Offline enrollment.** An authorized issuer creates a recipient-bound package with project, school, intended user/device, capabilities, expiry, schema version, snapshot cursor and integrity manifest. Use reviewed libraries and authenticated issuer verification. Establish trust independently of the supplied file. Reject altered, stale, wrong-school, replayed or incompatible packages before activation. Never export reusable cloud sessions. A password-only directory is insufficient as staff authorization.
6. Support local unlock, secure lockout, device removal, role refresh, lost credentials, clock rollback and a documented offline authorization lifetime. Decide the acceptable revocation delay with the owner. A disconnected device cannot learn immediate revocation. Require reauthorization and quarantine denied writes on reconnect. Test that another local user cannot read the previous profile.

## 4. Complete registration, accounting and receipts

**P0 · T-615 / T-640 / T-660 / T-662.** Read ADR-002, ADR-003, ADR-004, ADR-014, ADR-017, ADR-033 and ADR-038. Trace the existing import engine, registration repository, canonical ledger, pricing, receipt generation, server RPCs and Website derivations. Preserve the canonical unit and precision. Keep the ledger authoritative for balances.

- Register a family and multiple pupils offline. Commit identity, enrollment, academic year, class, agreed price, discount evidence, obligations, audit and outbox together. Reconcile concurrent registrations using stable identities. A shared name or amount alone cannot prove duplication.
- Record payments offline with durable operation IDs. Commit payment, ledger, allocations, coverage, audit and receipt reference atomically. Enforce idempotency at every receiving store and the server. A lost response must not book twice. Two independently collected payments can be real even when equal. Flag possible overlap for a clerk with both sources and preserve both records until adjudication.
- Preserve server-authoritative official receipt numbering under ADR-004. Obtain an approved decision before issuing official offline numbers. Options to evaluate are preallocated disjoint ranges with audited gaps or clearly provisional acknowledgements linked to a later official receipt. Never generate the next global number from a disconnected local maximum. Reprints must preserve the original snapshot. Test printer failure after posting, voids, reversals, refunds, partial payments, credit, overpayments and year-end corrections.
- Trace year stamps before allocation precedence in `src/domain/calc/ledger/year-history.ts` (T-436 DATA-056). Test frozen year versus fallback date, mixed years, partial coverage, aging, historical corrections and older workbooks after newer ones. Compare registration, collection, PDF, SQL and both clients. Treat the 137 historical date warnings as review candidates. Check the two documented pricing outliers against signed terms.

## 5. Exchange changes without a dedicated server

**P0 · T-601 / T-662.** Use one reconciliation contract for cloud, direct peers and encrypted removable media. No fixed leader or permanently online PC. An existing router is optional. Disconnected machines cannot exchange changes until a transport becomes available.

- Start with a deterministic two-replica test. Carry stable operation identity, actor, device, tenant, origin, entity, base revision, dependencies, schema version and authenticated provenance. Persist received IDs and acknowledgements transactionally. Resume missing ranges, handle deletions and prevent forwarding loops. Do not prune history while a supported offline replica still needs it without a safe snapshot recovery path.
- Merge disjoint edits using the existing three-way detector. Show base, local and incoming values for competing fields. Record a resolution that supersedes every reviewed version. Retain drafts and recheck the current revision at submission. Reject late cloud responses after a user switch. Never use wall-clock last-write-wins for finance, identity or enrollment.
- Add explicit trusted-device pairing, authenticated encrypted sessions on the local network, and the same validated operations in portable files. Discovery alone confers no trust. Test denied firewall access, Wi-Fi isolation, interrupted file writes and offline USB round trips. Keep manual exchange usable without LAN discovery.
- Prove convergence with A → B → C → A and shuffled, duplicated and delayed messages. Include concurrent same-account and different-account edits, conflict resolution followed by an old replay, removed devices, unauthorized roles and a peer that reconnects only after backup restoration. Compare canonical states, unresolved conflicts, receipts and outboxes on every PC.

## 6. Keep the portal online with bounded traffic

**T-595 / T-619 / T-337.** Website paths are `src/lib/supabase/{client,quota-fetch}.ts`, `src/lib/hooks/{portal-queries,use-realtime}.ts` and `src/app/providers/index.tsx`. Measure requests and transferred bytes separately for login, 30-minute idle, one edit, 500 events, full import and reconnect. Record cold and warm runs for each client. Compare against the organization’s current shared allowance and expected daily workload. Agree a numeric budget before rollout.

Use selected columns, cursor-based deltas with stable tie-breakers, deletion markers, bounded pages, scoped caches and coalesced invalidations. Full snapshots belong to enrollment or explicit repair. Check RPC POST, storage, auth, retry and realtime traffic separately. Preserve first and trailing refreshes and the fallback for lost events. Test 402 with network still online, 429, expired token, offline, recovery and quota reset. Do not retry every row or treat a failed read as empty. Website must show the last confirmed state or clear unavailability, withhold incomplete balances and refresh after reconciliation.

## 7. Finish the other reviewed tasks

Use the [full inventory and decision list](REMAINING-TASKS.md). Record evidence for each row before retiring it.

| Work | Acceptance still required |
|---|---|
| T-659 UI-364 | Run the [46-table inventory](https://github.com/Vtheonly/AgentGithubUplaod/tree/1160780ddbde00b8672928ed8594c1be74ffb7ef/docs/recovery/evidence/session-108/custom-tables.md) in packaged Desktop. Verify long names, large amounts, keyboard reachability, focus return, horizontal access and PDF controls at narrow widths. Record each table separately. |
| T-406 CHAT-100 | Repeated activation produces one channel. Verify history, unread state, replies and outsider denial in Manager and portal. |
| T-532 ACAD-515/516 and T-408 SCHED-108 | Check re-enrollment, section split and exact rosters after restart. Exercise the 135/136 draft, harmless moves, collision rejection, failed validation reads and publication. |
| T-542 / T-543 / DATA-021 | Switch accounts and schools in packaged Desktop. Verify search, restricted directories, financial caches, therapies and clubs. Reject missing school context. |
| T-434 / T-435 and T-388 | Verify both late-day cards against unpaid dates and grace boundaries. Run locale scan, Arabic RTL, English menus and font checks. Keep French receipt and Excel conventions. |
| Android T-543 / T-465 | Read-only review of Personnel links and Activité versus Audit. Preserve Android scope until separately authorized. |
| T-663 / T-664 / T-337 | Keep regression coverage for repeat imports, portal isolation, five publication tables, real event delivery and legacy caller permissions. Existing local evidence does not prove hosted behavior. |

Review the historical uncertain and deferred IDs in REMAINING-TASKS.md against later commits and reports. Record open, superseded, resolved with evidence, decision needed or outside scope for each. Do not count historical headings or duplicate-code groups as independent defects.
