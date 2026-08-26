# @anyconv/markup

Markup readers and writers for **anyconv** — HTML, Markdown and plain-text.

## Install

```bash
npm i @anyconv/markup
```

## Use

```ts
import { readHtml, writeHtml, writeMarkdown } from '@anyconv/markup'

const ir = readHtml('<h1>Hi</h1><p>Hello</p>')
const html = writeHtml(ir)
const md = writeMarkdown(ir)
```

HTML reader is a small subset tokenizer; writers preserve headings, lists, tables and inline formatting.

## Docs

Part of [anyconv](https://github.com/anyconv/anyconv#readme).

## License

MIT
