# El-Imtiyaz desktop and database

Start with the [system map](architecture/system-map.md) and [source of truth](architecture/source-of-truth.md). The [release checklist](recovery/RELEASE-GATES.md) and [acceptance matrix](recovery/REMAINING-TASKS.md) track what remains before production.

## Find the code

| Path from the repository root | Purpose |
| --- | --- |
| `elimtiyaz-desktop/src/` | React app, business rules, storage and synchronization |
| `elimtiyaz-desktop/electron/` | Windows process, preload and connection settings |
| `elimtiyaz-desktop/supabase/` | Active migrations and Edge Functions |
| `elimtiyaz-desktop/scripts/` | Packaging, Excel database builder and local checks |
| `elimtiyaz-desktop/src/tests/` and `elimtiyaz-desktop/src/tests/equivalence/` | Application tests and financial equivalence |
| `scripts/ci/` and `.github/workflows/` | Integration and packaged desktop checks |
| `tools/similarity-audit/` | [Code similarity analysis](testing/similarity-audit.md) |

## Work locally

From the repository root, use the desktop package lock and run the checks locally.

```sh
cd elimtiyaz-desktop
npm ci
npm run typecheck
npm run check:migrations
node scripts/schema-test/t661-finance-permissions.mjs
```

- [Local PostgreSQL testing](testing/local-postgres.md) and [testing strategy](testing/strategy.md)
- [Excel database creation](recovery/excel-first-build.md) and [Windows offline operations](recovery/windows-hors-ligne.md)
- [Financial rules](domain/financial-rules.md), [identity rules](domain/identity-rules.md) and [academic rules](domain/academic-rules.md)
- [Architecture decisions](decisions/), [credentials](operations/credentials.md) and [agent instructions](recovery/AGENT-START.md)

## Share code for review

Exclude `Excel/` and inspect fixtures for personal data before sharing. Never include local environment files, credentials, backups or database exports. Use the source folders above and select only the guides relevant to the review.

Fresh databases use the consolidated baseline and all later SQL files under `supabase/migrations/`. For an existing database on this chain, verify its migration history and apply only pending files. The 152 SQL files in `migrations_archive/` are inputs to historical regression tests. Never apply them before the consolidated baseline. The former 9000 bootstrap is obsolete. Deploy the Edge Functions under `supabase/functions/` separately. Exclude it from routine reviews. The Excel builder imports `src/tests/_helpers/local-pg-repos.ts`, so keep that helper when reviewing imports.

## Earlier records

The [previous repository tree](https://github.com/Vtheonly/AgentGithubUplaod/tree/1160780ddbde00b8672928ed8594c1be74ffb7ef) preserves past audits, session logs, task registries, release bundles and retired scripts. Historical paths in older decisions and the operating manual refer to that tree. Use the current release checklist for operational decisions.
