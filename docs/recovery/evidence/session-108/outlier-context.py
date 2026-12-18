"""T-660. Compare quote formulas without printing pupil identities or contacts.

The same class can have different negotiated terms. A frequent formula
cannot establish a correct price. A name comparison is only a lookup aid.
"""
from collections import Counter
from pathlib import Path
import re
import unicodedata

from openpyxl import load_workbook


def read(path):
    book = load_workbook(path, read_only=True)
    try:
        rows = list(next(sheet for sheet in book if "ETAT" in sheet.title.upper()).values)
        assert rows[0][11].strip().upper() == "DEVIS ANNUEL"
        return rows
    finally:
        book.close()


def name_key(value):
    return "".join(c for c in unicodedata.normalize("NFKD", str(value or "")).casefold() if c.isalpha())


root = Path(__file__).resolve().parents[4] / "Excel"
current = read(root / "2027-2026.xlsx")
earlier = read(root / "Suivis clients  2026_2027.xlsx")
for index, formula, common, expected in [
    (647, "=300000+400000-J647", "=300000-J", 34),
    (954, "=2650000-J954", "=265000-J", 45),
]:
    target = current[index - 1]
    assert target[11] == formula
    key = name_key(target[5])
    assert key and sum(name_key(row[5]) == key for row in current) == 1
    matches = sum(name_key(row[5]) == key for row in earlier)
    peers = [row for row in current if row[7] == target[7]]
    formulas = Counter(re.sub(r"J[0-9]+$", "J", str(row[11])) for row in peers
                       if re.fullmatch(r"=[0-9+]+-J[0-9]+", str(row[11])))
    assert formulas.most_common(1) == [(common, expected)]
    print(f"L{index} · {len(peers)} rows with this class label · {expected} use {common}"
          f" · {matches} normalized name matches in earlier ETAT")
