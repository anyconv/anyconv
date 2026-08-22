# Browser Playground Web App

## Summary

A static "try anyconv in your browser" web app: drag a file in, pick a target format, download the result. Zero backend — every conversion runs client-side using the same isomorphic `anyconv` packages, so files never leave the user's device.

## Motivation

- Every competing converter requires uploading documents to someone's server; a fully client-side playground is both a privacy guarantee and the clearest possible demo of the library's core promise.
- Marketing artifact for the npm/GitHub page: one link, instant hands-on trial, no install.
- Doubles as an integration test surface — real users exercise real-world files through the public API.

## Design

### Architecture

```
apps/playground/
├── index.html
├── src/
│   ├── main.ts        # bootstrapping, router-less single view
│   ├── convert-ui.ts  # dropzone, format picker, result panel
│   ├── worker-client.ts # optional: off-main-thread conversion
│   └── styles.css
├── vite.config.ts
└── package.json       # private app; devDependencies only
```

- **Vite + vanilla TypeScript.** No UI framework — the app must stay lighter than the library it showcases and add zero runtime dependencies beyond dev tooling.
- **Client-only.** Static hosting (GitHub Pages / Netlify / Cloudflare Pages). No server component exists or is needed.
- **Lazy engines.** The umbrella already code-splits format engines via dynamic imports; the playground imports `convert` from `anyconv` exactly like end users do. Bundle budget per engine chunk: <= 60 KB gzipped.
- **Web Worker option.** Large files should not block the main thread; wrap conversion in a Worker with transferable `ArrayBuffer` postMessage. Ship as progressive enhancement behind feature detection.

### UX flow

1. Drag & drop zone (also click-to-browse). Accepts multiple files queued sequentially.
2. Detected source format badge (via `detectFormat`) shown immediately after drop; unsupported/undetectable inputs are flagged inline before conversion starts.
3. Target format picker listing only pairs returned by `supportedConversions()` for the detected source; unsupported targets disabled with tooltips explaining why.
4. Convert button -> progress state -> result panel showing:
   - text formats (`html`, `md`, `txt`, `csv`, `json`): inline preview with copy button
   - binary formats (`pdf`, `docx`, `xlsx`): file size + download button
   - stats: input size, output size, duration ms
5. Errors render as human-readable banners reusing `UnsupportedConversionError` / `UnrecognizedFormatError` / `ParseError` fields.

### Non-goals

- No accounts, storage, analytics of file contents, or server round-trips of any kind.
- No OCR, no scanned-PDF handling.

## Scope

v1: single-file conversion, all matrix pairs from docs/EXAMPLES.md, download + text preview, size/time stats, static deploy via CI.

Deferred: batch queue UI, side-by-side document preview rendering (needs an HTML/PDF viewer), i18n, mobile layout polish, worker mode if main-thread jank proves acceptable for v1 files (< 10 MB).

## Testing & Verification

- Playwright smoke test against the built site: upload a generated fixture per major format family, assert download blob magic bytes (`%PDF-`, `PK\x03\x04`).
- CI job builds the app and asserts total initial JS payload stays under budget (e.g. < 120 KB gzipped including lazy chunks metadata).

## Limitations & Future Work

- PDF/docx outputs cannot be visually previewed in-browser without heavyweight viewers; downloads-only until a lightweight renderer is chosen.
- Very large spreadsheets may exceed practical memory limits in browsers; consider streaming support from roadmap item D7 first.

## Status

- Date: 2026-08-22
- Outcome: proposed (pending prioritization; see also 2026-08-22-roadmap-v0.2-feature-proposals.md)
