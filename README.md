# anyconv

[![CI](https://github.com/anyconv/anyconv/actions/workflows/ci.yml/badge.svg)](https://github.com/anyconv/anyconv/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/node/v/@anyconv/convert)](https://www.npmjs.com/package/@anyconv/convert)

Zero-dependency document conversion toolkit for JavaScript. Convert between **PDF, Word (DOCX), Excel (XLSX), CSV, JSON, HTML, Markdown** and plain text — in the **browser and Node.js**, with no third-party runtime packages.

Everything (ZIP/DEFLATE, XML, PDF parsing & writing, OOXML) is implemented from scratch in pure TypeScript.

## Why

Existing JS converters wrap heavy native or third-party engines. `anyconv` is:

- **Zero dependencies** — every byte of conversion logic is ours; nothing to audit, nothing to break
- **Isomorphic** — same code in React/Vite frontends and Express backends
- **Modular** — install only what you need (`@anyconv/pdf` alone, or the full `@anyconv/convert` umbrella)
- **Typed** — strict TypeScript, no `any`

## Packages

| Package | Purpose | Depends on |
|---|---|---|
| `@anyconv/core` | Document IR model, format detection, errors | — |
| `@anyconv/pdf` | PDF reader + writer (from scratch) | core |
| `@anyconv/docx` | DOCX reader + writer (OOXML from scratch) | core |
| `@anyconv/xlsx` | XLSX reader + writer (SpreadsheetML from scratch) | core |
| `@anyconv/markup` | HTML reader, HTML/Markdown/plain-text writers | core |
| `@anyconv/convert` | Umbrella: one `convert()` API wiring everything | all above |

## Quick start

```sh
npm install @anyconv/convert
```

```ts
import { convert } from '@anyconv/convert'

const docx = await convert(pdfBytes, { to: 'docx' })   // PDF  -> Word
const pdf  = await convert(docxBytes, { to: 'pdf' })   // Word -> PDF
const xlsx = await convert(rows, { to: 'xlsx' })       // data -> Excel
const json = await convert(csvString, { to: 'json' })  // CSV  -> JSON
```

Inputs: `Uint8Array | string | ArrayBuffer | Blob/File | Record<string, unknown>[]`.
Result: `{ data, mime, filename, from, to }` — `data` is typed per target format (`Uint8Array`, `string`, or parsed JSON).

## Conversion matrix (v1 target)

| From \ To | pdf | docx | xlsx | csv | json | html | md | txt |
|---|---|---|---|---|---|---|---|---|
| **pdf** | - | ✅ | | | | ✅ | ✅ | ✅ |
| **docx** | ✅ | - | ✅¹ | ✅¹ | ✅¹ | ✅ | ✅ | ✅ |
| **xlsx** | ✅ | ✅ | - | ✅ | ✅ | ✅ | ✅ | |
| **csv/tsv** | ✅ | ✅ | ✅ | - | ✅ | ✅ | ✅ | |
| **json** | ✅ | ✅ | ✅ | ✅ | - | ✅ | ✅ | |
| **html** | ✅ | ✅ | ✅¹ | ✅¹ | ✅¹ | - | ✅ | ✅ |
| **md** | ✅ | ✅ | ✅¹ | ✅¹ | ✅¹ | ✅ | - | ✅ |
| **txt** | ✅ | ✅ | | | | ✅ | ✅ | - |

¹ Table extraction — the document must contain at least one table; its tables become sheets. PDF sources are pending ruling-line table detection (roadmap B5).

## Status

**v0.1 — working.** All conversion paths in the matrix above are implemented and covered by 80+ roundtrip tests across the monorepo (`pnpm test`).

Known v1 limitations (see [docs/PLAN.md](docs/PLAN.md)):
- Text-focused fidelity: images, colors and complex layouts are not preserved
- PDF writing uses the standard-14 fonts (WinAnsi charset; other chars become `?`)
- ZIP entries are written uncompressed (valid files, larger size)
- Encrypted PDFs and legacy `.doc`/`.xls` are not supported

## Examples

Full copy-paste recipes live in [docs/EXAMPLES.md](docs/EXAMPLES.md) — Node, browser, React and Express usage for every conversion path.

## Planned

A zero-backend **browser playground** ("convert files without uploading them anywhere") is specced and pending prioritization — see [.agents/specs/proposed/features/2026-08-22-browser-playground-web-app.md](.agents/specs/proposed/features/2026-08-22-browser-playground-web-app.md), alongside the full v0.2+ roadmap in [.agents/specs/proposed/features/2026-08-22-roadmap-v0.2-feature-proposals.md](.agents/specs/proposed/features/2026-08-22-roadmap-v0.2-feature-proposals.md).

## Commands

```sh
pnpm install        # bootstrap workspace
pnpm build          # build all packages
pnpm test           # run all vitest suites
pnpm lint           # biome check across packages
pnpm format         # biome format across packages
```

## Publishing to npm

One-time setup:

1. Create the free npm org **anyconv** at [npmjs.com/org/create](https://www.npmjs.com/org/create) — required for the `@anyconv/*` scope
2. `npm login` (enable 2FA; you'll be prompted for an OTP on publish)
3. Confirm metadata URLs in every `packages/*/package.json` point at the real repository

Release flow:

```sh
# 1. Bump versions (example: patch bump everything)
pnpm -r exec npm version patch

# 2. Full verification from a clean tree
pnpm install && pnpm build && pnpm test && pnpm lint

# 3. Publish all packages — pnpm resolves workspace:* deps to real
#    versions and publishes in dependency order (core -> formats -> convert)
pnpm publish -r --no-git-checks --access public

#    OTP is read from your authenticator when 2FA challenges appear;
#    non-interactive environments can pass it once via:
#    pnpm publish -r --no-git-checks --access public --otp=123456

# 4. Tag the release
git tag v0.1.0 && git push origin v0.1.0
```

Notes:

- Each package declares `prepublishOnly: pnpm run build`, so stale `dist/` output can never ship
- `files: ["dist"]` keeps tarballs minimal — only compiled JS + type declarations are published
- Republishing the exact same version fails by design; bump before retrying
- First-time scoped publishing requires the org to exist, otherwise npm rejects with 402/404

Post-release smoke test:

```sh
mkdir smoke && cd smoke && npm init -y
npm i @anyconv/convert
node -e "import('@anyconv/convert').then(async m => { const r = await m.convert('a,b\n1,2', { to: 'json' }); console.log(r.data) })"
```

## License

MIT
