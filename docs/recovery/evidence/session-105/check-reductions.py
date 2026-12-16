"""Read-only ETAT discount audit. Emit coordinates and counts, never identities.

Run alongside session-92/check-workbooks.py for the original 2026–27 pair.
Direct subtraction is a syntax observation, not proof of an agreed tariff.
"""
from collections import Counter
from pathlib import Path
import re

from openpyxl import load_workbook
from openpyxl.formula import Tokenizer


ROOT = Path(__file__).resolve().parents[4]


def inspect(path):
    formulas = load_workbook(path, read_only=True)
    cached = load_workbook(path, data_only=True, read_only=True)
    try:
        sheet = "ETAT 20262027"
        data = list(cached[sheet].values)
        counts = Counter()
        links = []
        for row, cells in enumerate(formulas[sheet].values, 1):
            if row == 1 or not str(data[row - 1][5] or "").strip():
                continue
            discount = data[row - 1][9]
            formula = cells[11]
            positive = isinstance(discount, (int, float)) and discount > 0
            if not isinstance(formula, str) or not formula.startswith("="):
                if positive:
                    counts["literal_or_missing"] += 1
                continue
            direct = False
            previous = None
            for token in Tokenizer(formula).items:
                if token.type == "WHITE-SPACE":
                    continue
                match = re.fullmatch(r"\$?J\$?(\d+)", token.value, re.I)
                if token.subtype == "RANGE" and match:
                    target = int(match[1])
                    if target != row:
                        links.append((row, target, discount == data[target - 1][9]))
                    elif previous == "-":
                        direct = True
                previous = token.value
            if positive:
                counts["direct" if direct else "other_formula"] += 1
        return (counts["direct"], counts["other_formula"], counts["literal_or_missing"]), links
    finally:
        formulas.close()
        cached.close()


if __name__ == "__main__":
    for name, expected in [
        ("2027-2026.xlsx", ((791, 7, 6), [(708, 709, False), (973, 974, True)])),
        ("Suivis clients  2026_2027.xlsx", ((315, 2, 2), [])),
    ]:
        result = inspect(ROOT / "Excel" / name)
        print(name, "positive J by syntax and cross-row J references", result)
        if result != expected:
            raise ValueError("Reinspect changed annual formulas before accepting a new baseline")
