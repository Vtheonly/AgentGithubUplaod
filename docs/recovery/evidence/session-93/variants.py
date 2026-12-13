"""Build disposable ETAT test copies, never edit originals or commit output.
Run with Python + lxml and a new private output directory outside this repository.
"""
import copy
import hashlib
from pathlib import Path
import re
import sys
from zipfile import ZipFile
from lxml import etree as xml

root = Path(__file__).resolve().parents[4]
target = Path(sys.argv[1]).resolve()
if target.is_relative_to(root):
    raise ValueError("Keep student records outside the repository")
target.mkdir(mode=0o700, exist_ok=False)
sheet = 'xl/worksheets/sheet1.xml'
ns = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'


def cell(row, col):
    return row.find(f"{ns}c[@r='{col}{row.get('r')}']")


def assign(row, col, value):
    c = cell(row, col)
    for child in list(c):
        c.remove(child)
    if isinstance(value, str):
        c.set("t", "inlineStr")
        xml.SubElement(xml.SubElement(c, ns+'is'), ns+'t').text = value
    elif value is not None:
        c.set('t', 'n')
        xml.SubElement(c, ns+'v').text = str(value)


def move(row, number):
    # Keep references local on copied rows. Source calculations are never recalculated here.
    old = row.get('r')
    row.set('r', str(number))
    for c in row.findall(ns+'c'):
        c.set('r', re.sub(r'\d+$', str(number), c.get('r')))
        f = c.find(ns+'f')
        if f is not None and f.text:
            f.text = re.sub(r'(?<=[A-Z])'+old+r'\b', str(number), f.text)
    return row


for name, file in [('expanded', root/'Excel/2027-2026.xlsx'),
                   ('legacy', root/'Excel/Suivis clients  2026_2027.xlsx')]:
    directory = target/name
    directory.mkdir()
    original = file.read_bytes()
    (directory/'repeat.xlsx').write_bytes(original)
    (directory/'truncated.xlsx').write_bytes(original[:800])
    (directory/'unsupported.xls').write_bytes(b'unsupported')
    with ZipFile(file) as source:
        for case in ('changed', 'removed', 'reordered', 'duplicate', 'conflict', 'added',
                     'overlap', 'missing', 'invalid', 'header', 'older-year', 'additional'):
            tree = xml.fromstring(source.read(sheet))
            rows = tree.find(ns+'sheetData')
            a, b = rows[1], rows[2]
            assert a.get('r') == '2' and b.get('r') == '3'
            if case == 'changed':
                assign(a, 'S', int(float(cell(a, 'S').findtext(ns+'v'))) + 100)
            elif case == 'removed':
                rows.remove(b)
            elif case == 'reordered':
                # Keep the shared formula anchor on row 2 before its dependent rows.
                a, b = rows[2], rows[3]
                rows.remove(a)
                rows.remove(b)
                rows.insert(2, move(b, 3))
                rows.insert(3, move(a, 4))
            elif case in ('duplicate', 'added', 'conflict', 'overlap'):
                new = move(copy.deepcopy(a), int(rows[-1].get('r')) + 1)
                rows.append(new)
                if case == 'conflict':
                    assign(new, 'S', 12345)
                elif case in ('added', 'overlap'):
                    for key, value in [('D','0555000999'),('E','TEST FAMILLE'),('F','TEST ELEVE')]:
                        assign(new, key, value)
                    if case == 'overlap':
                        for row in list(rows)[4:-1]:
                            rows.remove(row)
            elif case == 'missing':
                assign(a, 'F', None)
            elif case == 'invalid':
                assign(a, 'S', 'invalide')
            elif case == 'header':
                assign(rows[0], 'S', 'MOVED')
            elif case == 'additional':
                col = next(k for k in ['T','U','W','X','Y'] if cell(a,k) is not None and not float(cell(a,k).findtext(ns+'v') or 0))
                assign(a, col, 400)
            with ZipFile(directory/(case+'.xlsx'), 'w') as out:
                for part in source.infolist():
                    data = source.read(part)
                    if part.filename == sheet and case != 'older-year':
                        data = xml.tostring(tree, encoding='UTF-8', xml_declaration=True, standalone=True)
                    if part.filename == 'xl/workbook.xml' and case == 'older-year':
                        assert b'ETAT 20262027' in data
                        data = data.replace(b'ETAT 20262027',b'ETAT 20252026')
                    out.writestr(copy.copy(part), data)
    assert file.read_bytes() == original
    print(name, len(list(directory.iterdir())), hashlib.sha256(original).hexdigest())
