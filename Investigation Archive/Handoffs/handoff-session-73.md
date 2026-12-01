# Handoff — Session 73 → 74 (2026-12-01)

**Written by:** the Session-73 closeout run (Z.ai/GLM). **For:** the next execution session. **Read FIRST:** `docs/recovery/session/next-task.md` (the queue head), `docs/recovery/session/SESSION-STATE.md` (Session-73 final state), `docs/recovery/task-registry.md` (the Session-73 card — RESOLVED-TESTED).

## What now works (verified at HEAD `41127cf`, local offline)

- **The §16 overhaul's FOUR acceptance gates are ALL complete at the local offline level.** G-DETECT-1 (zero false positives per real workbook INDIVIDUALLY), G-DETECT-2 (the adversarial corpus 100 % detected), G-DETECT-3 (the canonical-bases census) — delivered Session 72 — and now **G-DETECT-4 (the light theme + exports)** — delivered this session as the census suite `g-detect-4-light-theme-exports.test.ts` (13/13):
  - **The full-light inspector/console census:** the documented family (analytics-tab, see-details-modal, the 30 analytics-family files, the financials inspector pair, dashboard-theme) has ZERO dark-surface leftovers (four fixed-dark pattern classes scanned); the light-first boot seams are pinned (`class="light"`, `#f7f9fb`, the light-first getter fallbacks); BUG-075's frozen-capture class is verified dead; the inspector's rogue ExcelJS/PDFDocument stacks + the 80/130 truncation constants are pinned dead; the WinAnsi pair + both export engines are each defined exactly ONCE in the whole tree.
  - **The ≥100-row WinAnsi-safe exports:** the 120-record é/è/Arabic corpus through BOTH unified stacks — the PDF draws every reference over multiple pages with the TRUE `Page i/N` stamps (accents folded, Arabic lossy-`?`-safe, no throw); the XLSX carries the 121-row Détail census with Unicode VERBATIM and numeric amounts.
- **No production change was needed** — the T-589/T-596/T-632/T-613 lanes had already delivered both axes; the gate was missing, not the behavior (the honest no-work-needed finding — do NOT re-do the theme or the export stacks).
- The measured baseline moved: **405 files / 6345 passed / 0 failed / 5 existing live skips** (+13 = exactly the new gate suite).

## The session's verification gates

The gate suite 13/13; the pinned neighborhood 15 files / 189 passed (t-632 · t-546 · the t-613 family · t-596 · the t-638 auditor family · the sibling gates G-DETECT-1/2/3); the full battery in 4 chunks 405 files (404/1 skipped) 6350 tests — 6345 passed / 0 failed / 5 existing live skips (exact accounting vs S72 6332); Layer-2 equivalence GREEN baseline-identical (canonical 319/319); renderer + electron tsc 0; build 23.29 s; targeted eslint 0 errors 0 warnings; check:migrations +0. Zero remote Supabase traffic; no SQL/migration/RLS change; the Website repo untouched.

## The next queue head (Session 74, in order)

1. **The bounded `read_reconcile_inputs` students-projection increment** — a small migration at the next free number + the RPC widening so UNSTAMPED form-B charges resolve in Supabase mode too (mock mode already resolves them fully; the honest degradation is documented in the code — Session-71's change-log entry names it). Follow ADR-001/Rule 14: append-only migration numbering; local offline verification first; the 0006..0011 owner window governs any live apply.
2. The owner-gated window unchanged: apply 0006–0011 TOGETHER on `gvuvibcsfjhwcjikgxql` + the packaged/rendered passes; the owner decisions in unknowns.md (the 0001 teacher grants; the DZD-vs-DA suffix; the t-596 corpus's academic-year horizon after Sept 2027).

## Hard rules recap for the next agent (the standing lessons)

- Do not: pool multi-year tranches into one expected-annual comparison, guess an autiste track without recorded evidence, silently last-write-win a `studentByCode` duplicate, reintroduce a raw locale call in the analytics family, divide a paid-total by a mixed population, subscribe a whole-table stream where a targeted observation exists, or treat distinct import source cells as proof of distinct obligations (the V2+SEPTEMBRE lesson: the OBLIGATION identity is what the duplicate judgment needs).
- Session-73-specific: do not restyle inspector/console surfaces into dark surfaces, do not add a second export stack, do not bypass `sanitizePdfText`/`dzdPdf`, and do not suppress a failing census axis — a failing axis is a bounded defect fix under the §16 rules.
- The container reality: Docker unavailable → the local offline chain is the vitest/PGlite/jsdom harness (the full battery runs in 4 chunks in this class of container; the packaged/rendered passes remain owner-gated).
