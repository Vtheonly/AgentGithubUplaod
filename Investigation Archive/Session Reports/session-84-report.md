# Session 84 — Authenticated acceptance preflight blocked

2026-12-11. Remote main heads read directly through the connected GitHub API: hub 4f1d6f3e58ad26440f4d30714c83eb25360bdfa7, Website 6d22754ad805a94450e0e08c7bb1923a818777a7. No raw PAT used. Reviewed the current recovery queue/state, prior handoff, operating manuals (relevant sections), recovery rules, definition of done, registry excerpts and source-of-truth excerpts. No application changes.

## Fresh execution evidence

- `command -v git node npm docker podman supabase psql`: git, Node 22.16.0 and npm present; Docker, Podman, Supabase CLI and psql absent from PATH.
- `df -h / /mnt/data`: 32G overlay, 30G available. This is not a certified Docker image-store capacity.
- `getent hosts github.com`: no result. `GIT_TERMINAL_PROMPT=0 git ls-remote https://github.com/Vtheonly/AgentGithubUplaod HEAD`: fatal: Could not resolve host: github.com.
- `ls -la /mnt/data`: no checkout. No clean-tree or synchronization claim.

TEST-511 remains BLOCKED_INFRASTRUCTURE; T-612/T-613 stay open. No new defect reproduced, no code or registry status promotion, no fresh app/SQL/workbook execution, no remote Supabase traffic, no RLS/schema/financial change. Session 82's 6448/0/5 Desktop, 775 Website, 21/21 PGlite SQL, 25-family parity and 356222800 DZD canonical projection, and Session 83's 22/22 raw source comparisons remain historical evidence only.

## Fresh source inspection / safety notes

The hub desktop package.json exposes typecheck, lint, build, build:electron, unified npm test and check:migrations. Website package.json exposes lint, test and strict Next build. Website src/lib/env.ts explicitly falls back to PUBLIC_CONFIG_DEFAULTS for missing NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY. The canonical desktop supabase/config.toml includes production auth redirect URLs and external Google configuration. These are existing configuration contracts, not newly diagnosed defects. A disposable local configuration must override public backend settings before building either app, use local-only callback settings and test auth credentials, and enforce network isolation even when configuration is accidentally incomplete. Do not modify canonical config/migrations just to start a local stack. Do not use production test accounts or copy the owner's supplied credentials into evidence.

## Next gate

Use the Session 82/83 handoffs with a network-enabled checkout runner and functioning Docker, adequate Docker storage, CLI and actual local stack. Verify clean main trees and local-only configuration before any app execution. Require healthy PostgreSQL/Auth/PostgREST/Storage/Realtime, exercise real staff sign-in and the complete FinancialsPage workbook import/re-import, exact-ID payment drawers and return context, persisted review failure/retry, parent/foreign-tenant isolation and actual Desktop/Website parity. Run full opening/final gates, register any reproduced defect before code, preserve FI exclusion. No speculative cleanup, remote rollout or status promotion. Separate packaged Windows and source-document adjudication remain pending. Rotate exposed privileged credentials outside the repository.
