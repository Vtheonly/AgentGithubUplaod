# Session 70 Report — the §16 pricing-basis stage + four bounded §16 increments

**Date:** 2026-11-30 · **Agent:** Z.ai autonomous engineering agent (GLM) · **Base:** `main` at `f0c8511e` (the Session-69 closeout) → the closeout run re-cloned at `2b7d2cc2` (the first run's HEAD) · **Branch:** `main` only, every increment pushed immediately, never force-pushed.

## 1. Scope honored

- The owner's standing autonomous directive: make Desktop + Website work and calculate accurately NOW by resolving the documented queue — the Session-69 queue head (the T-587/T-612 pricing-basis stage) + the §16.1/§16.2 verified-live bounded increments.
- The 6,450-group deduplication backlog (`docs/audits/`) NOT touched; the Pass-3 cleanup lane (T-621..T-624) NOT touched.
- **ZERO remote Supabase traffic** (OPS-015/G2); all verification on the local working tree; the Website repo cloned clean and verified UNTOUCHED (no shared contract changed).

## 2. Two runs, one session

Session 70 was delivered in TWO runs (the context window recycled after task 3):

| Run | Delivered | Commits |
|---|---|---|
| The first run | The registration + tasks 1-3 | 428dc092 → 9598ed73 → a1672dac → 2b7d2cc2 |
| The closeout run (this report) | Tasks 4-5 + the full lane closeout | e9bc2fcf → cdcae94c → da6a30e2 → the docs set |

The closeout run found the tree at the first run's pushed HEAD (clean, `git status` empty), re-verified the first run's deliveries at HEAD (the diagnostics files 111/111; the full battery), and completed the remaining two cards.

## 3. The five delivered cards (all RESOLVED-TESTED)

### Task 1 — T-587: the pricing-basis stage (commit 9598ed73)

The diagnostics engine's year-blindness closed: `runWebhookDiagnostics` gains `academicYears` + `yearPricingConfigs` (wired by `financials-page.tsx` through `repos.academicYears.observeAll` + `repos.pricing.listConfigs`/`readForYear`); `auditPriceBasis` partitions each student's tuition rows per attributed year (the INV-18a `attributeInstallmentAcademicYear` — no second attribution implementation); the per-year basis resolver prefers the year's OWN config, the AUTISTE schedule for the recorded track (`isAutisteTrack` parity — never guessed), and demotes the flat 2026/27 matrix (`school-price-matrix.ts:99-130`) to the documented last resort; the grade AT TIME OF RECORD (`academicHistory.gradeCode` — not the current grade; the fallback documented); every price finding carries the « Base tarifaire » evidence; the card renders the one-line plain-French banner; multi-year finding ids carry the year code (single-year ids byte-stable); FI-only years claim no annual verdict; `coverage.priceBasis` = the per-year census. The t-529 two-era extension delivered (two academic years, two configs, one student spanning both). RED 6 controls → green; t-529 30/30 (+6); t-511 40/40; the UI suite 12/12 (2 banner controls).

### Task 2 — the symmetric FI deviation tolerance (commit a1672dac)

The FI gate's blind ×2 band dead: the dedicated symmetric `fiDeviationRatio` threshold (default 0.3 — above the autiste-fallback margin 27.8 %, below the real error class 38.9 %), firing on `|Δ| > max(tol, expected × ratio)` BOTH ways. RED 3 controls (the 80 % overcharge, the 60 % undercharge, the configurable ratio) → green; t-529 35/35 (+5). The outlier multiplier's annual-tuition semantics preserved.

### Task 3 — the studentByCode duplicate guard (commit 2b7d2cc2)

`buildAuditContext`'s silent LAST-WINS closed: a duplicated code is REMOVED from the resolvable space (ambiguous codes resolve NOBODY); a reg-identity charge referencing an ambiguous code degrades to the honest `unverified` posture naming both holders (never a silent pick — the IMPORT-109 cross-wiring class). RED the ambiguity control → green; t-528 24/24 (+3).

### Task 4 — the « Paiement moyen » population fix (commits e9bc2fcf + da6a30e2)

The 360° payment-history card's mismatched populations closed: ONE paid population (`paidPayments` → `paidTotal` / `paidCount` / `averagePayment`); the « X paiement(s) réel(s) » description counts the paid population. RED (on the unfixed tree, verbatim): the average « 33 333 DA » for the contract's exact 2-paid × 50 000 + 1-pending-30 000 corpus; the description « 3 paiement(s) réel(s) »; the all-pending edge « 2 »; the refunded/cancelled mix « 13 333 DA » — all green after: the NEW `t-613-payment-average-population` suite 5/5. PRESERVED (pinned): the payment-methods summary and the 15-payment list keep the ALL-payments population (each row carries its honest status label); « Total payé »; « Dernier paiement ».

### Task 5 — the analytics locale/formatter unification (commit cdcae94c)

The engine's two locales/two conventions closed: ONE module-scope `dzd` helper delegating to the canonical `formatDzdPlain` (NaN-safe by inheritance — the C-27 "unguarded dzd()" residual closed) + the family's §15.3 scrub (NBSP/NNBSP → plain spaces); the raw fr-FR créance reason call and the presets' local fr-DZ helper both retired. RED (stash round-trip, verbatim): « Créance 365\u202f000 DA » (the U+202F leak — the §15.29/BUG-057 class); « Créances Critiques (≥ NaN DA) »; the raw locale call failing the source pin — all green after: the NEW `t-613-analytics-locale-unification` suite 7/7 (the scrubbed reason line, the NaN edge, the preserved preset title + derivation values, the no-raw-locale-call pins on the engine + console, the 2020..2035 sentinel pair verified-unified and pinned). t-e45's pinned-output comparison re-pinned with the why annotated (the pinned bytes changed from the U+202F grouping to a plain space — the fix's exact intent; the derivation values unchanged). The « DA » suffix convention PRESERVED (a labeling decision — the DZD-vs-DA owner question registered in unknowns.md).

## 4. The verification lane (the closeout run's measurements)

| Gate | Result |
|---|---|
| Renderer tsc / Electron tsc | 0 / 0 |
| Full battery (5 chunks: domain 1225 · infrastructure 1600 · features 1066 · ui/app/core/shared/rbac 388 · cross-platform/integration/performance/security/ai 1996 + 5 skips) | **399 files (398 passed / 1 skipped), 6275 passed / 0 failed / 5 existing live skips** |
| Baseline attribution | S69 6247 + tasks 1-3 **+16** + tasks 4-5 **+12** — the tasks 1-3 delta measured precisely (the worktree run of their four touched files at f0c8511e: 95 → 111 tests) |
| Layer-2 financial equivalence | GREEN baseline-identical (810/0/10 · 774/0/10/36 · 784/820 · 820/820, canonical 319/319) |
| `vite build` | 23.68 s |
| Targeted eslint | 0 errors (both new suites warning-free; the pre-existing warning baselines unchanged) |
| `check:migrations` | +0 (the chain unchanged at 11 files) |

## 5. Honest limits (TESTED, not VERIFIED, per definition-of-done)

- No packaged Windows .exe execution and no rendered Chromium matrix this session (the standing owner-gated residual for the whole §16 lane).
- Migrations 0006–0011 remain locally-verified only (the owner's OPS-015 apply window — unchanged).
- No Website battery rerun (no shared contract changed; the §16.2.5 surfaces are desktop-only).
- The DZD-vs-DA suffix question is registered (unknowns.md), not decided — the split stands while the owner rules.

## 6. Discoveries persisted

- The PersonNavigationProvider eagerly mounts the two global master drawers (their repository hooks run with `open=false`) — test harnesses must stub them or provide the full composite (recorded in the task-4 suite's header + the change-log).
- A source-scan pin asserting "NO raw locale call" must coexist with doc comments that do not NAME the retired call (the strictest form wins — recorded in the task-5 suite).
- t-e45's pinned-output comparison holds the créance reason's formatting bytes and must be re-pinned whenever the money-string convention changes (done, why annotated).

## 7. Commits (all pushed to origin/main immediately after their green gates)

`428dc092` (registration) → `9598ed73` (task 1) → `a1672dac` (task 2) → `2b7d2cc2` (task 3) → `e9bc2fcf` (task 4) → `cdcae94c` (task 5) → `da6a30e2` (the new-suite lint polish) → the docs closeout (this report + the registry flips + the baseline move + next-task/SESSION-STATE + the handoff + the SESSION_LOG row).

## 8. Next (the Session-71 queue head)

The §16 remainder, in order: (1) T-612's year threading of check 7bis (the ACTIVE-config FI-payment compliance lane onto the per-year basis) + the truncated reads + the dual-reconciler unification; (2) T-613's inspector/console remainder (the subscription dedup, the light theme, the targeted on-open fetches); (3) the four G-DETECT acceptance gates. The owner-gated window: apply 0006–0011 together on gvuvibcsfjhwcjikgxql + the packaged passes; the owner decisions in unknowns.md (the 0001 teacher grants; the DZD-vs-DA suffix).
