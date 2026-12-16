"""Session 107 — read-only map of where each REMISE (J) cell is consumed.

Emits coordinates, formulas and amounts only — never family identities.
Complements session-105/check-reductions.py (which pins the syntax census).

Findings pinned at 2026-12-16 against Excel/2027-2026.xlsx, sheet
ETAT 20262027:

  L-formula convention: 1100 rows subtract their OWN J; exactly 2 rows
  carry cross-row references (708 -> J709, 973 -> J974).

  Family rows 708/709: J708 empty, J709 = 5000.
    L708 = =330000-J709   (325000)
    L709 = =265000-J709   (260000)
    J709 is subtracted from BOTH children's annual quotes.

  Family rows 973/974: J973 = 5000, J974 = 5000.
    L973 = =285000+52000-J974 (332000)
    L974 = =285000+52000-J974 (332000)
    Only J974 is subtracted (from both quotes); J973 is consumed by no L
    formula at all — it only appears in row 973's CREANCE SEPT formula
    (r973c40 = S973+J973+N973-106000+W973-30000).

  No JUSTIFICATION (K) is recorded on any of the four rows.
"""
from openpyxl import load_workbook
from openpyxl.formula import Tokenizer
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[4]
SHEET = "ETAT 20262027"


def consumers(path):
    formulas = load_workbook(path, read_only=True)
    cached = load_workbook(path, data_only=True, read_only=True)
    try:
        fvals = list(formulas[SHEET].values)
        dvals = list(cached[SHEET].values)
        by_cell = {}
        own, cross = 0, 0
        for row, cells in enumerate(fvals, 1):
            if row == 1:
                continue
            f = cells[11]
            if not isinstance(f, str) or not f.startswith("="):
                continue
            refs = [int(m.group(1))
                    for tok in Tokenizer(f).items
                    for m in [re.fullmatch(r"\$?J\$?(\d+)", tok.value, re.I)] if m]
            if not refs:
                continue
            if all(r == row for r in refs):
                own += 1
            else:
                cross += 1
            for r in refs:
                by_cell.setdefault(r, []).append((row, f))
        return own, cross, by_cell, dvals
    finally:
        formulas.close()
        cached.close()


if __name__ == "__main__":
    own, cross, by_cell, dvals = consumers(ROOT / "Excel" / "2027-2026.xlsx")
    print("own-row L subtractions:", own)
    print("cross-row L subtractions:", cross)
    for j in (708, 709, 973, 974):
        print(f"J{j} value={dvals[j-1][9]!r} consumed by:", by_cell.get(j, []))
