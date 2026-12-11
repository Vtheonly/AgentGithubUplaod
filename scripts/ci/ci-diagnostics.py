"""Only fixed diagnostic labels, known migration filenames and SQLSTATEs in public logs."""
import re
import sys

data = open(sys.argv[1], encoding="utf-8", errors="replace").read()
patterns = {
    "storage exhausted": r"no space left on device",
    "Google Fonts fetch failure": r"failed to (?:fetch|download).*?(?:font|Inter|JetBrains|Noto)|next/font.*error|fonts\.(?:googleapis|gstatic)\.com",
    "network resolution failure": r"ENOTFOUND|EAI_AGAIN|could not resolve|temporary failure in name resolution",
    "network connection failure": r"ECONNREFUSED|network is unreachable|connection refused",
    "registry rate limit": r"toomanyrequests|too many requests|rate.limit",
    "SQL syntax error": r"syntax error at or near|SQLSTATE\s*42601",
    "SQL extension unavailable": r"extension .*?(?:is not available|does not exist)|could not open extension control file",
    "SQL missing relation": r"relation .*? does not exist|SQLSTATE\s*42P01",
    "SQL permission failure": r"permission denied|SQLSTATE\s*42501",
    "SQL duplicate object": r"already exists|SQLSTATE\s*42710",
    "container health failure": r"unhealthy|health check failed|failed health check",
    "port already in use": r"address already in use|port is already allocated",
    "image pull failure": r"failed to pull|manifest unknown|pull access denied",
    "Next.js compilation failure": r"failed to compile|build error occurred|turbopack build failed",
}
found = False
for name, pattern in patterns.items():
    if re.search(pattern, data, re.I):
        print("Diagnostic category:", name)
        found = True
for code in sorted(set(re.findall(r"(?:SQLSTATE[:\s]+|ERROR:\s+)([0-9A-Z]{5})\b", data))):
    if any(c.isdigit() for c in code):
        print("SQLSTATE:", code)
# Restrict to known canonical migration basenames; never emit arbitrary SQL.
for name in sorted(set(re.findall(r"\b00(?:0[1-9]|1[0-3])_[a-z0-9_]+\.sql\b", data))):
    print("Migration mentioned:", name)
if not found:
    print("Diagnostic category: unclassified failure (raw log withheld)")
