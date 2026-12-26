# Replay after the database commits and the workstation stops

This check exercises the Desktop sync service, default batch dispatcher, real Chromium IndexedDB and the migrated `sync_apply_batch` SQL function. It uses synthetic workbook-backed parent inserts. The test supplies the current identity and online status and replaces the network transport with a local pipe. A separate Node process keeps a disposable PGlite database alive while the browser restarts.

## Run from the repository root

Use Linux with PID file descriptor support, Node 22 or newer, the Desktop lockfile dependencies, Python 3.11 or newer, Playwright 1.51 and its Chromium browser. The script accepts an explicit Chromium executable with `--chromium`. Use a disposable environment with networking disabled. After installing dependencies, the isolated command on a machine with user namespaces enabled is

```bash
unshare -Urn python3 docs/recovery/evidence/session-116/queue-restart.py --stations 5
```

Use three to five stations. Each station gets its own temporary user data directory. The test stops only the Chromium child whose recorded process and profile match that directory. It never opens an existing profile or reads school workbooks. No hosted configuration or credentials are required.

## Assertions

1. Start with a new profile. Queue 51 synthetic workbook changes offline, sign out, close the browser and reopen it under another account. Repeat with the owner in another school. Neither session may list, clear or push the original work.
2. Return as the owner. Commit the first 50 changes to the SQL database. Withhold the reply and kill that browser. SQL stays running.
3. Reopen the profile. All 51 local rows must still be pending. Compare the first 50 wire payloads to the original request, replay them and verify the SQL counts do not increase. Deliver the reply. Only one new change may follow.
4. Restart again. All 51 rows must be acknowledged and another sync must send nothing. Check cumulative counts for both the queue and the families table after each database call.

Session 116 ran this five-profile drill twice on the final harness. Each run ended with 255 unique families and 255 acknowledged rows. An earlier prototype stalled on the fourth profile. The final harness bounds browser startup and SQL waits, reports each interruption and disables GPU acceleration. These sequential profiles exercise the lost-reply boundary. They do not prove simultaneous physical PC operation, real offline authentication, payment posting or recovery of an encrypted outbox from a different device.
