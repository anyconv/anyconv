# @anyconv/docx

DOCX (Office Open XML WordprocessingML) reader and writer for **anyconv** — pure TypeScript, zero dependencies.

## Install

```bash
npm i @anyconv/docx
```

## Use

```ts
import { readDocx, writeDocx } from '@anyconv/docx'

const ir = readDocx(docxBytes)
const docx = writeDocx(ir)
```

Round-trips headings, lists, tables, page breaks and `docProps` title without any native deps.

## Docs

Part of [anyconv](https://github.com/anyconv/anyconv#readme). See also `@anyconv/convert` for one-call `convert()` between all formats.

## License

MIT
