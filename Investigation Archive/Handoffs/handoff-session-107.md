# Handoff after Session 107

## Session 107 · 2026-12-16 · Session 106 CI repaired · reconciliation + T-337 + parent-edit isolation · 5fad65e

Read ZAI-after-session-102.md, handoff-session-105.md, handoff-session-106.md and docs/recovery/REMAINING-TASKS.md (the new canonical remaining-work document: 12 evidenced engineering tasks, ~20 owner decisions). Website 76a3f11 unchanged all session. No production access, no RLS weakening, only disposable loopback/CI stacks.

The Session 106 failures are fixed through a five-commit chain, each root-caused against the code:

1. df5dfcd — smoke parent selection demanded a non-empty first_name that canonical TUTEUR imports never produce (ValueError lines …892); t-407 wire assertions were stale against 67a199a's changed-fields contract (re-pinned, strengthened, + stored-specialite reset case). Run 49862428701: offline-verification SUCCESS.
2. 1dd6fe9 — T-337 migration 0021 (portal read-model tables into supabase_realtime) + CI membership assertion.
3. dfb6495 — pg15 chain guard updated to 21 migrations (49863556396 exposed the 0020 pin; 0021 itself applied cleanly).
4. 8cc00fc — edit-parent-modal: an UNCHANGED empty prénom no longer blocks unrelated edits on imported family-name-only parents (run 49862428701's line-924 timeout); RED/GREEN suite t-662-parent-edit-legacy-first-name. Run 49864375448 proved: chain 21/21, publication 5/5, and the paired-editor race/restart markers ("Concurrent draft retained and stale edit refused" same+distinct, "Both restarted editors agree and fresh save persisted" same+distinct) all GREEN.
5. b0cf8ae — t-575 layout pin extended to 0021 (49865305132 offline failure: 1 failed/6511 passed).
6. 5fad65e — smoke student selection: imported pupils carry the DATA-018 placeholder date 2000-01-01, never NULL (the ETAT has no birth dates); query + date-input expectation corrected. The run on 5fad65e is the definitive verification (both jobs).

## Verification result

**Definitive run [49869176689](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49869176689) at 5fad65e: BOTH JOBS SUCCESS** — Desktop 6,514 passed / 11 skipped (425 files; baseline 6,511 reproduced + 3 new regression tests), Website 784 passed, chain 21/21, publication 5/5, workbook census 741/1,137/3,342/2,198/5,956, receipts at 1024/800, the four paired-editor markers (same + distinct), the packaged middle-name preservation and the staff login/retry readback all green. Session 106's three pending runs are fully diagnosed, fixed and verified.

## Exact next steps
2. T-662 remaining (REMAINING-TASKS R-2): parent preferred language + legacy phone packaged edits; portal document authorization, private chat isolation, storage object access, realtime subscription isolation (extend verify_package + t662-portal-isolation.mjs).
3. T-661 (R-3): durable incomplete-state across process death, failure-phase matrix, cancellation, old-backup + newer-queue reconciliation with fresh preview.
4. T-660 (R-4): fixed-as-of-date warning census on the local stack (the 137 warnings are dominated by the canonical period anchors — Sept 15/Dec 15/Mar 15 — not real future collections; documented in unknowns.md); two pricing outliers; historical backup evidence. L708/L973 awaits the owner's per-family decision (per pupil vs once per family) — unknowns.md Session 107 has the exact consumer map and the reproducible script docs/recovery/evidence/session-107/check-reduction-consumers.py.
5. T-659 (R-1): packaged-screen audit of the remaining custom tables (spot-checks this session found excel-import-modal and students-directory conforming).
6. T-337 residual: a parent-identity realtime event delivery probe (shares TEST-511's harness) — membership is already CI-verified 5/5.

## Constraints honored

Disposable local/CI stacks only; no remote Supabase egress consumed; no credentials committed (PAT used transiently for push/API log reads per the documented one-off-URL workflow, scrubbed from .git/config); no force-push; Excel originals untouched (read-only audits); no financial amounts recalculated; the 6,450-group sweep untouched.
