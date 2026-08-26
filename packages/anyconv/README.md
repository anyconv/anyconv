# @anyconv/convert

Umbrella package for **anyconv** — one `convert()` API across PDF, Word, Excel, CSV, JSON, HTML, Markdown and text. Zero dependencies, browser + Node.

## Install

```bash
npm i @anyconv/convert
```

## Use

```ts
import { convert } from '@anyconv/convert'

// file -> file (auto-detects format)
const pdf = await convert(wordBytes, { to: 'pdf', pdf: { header: 'Acme', pageNumbers: true } })
await convert(htmlString, { to: 'docx' })

// data -> sheet -> file
await convert([{ name: 'Ada', score: 91 }], { to: 'xlsx', xlsx: { sheetName: 'Scores' } })
await convert([['a','b'],[1,2]], { to: 'csv' })
await convert([{ name: 'Sheet1', rows: [[1,2],[3,4]] }], { to: 'xlsx' })
```

See the root [README](https://github.com/anyconv/anyconv#readme) for the full conversion matrix and options (`pdf.margin` / `padding` as `{top,bottom,left,right}`, `header`/`footer`, `pageNumbers`, `xlsx.sheets`).

## License

MIT
