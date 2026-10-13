import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

const source = '/Users/tata/Downloads/2026-IMG设计需求池管理与状态跟踪.xlsx';
const outputDir = '/private/tmp/design-source-inspect';
await fs.mkdir(outputDir, { recursive: true });
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
const sheets = await workbook.inspect({ kind: 'sheet', include: 'id,name', maxChars: 12000 });
const overview = await workbook.inspect({
  kind: 'workbook,sheet,table',
  maxChars: 20000,
  tableMaxRows: 12,
  tableMaxCols: 24,
  tableMaxCellChars: 120,
});
console.log('SHEETS');
console.log(sheets.ndjson);
console.log('OVERVIEW');
console.log(overview.ndjson);

for (const sheetName of ['设计需求池', '下拉选项']) {
  try {
    const table = await workbook.inspect({
      kind: 'table',
      sheetId: sheetName,
      range: sheetName === '设计需求池' ? 'A1:Z40' : 'A1:Z80',
      include: 'values,formulas',
      tableMaxRows: 80,
      tableMaxCols: 26,
      maxChars: 30000,
    });
    console.log(`TABLE:${sheetName}`);
    console.log(table.ndjson);
    const preview = await workbook.render({ sheetName, autoCrop: 'all', scale: 1, format: 'png' });
    await fs.writeFile(`${outputDir}/${sheetName}.png`, new Uint8Array(await preview.arrayBuffer()));
  } catch (error) {
    console.log(`SHEET_ERROR:${sheetName}:${error.message}`);
  }
}
