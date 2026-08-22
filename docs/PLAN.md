# anyconv â€” Implementation Plan

Single source of truth for what to build next. Update status markers as milestones complete.

Status legend: `[ ]` todo Â· `[~]` in progress Â· `[x]` done

---

## Architecture Overview

```
input (Uint8Array | string | rows)
        â”‚
        â–¼
  detectFormat()            @anyconv/core â€” magic bytes / heuristics
        â”‚
        â–¼
  READER (per format)       pdf / docx / xlsx / markup packages
        â”‚                   binary formats â†’ IR; data formats â†’ SheetData[]
        â–¼
  INTERMEDIATE MODELS
    â”œâ”€â”€ DocumentIR { title?, blocks[] }      â€” flow documents
    â”‚     blocks: heading | paragraph | listItem | table | pageBreak
    â”‚     runs:   { text, bold?, italic?, underline?, code?, link? }
    â””â”€â”€ SheetData[] { name, rows: unknown[][] } â€” tabular data
        â”‚
        â–¼
  WRITER (per format)       same packages, inverse direction
        â”‚
        â–¼
output ({ data, mime, filename })
```

Key insight: every format package exposes a **reader â†’ IR/Sheets** and a **writer â† IR/Sheets**.
The umbrella `convert()` only routes: detect â†’ read â†’ write. No format talks to another format directly.

Bridges inside umbrella:
- `sheetsToIr(sheets)` â€” each sheet becomes a heading + table block (for xlsx/csv/json â†’ pdf/docx/html/md)
- `irToSheets(ir)` â€” tables extracted from a document (for docx/pdf/html â†’ xlsx/csv) [later milestone]

---

## Milestone 1 â€” Core infrastructure `[x]`

All in `packages/core/src/`:

- [ ] `binary.ts` â€” `bytesToString(latin1)`, `stringToBytes(utf8)`, concat helpers
- [ ] `crc32.ts` â€” table-based CRC-32 (~15 lines)
- [ ] `inflate.ts` â€” raw DEFLATE decoder per RFC 1951 (stored + fixed + dynamic Huffman blocks). Puff-style canonical Huffman decode. ~250 lines.
- [ ] `deflate.ts` â€” DEFLATE encoder using **stored blocks only** (valid stream, no compression) for v1; fixed-Huffman later if size matters
- [ ] `zip.ts` â€” reader (EOCD scan â†’ central directory â†’ local headers; methods 0 & 8) and writer (stored entries)
- [ ] `xml.ts` â€” small XML parser: elements, attributes, self-closing, comments, CDATA, entities (`&amp; &lt; &gt; &quot; &apos; &#123; &#xAB;`). Tree: `{ tag, attrs, children: (XmlNode | string)[] }`. Helpers: `children(node, tag)`, `descendants`, `textOf`, `escapeXml`. Namespaces kept as literal prefixed names (`w:p`) â€” no resolution needed.

## Milestone 2 â€” DOCX read/write `[x]`

`packages/docx/src/`:

- [ ] `reader.ts` â€” unzip â†’ parse `word/document.xml` â†’ walk body:
  - `w:p` â†’ paragraph; `w:pStyle w:val="Heading1..6"` â†’ heading levels; `w:numPr` â†’ list item (ordered via `numbering.xml` numFmt lookup when present, else bullet)
  - `w:r` runs: `w:t` text, `w:rPr` b/i/u/sz (half-points), `w:br`, `w:tab`
  - `w:tbl` â†’ table rows/cells (cell paragraphs joined)
  - hyperlinks: text only in v1
- [ ] `writer.ts` â€” build zip with:
  - `[Content_Types].xml`, `_rels/.rels`, `word/_rels/document.xml.rels`
  - `word/document.xml` â€” paragraphs, headings via pStyle, runs with rPr, sectPr (A4 default)
  - `word/numbering.xml` â€” one bullet abstractNum + one decimal abstractNum, referenced by numId
  - tables: `w:tbl` with tblGrid + borders
  - page breaks: `w:br w:type="page"`

## Milestone 3 â€” XLSX read/write `[x]`

`packages/xlsx/src/`:

- [ ] `reader.ts` â€” unzip â†’ `xl/workbook.xml` (sheet names + r:id) â†’ `xl/_rels/workbook.xml.rels` (targets) â†’ worksheets; shared strings from `xl/sharedStrings.xml`; cell types: n / s / str / b / inlineStr; column letters â†’ indices; missing cells â†’ null padding
- [ ] `writer.ts` â€” zip with workbook.xml, rels, minimal styles.xml, per-sheet XML; inline strings (no sharedStrings management); boolean/number/string/null typing; optional column widths (max content length capped)

## Milestone 4 â€” PDF read/write `[x]`

The hardest milestone. `packages/pdf/src/`:

- [ ] `objects.ts` â€” tokenizer/parser for indirect objects: numbers, names, strings (literal escapes + hex), arrays, dicts, refs, streams (`stream...endstream`)
- [ ] `reader.ts`
  - heuristic object scan (`/(\d+)\s+(\d+)\s+obj/g`) instead of trusting xref (robust); reject `/Encrypt`
  - catalog â†’ pages tree â†’ pages; contents (single or array); resources fonts
  - FlateDecode = zlib wrapper: skip 2-byte header â†’ raw inflate
  - content-stream interpreter: BT/ET, Tf, Td/TD/Tm/T*/TL, Tj/'/"/TJ â†’ positioned text items `{text, x, y, size}`
  - ToUnicode CMaps: codespacerange byte width, bfchar/beginbfrange maps (covers most modern PDFs; fallback latin1)
  - line grouping by y-tolerance, x-sorted join with gap heuristics â†’ paragraphs; heading detection via font-size ratio vs body median
- [ ] `fonts.ts` â€” AFM width tables (ASCII 32â€“126 exact) for Helvetica/Helvetica-Bold/Helvetica-Oblique, Times-Roman/Bold/Italic, Courier family (600 fixed); fallback 500
- [ ] `writer.ts` â€” layout engine + serializer:
  - objects: catalog, pages, page dicts, content streams (**uncompressed**, valid), standard-14 Type1 fonts with WinAnsiEncoding (no embedding)
  - wrapping via font widths; headings scale; lists with hanging indent; tables with proportional columns, header shading, repeat-on-page-break; non-WinAnsi chars â†’ `?`
  - xref table + trailer with correct byte offsets

## Milestone 5 â€” Markup `[ ]`

`packages/markup/src/`:

- [ ] `html-reader.ts` â€” stack-based subset tokenizer: h1â€“h6, p, div, br, hr, ul/ol/li (nesting depth), table/tr/th/td, b/strong/i/em/u/a/code/span/pre/blockquote; entity decoding; script/style dropped
- [ ] `html-writer.ts` â€” semantic HTML serialization with escaping
- [ ] `markdown-writer.ts` â€” GFM: #, ***, links, code, nested lists, pipe tables
- [ ] `text-writer.ts` â€” plain text dump (tables tab-separated)

## Milestone 6 â€” Umbrella + CSV/JSON `[ ]`

- [ ] core: `csv.ts` â€” RFC4180 parser (quotes, embedded newlines), delimiter sniffing (`,` `;` `\t` `|`), stringifier; number/bool coercion for csvâ†’json
- [ ] `packages/anyconv/src/`: input normalization (Blob/File via `arrayBuffer()` where available), routing table detectâ†’readâ†’write, bridges (`sheetsToIr`), filename/mime resolution, `supportedConversions()`
- [ ] friendly errors: unsupported pairs listed explicitly

## Milestone 7 â€” Tests + polish `[ ]`

- [ ] roundtrip tests per path (fixtures generated by our own writers):
  - docx â†’ read â†’ write â†’ read (IR equality)
  - xlsx â†’ read â†’ write â†’ read (SheetData equality)
  - pdf â†’ write â†’ read â†’ text contains original
  - html/md/txt/csv/json direct assertions
  - cross-format: pdfâ†’docxâ†’txt, jsonâ†’xlsxâ†’csv, htmlâ†’pdf starts with `%PDF`
- [ ] README usage examples verified against real builds
- [ ] publish prep: LICENSE, keywords, repo fields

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

