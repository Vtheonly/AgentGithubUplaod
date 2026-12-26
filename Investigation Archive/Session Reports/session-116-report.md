# Session 116 · 26 December 2026 · Interrupted recovery and shared workstations

**TESTED for the scenarios below. Production remains on hold.** The two integrated jobs passed on the final application code. A separate disposable Windows build reached the offline directory and returned to sign-in. The supplemental test commit ran locally. No hosted data, schema, application deployment, credentials or repository approval policies changed.

## Revision and evidence

Desktop started on main at `c35f237f9f40579593d2662f6e8514fd3f4c4df1`. Website main stayed at `dc461947599616303559ff0ab4e89d0a3a492cdb`, also recorded by the integrated job. The Desktop schema tree remained `de45456f18ac5edd53e6510ad9e78ee953071918`, migrations 0001–0032. The Git blob IDs for the Desktop and Website lockfiles were `677d132c27378098888be3c2d46c3fc486478b77` and `8e3263a1936941d55f5e6f70c70bdc464e4cd948`.

| Revision | Evidence | Result |
|---|---|---|
| [23904bf5](https://github.com/Vtheonly/AgentGithubUplaod/commit/23904bf5253e19c90f06b22d5293221b228f65a2) | Directory, shared modal, grid and queue checks | 60 passed locally. Both prior CI regressions reproduced before repair. |
| [85cb0a4c](https://github.com/Vtheonly/AgentGithubUplaod/commit/85cb0a4cc528fff40bc4f92f33c6cd1104fc7860) | [Recovery run 51869273952](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/51869273952) | Both jobs passed. Desktop 6,564 passed, 11 skipped. Website 786 passed. All five interruption cases recovered. |
| [cd78a66f](https://github.com/Vtheonly/AgentGithubUplaod/commit/cd78a66f3e7d9de7177a0cdd44446ee20f821e0b) | [Full verification](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/51870450557/job/160366133681) and [local Supabase](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/51870450557/job/160366133953) | Desktop 6,580 passed, 11 skipped. Website 786 passed. The extra 53 shuffled checks overlap the full suite. All five recoveries passed again. |
| [a229f60b](https://github.com/Vtheonly/AgentGithubUplaod/commit/a229f60bfdf51ddaff385350d932051f296351f4) | [Windows 2022 packaging](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/51870646500/job/160366778445) | The disposable ASAR displayed email, password and sign-in controls. Signed-out local directory setup opened with protected controls and locked again. No credentials were entered. |
| [c5cd4195](https://github.com/Vtheonly/AgentGithubUplaod/commit/c5cd4195ea655ccf3ffd6011701789d009321c58) | [Five-profile drill](../../docs/recovery/evidence/session-116/README.md) and settings regression | 54 focused tests passed in both normal and shuffled order. Desktop types and changed-file lint passed. Tests and evidence only. No GitHub job was triggered by these paths. |

The final integrated run passed Desktop and Electron type checks, lint, builds, migrations, financial equivalence, finance permissions, local personas, portal re-import and sibling Website checks. Both jobs emitted a GitHub Actions Node runtime deprecation warning. There were no error annotations. Counts belong to individual revisions and should not be added across runs.

## What failed and what changed

### T-661 and T-640 · Interrupted workbook

In [the earlier failing job](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/51828376235/job/160231208590), the first fresh retry never reached « Terminé » within 600 seconds after the writer stopped at 500 of 5,956 installments. [The repaired diagnostics run](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/51865944440) subsequently completed all five cases but left three paused route tasks. That evidence cannot establish a single cause of the historical timeout.

A separate local regression showed that an authorized review could clear a blocked ordinary finance reader's error. An ordinary refresh could also invalidate a private review. The repositories now track read outcomes per review or writer. The Excel dialog requires both reviewed collections before accepting the snapshot. The smoke test replaces the broken UUID aggregate, releases the held route after confirmed process death and waits for reservation release before closing the context. The original timeout and both retry comparisons remain.

The five cases were controlled failure, clerk cancellation and actual termination after 500 ledger, payment or installment rows. A fresh workstation recovered each case and an identical retry preserved parents, students, ledger, payments and installments. Each retry checked one completed checkpoint and no active reservation. Neither passing run reported a dangling route task. The final local Supabase job also matched origin and open amount for 634 families.

### T-662 · Queue isolation and durability

The four earlier commits `dc10dc87`, `8230dc09`, `9f834060` and `53e0a0e0` are in main. The [task registry](../../docs/recovery/task-registry.md) and [session log](../SESSION_LOG.md) restore their missing historical entry. The earlier 37/37 and 190/190 checks apply to that earlier code.

Settings still read the device-wide queue and could clear another operator's work. A delayed comparison could run across sign-out. A later failed chunk replayed earlier accepted changes. The store also treated request success as transaction commit. The new owner and school checks cover the table, recovery, conflicts, timestamps and requests. A generation check covers signing out and back into the same account. The queue now awaits IndexedDB commit for each acknowledged batch.

A focused UI test switches accounts with the deletion prompt open. The prompt closes and clearing the new account preserves both original records. One cold concurrent run timed out during the T-022 dispatcher's first import and a second test then lost its mock. The unchanged serial suite passed. Moving the import to suite setup retained per-test SDK mocks and the original deadlines. Both concurrent and shuffled reruns passed.

Each five-profile drill stopped Chromium after SQL accepted 50 of 51 synthetic workbook parent mutations per profile. Restart and identical replay left 255 unique parents and 255 acknowledged rows. An early prototype timed out at browser startup on the fourth profile. Two repeat runs and a fresh workspace rerun passed with bounded startup, GPU acceleration disabled and phase markers. The SQL function and IndexedDB store were real. The test supplied identities, used a local transport and ran profiles sequentially on one host.

### T-599 · Offline directory

The earlier full suite failed the shared confirmation and responsive grid checks. The directory now waits for explicit consent before publication, retains canceled drafts and closes on account change. An isolated Chromium run installed an encrypted synthetic directory, checked long names at widths 375, 520, 860 and 1,366 pixels, canceled and confirmed discards, saved an edit, locked and reopened after reload. All checked panels fit and no page error occurred.

## Workbook rehearsal

The disposable database was built from all three workbook inputs. No earlier database was restored to create it. Current, comparison and supporting source digest prefixes were `b293b22bef41`, `9decf3f7e746` and `15174e1b77e8`. Two CSV pairs matched 7,683 numeric cells and 22 totals. The current ledger retained 741 families, 1,137 students, 3,342 ledger entries, 2,198 payments and 5,956 installments. All 2,198 payments had distinct receipts and ledger links.

The comparison edition remained separate with 891 payments. The importer identified 652 overlaps, including 455 changed amounts. No conflicting amount was promoted to the current ledger. Corrections require source receipts and authorized review. No individual school records or private database copies are attached.

## Reproduction

Use disposable Linux profiles and the locked sibling repositories. Run the following inside a network-isolated environment with the Desktop dependencies and Playwright Chromium already installed. The [workflow](../../.github/workflows/offline-verification.yml) supplies the full local Supabase and offline procedures. The [drill guide](../../docs/recovery/evidence/session-116/README.md) describes the synthetic SQL transport.

```bash
set -euo pipefail
umask 077
python3 docs/recovery/evidence/session-92/check-workbooks.py
python3 docs/recovery/evidence/session-116/queue-restart.py --stations 5
cd elimtiyaz-desktop
npx --no-install tsc --noEmit
npx --no-install tsc -p electron/tsconfig.json --noEmit
npx --no-install vitest run t-662-sync-tab-ownership t-662-signout t-022-sync t-171-sync --minWorkers=1 --maxWorkers=2
npx --no-install vitest run t-662-sync-tab-ownership t-662-signout t-022-sync t-171-sync --minWorkers=1 --maxWorkers=1 --sequence.shuffle --sequence.seed=662
node scripts/schema-test/t661-finance-permissions.mjs
private_dir="$(mktemp -d)"
node --import=tsx scripts/build-excel-database.mjs "$private_dir/rehearsal"
node scripts/inspect-excel-database.mjs "$private_dir/rehearsal"
```

The local restore and expiry SQL fixtures also passed against PGlite using a temporary adapter for their database connection. They were not run against a native PostgreSQL instance on the local workstation. See the [handoff](../Handoffs/handoff-session-116.md) for the outstanding release checks.
