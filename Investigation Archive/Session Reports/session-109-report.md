# El-Imtiyaz · Session 109 · 23 December 2026

Desktop f4e7b59 and Website 9f28af7 address the session 108 payment leak. Migration 0031 rejects pending direct finance reads and eight owner-executed readers. Separate review caches keep unfinished amounts out of ordinary preview reads. The portal withholds unavailable balances and statements. Local PG17 confirmed rejection after a committed write and disconnect. All three 500-row interruption runs recovered exact five-stream counts. Excel/CSV matched 7,683 numeric cells and 22 totals, 741 SQL balance comparisons, 25 families across both clients, 634 origin matches. T-661 remains P0 for remaining consumers and physical restore.

0278ff8 added the read-only candidate check and rehearsal guide. 3554a51 corrected the CI chain pin. b896f93 corrected the Windows preflight from five migrations to the full 31, including sequence validation. 109 profile and target tests passed. No remote Supabase work. Keep production on hold. See Investigation Archive/Session Reports/session-109-report.md and docs/recovery/hosted-finance-rehearsal.md.

## Financial reads and recovery

The original 0030 regression failed with a missing rejection. Unfinished writes had already committed and staff functions bypassed row policies. The new restrictive SELECT policies cover payments, ledger entries and installments. The existing checkpoint function accepts a null digest as a boolean guard. Its ordinary digest branch still restricts review metadata to authorized staff. Collection, debt and dashboard functions check the same barrier after their role and tenant gates. A matching live writer or authorized review with a current generation can read. A copied attempt, stale generation or released writer cannot read through that exception. Review scope is school-wide because the conflict preview needs the full financial snapshot.

The rollback-only portal-reimport.sh suite passed including direct and sync parent reads, different-school isolation, checkpoint recovery and queue reconciliation. A separate native PG17 test committed a 100 to 120 change, disconnected and reconnected under a second authenticated identity. Both direct and collection reads returned SQLSTATE 55000. No live family data was used in that probe. RLS filters cannot guarantee an error on every empty scan. Verify empty datasets and every cached consumer separately.

## Local execution

- check-workbooks.py matched 5,620 plus 2,063 numeric cells and 11 totals per workbook. The real import and re-import fixed census passed 15 tests, 6 gated. The separate origin run passed 17, 4 gated, before adding the dashboard and debt RPC checks. The first fixed run had a Vite sibling path error. A real sibling checkout fixed it. Final fixed census passed with all 31 migrations.
- ETAT_STOP_AFTER_CHUNK for ledger, payments and installments passed three selected tests per stream. Each stopped after 500 committed rows, recovered 741 families, 1,137 students, 3,342 ledger entries, 2,198 payments and 5,956 installments and passed five-connection fencing and 25-family parity. Controlled exceptions are distinct from packaged process termination.
- 2,198 payment links verified. Fixed-date audit recorded 137 date warnings, two outliers and one unverified result. The isolated audit lacked catalogue inputs. No discount rule or monetary formula changed.
- Desktop and Electron type checks and Vite build passed. Preview, admission and collection tests passed (11, 5 and 8). Website TypeScript, build and tests passed (784 passed, one skipped). Target, profile and cutover tests passed (53, 40 and 16).
- The tsx CLI could not create its local IPC socket. A scratch runner used node --import=tsx with the same arguments. Sanity comparator 820/820, 319/319 canonical and zero discrepancies. The ten expected zero-payment error cases and 36 mirror skips remain. Separate PG17 backend runner passed 282 with 38 app-only skips.
- PG17 used the compatibility prologue, skipped pgjwt and omitted duplicate named NOT NULL constraints in scratch only. The preflight detected missing history, passed seven checks with local simulated migration registrations, then flagged both an active lease and incomplete import. This tests the gate logic. The full release census also passed against the local catalog. No hosted parity claim.
- CI 51332769683 rejected the obsolete 30-file pin. The corrected 51333313173 passed the schema step. See 51333806698 for the integrated target change.

## Next decision

Next check [combined CI](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/51333806698) and follow Investigation Archive/Handoffs/handoff-session-109.md. Keep hosted readiness in each handoff. Verify anonymous and authenticated boundaries, realtime, roster/year reads and recovery after restoring a prior database with newer queued edits before any hosted test.
