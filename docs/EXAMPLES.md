# anyconv Examples

Practical recipes for every conversion path. All examples use the real API â€” copy, paste, run.

## Install

```sh
# Everything (umbrella package â€” recommended starting point)
npm install @anyconv/convert

# Or only what you need (each depends on @anyconv/core)
npm install @anyconv/pdf      # PDF read/write only
npm install @anyconv/docx     # DOCX read/write only
npm install @anyconv/xlsx     # XLSX read/write only
```

The umbrella loads format engines lazily â€” bundlers such as Vite, webpack and Rollup automatically split them into separate chunks, so a browser app only downloads the engines it actually uses.

## The one-liner

```ts
import { convert } from '@anyconv/convert'

const { data, mime, filename } = await convert(pdfBytes, { to: 'docx' })
//    ^? data: Uint8Array   <- fully typed per target format, no casting needed
```

`data` is typed by your target format:

| Target | Type of `data` |
|---|---|
| `'pdf'`, `'docx'`, `'xlsx'` | `Uint8Array` |
| `'html'`, `'md'`, `'txt'`, `'csv'` | `string` |
| `'json'` | parsed value (`unknown`) |

## Node.js

### PDF -> Word

```ts
import { readFileSync, writeFileSync } from 'node:fs'
import { convert } from '@anyconv/convert'

const input = new Uint8Array(readFileSync('report.pdf'))
const { data } = await convert(input, { to: 'docx' })
writeFileSync('report.docx', data)
```

### Word -> PDF (with layout options)

```ts
import { readFileSync, writeFileSync } from 'node:fs'
import { convert } from '@anyconv/convert'

const input = new Uint8Array(readFileSync('report.docx'))
const { data } = await convert(input, {
  to: 'pdf',
  filename: 'report.pdf',
  pdf: {
    pageSize: 'A4',              // or 'Letter'
    orientation: 'portrait',    // or 'landscape'
    margin: 57,                  // points
    fontSize: 11,
    fontFamily: 'helvetica',    // or 'times', 'courier'
  },
})
writeFileSync('report.pdf', data)
```

### Array of records -> Excel

```ts
import { writeFileSync } from 'node:fs'
import { convert } from '@anyconv/convert'

const rows = [
  { name: 'Alice', score: 91, active: true },
  { name: 'Bob', score: 85.5, active: false },
]
const { data } = await convert(rows, { to: 'xlsx', filename: 'scores.xlsx' })
writeFileSync('scores.xlsx', data)
```

Object keys become the header row; values keep their types (numbers stay numbers, booleans stay booleans).

### Excel -> JSON

```ts
import { readFileSync } from 'node:fs'
import { convert } from '@anyconv/convert'

const input = new Uint8Array(readFileSync('scores.xlsx'))
const { data } = await convert(input, { to: 'json' })
console.log(data) // [{ name: 'Alice', score: 91, active: true }, ...]
```

Multi-sheet workbooks produce `{ sheetName: [...], anotherSheet: [...] }`.

### CSV <-> anything

```ts
import { convert } from '@anyconv/convert'

const csvText = 'name,score\nalice,91\nbob,85.5'

// CSV -> Excel
await convert(csvText, { to: 'xlsx' })

// CSV -> JSON (values are coerced: numbers become numbers, "true" becomes true)
const { data } = await convert(csvText, { to: 'json' })

// JSON -> CSV (RFC 4180 quoting handled for you)
const json = JSON.stringify([{ name: 'smith, john', note: 'said "hi"' }])
const result = await convert(json, { to: 'csv' })
// result.data === '"name","note"\r\n"smith, john","say ""hi"""\r\n'
```

Delimiter sniffing supports `,` `;` `\t` and `|`. Override it:

```ts
await convert(semicolonCsv, { to: 'json', csv: { delimiter: ';' } })
```

### HTML -> Markdown -> DOCX

```ts
import { convert } from '@anyconv/convert'

const html = '<h2>Release notes</h2><p>Ship <strong>fast</strong>.</p>'
const md = await convert(html, { to: 'md' }) // string output
console.log(md.data) // '## Release notes\n\nShip **fast**.\n'

const docx = await convert(md.data, { to: 'docx', filename: 'notes.docx' }) // headings/formatting preserved
```

## Browser

No server needed â€” anyconv runs entirely client-side. Files never leave the device.

### File input -> converted download

```ts
import { convert } from '@anyconv/convert'

inputElement.addEventListener('change', async () => {
  const file = inputElement.files[0]
  const bytes = new Uint8Array(await file.arrayBuffer())

  const { data, filename, mime } = await convert(bytes, { to: 'pdf' })

  const url = URL.createObjectURL(new Blob([data], { type: mime }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename // e.g. report.pdf
  anchor.click()
  URL.revokeObjectURL(url)
})
```

### React component

```tsx
import { useState } from 'react'
import { convert } from '@anyconv/convert'
import type { Format } from '@anyconv/convert'

export function Converter({ to }: { to: Format }) {
  const [status, setStatus] = useState('')

  async function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    setStatus('Convertingâ€¦')
    const bytes = new Uint8Array(await file.arrayBuffer())
    const { data, filename, mime } = await convert(bytes, { to })
    const url = URL.createObjectURL(new Blob([data], { type: mime }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.click()
    URL.revokeObjectURL(url)
    setStatus(`Saved ${filename}`)
  }

  return (
    <label>
      Convert to {to}
      <input type="file" onChange={handleChange} />
      <span>{status}</span>
    </label>
  )
}
```

### Express API endpoint

```ts
import express from 'express'
import { convert } from '@anyconv/convert'

const app = express()
app.post('/convert/:to', express.raw({ type: '*/*', limit: '25mb' }), async (req, res) => {
  try {
    const { data, mime, filename } = await convert(req.body, {
      to: req.params.to as 'pdf',
      filename: req.query.filename as string | undefined,
    })
    res.setHeader('Content-Type', mime)
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.send(Buffer.from(data))
  } catch (error) {
    res.status(400).json({ error: String(error) })
  }
})
```

## Working with documents directly

For programmatic generation you can skip detection entirely and use the intermediate model.

### Build a document in code, render anywhere

```ts
import type { DocumentIR } from '@anyconv/convert'
import { writePdf } from '@anyconv/pdf'
import { writeDocx } from '@anyconv/docx'
import { writeHtml, writeMarkdown } from '@anyconv/markup'

const invoice: DocumentIR = {
  title: 'Invoice #42',
  blocks: [
    { type: 'heading', level: 1, runs: [{ text: 'Invoice', bold: true }] },
    {
      type: 'paragraph',
      runs: [
        { text: 'Due ' },
        { text: '2026-09-01', underline: true },
        { text: '. Thank you!' },
      ],
    },
    { type: 'listItem', ordered: false, level: 0, runs: [{ text: 'Pay by card' }] },
    { type: 'listItem', ordered: false, level: 1, runs: [{ text: 'Visa ending 4242' }] },
    {
      type: 'table',
      rows: [
        [
          { runs: [{ text: 'Item' }], header: true },
          { runs: [{ text: 'Qty' }], header: true },
        ],
        [{ runs: [{ text: 'Consulting' }] }, { runs: [{ text: '8' }] }],
        [{ runs: [{ text: 'Hosting' }] }, { runs: [{ text: '12' }] }],
      ],
    },
    { type: 'pageBreak' },
    { type: 'heading', level: 2, runs: [{ text: 'Terms' }] },
    { type: 'paragraph', runs: [{ text: 'Net 30.' }] },
  ],
}

const pdfBytes = writePdf(invoice, { fontFamily: 'times' })
const docxBytes = writeDocx(invoice, { fontSize: 11 })
const html = writeHtml(invoice)
const markdown = writeMarkdown(invoice)
```

### Read documents back into the same model

```ts
import { readPdf } from '@anyconv/pdf'
import { readDocx } from '@anyconv/docx'
import { readHtml, readMarkdown, readText } from '@anyconv/markup'

const ir = readPdf(pdfBytes)      // blocks with headings/paragraphs/tables detected
const ir2 = readDocx(docxBytes)
const ir3 = readHtml('<h1>Title</h1><ul><li>item</li></ul>')
const ir4 = readMarkdown('# Title\n\n- item')
const ir5 = readText('plain text\ntwo paragraphs')
```

### Spreadsheets at a lower level

```ts
import { readXlsx, writeXlsx } from '@anyconv/xlsx'

const sheets = readXlsx(xlsxBytes)
// [{ name: 'Q1', rows: [['name', 'score'], ['alice', 91]] }, ...]

const bytes = writeXlsx(
  [{ name: 'People', rows: [['name', 'age'], ['Ann', 33]] }],
  { sheetName: 'People' },
)
```

### CSV utilities

```ts
import { parseCsv, stringifyCsv } from '@anyconv/convert' // re-exported from @anyconv/core

const grid = parseCsv(csvText, ';')       // unknown[][] with coercion
const text = stringifyCsv(grid, ',')      // RFC 4180 escaping
```

### Detect a format yourself

```ts
import { detectFormat } from '@anyconv/convert'

detectFormat(new Uint8Array([0x25, 0x50, 0x44, 0x46])) // 'pdf' (magic bytes)
detectFormat('<!DOCTYPE html><html>')                   // 'html'
detectFormat('{"a":1}')                                 // 'json'
detectFormat('name,age\nann,33')                        // 'csv'
```

## Error handling

```ts
import {
  convert,
  AnyConvError,
  ParseError,
  UnrecognizedFormatError,
  UnsupportedConversionError,
} from '@anyconv/convert'

try {
  await convert(input, { to: 'xlsx' })
} catch (error) {
  if (error instanceof UnsupportedConversionError) {
    console.error(`${error.from} -> ${error.to} is not supported`)
  } else if (error instanceof UnrecognizedFormatError) {
    console.error('Could not detect input format; pass { from } explicitly')
  } else if (error instanceof ParseError) {
    console.error(`Malformed ${error.format}: ${error.message}`)
  } else if (error instanceof AnyConvError) {
    console.error(error.message)
  }
  throw error
}
```

## Conversion matrix

| From \ To | pdf | docx | xlsx | csv | json | html | md | txt |
|---|---|---|---|---|---|---|---|---|
| **pdf** | - | Y | | | | Y | Y | Y |
| **docx** | Y | - | | | | Y | Y | Y |
| **xlsx** | Y | Y | - | Y | Y | Y | Y | |
| **csv** | Y | Y | Y | - | Y | Y | Y | |
| **json** | Y | Y | Y | Y | - | Y | Y | |
| **html** | Y | Y | | | | - | Y | Y |
| **md** | Y | Y | | | | Y | - | Y |
| **txt** | Y | Y | | | | Y | Y | - |

## Keeping bundles small

- Import `anyconv` once â€” format engines are loaded on demand and code-split automatically.
- For absolute minimum installs, depend on individual packages (`@anyconv/pdf`, â€¦); they have zero runtime dependencies.
- All packages declare `"sideEffects": false`, so unused exports tree-shake away.
- No native binaries, no WASM payloads, no worker scripts to host.
