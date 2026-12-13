"""Compare the real ETAT exports with cached Excel values, without printing names."""
import csv
from decimal import Decimal, InvalidOperation
import json
from pathlib import Path

import openpyxl

root = Path(__file__).resolve().parents[4]
baseline = root / 'docs/recovery/evidence/session-83/workbook-csv.json'


def amount(value):
    try:
        text = str(value).replace(' ', '').replace('\xa0', '').replace('\u202f', '').replace(',', '.')
        return Decimal(text).quantize(Decimal('0.01'))
    except InvalidOperation:
        return None


def named_rows(table):
    return [i for i, row in enumerate(table) if i and len(row) > 5 and str(row[5] or '').strip()]


for pair in json.loads(baseline.read_text())['pairs']:
    workbook = root / pair['workbook']
    export, = (root / 'Excel').glob(f'*/{workbook.stem}-ETAT*.csv')
    with export.open(encoding='utf-8-sig', newline='') as stream:
        csv_rows = list(csv.reader(stream))
    book = openpyxl.load_workbook(workbook, read_only=True, data_only=True)
    try:
        xlsx_rows = list(book['ETAT 20262027'].values)
    finally:
        book.close()
    indices = named_rows(xlsx_rows)
    if not indices or indices != named_rows(csv_rows):
        raise ValueError(f'{workbook.name} row selection changed')
    cells = 0
    headers = [v.strip() for v in csv_rows[0]]
    for column, reference in pair['columns'].items():
        j = headers.index(column)
        xlsx, exported = [
            {i: value for i in indices if (value := amount(rows[i][j])) is not None}
            for rows in (xlsx_rows, csv_rows)
        ]
        if xlsx != exported or sum(xlsx.values()) != Decimal(str(reference['xlsx']['sumDzd'])):
            raise ValueError(f'{workbook.name} mismatch in {column}')
        cells += len(xlsx)
    print(workbook.name, len(indices), 'named rows', cells, 'numeric cells', len(pair['columns']), 'totals')
