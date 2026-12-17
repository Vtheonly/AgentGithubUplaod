# Session 108 — T-663 registration (fold into the registries at the next PAT-carrying session)

> This session's only push channel is the GitHub API file-commits path, which
> replaces whole files; `task-registry.md` (1.8 MB), `problem-registry.md`
> (2.3 MB) and `change-log.md` (1.4 MB) cannot transit it without destroying
> context. This file is the authoritative registration record (§13:
> registration before implementation). Fold both entries below verbatim
> into the registries, then delete this file.

## Task registration — T-663 (IN_PROGRESS at registration)

**Task:** T-663 — T-662 portal boundaries completion + the repeat-import placeholder fix.
**Problem IDs:** IMPORT-123 (new, below); closes the R-2/R-5 residuals of T-662/TEST-511 and the T-337 event-delivery probe.
**Registered:** 2026-12-17 (Session 108), BEFORE any implementation.

**Scope (the six REMAINING-TASKS R-2/R-5 checks):**
1. Parent **preferred language** packaged edit + restart persistence + unrelated-field isolation.
2. **Legacy "(inconnu)" phone placeholder**: an unrelated edit never re-validates or re-sends it (the 8cc00fc prénom-class contract, phone side); replacement persists.
3. **Repeat import** preserves the clerk's manual language and phone (0016 for language; **0022 — new migration — for the phone**, the discovered IMPORT-123 defect).
4. **Storage object authorization** (attendance-justifications per-family parent reads; student-documents closed to portal identities; tenant-scoped staff reads; cross-tenant refusal) — PGlite probe `t662-portal-isolation.mjs` + CI SQL probe in `local-supabase-smoke.py`.
5. **Realtime subscription isolation + event delivery** (the T-337 residual) — Node probe `elimtiyaz-desktop/scripts/ci/realtime-probe.mjs` over the real websocket: own-family events arrive, same-tenant other-family and cross-tenant inserts are refused.
6. PGlite harness fidelity: `0000_local_compat.sql` now enables RLS on `storage.objects` + grants SELECT to authenticated (the platform preconditions the chain's §13 policies require).

**Verification (local, before push):** t662+t663 probes GREEN on the PGlite chain; t663 RED without 0022 (`'(inconnu)'` clobber reproduced); t-575 52/52; check:migrations guard OK (22 files, +1); real-excel-import-local-pg 15 passed; tsc clean; py_compile + node --check clean.

## Problem registration — IMPORT-123 (discovered this session, root-caused, fix in flight)

**Title:** repeat-import phone clobber through the `(inconnu)` placeholder.
**Severity:** High (data-integrity — the exact T-662 "repeat imports overwrite the clerk's manual choice" hazard 0016 removed for language).
**Reproduction (local PGlite, t663 probe, RED before the fix):** `upsert_parent_from_import` UPDATE branch treats any non-empty `p_primary_phone` as authoritative; `buildEtatParentInput` sends `'(inconnu)'` for phoneless workbook rows, so re-importing the same workbook resets a manually corrected phone to `'(inconnu)'` (`actual: '(inconnu)'`, `expected: '0551 00 00 01'`).
**Fix:** migration `0022_reimport_placeholder_preservation.sql` — the function recreated verbatim from 0016 with the one CASE extended (`AND TRIM(p_primary_phone) <> '(inconnu)'`); a real workbook phone still updates; new families still get the placeholder on INSERT.
**Chain pins extended:** `pg15-local-baseline.py` (range 1..23, 22/22), t-575 layout pin (+0022).

## Registry fold-in checklist (next PAT-carrying session)

- [ ] task-registry.md: prepend the Session 108 / T-663 entry (status TESTED pending CI; flip to VERIFIED with the run IDs when green).
- [ ] problem-registry.md: add the IMPORT-123 entry above (RESOLVED-TESTED with the local RED/GREEN evidence; VERIFIED when the CI run passes).
- [ ] change-log.md: append the Session 108 record.
- [ ] SESSION_LOG.md / SESSION-STATE.md / next-task.md: updated directly this session where size allowed; fold the rest.
- [ ] Delete this file after folding.
