# Terminology inventory, session 92

Consult [the French terminology guide](../../../architecture/terminology.md) for the actual decisions. [terminology.tsv](terminology.tsv) is a search index, not a count of defects. Each row identifies one tracked file. For example, `tranche=5@72` means five occurrences of that exact token, the first on line 72. File paths are relative to the corresponding repository. The index contains no row values or source excerpts.

## Reproduce

Run from the hub root with both histories available. The comparison uses the last application commits, before the documentation commit that added the scanner.

```sh
python scripts/terminology-scan.py ../elimtiyaz-website ee86cdf 6d22754 > /tmp/terms-before.tsv
python scripts/terminology-scan.py ../elimtiyaz-website c3bfefd bef591c > /tmp/terms-after.tsv
cmp /tmp/terms-after.tsv docs/recovery/evidence/session-92/terminology.tsv
```

Omit both revisions to check the tracked working trees. The scanner splits camel case and separators and indexes French and English tokens with simple plurals and selected Arabic forms. It includes code, comments and identifiers, so results require contextual review. It does not infer meaning from isolated words, perform stemming, or run OCR on binaries. Markdown history, credentials, lockfiles, raw workbooks, CSVs and archived packages are outside the source vocabulary count. The financial source comparison is separate.

| Files scanned | Desktop and hub | Website | Total |
| --- | ---: | ---: | ---: |
| Presentation and dictionaries | 288 | 64 | 352 |
| Source logic, including domain and infrastructure | 430 | 52 | 482 |
| SQL | 242 | 0 | 242 |
| Tests | 428 | 64 | 492 |
| Translation tooling and generated sources | 14 | 0 | 14 |
| Other scripts, data and configuration | 775 | 15 | 790 |
| Total | 2,177 | 195 | 2,372 |

2,279 files matched at least one term. The presentation category includes 339 matching files. A TypeScript module can produce visible text outside that category. Review domain descriptions, RBAC labels and PDF generators as well as components.

## Presentation token counts

| Exact tokens, combined where indicated | Before | After |
| --- | ---: | ---: |
| créance, créances | 85 | 14 |
| encours | 53 | 1 |
| dette, dettes | 102 | 21 |
| encaisser | 37 | 3 |
| encaissement | 28 | 21 |
| foyer, foyers | 28 | 0 |
| étudiant | 1 | 0 |

Residual hits include comments, import headers, the name of an Excel sheet, help text and banking events. For example, a cheque clearance date is a real banking event. The three remaining exact `encaisser` hits are comments. Do not use zero as a release target.

## Where the same word crosses layers

The counts below are files matching each exact singular token after the edits. Identifiers count. Plurals are indexed separately.

| Token | Presentation | Logic | SQL | What to check |
| --- | ---: | ---: | ---: | --- |
| payment | 87 | 181 | 94 | Transaction, method, status or payment date |
| debt | 56 | 84 | 39 | Historical identifier, aging record or account |
| outstanding | 34 | 62 | 33 | Signed balance versus positive amount payable |
| overdue | 35 | 75 | 35 | Due date, overdue amount or status |
| tranche | 45 | 91 | 52 | Named installment versus an age band |
| installment | 38 | 106 | 59 | Scheduled charge and remaining coverage |
| family | 71 | 95 | 48 | Account scope versus an individual |
| student | 116 | 215 | 144 | Pupil identity and enrollment scope |
| registration | 29 | 64 | 126 | Fee, application, or enrollment |
| grade | 59 | 123 | 67 | Academic result versus school level |
| absence | 21 | 39 | 12 | Attendance versus missing information |
| assignment | 19 | 45 | 18 | Homework, staff assignment or role |
| alert | 102 | 31 | 13 | Notification versus a UI icon or warning |
| validation | 40 | 107 | 21 | Input check versus approval |

## Changes that require separate review

- Stored enum values, RPC arguments and workbook column names remain compatible. The index also contains historical migrations. Do not rewrite them to improve UI vocabulary.
- Keep input aliases for staff searches and import recognition. Customer-facing text generated dynamically by data, AI, or tenant templates needs a separate review of those inputs.
- The same named account can have different ledger and installment totals. Use the family account, the list of open tranches and the source document to establish the cause. The two views now expose their basis. Their difference alone is insufficient evidence for a write.
- For remaining nonfinancial areas, start with the guide’s distinctions between grade and level, registration and admission, attendance and lateness. Check actual permissions, scope and aggregations before merging any tabs.

## Workbook check

Run `python docs/recovery/evidence/session-92/check-workbooks.py` with openpyxl. It compares cached ETAT values on named rows at matching positions against the CSV and the session 83 sums. It reads both workbooks, never recalculates formulas or writes records, and prints only aggregate counts. See the [session report](../../../../Investigation%20Archive/Session%20Reports/session-92-report.md) for the separate SQL and browser runs.
