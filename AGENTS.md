# anyconv — Architecture & Rules

Zero-dependency document conversion toolkit for JavaScript, built as a pnpm monorepo.

## 1. Monorepo Structure

- `packages/core/` — `@anyconv/core`: document IR model (`DocumentIR`, `SheetData`), format detection (magic bytes), errors. Will also host ZIP/DEFLATE and XML infrastructure.
- `packages/pdf/` — `@anyconv/pdf`: PDF reader + writer implemented from the ISO 32000 spec subset.
- `packages/docx/` — `@anyconv/docx`: DOCX reader + writer (ECMA-376 WordprocessingML).
- `packages/xlsx/` — `@anyconv/xlsx`: XLSX reader + writer (SpreadsheetML).
- `packages/markup/` — `@anyconv/markup`: HTML reader, HTML/Markdown/plain-text writers.
- `packages/anyconv/` — umbrella package `@anyconv/convert` exposing a single `convert()` API.

Dependency rule: format packages depend only on `core`; the umbrella depends on all. No cycles.

## 2. Hard Rules

- **ZERO runtime dependencies.** No third-party packages in `dependencies`, ever. All parsing/writing (ZIP, DEFLATE, XML, PDF, OOXML) is implemented in this repo. Dev dependencies (typescript, vitest, biome) are fine.
- **Strict TypeScript.** Never use `any` or `as any`. Use precise types, generics, or `unknown` with narrowing.
- **Isomorphic code.** No Node-only APIs (`fs`, `Buffer`, `path`) and no browser-only APIs at library level. Inputs/outputs are `Uint8Array` / `string`. Platform differences go behind small adapters if ever needed.
- **No comments** in source code unless explicitly requested. Code must be self-explanatory; design docs live in `docs/`.
- **Biome style**: single quotes, no semicolons, 2-space indent, 100 line width, trailing commas.

## 3. Commands

- `pnpm build` — build all packages (`tsc`)
- `pnpm test` — run all vitest suites
- `pnpm lint` / `pnpm format` — biome across packages
- Targeted verification: `pnpm --filter @anyconv/pdf build` (or `test`)

## 4. Testing Conventions

- Vitest per package, tests colocated in `src/**/*.test.ts`.
- Test fixtures are generated programmatically by our own writers (roundtrip testing), never committed as binaries.
- Every conversion path gets a roundtrip test (e.g. pdf → docx → txt contains original text).

## 5. Design Docs

- `docs/PLAN.md` — implementation roadmap and module breakdown (single source of truth for what to build next).
- Update `docs/PLAN.md` status markers as milestones complete.
- `.agents/specs/` — dated specifications for architecture decisions, features and bugfixes (`implemented/`, `proposed/`, `rejected/`). Naming: `YYYY-MM-DD-<slug>.md`. Never modify specs from past dates; consolidate same-session work into that session's file.

## 6. Behavioral Guidelines

- Simplicity first: no speculative features, no config surfaces nobody asked for.
- Surgical changes: every changed line traces to the current task.
- Verify after edits: run `pnpm --filter <pkg> build && pnpm --filter <pkg> test` before finishing a turn.
