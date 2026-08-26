# @anyconv/core

Foundation for **anyconv** — zero-dependency document toolkit for JavaScript.

Provides the document IR (`DocumentIR`, `SheetData`), format detection via magic bytes, CSV helpers, ZIP/DEFLATE, XML parsing and shared errors. No runtime dependencies.

## Install

```bash
npm i @anyconv/core
pnpm add @anyconv/core
```

## Use

```ts
import { detectFormat, parseCsv } from '@anyconv/core'

detectFormat(new Uint8Array([0x25, 0x50, 0x44, 0x46])) // 'pdf'
parseCsv('a,b\n1,2') // [['a','b'],['1','2']]
```

## Docs

See the umbrella package [`@anyconv/convert`](https://github.com/anyconv/anyconv#readme) for the full conversion API and [docs/PLAN.md](https://github.com/anyconv/anyconv/blob/main/docs/PLAN.md).

## License

MIT — see [LICENSE](https://github.com/anyconv/anyconv/blob/main/LICENSE).
