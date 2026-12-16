# Remaining Tasks — Canonical Reconciliation (Session 107, 2026-12-16)

> **Single canonical remaining-work document** created per the Session 107 owner mandate.
> It reconciles `task-registry.md`, `problem-registry.md`, `unknowns.md`, the session
> reports and handoffs (Sessions 96–106), subsequent commits, and CI verification
> evidence. The `docs/audits` **6,450-group duplication review sweep is excluded by
> explicit owner instruction** and is not counted here.
>
> Status vocabulary follows `definition-of-done.md` (`OPEN → READY → IN_PROGRESS →
> IMPLEMENTED → TESTED → VERIFIED`). A `TESTED` item always names the missing check
> that keeps it from `VERIFIED`. **This document must be updated as tasks complete.**
> Uncertain classifications are flagged `⚠ UNCERTAIN` rather than silently resolved.

## Baseline evidence used for this reconciliation

- Latest green full regression: run [49837364062](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49837364062) at 2430b62 — 6,511 Desktop passed / 11 skipped, 784 Website passed, both builds, migration guard, financial equivalence. Real workbook census after import and repeat: 741 families / 1,137 students / 2,198 payments / 3,342 ledger entries / 5,956 installments; 634/634 Origin Year comparisons; 25/25 sampled family financial parity; 7,683 Excel/CSV numeric cells; 22 workbook totals.
- Session 106 pushes awaiting verification when the owner stopped: 0ac9c52 (run 49850728940 — **success**), 243a095 (run 49851091711 — **failure**), 67a199a (run 49851737365 — **failure**).
- Session 107 diagnosis of those two failures (commit df5dfcd): the `local-supabase-readiness` job died in `verify_package` because its imported-parent selection query demanded a non-empty `first_name`, which canonical import semantics never produce (TUTEUR rules store the family name only) — fixed; the `offline-verification` job failed two stale full-payload wire assertions in `t-407-t401-filiere-ui.test.tsx` left over from 67a199a's only-changed-fields contract — re-pinned and strengthened. Rerun: 49862428701.

---

## A. Active engineering workstreams (the reliability core)

### R-1 · T-659 — UI and table quality (Problem: UI-364 family) — TESTED, partial

| Field | Value |
|---|---|
| Current state | 0ac9c52 wrapped receipt controls and pagination, labelled PDF and parent selector, constrained long names, and CI now exercises populated receipts at 1024 and 800 in browser and packaged ASAR (runs 49850728940 → 49862428701 — the offline-verification leg GREEN at df5dfcd). Session 107 spot-audit of the clerk-facing custom tables (excel-import-modal preview, students-directory) found them already conforming (scrollable regions, focus rings, responsive column hiding, clean French). |
| Remaining defect | (1) Custom tables **outside** the shared `shared/ui/data-table` component were never audited on narrow screens (Session 94 residual: "review narrow shell overflow and custom tables"). (2) Actual packaged screens were not reviewed as screens — keyboard focus order, action hit targets, amount visibility, horizontal scrolling on real payment/receipt tables with long family names and large amounts. (3) Actual PDF output content (not just control reachability) was never extracted and inspected for the minimalist, concise-French presentation standard; technical identifiers must stay out of clerk-facing views. |
| Required implementation | Inspect `financials-page`, `receipts-tab` and every custom grid outside the shared DataTable on a packaged ASAR at 1024/800; verify keyboard navigation (tab/arrow focus), action visibility, amount/name truncation; extract and inspect actual receipt PDF text (browser + reprint). Fix only real findings. |
| Dependencies | CI packaged-Electron harness (already in `local-supabase-smoke.py`). |
| Acceptance criteria | All payment/receipt/custom tables usable at 800 px; keyboard-reachable actions; PDF text professional French, no technical identifiers. |
| Verification | GitHub Actions packaged run with explicit per-table checks; evidence in the session report. |
| Evidence | Session 99 note (707d203 two custom finance tables improved), Session 104/106 notes, run 49850728940 log "Receipt table, amounts and keyboard PDF access passed at 1024 and 800". |

### R-2 · T-662 — Multiple workstations and simultaneous editing — TESTED (core CI-verified; portal boundaries remain)

| Field | Value |
|---|---|
| Current state | 243a095 + 67a199a added independent packaged Electron profiles, same-account and distinct-account concurrent parent edits with stale-write refusal, draft preservation, restart and fresh-save, student middle-name add/clear with missing birth date and SQL field-level comparisons. Session 107 closed every verification blocker: df5dfcd (harness parent-selection query), 8cc00fc (parent-modal unchanged-empty-prénom exemption, RED/GREEN suite), b0cf8ae (t-575 pin) — offline-verification GREEN at b0cf8ae — and 5fad65e (student selection on the DATA-018 placeholder date). Run 49864375448 proved the paired-editor race/restart markers GREEN for same AND distinct accounts ("Concurrent draft retained and stale edit refused", "Both restarted editors agree and fresh save persisted"). |
| Remaining defect | (1) Parent **preferred language** edit after restart. (2) **Legacy phone placeholder** editing. (3) Portal **document authorization** boundaries (storage object access for parent identities). (4) **Private chat isolation** on the portal. (5) **Realtime subscription isolation** (six identities × two tenants covered reads for parent/student/payment only — documents, chat and subscriptions unproven). (6) Re-import after restart with both accounts (covered for import, not for language/phone fields). |
| Required implementation | Extend `verify_package` and `t662-portal-isolation.mjs` with the six missing checks above, reusing the existing local-stack harness; no new business rules. |
| Dependencies | Green 49862428701 first (the paired-editor section is new and unproven before this rerun). |
| Acceptance criteria | Same and distinct accounts on separate profile directories: concurrent edits race-safe (stale refused, draft preserved, fresh save succeeds, SQL signature equal); unrelated imported fields never rewritten; portal reads isolated per identity for documents, chat, and realtime. |
| Verification | GitHub Actions `local-supabase-readiness` job; SQL readback via the smoke harness. |
| Evidence | handoff-session-105 item 1; session-106 report; smoke script `verify_package` (884–971). |

### R-3 · T-661 — Offline synchronization and workbook recovery — TESTED (bounded), whole-workbook atomicity OPEN

| Field | Value |
|---|---|
| Current state | Migrations 0015/0017/0019/0020 give tenant admission, replay guards, refusal of unseen unversioned offline mutations and named payment dispatch args. CI has proven: interrupted import recovery (500 visible installments reconciled to the 5,956 census), competing first imports one-winner, identical retry no-op, fresh workstation recovery, stale historical confirmation rejection after an authenticated edit. |
| Remaining defect | (1) **Durable incomplete-state persistence**: an interrupted import's partial state must survive process death and cancellation, and partial records must never be presented as final. (2) **Whole-workbook atomicity across requests**: failure injection after every financial write phase and between chunks; safe process termination, restart, retry, cancel; either full rollback or explicit recoverability. (3) **Older-backup + newer-queue reconcile**: restore a real older backup with a newer IndexedDB queue, require a fresh preview before reconciliation, record which queued items were reconciled, never silently discard or blindly replay. (4) Protect legitimate concurrent edits during recovery compensation. (5) Tenant independence of all the above. |
| Required implementation | Durable import-progress/incomplete status records (server-owned admission versions exist); recovery UI state; failure-injection harness reusing the existing CI interruption seam; backup-restore + queue-drain scenario. |
| Dependencies | None blocking (local stack available in CI). The owner decision only concerns queue-drain release timing (d94bd92 defers drain until release). |
| Acceptance criteria | Kill after each write phase → restart → state is either fully rolled back or explicitly incomplete, never silently final; cancelled imports leave no partial census; older backup restored with newer queue drains only after fresh preview; concurrent edits preserved. |
| Verification | CI `local-supabase-readiness` (controlled interruption) + a new failure-phase matrix; five-stream SQL signatures equal to the 741/1,137/2,198/3,342/5,956 census after recovery. |
| Evidence | Sessions 94–105 (runs 49181406349, 49837364062); ZAI-after-session-102 §3. |

### R-4 · T-660 — Historical finance and calculation integrity — TESTED (read-only lanes), posting OPEN

| Field | Value |
|---|---|
| Current state | Historical inspection is available in both grids; year-specific keys, period-bearing ledger twins (0018), explicit `historicalPeriod` attribution and clean refusal paths are TESTED; prior-year posting is deliberately blocked. Expanded ETAT L647/L954 matched workbook formulas, cached results and CSV. |
| Remaining defect | (1) **Real historical backup restoration** where evidence exists (not shifted sheets). (2) **Mixed-client compatibility** (old client after new writes). (3) **Historical payment provenance** for real prior-year data with no provenance metadata. (4) Independent origin year / enrollment year / workbook year / collection date verification against real data. (5) Historical vs current financial isolation under repeated imports, corrected workbooks, and **older workbook after a newer workbook**. (6) Immutable historical receipts and ledger preservation + changed contacts/classes/enrollment survival. (7) Price matrix and configured academic-year pricing parity through registration → quote → installments → collection → statement → portal. (8) **137 date warnings and 2 pricing outliers** reassessed at a fixed as-of date with actual evidence. (9) **L708/L973 cross-row references** investigated without changing amounts (see D-1). |
| Required implementation | Bounded: build the guarded historical posting path behind the existing guard using two real periods; inventory ambiguous legacy rows; keep unsafe cases blocked. |
| Dependencies | Real historical backup evidence (needs the school's actual backup, or owner decision); otherwise engineering-verifiable locally. |
| Acceptance criteria | Repeat idempotency; current contacts/registrations/classes/balances unaffected; receipts/ledger immutable; unsafe cases still refused. |
| Verification | Local stack + native PostgreSQL harness with the real expanded workbook, SQL/Desktop/Website parity. |
| Evidence | Sessions 99–105 (runs 49151234897, 49837364062); ZAI-after-session-102 §2; unknowns Session 104/105 entries. |

---

## B. Portal and security boundaries

### R-5 · TEST-511 — Parent-portal isolation, remaining boundaries — TESTED, partial

| Field | Value |
|---|---|
| Current state | Six identities across two tenants passed parent, student and payment reads (`scripts/schema-test/t662-portal-isolation.mjs`); staff reviews insert/change/retry and fresh-login readback passed in CI; foreign-tenant review reads blocked. |
| Remaining defect | Document **download authorization** (storage objects), private **chat isolation**, and **realtime subscription isolation** for portal identities; portal lifecycle after packaged restart. |
| Required implementation | Extend the schema-test matrix to documents/chat/realtime; verify RLS refusal and absence of cross-tenant events. |
| Dependencies | R-2 completion shares the same harness. |
| Acceptance criteria | No parent identity reads another family's documents or chat; realtime events scoped to own rows. |
| Verification | `node scripts/schema-test/t662-portal-isolation.mjs` extensions on the disposable local stack. |
| Evidence | Sessions 104–105 notes; t662-portal-isolation.mjs. |

---

## C. Ready, bounded engineering items found during reconciliation

### R-6 · T-337 / REALTIME-105 — Portal read-model tables missing from `supabase_realtime` — TESTED (migration + membership CI-verified; event-delivery probe remains)

| Field | Value |
|---|---|
| Current state | Confirmed against the consolidated schema this session: the `supabase_realtime` publication includes `audit_logs`, `chat_channels`, `chat_messages`, `leave_requests`, `salary_payments`, `staff_absences` — but **not** the portal read-model tables (assessments and the other four portal subscription targets). Parents get silent empty realtime results. |
| Required implementation | New append-only migration adding the portal read-model tables to the publication (idempotent `if not exists` pattern as in 0001 §12). |
| Dependencies | None. |
| Acceptance criteria | Migration guard passes; local stack replay adds the tables; portal subscription probe receives events for own-family rows only. |
| Verification | `npm run check:migrations` + local stack probe. |
| Evidence | 0001_initial_consolidated_schema.sql lines 16780–16798 (this session's read); REALTIME-105 registration. |

### R-7 · T-406 — Manager worker group chat & automatic client contact channels — READY

| Field | Value |
|---|---|
| Current state | Registered Ready; chat is a committed feature (ADR-008); manager channels + auto-contact channel creation not implemented. |
| Required implementation | Canonical `create_direct_channel` extension / manager channel RPC + UI entries per ADR-008 semantics (staff-only creation). |
| Dependencies | None blocking. |
| Acceptance criteria | Manager group channels created canonically with audit; automatic client contact channels on trigger events; RLS intact. |
| Verification | Local stack + desktop/website suites. |
| Evidence | Task registry entry 4165. |

### R-8 · Discount/reduction surface inventory — engineering half of the pricing decision (owner decisions in D)

| Field | Value |
|---|---|
| Current state | ZAI-after-session-102 §1's read-only review ran 55 passing tests but never inspected a real discounted payment PDF nor the Settings matrix's live behaviour on a packaged screen. |
| Required implementation | Controlled 100,000 DZD tuition + 5,000 DZD reduction example through quote → collection → receipt PDF → reprint → family statement; per-reduction-surface answer sheet (where shown, who toggles, scope, timing) with screenshots — **inspection only, no policy change**. |
| Dependencies | None for the inspection; the policy answers feed D-1. |
| Acceptance criteria | Owner receives the exact per-surface answer sheet with expected-vs-observed figures. |
| Verification | Local stack + real PDF extraction. |
| Evidence | ZAI-after-session-102 §1 table; t-411/t-e24/discount test files. |

---

## D. Owner-decision items (NOT counted as engineering tasks; each needs the owner's word before implementation)

- **D-1 · Discount policy discrepancies** (unknowns Session 104): the 245,000 sticker / 89,000 FI / 100,000 reduction case producing a 145,000 annual quote vs a 156,000 remaining schedule (reject vs redistribute 11,000 to later tranches; quotes can go negative); sticker-price family vs individual totals; receipt/statement gross-reduction-net itemisation; whether Settings custom discounts govern registration; early-payment cutoff; sibling reductions; transport pricing; Excel J vs already-net L double-deduction guard; negative charges/excessive reductions. **No tariff changes authorized.**
- **D-2 · L708/L973 cross-row Excel references** (Session 105): **investigation completed in Session 107** — consumer mapping shows 1,100 own-row L subtractions with exactly two cross-row formulas; J709 is subtracted from both children's quotes while J973 is consumed by no L formula at all; no JUSTIFICATION recorded on any of the four rows. The precise per-family decision (5,000 DA per pupil vs once per family) is documented in `unknowns.md` Session 107 and reproduced by `docs/recovery/evidence/session-107/check-reduction-consumers.py`. No amount recalculated; awaiting the owner's word only.
- **D-3 · Multi-tenancy** (UNKNOWN-006), **payment EF role** (UNKNOWN-003 → T-067), **Android write architecture** (UNKNOWN-002 → T-045/T-059), **notification read-state** (UNKNOWN-007 → T-038), **activation hardening** (UNKNOWN-008 → T-072), **multi-guardian** (UNKNOWN-010 → T-070), **demo accounts** (UNKNOWN-009 → T-001 final policy), **overdue digest** (UNKNOWN-020), **parent calendar visibility** (UNKNOWN-021), **orphaned binaries** (UNKNOWN-022), **student portal financials** (UNKNOWN-024), **payroll calendar** (UNKNOWN-025), **backup cold-cache boundary** (UNKNOWN-026), **restore semantics** (UNKNOWN-027), **live migration 0118 divergence** (UNKNOWN-028), **FI per-student vs per-family at re-enrollment** (UNKNOWN-029), **DATA-006 onboarding campaign** (T-086, operational).
- **D-4 · T-465 residual vocabulary**: PARITY-010 (`'unpaid'` SQL vs `'pending'` TS after future-due zero-paid revert) needs an owner/ADR vocabulary choice; the Android amount-band surface (T-469 follow-up) is Android-repo work.

---

## E. Historical registrations — flagged ⚠ UNCERTAIN (status per registry; verify against later commits before implementing)

- **T-542** — desktop search permission enforcement — registered IN_PROGRESS 2026-10-15; no closure evidence found in the registry after session 180. ⚠ Verify whether later sessions implemented it.
- **T-543** — sidebar permission-denied clutter — same registration and same uncertainty.
- **T-544** — expense attachment consistency + Take Photo — same registration; the clarified Take-Photo scope (T-545) is recorded done; the desktop `expense_attachments` half is deferred. ⚠ Verify current state.
- **T-047** — workforce module Supabase adapters — "Needs Investigation"; partial ports landed long ago (T-176…T-180 batch), the remaining slots were never confirmed closed.
- The 2026-09-05 blocked group **T-028, T-037, T-038, T-042, T-045, T-059, T-066, T-067, T-070, T-072**: T-028's blocker (UNKNOWN-001) is RESOLVED and the EF consolidation recorded done; T-037's implementation portion done (ADR-008); T-066 unblocked with nothing to build (ADR-014); the rest remain owner-decision-blocked (see D-3).

---

## F. Deduplicated count

| Category | Count | Items |
|---|---|---|
| Active engineering workstreams | 4 | R-1 T-659, R-2 T-662, R-3 T-661, R-4 T-660 |
| Portal/security boundaries | 1 | R-5 TEST-511 |
| Ready bounded engineering | 3 | R-6 T-337, R-7 T-406, R-8 discount inspection |
| Uncertain (verify-before-implement) | 4 | T-542, T-543, T-544, T-047 |
| **Engineering tasks (deduplicated, evidenced)** | **12** | R-1…R-8 + the 4 uncertain |
| Owner-decision items | ~20 | D-1…D-4 (not engineering; cannot be counted as tasks) |

- The Session 106 "≈23 tasks" estimate is **revised to 12 evidenced engineering tasks** + ~20 owner-decision items. The delta is explained by: (a) the blocked Android/EF/notification tasks being owner-decision items rather than engineering work, (b) T-659/T-662 sub-items collapsing into their parent workstreams after Session 106/107 CI coverage, and (c) four registrations whose actual completion could not be evidenced either way (kept, flagged, not dropped).
- **Excluded by owner instruction**: the `docs/audits` 6,450-group duplication review sweep.
- Every count above is provisional only where marked ⚠; all other classifications cite run IDs, commit SHAs or schema line evidence above.

## Maintenance rule

Complete a task → strike it here (move to one line of history at the bottom), update `task-registry.md`/`problem-registry.md`/`change-log.md`, and restate the count. Never leave this file stale.

## History

- Session 107 · 2026-12-16: T-662 paired-editor core verified (run 49869176689 both jobs — four paired-editor markers, packaged middle-name preservation); T-337 migration 0021 + CI membership assertion verified 5/5 (event-delivery probe folded into R-5 TEST-511).
