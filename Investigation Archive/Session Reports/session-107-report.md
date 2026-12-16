# Session 107 report · 2026-12-16 · CI repair, reconciliation, T-337, parent-edit isolation

Start: Desktop a3e1266 (Session 106 checkpoint), Website 76a3f11 (unchanged all session).
Authorization: owner's Session 107 mandate (finish Session 106 CI verification, reconcile the
backlog, continue tasks one by one). All testing disposable/local or GitHub Actions runners;
no production access; RLS untouched; no credentials committed.

## 1 · Session 106 CI verification finished

Run 49851737365 (67a199a) was the latest pending run at the owner stop; both jobs failed.

**Diagnosis A — local-supabase-readiness, ValueError lines 1124,62,131,1112,892:**
`verify_package`'s imported-parent selection query demanded `length(trim(first_name))>0`,
but canonical import semantics (buildEtatParentInput TUTEUR rules; upsert_parent_from_import
COALESCE) store the family name only — imported parents carry an empty first_name. The query
matched zero rows; psql `-At` returned an empty string; `"".split("|", 1)` unpacked one value
into two → the opaque ValueError. Same root cause in run 49851091711 (243a095, line 891) —
the paired-editor section had never executed once in CI.

**Diagnosis B — offline-verification, 2 failed tests in t-407-t401-filiere-ui.test.tsx:**
67a199a changed the student edit modal to send only CHANGED fields (protecting imported
values), leaving two assertions pinning the obsolete full-payload contract.

**Fixes (df5dfcd):**
- smoke parent query: drop the impossible first_name condition (kept `last_name` +
  `deleted_at` guards) and add a controlled missing-row message ("Local endpoint parent
  selection: no named imported parent row") for future diagnosability; same guard for the
  student selection.
- t-407 tests re-pinned to the changed-fields contract and STRENGTHENED: the wire payload
  must NOT carry unchanged grade placement (`not.toHaveProperty("gradeLevel"/"level"/
  "gradeYear")`); a no-op spécialité reset stays OFF the wire; NEW test: a STORED spécialité
  reset by a filière change must be explicitly nulled. 17/17 local.

Result: run 49862428701 (df5dfcd) — **offline-verification SUCCESS** (full desktop suite
green with the strengthened tests); its remaining local-supabase failure (§3) and the
successive student-selection premise (§5b, 5fad65e) were fixed in sequence; the definitive
green run is 49869176689.

## 2 · Backlog reconciliation (owner's Section 3 mandate)

Created `docs/recovery/REMAINING-TASKS.md` (d67f6e2): every remaining task carries
ID/problem/priority/state/defect/implementation/dependencies/acceptance/verification/
evidence/blocker. Result: **12 evidenced engineering tasks** (T-659 partial, T-662, T-661,
T-660, TEST-511, T-337, T-406, discount-surface inventory + 4 flagged-uncertain: T-542,
T-543, T-544, T-047), ~20 owner-decision items, and the 6,450-group sweep excluded by
instruction. The Session 106 "≈23" estimate is revised with the delta explained (blocked
Android/EF/notification tasks are decision items, T-659/T-662 sub-items collapsed after CI
coverage). L708/L973 investigation completed with the precise per-family decision (below).

## 3 · T-662 parent-edit isolation fix (8cc00fc)

Run 49862428701's remaining failure: AssertionError line 924 — the packaged editor's save
dialog never closed after an occupation-only edit on an imported parent. Root cause:
`edit-parent-modal` validate() demanded a non-empty prénom unconditionally, while imported
parents legitimately carry an empty first_name (the same legacy-placeholder class the modal
already exempts for the phone). Fix: an UNCHANGED empty prénom no longer blocks an unrelated
edit; CLEARING a prénom that had one still errors. New RED/GREEN suite
`t-662-parent-edit-legacy-first-name.test.tsx` pins the occupation-only save, the
unchanged-fields-off-the-wire contract and the clearing guard (RED confirmed by reverting).
Definitive CI rerun for the whole fix stack: 49865305132 (8cc00fc).

## 4 · T-337 / REALTIME-105 closed at the migration level (1dd6fe9 + dfb6495)

Confirmed against the consolidated schema: the `supabase_realtime` publication carried only
audit_logs, chat_channels, chat_messages, leave_requests, salary_payments, staff_absences —
none of the five portal subscription tables. New append-only migration
`0021_portal_realtime_publication.sql` (idempotent 0001-style guards) adds notifications,
installments, payments, ledger_entries and homework. CI gains a post-chain membership
assertion (5/5) in offline-verification.yml. Run 49863556396 exposed that
`pg15-local-baseline.py verify-chain` pinned exactly 0001–0020 — updated to 21/21 (dfb6495);
0021 itself had applied cleanly in that run. Realtime delivers events under each
subscriber's RLS SELECT policy — no visibility widened.

## 5 · T-660 evidence work

- **L708/L973 consumer mapping** (session-105 follow-up): 1,100 L formulas subtract their
  own row's J; exactly two formulas carry cross-row references. Family 708/709: one 5,000
  entry (J709) reduces BOTH children's quotes; family 973/974: J973 is consumed by no L
  formula at all while L973 references J974. No JUSTIFICATION on any of the four rows. The
  precise owner decision (per pupil vs once per family) is documented in unknowns.md with the
  reproducible script `docs/recovery/evidence/session-107/check-reduction-consumers.py`.
- **137 date warnings root cause**: the ETAT sheet carries no real dates (0 datetime cells —
  re-confirmed); the import anchors collectedAt to the canonical tranche periods (Sept 15 /
  Dec 15 / Mar 15), so a today-clock census flags every March-anchored payment. The honest
  reassessment is a fixed-as-of-date census on the local stack (documented in unknowns.md).

## 6 · Verification state (final)

- **Definitive CI run [49869176689](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49869176689) at 5fad65e: BOTH JOBS SUCCESS.**
  - offline-verification: Desktop **6,514 passed / 11 skipped (6,525; 425 files)** — the 6,511 baseline reproduced and extended by the session's three new regression tests — types, lint, build, migration guard, financial equivalence, Website **784 passed (64 files)**, all exit=0; sibling Website parity output present.
  - local-supabase-readiness: chain 21/21; portal realtime publication 5/5; real workbook census 741/1,137/3,342/2,198/5,956 (the historical controls reproduced); receipt table/amounts/keyboard PDF at 1024 and 800 (browser + ASAR); **"Concurrent draft retained and stale edit refused" same AND distinct; "Both restarted editors agree and fresh save persisted" same AND distinct; "Packaged middle-name edit and clearing preserved other pupil fields"; staff login, failed save, identical retry and fresh readback** — every Session 106 verification item green.
- Local: t-407 17/17; new t-662 parent suite 2/2 (RED/GREEN); crm features 37/37; t-575 52/52; t-392 14/14 on rerun (one timing flake locally); tsc --noEmit clean; check:migrations OK (21 files); check-reductions.py baseline reproduced exactly; the two real-excel local-pg suites are environment-gated in this sandbox (no Docker) and covered by the green CI job.
- Website 76a3f11 untouched; no remote Supabase used; no production deployment.

## 7 · What remains (see REMAINING-TASKS.md)

T-662 portal boundaries (documents/chat/realtime/storage + language/phone packaged edits),
T-661 durable incomplete-state and whole-workbook atomicity, T-660 historical posting
evidence + fixed-as-of-date warning census + two pricing outliers, T-659 packaged-screen
audit, TEST-511, T-406, and the owner decisions (discount policy, L708/L973, D-3 list).
