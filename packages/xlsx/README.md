# @anyconv/xlsx

XLSX (SpreadsheetML) reader and writer for **anyconv** — pure TypeScript, zero dependencies.

## Install

```bash
npm i @anyconv/xlsx
```

## Use

```ts
import { readXlsx, writeXlsx } from '@anyconv/xlsx'

// multi-sheet, array or objects
const xlsx = writeXlsx(
  [
    { name: 'Sales', rows: [['Region','Sales'], ['North', 120]] },
    { name: 'Meta', rows: [['k','v'], ['source','csv']] },
  ],
  { sheetName: 'Sales' } // or sheetNames: ['A','B']
)

const sheets = readXlsx(xlsxBytes) // -> SheetData[]
```

**New in 0.1.1:** `writeXlsx` accepts `SheetData[]`, `unknown[][]` or `Record[]` via the umbrella, plus `sheets` / `sheetNames` options for multi-sheet workbooks.

## Docs

Part of [anyconv](https://github.com/anyconv/anyconv#readme).

## License

MIT
