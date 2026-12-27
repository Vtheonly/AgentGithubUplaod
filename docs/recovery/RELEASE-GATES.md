## Session 117 · 27 December 2026 · Production hold

[Twelve acceptance groups](REMAINING-TASKS.md) · [Verification report](../../Investigation%20Archive/Session%20Reports/session-117-report.md) · [Windows instructions](windows-hors-ligne.md)

The current Windows evaluation supports manual encrypted exchange during an outage. Preserve the completed recovery checks. The next priorities are independent offline authorization, conflict adjudication and idempotent posting. Use disposable fixtures and no production credentials. Android navigation was authorized and tested. Older instructions below are historical where superseded.

# Release checklist · Desktop, Website and Supabase

**Initial decision — HOLD.** This is an operating plan. It grants no permission to change a hosted service. Start at [AGENT-START](AGENT-START.md). Use a new evidence sheet per candidate. A blank or failed check stays open.

## A. Establish the candidate locally

- [ ] Record both actual commits, dependency lockfiles, schema range, package build IDs, OS versions and workbook checksums. Compare the checked-out Website SHA with the one used by CI, which fetches Website main. Rerun after relevant changes.
- [ ] Use real sibling folders, locked dependencies, Node compatible with both repositories, Python with openpyxl and private working storage. Inspect the [offline workflow](../../.github/workflows/offline-verification.yml) and [suite driver](../../scripts/ci/offline-verification.sh). Install dependencies before network isolation. Remove hosted configuration from the test environment, isolate profiles and enforce loopback-only networking for application tests. Verify actual request hosts. A configured factory fallback is dangerous in a test.
- [ ] Reproduce the specific failure first. The following is a local starting set from the Desktop repository root. Use Bash, run on a disposable machine and keep raw logs private. A failure stops the sequence. Record it, fix it and rerun. The commands do not provision the full local Supabase stack.

```bash
set -euo pipefail
umask 077
git status --short --branch
git rev-parse HEAD
git -C ../elimtiyaz-website rev-parse HEAD
python3 docs/recovery/evidence/session-92/check-workbooks.py
cd elimtiyaz-desktop
npx --no-install tsc --noEmit
npx --no-install tsc -p electron/tsconfig.json --noEmit
npm run check:migrations
node scripts/schema-test/t661-finance-permissions.mjs
bash scripts/schema-test/portal-reimport.sh
npx --no-install vitest run t-599-offline t-298-conflict t-593-batch t-415-sync t-640-commit t-661 t-575-preflight --minWorkers=1 --maxWorkers=2
npx --no-install vitest run real-excel-import-local-pg --minWorkers=1 --maxWorkers=1 --hookTimeout=600000 --testTimeout=300000
npm test -- --layer=2,3 --skip-typecheck
private_dir="$(mktemp -d)"
node --import=tsx scripts/build-excel-database.mjs "$private_dir/rehearsal"
node scripts/inspect-excel-database.mjs "$private_dir/rehearsal"
cd ../../elimtiyaz-website
npx --no-install tsc --noEmit
npm test -- --maxWorkers=3
```

- [ ] Require a reported Website comparison, including the real sibling canonical engine. A skipped sibling import invalidates parity evidence. Identify every conditional skip and run the relevant variants. Retain aggregates only. Secure or dispose of private output under the school's retention policy.
- [ ] Run both full suites, lint, builds, financial equivalence, CI local personas and packaged smoke checks. Use the workflow's local Supabase CLI, Docker, browser and package setup for real Auth, REST, storage and realtime. Both CI jobs must pass on the candidate. Path filters may produce no run. Use the existing manual workflow trigger on the approved branch if needed. An embedded database or a green offline job alone cannot close the stack failure.
- [ ] At the 0032 baseline require 32 ordered migrations, seven true finance preflight checks, five portal publication tables, and role/tenant denials. Check actual definitions, owners, grants, policies and columns. Update all pins and negative tests together for any append-only migration. Do not ship the PG15 compatibility projection or simulated migration registrations.

## B. Prove the data before any hosted import

Use [Excel-first build](excel-first-build.md). Rebuild from all distinct original workbooks in a fresh location. Never restore the old company database as the source. Compare with this historical session 111 baseline only for identical inputs. Explain every delta instead of forcing counts.

| Historical observation | What the next agent must prove |
|---|---|
| 3 files, 14 sheets, 3,206 populated rows | Enumerate file hashes, source roles, sheets and row provenance. Preserve 522 Arabic register rows in intake until an approved identity mapping exists. |
| 741 families, 1,137 students, 2,198 payments, 3,342 ledger entries, 5,956 installments | These are the current edition only, from 2027-2026.xlsx. Check exact row signatures before and after replay, including dates, years, amounts and relationships. |
| Earlier Suivis clients edition has 253 families, 390 students and 891 payments | Keep it in a separate comparison scope. The 3,089 linked receipts across both editions are not the production payment count. |
| 652 overlaps comprise 197 identical and 455 changed amounts | The program must detect them. Preserve the original amounts pending receipt evidence. Review 21 further possible duplicates and 218 candidates individually. Do not auto-promote either group. |
| 7,683 numeric cells, 22 totals and 634 origin-year comparisons | Reconcile Excel, CSV, SQL, Desktop, portal, receipts and reprints. Verify date warnings, year boundaries, discounts, installments, paid, outstanding, credits and aging with zero unexplained drift. |
| 741 SQL comparisons and 25 sampled cross-client families in the integration test | Repeat the broader historical comparison of all 741 current and 253 comparison families separately. Make the full check repeatable in CI. Report actual coverage, never extrapolate a sample. |

**Decisions requiring evidence.** Obtain a signed decision for the 245,000 DA sticker, 89,000 first installment and 100,000 reduction. The quote is 145,000 while the schedule remains 156,000. Decide rejection or allocation of the remaining 11,000, receipt wording and transport treatment. Resolve the L708/J709 and L973/J974 cross-row references with the school, plus the L647 surcharge and L954 base. Never edit original files or invent a receipt. Record evidence reference, reviewer, decision, affected rows and before/after totals privately. Continue unrelated work while waiting. See [remaining decisions](REMAINING-TASKS.md).

## C. Run the workstation acceptance matrix

Use at least three real independent Windows profiles and repeat the concurrency case with five. Include two operators sharing a login, two separate authorized accounts, restricted staff, one parent and another school. Use local synthetic credentials. A browser simulation is useful preliminary evidence.

| Scenario | Required observation |
|---|---|
| New PC with authorized package, no network | Verify issuer and scope, activate local identity, reopen after restart and reject wrong recipient, tampering or replay. No mock records. |
| New PC with internet login | Interrupt the first download, resume without duplication, compare local identities and totals, then disconnect and restart. |
| Cloud down, Wi-Fi available | Exchange operations directly with no dedicated server. Stop any one PC and continue on the others. |
| No network, independent edits | Each PC can save, restart and issue permitted documents. Reconcile by encrypted media or later reconnect. Resolve same-field conflicts, merge independent edits and replay old files harmlessly. |
| 402, throttling, timeouts, reconnect | Retain the queue and local functionality. Check bounded requests, no retry storm, no cross-account data, portal freshness and eventual convergence. |
| Payment accepted, acknowledgement lost | One ledger effect and one receipt reference after retries. Two genuine payments remain distinct. A suspected duplicate waits for review. |
| Disk full, crash, failed upgrade, older restore | No false success, recoverable last committed transaction, newer queues preserved and no silent rollback. Verify an actual restore on another device. |
| Expired role, logout, wrong school, compromised device | Locked data remains private. Revalidate before publication, quarantine unauthorized work and preserve audit evidence. |

## D. Identify the remote target without guessing

| Reference | Disposition |
|---|---|
| hkvkefubghbbotgnteir and vebfehrpzajhstyhinnw | Retired by Desktop. Preserve until ownership, backups, retention and dependencies are confirmed. Do not use for tests. |
| gvuvibcsfjhwcjikgxql | Desktop factory default. Availability, ownership, quota, schema and production suitability need verification. |
| yrmjunctmvbkktghpril | Organization identifier only. An empty dashboard does not establish a usable project. |

- [ ] Confirm the account, organization, project ID, region, restrictions, actual usage, responsible owner and approved purpose in the dashboard. Separate disposable candidate from live production. Verify current configuration on each machine and deployed Website. Do not move or delete projects based on labels.
- [ ] Revoke and replace previously exposed credentials through the authorized owner. Validate the old ones are unusable. Inventory dependent jobs, OAuth redirects, storage rules, secrets and deployments. Keep admin secrets out of clients. Commit no credentials, JWTs, private exports or raw logs.
- [ ] Record request counts, bytes, peak load, initial enrollment cost and projected monthly total including all projects in the organization. Establish monitoring, alert thresholds, acceptable portal staleness and a recovery owner. Avoid running workbook or fault-injection loops remotely.

## E. Candidate rehearsal, cutover and rollback

1. **Candidate only, after authorization.** Follow the [hosted finance rehearsal](hosted-finance-rehearsal.md). Verify a recoverable backup of database and storage, grant and schema differences, compatible client versions and explicit project configuration. Apply only reviewed missing migrations. Never replay the baseline on an existing database or rewrite history to satisfy a check.
2. **Bounded smoke.** Use synthetic accounts and one synthetic family/payment. Verify staff sign-in, parent visibility, unrelated denial, ledger, installments, receipt, notifications, realtime, refresh and reconnect. Inspect actual hosts and transferred bytes. Stop on unexpected traffic, permission drift or a mismatch. Record pass/fail without personal data.
3. **Production requires a separate go decision.** Record accountable owner, approved dataset and schema hashes, restore rehearsal, rollback window, acceptable data loss and outage duration. Inventory every workstation and preserve outstanding edits. Establish a write boundary and reconcile all devices, including those temporarily offline, before switching. Keep unresolved records quarantined with explicit sign-off on any excluded data.
4. **Controlled launch.** Use a reviewed, restartable production importer that creates only approved business records under fresh production identities. If none exists, implement and prove one locally first. Never upload the PGlite archive, dummy users, comparison tenant or scratch history. Reconcile the signed manifest before enabling writes. Start with one workstation and a parent check, then expand and monitor.
5. **Stop and recover.** On lost or duplicate money, permission leakage, inconsistent totals, stuck queues or abnormal egress, suspend affected publication and imports. Protect local edits, checkpoints, receipts and new writes. Keep the last compatible configuration available. Restore to isolation, reconcile post-backup operations and verify every affected stream before an authorized switch back. Never blindly restore over newer transactions or delete queues. Record the incident, operator and reconciliation outcome.

### Release evidence sheet

| Field | Initial state |
|---|---|
| Candidate commits, migration list, package hashes, release operator | Unassigned |
| Both CI URLs and exact job conclusions | HOLD · previous local stack failure |
| Workbook manifest, exclusions and business approvals | Pending |
| Physical workstation, security and recovery matrix | Pending |
| Measured usage and quota headroom | Pending |
| Candidate ownership, secrets, backup restore and bounded smoke | Pending |
| Production decision, approver, time and rollback owner | HOLD |

Keep private evidence outside Git. Only change a status after linking a redacted result for the matching candidate.
