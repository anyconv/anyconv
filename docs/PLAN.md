# anyconv — Implementation Plan

Single source of truth for what to build next. Update status markers as milestones complete.

Status legend: `[ ]` todo · `[~]` in progress · `[x]` done

---

## Architecture Overview

```
input (Uint8Array | string | rows)
        │
        ▼
  detectFormat()            @anyconv/core — magic bytes / heuristics
        │
        ▼
  READER (per format)       pdf / docx / xlsx / markup packages
        │                   binary formats → IR; data formats → SheetData[]
        ▼
  INTERMEDIATE MODELS
    ├── DocumentIR { title?, blocks[] }      — flow documents
    │     blocks: heading | paragraph | listItem | table | pageBreak
    │     runs:   { text, bold?, italic?, underline?, code?, link? }
    └── SheetData[] { name, rows: unknown[][] } — tabular data
        │
        ▼
  WRITER (per format)       same packages, inverse direction
        │
        ▼
output ({ data, mime, filename })
```

Key insight: every format package exposes a **reader → IR/Sheets** and a **writer ← IR/Sheets**.
The umbrella `convert()` only routes: detect → read → write. No format talks to another format directly.

Bridges inside umbrella:
- `sheetsToIr(sheets)` — each sheet becomes a heading + table block (for xlsx/csv/json → pdf/docx/html/md)

---

## Milestone 1 — Core infrastructure `[x]`

All in `packages/core/src/`:

- [x] `binary.ts` — latin1/utf8 conversions, byte concat helpers
- [x] `crc32.ts` — table-based CRC-32
- [x] `inflate.ts` — raw DEFLATE decoder per RFC 1951 (stored + fixed + dynamic Huffman). Validated against real zlib streams.
- [x] `deflate.ts` — DEFLATE encoder using stored blocks (valid stream, no compression) for v1
- [x] `zip.ts` — reader (EOCD scan → central directory → local headers; methods 0 & 8) and writer (stored entries)
- [x] `xml.ts` — small XML parser with entities, CDATA, comments; helpers `children`, `descendants`, `textOf`, `escapeXml`

## Milestone 2 — DOCX read/write `[x]`

- [x] Reader: unzip → `word/document.xml`; headings via pStyle/outlineLvl, lists via numbering.xml, runs with b/i/u/code, tables with tblHeader rows, page breaks, docProps title
- [x] Writer: full package (Content_Types, rels, numbering, styles, tables, page breaks)

## Milestone 3 — XLSX read/write `[x]`

- [x] Reader: workbook + rels resolution, sharedStrings, typed cells (n/s/str/b/inlineStr), sparse grids
- [x] Writer: inline strings, column widths, multi-sheet, sheetName option

## Milestone 4 — PDF read/write `[x]`

- [x] `objects.ts` — tokenizer/parser for indirect objects and streams
- [x] Reader: heuristic object scan, ObjStm expansion, ToUnicode CMaps, content-stream interpreter, line grouping, heading detection by font-size ratio
- [x] `fonts.ts` — AFM width tables for the standard-14 fonts
- [x] Writer: layout engine (wrapping, lists, tables with header repeat across pages, page breaks), uncompressed streams, correct xref assembly

## Milestone 5 — Markup `[x]`

- [x] HTML reader (subset tokenizer), HTML writer, Markdown writer, plain-text writer
- [x] Markdown + plain-text readers for md/txt as sources

## Milestone 6 — Umbrella + CSV/JSON `[x]`

- [x] core `csv.ts` — RFC4180 parser, delimiter sniffing, coercion, stringifier
- [x] `packages/anyconv/`: input normalization, routing, bridges, typed result overloads, lazy engine loading
- [x] Friendly errors for unsupported pairs

## Milestone 7 — Tests + polish `[~]`

- [x] Roundtrip tests per path (81 tests green across six suites)
- [x] README usage examples verified against real builds (docs/EXAMPLES.md)
- [ ] Real-world corpus fixtures (Word/Excel/Acrobat-generated files)
- [x] LICENSE, npm metadata, CI workflow

---

## Pending proposals (work later)

- [.agents/specs/proposed/features/2026-08-22-roadmap-v0.2-feature-proposals.md](../.agents/specs/proposed/features/2026-08-22-roadmap-v0.2-feature-proposals.md) — prioritized v0.2+ candidates (compression, CLI, images, ODF/PPTX, plugin API)
- [.agents/specs/proposed/features/2026-08-22-browser-playground-web-app.md](../.agents/specs/proposed/features/2026-08-22-browser-playground-web-app.md) — zero-backend browser playground app

## Known v1 limitations (document in README)

- Text-focused fidelity: images, colors, complex layouts are not preserved
- PDF writing uses the standard-14 fonts only (WinAnsi charset; other chars become `?`)
- ZIP entries written uncompressed (valid files, larger size)
- Encrypted PDFs rejected
- Legacy `.doc` / `.xls` (pre-OOXML) not supported

## Environment requirements

- Node >= 20, pnpm >= 9
- Browsers: evergreen (ES2022 output)
