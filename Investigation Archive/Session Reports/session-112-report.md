# Session 112 · 24 December 2026 · T-661 / T-619

Desktop 5fd9ebd. Three reproductions failed before the fix. Failed comparisons had allowed blind updates. A restricted batch triggered immediate per-entry retries. Conflict read errors now stop the current drain. A recognized restriction leaves unsent entries pending without charging the normal failure budget. The in-process timer pauses automatic queue attempts for 15 minutes. Manual sync can retry earlier. This covers queue pushes, without extending to every repository read or login. A persistently failing comparison can delay the rest of the queue.

Seven focused suites passed 116 tests, including quota pause, manual recovery, rechecking conflicting edits, and normal batch fallback. Desktop type checking passed. Changed-file ESLint reported 17 warnings and zero errors. Tests used a simulated backend and in-memory queue. No new workbook, live project, packaged client or physical multi-PC verification. No pricing, schema or website changes.

The Electron profile contract retires both older project references and retains a separate factory target. Actual hosted ownership and availability are unverified. The local Excel rehearsal is separate from installed Desktop storage. See the session 112 handoff before any production decision.
