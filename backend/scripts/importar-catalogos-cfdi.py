"""Offline, reproducible SAT catalog extraction. Requires xlrd (not a runtime dependency).
Usage: python importar-catalogos-cfdi.py input.xls YYYY-MM-DD output.json source_url
Review the diff and source hash before deploying a new catalog.
"""
import datetime
import hashlib
import json
import pathlib
import sys
from urllib.parse import urlparse
import xlrd

source, as_of, destination, source_url = sys.argv[1:]
assert urlparse(source_url).hostname in ('omawww.sat.gob.mx', 'www.sat.gob.mx', 'wwwmat.sat.gob.mx'), 'Use an official SAT source URL'
day = datetime.date.fromisoformat(as_of)
book = xlrd.open_workbook(source, on_demand=True)


def code(value, width=0):
    return (str(int(value)) if isinstance(value, float) else str(value).strip()).zfill(width)


def date(value):
    return xlrd.xldate_as_datetime(value, book.datemode).date() if isinstance(value, float) else None


def active(row, start, end):
    return (not date(row[start]) or date(row[start]) <= day) and (not date(row[end]) or date(row[end]) >= day)


def rows(name, offset):
    sheet = book.sheet_by_name(name)
    return (sheet.row_values(i) for i in range(offset, sheet.nrows) if sheet.cell_value(i, 0) != '')


catalog = {
    'version': 'CFDI-4.0', 'as_of': as_of,
    'source': source_url,
    'sha256': hashlib.sha256(pathlib.Path(source).read_bytes()).hexdigest(),
    'regimes': {code(r[0]): {'label': r[1], 'physical': r[2] != 'No', 'legal': r[3] != 'No'}
                for r in rows('c_RegimenFiscal', 6) if active(r, 4, 5)},
    'uses': {code(r[0]): {'label': r[1], 'physical': r[2] != 'No', 'legal': r[3] != 'No',
                         'regimes': [v.strip() for v in str(r[6]).split(',')]}
             for r in rows('c_UsoCFDI', 6) if active(r, 4, 5)},
    'payment_forms': {code(r[0], 2): r[1] for r in rows('c_FormaPago', 6) if active(r, 12, 13)},
    'products': {code(r[0], 8): [r[1], r[4]] for r in rows('c_ClaveProdServ', 5) if active(r, 5, 6)},
    'units': {code(r[0]): r[1] for r in rows('c_ClaveUnidad', 6) if active(r, 4, 5)},
    'postal_codes': sorted({code(r[0], 5) for part in [1, 2]
                           for r in rows(f'c_CodigoPostal_Parte_{part}', 7) if active(r, 5, 6)}),
}
assert len(catalog['products']) > 40000 and len(catalog['postal_codes']) > 20000
target = pathlib.Path(destination)
target.parent.mkdir(parents=True, exist_ok=True)
target.write_text(json.dumps(catalog, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
print(json.dumps({'sha256': catalog['sha256'], 'products': len(catalog['products']), 'postal_codes': len(catalog['postal_codes'])}))
