# anyconv

[![CI](https://github.com/anyconv/anyconv/actions/workflows/ci.yml/badge.svg)](https://github.com/anyconv/anyconv/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/node/v/@anyconv/convert)](https://www.npmjs.com/package/@anyconv/convert)

Zero-dependency document conversion toolkit for JavaScript. Convert between **PDF, Word (DOCX), Excel (XLSX), CSV, JSON, HTML, Markdown** and plain text â€” in the **browser and Node.js**, with no third-party runtime packages.

Everything (ZIP/DEFLATE, XML, PDF parsing & writing, OOXML) is implemented from scratch in pure TypeScript.

## Why

Existing JS converters wrap heavy native or third-party engines. `anyconv` is:

- **Zero dependencies** â€” every byte of conversion logic is ours; nothing to audit, nothing to break
- **Isomorphic** â€” same code in React/Vite frontends and Express backends
- **Modular** â€” install only what you need (`@anyconv/pdf` alone, or the full `@anyconv/convert` umbrella)
- **Typed** â€” strict TypeScript, no `any`

## Packages

| Package | Purpose | Depends on |
|---|---|---|
| `@anyconv/core` | Document IR model, format detection, errors | â€” |
| `@anyconv/pdf` | PDF reader + writer (from scratch) | core |
| `@anyconv/docx` | DOCX reader + writer (OOXML from scratch) | core |
| `@anyconv/xlsx` | XLSX reader + writer (SpreadsheetML from scratch) | core |
| `@anyconv/markup` | HTML reader, HTML/Markdown/plain-text writers | core |
| `@anyconv/convert` | Umbrella: one `convert()` API wiring everything | all above |

## Planned API

```ts
import { convert } from '@anyconv/convert'

const docx = await convert(pdfBytes, { to: 'docx' })   // PDF  -> Word
const pdf  = await convert(docxBytes, { to: 'pdf' })   // Word -> PDF
const xlsx = await convert(rows, { to: 'xlsx' })       // data -> Excel
const json = await convert(csvString, { to: 'json' })  // CSV  -> JSON
```

Inputs: `Uint8Array | string | Record<string, unknown>[]`.
Result: `{ data, mime, filename, from, to }`.

## Conversion matrix (v1 target)

| From \ To | pdf | docx | xlsx | csv | json | html | md | txt |
|---|---|---|---|---|---|---|---|---|
| **pdf** | - | âœ… | | | | âœ… | âœ… | âœ… |
| **docx** | âœ… | - | | | | âœ… | âœ… | âœ… |
| **xlsx** | âœ… | âœ… | - | âœ… | âœ… | âœ… | âœ… | |
| **csv** | âœ… | âœ… | âœ… | - | âœ… | âœ… | âœ… | |
| **json** | âœ… | âœ… | âœ… | âœ… | - | âœ… | âœ… | |
| **html** | âœ… | âœ… | | | | - | âœ… | âœ… |

## Examples

Full copy-paste recipes live in [docs/EXAMPLES.md](docs/EXAMPLES.md) â€” Node, browser, React and Express usage for every conversion path.

## Status

**v0.1 â€” working.** All conversion paths in the matrix below are implemented and covered by 80+ roundtrip tests across the monorepo (`pnpm test`).

Known v1 limitations (see [docs/PLAN.md](docs/PLAN.md)):
- Text-focused fidelity: images, colors and complex layouts are not preserved
- PDF writing uses the standard-14 fonts (WinAnsi charset; other chars become `?`)
- ZIP entries are written uncompressed (valid files, larger size)
- Encrypted PDFs and legacy `.doc`/`.xls` are not supported

## Planned

A zero-backend **browser playground** ("convert files without uploading them anywhere") is specced and pending prioritization â€” see [.agents/specs/proposed/features/2026-08-22-browser-playground-web-app.md](.agents/specs/proposed/features/2026-08-22-browser-playground-web-app.md), alongside the full v0.2+ roadmap in [.agents/specs/proposed/features/2026-08-22-roadmap-v0.2-feature-proposals.md](.agents/specs/proposed/features/2026-08-22-roadmap-v0.2-feature-proposals.md).

## Commands

```sh
pnpm install        # bootstrap workspace
pnpm build          # build all packages
pnpm test           # run all vitest suites
pnpm lint           # biome check across packages
pnpm format         # biome format across packages
```

## License

MIT
