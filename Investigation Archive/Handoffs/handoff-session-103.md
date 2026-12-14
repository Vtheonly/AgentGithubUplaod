# Handoff after Session 103 · 2026-12-14 · Desktop 8163d9f3 · Website f7a4cae

Continue the El-Imtiyaz main branches. Read this together with
`ZAI-after-session-102.md` (the standing assignment) — this handoff only
records what changed and what is next.

## What Session 103 delivered (all pushed to origin/main)

| Commit | Content |
|---|---|
| `655fcb50` | S103 investigation document — pricing matrix, negotiated reductions, discount controls, actual receipts (read-only evidence) |
| `8d9e3586` | Positive per-year price-catalogue test + discount/receipt contract tests |
| `c4ac7aed` | T-660 explicitly confirmed historical posting (engine + modal + tests) |
| `8163d9f3` | T-661 queue-reconciliation-after-restore SQL verification script |

Baseline checks reproduced before any change: real-Excel local-PG suite
19/19, workbook totals checks (1,139 named rows / 5,620 numeric cells
expanded; 390 / 2,063 legacy).

## Pricing and discounts — the owner's decision items

1. **Sticker-mode subtotal**: per-student quote keeps the full price while
   the family review subtotal subtracts the remise (pinned in
   `t-660-discount-receipt-contract.test.ts`). Decide whether the family
   review should follow the per-student quote or keep subtracting.
2. **Settings transport prices do not affect registrations** (the devis
   engine uses the REAL matrix, not `transport_destinations`). Decide whether
   Settings transport edits should drive registration pricing.
3. **The receipt carries no reduction breakdown** (net only, initial and
   reprint identical). Decide whether receipts/statements should itemise
   gross/reduction/net.
No discount behavior was changed pending those decisions. The Settings
`discounts` catalogue is provably inert for charges — recorded, not "fixed"
(until the owner chooses either wiring it or reclassifying it as
documentation-only).

## T-660 state

The historical posting lane is implemented and TESTED locally: explicit
`historicalPeriod` on a real import; the engine refuses unconfigured year,
mismatched period, and the normal-lane historical sheet; posting lands
year-scoped installments/payments/ledger with current books byte-identical
and repeat idempotent (census in session-103-report.md §2). The modal
exposes the confirm-gated button. Remaining for VERIFIED: backup
restoration, mixed-client-version rollout, and an institutional review of
ambiguous legacy matches before posting real historical files.

## T-661 / T-662 state

- Queue reconciliation after restore: SQL-boundary proof (script
  `t661-queue-reconciliation.mjs`): stale batch refused, synced replay
  no-op, fresh import lands data, replay still gated.
- Whole-workbook atomicity across separate HTTP requests: still open
  (per-batch atomicity proven by expiry script).
- T-662: unchanged from Session 102 (portal isolation script passes; the
  packaged-editor checks need a packaged Electron environment).

## Environment notes for the next agent

- Local PGlite harness: `node scripts/schema-test/local-pg.mjs start --fresh
  --port 55499`; the suites leave `set role authenticated` on the shared
  session — run `reset role` (the scripts do) or restart the instance between
  raw scripts and the vitest suite.
- The sibling Website checkout must live at `../elimtiyaz-website` (real
  directory, not a symlink) for the vitest fs-allow parity gate to load
  `portal-derive.ts` — with it, the parity gate prints "SQL/Desktop 25
  families; Website 25".
- Disposable ETAT variants: `python3 docs/recovery/evidence/session-93/variants.py
  <private-dir>` (outside the repo); originals stay untouched.

## Next priorities

1. Owner decisions on the three pricing/reduction items above.
2. T-660: backup-restore + mixed-client verification; ambiguous-legacy-match
   review before any real historical posting.
3. T-661: whole-workbook recovery across batches (fault injection between
   committed chunks).
4. T-662: two authenticated packaged editors after restart; remaining
   portal authorization boundaries (documents, chat, realtime) and the
   custom-table UI review.
