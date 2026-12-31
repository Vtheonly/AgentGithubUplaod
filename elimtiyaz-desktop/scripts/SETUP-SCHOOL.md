# Start a fresh El-Imtiyaz school on Ubuntu

This tool installs the repository schema and reference data into one active, empty Supabase project. It does not restore other projects, migrate existing school records or accounts, deploy Edge Functions or change website configuration. Keep all old projects and backups. A fresh school will not contain your previous students or payments.

Use a project whose owner and billing status you have checked. An organization URL is not a database. Open the project and select **Connect → Session pooler** on port 5432. Use just the 20-letter suffix of the username after `postgres.` and just the hostname. The hidden password prompt expects the database password. Never paste a connection string or an account token. The setup tool trusts the [Supabase production root](https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt) for PostgreSQL connections alongside the normal Node roots. It verifies the hostname and certificate chain. A certificate failure occurs before password validation. Check your system clock and host if it persists. Do not disable TLS verification.

For repeat attempts, append the project reference and host to either check or setup, for example `bash scripts/school.sh check PROJECT_REF POOLER_HOST`. Enter the database password only at the hidden prompt. A successful check confirms database login without installing anything.

Run from `elimtiyaz-desktop` with dependencies installed. Close other desktop instances first.

```bash
bash scripts/school.sh check
bash scripts/school.sh setup
```

1. **Check** reads counts and routine identifiers. A fresh destination should have zero relations, users, buckets and migrations. The installer preserves the active Supabase automatic RLS event trigger when detected. Any other non-extension public routine blocks installation and appears in `routineDetails`. If occupied, stop. The tool does not reset it.
2. **Setup** verifies the project's publishable key from Settings → API Keys against Auth. Retype the project reference to approve installation. The tool applies the numbered SQL files in a transaction, checks RLS and records migration history. It skips unused pgjwt and on PostgreSQL 15–17 omits only duplicate PG18 named NOT NULL constraints with verified inline equivalents.
3. Wait for **Schema committed**. In the same project open Authentication → Users → Add user → Create new user. Create your own account, with a strong unique password and Auto Confirm User enabled. Copy its User UID and email into the terminal. Confirm only your own account. The first administrator step requires exactly one confirmed identity, the matching pending profile, no role assignments and an unused setup marker. It checks role and permissions under the authenticated database role before committing.
4. Run the exact start command printed at the end. It selects a separate Linux configuration directory per project. Keep using that command for this school. Ordinary `npm run electron:dev` still uses the original profile. Sign in with the new email and application password.
5. Verify the new school and import only the intended dataset once. Before production use, validate the hosted Data API grants, backups, functions, secrets, quotas and connected clients. See the recovery documentation for separate data transfer procedures.

If interrupted after committing the schema, rerun setup for the same project. It recognizes its own installation. Do not create another Auth user. If connectivity drops during commit, run check first. No project references or credentials are committed by this wizard. The isolated profile stores only the project URL and public key.

Local regression test without Supabase credentials:

```bash
node scripts/schema-test/setup-school-db.mjs
```

## Optional four-account test setup

After "Schema committed", before adding any Auth users, press Ctrl+C and run
`bash scripts/school.sh accounts PROJECT_REF POOLER_HOST`. This replaces the manual UID step for a new test installation only. Use a newly created, temporary secret key from the selected project's API Keys page. Retire exposed keys first. Enter the database password, temporary secret and four login pairs at the hidden terminal prompts. Paste a single line in the form `email / password | email / password | email / password | email / password`. Use the school administrator first, then three workers at the same school domain. Choose fresh, distinct passwords at least 12 characters long. Enter the publishable key separately. Review the addresses and roles before typing ADMIN.

The script uses Supabase Auth Admin to create confirmed identities and the existing account approval function to grant the roles. An interruption can leave a pending user. Rerun the command on the same project with the same list. It skips verified accounts, never resets passwords and refuses unrelated accounts. Revoke the temporary secret key after success. Only the publishable key goes into the desktop profile. Use the printed start command. No personnel records, payroll or previous data are imported. Remove or secure test accounts before loading real data.

Local synthetic test (no API keys required): `node scripts/schema-test/setup-school-db.mjs --accounts`.
