# @anyconv/pdf

PDF reader and writer for **anyconv** — pure TypeScript, zero dependencies, from scratch (no pdf.js, no native bindings). Works in Node and browsers.

## Install

```bash
npm i @anyconv/pdf
```

## Use

```ts
import { readPdf, writePdf } from '@anyconv/pdf'

const ir = readPdf(pdfBytes) // -> DocumentIR { title?, blocks[] }
const pdf = writePdf(ir, {
  pageSize: 'A4',
  margin: 57, // or { top: 48, bottom: 48, left: 57, right: 57 }
  header: 'My Report',
  footer: { text: 'Confidential', align: 'center' },
  pageNumbers: true, // or { template: 'Page {page} of {total}', align: 'right' }
})
```

**New in 0.1.1:** `margin`/`padding` as object, `header`/`footer` (string or `{text, fontSize, align}`), `pageNumbers` / `showPageNumbers` with templating. See root README for full matrix.

## Docs

Part of [anyconv](https://github.com/anyconv/anyconv#readme). Reader handles WinAnsi text, ToUnicode CMaps, bullets, tables, headings; writer uses standard-14 fonts.

## License

MIT
