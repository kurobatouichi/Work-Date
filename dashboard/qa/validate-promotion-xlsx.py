"""Read the browser-downloaded QA workbook independently; never modify it."""
import json
import sys
import zipfile
from pathlib import Path
import xml.etree.ElementTree as ET
import openpyxl
path = Path(sys.argv[1])
with zipfile.ZipFile(path) as archive:
    assert archive.testzip() is None
    for name in archive.namelist():
        ET.fromstring(archive.read(name))
book = openpyxl.load_workbook(path)
names = ['项目概览','内容素材','渠道执行','复盘跟踪','关联结果','AI总结','数据口径']
assert book.sheetnames == names
for sheet in book:
    assert sheet.freeze_panes == 'A2' and sheet.auto_filter.ref
    for row in sheet:
        for cell in row:
            assert cell.data_type != 'f'
sheet = book['渠道执行']
assert sheet['Q2'].value == 6800 and sheet['Q2'].data_type == 'n'
assert sheet['Q3'].value in (None, '')
assert sheet['M3'].value == 0 and sheet['M3'].data_type == 'n'
assert book['复盘跟踪']['H2'].value.startswith('=HYPERLINK')
assert book['复盘跟踪']['H2'].data_type == 's'
assert book['复盘跟踪']['L2'].value == '零字符清洗'
assert book['AI总结'].max_row == 3
assert book['项目概览']['A2'].value == book['渠道执行']['A2'].value == 'P1'
report = dict(xlsxValid=True, ZIP_CRC=True, allXMLValid=True, reader='openpyxl', sheetNames=names,
              numericExposure=6800, zeroPreserved=True, unknownBlank=True, formulaCells=0,
              savedSummaries=2, freezeAndFilters=True, stableIDs=True)
path.with_name('xlsx-validation.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
print(json.dumps(report, ensure_ascii=False))
