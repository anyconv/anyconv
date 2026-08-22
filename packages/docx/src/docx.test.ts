import type { Block, DocumentIR } from '@anyconv/core'
import { stringToUtf8, writeZip } from '@anyconv/core'
import { describe, expect, it } from 'vitest'
import { readDocx } from './reader.js'
import { writeDocx } from './writer.js'

const SAMPLE_IR: DocumentIR = {
  title: 'Sample',
  blocks: [
    { type: 'heading', level: 1, runs: [{ text: 'Report Title', bold: true }] },
    { type: 'heading', level: 2, runs: [{ text: 'Section' }] },
    {
      type: 'paragraph',
      runs: [
        { text: 'Plain text with ' },
        { text: 'bold', bold: true },
        { text: ', ' },
        { text: 'italic', italic: true },
        { text: ', ' },
        { text: 'underlined', underline: true },
        { text: ' and ' },
        { text: 'const x', code: true },
        { text: '.', bold: true, italic: true, underline: true },
      ],
    },
    { type: 'listItem', ordered: false, level: 0, runs: [{ text: 'First bullet' }] },
    { type: 'listItem', ordered: false, level: 1, runs: [{ text: 'Nested bullet' }] },
    { type: 'listItem', ordered: true, level: 0, runs: [{ text: 'Step one' }] },
    { type: 'paragraph', runs: [{ text: 'line one\nline two\twith tab' }] },
    { type: 'pageBreak' },
    {
      type: 'table',
      rows: [
        [
          { runs: [{ text: 'Name', bold: true }], header: true },
          { runs: [{ text: 'Value', bold: true }], header: true },
        ],
        [{ runs: [{ text: 'alpha' }] }, { runs: [{ text: '1 < 2 & "3"' }] }],
      ],
    },
    { type: 'paragraph', runs: [{ text: 'After table' }] },
  ],
}

describe('writeDocx + readDocx roundtrip', () => {
  it('preserves the document IR exactly', () => {
    const bytes = writeDocx(SAMPLE_IR)
    expect(bytes[0]).toBe(0x50)
    expect(bytes[1]).toBe(0x4b)
    expect(readDocx(bytes)).toEqual(SAMPLE_IR)
  })

  it('produces a readable zip with the expected parts', () => {
    const bytes = writeDocx(SAMPLE_IR)
    expect(bytes[0]).toBe(0x50)
    expect(bytes[1]).toBe(0x4b)
    const ir = readDocx(bytes)
    expect(ir.blocks.length).toBe(SAMPLE_IR.blocks.length)
  })

  it('roundtrips a minimal document', () => {
    const minimal: DocumentIR = { blocks: [{ type: 'paragraph', runs: [{ text: 'Hello' }] }] }
    expect(readDocx(writeDocx(minimal))).toEqual(minimal)
  })
})

describe('readDocx robustness', () => {
  it('reads hyperlinks as plain text', () => {
    const documentXml =
      '<?xml version="1.0"?><w:document xmlns:w="urn:x"><w:body>' +
      '<w:p><w:hyperlink r:id="rId5" xmlns:r="urn:y">' +
      '<w:r><w:t>click</w:t></w:r></w:hyperlink></w:p>' +
      '</w:body></w:document>'
    const zip = docxFromDocumentXml(documentXml)
    const ir = readDocx(zip)
    expect(ir.blocks).toEqual<Block[]>([{ type: 'paragraph', runs: [{ text: 'click' }] }])
  })

  it('detects headings via outlineLvl when style is custom', () => {
    const documentXml =
      '<?xml version="1.0"?><w:document xmlns:w="urn:x"><w:body>' +
      '<w:p><w:pPr><w:pStyle w:val="MyTitle"/><w:outlineLvl w:val="1"/></w:pPr>' +
      '<w:r><w:t>Chapter</w:t></w:r></w:p>' +
      '</w:body></w:document>'
    const ir = readDocx(docxFromDocumentXml(documentXml))
    expect(ir.blocks).toEqual<Block[]>([{ type: 'heading', level: 2, runs: [{ text: 'Chapter' }] }])
  })

  it('skips empty paragraphs but keeps page breaks', () => {
    const documentXml =
      '<?xml version="1.0"?><w:document xmlns:w="urn:x"><w:body>' +
      '<w:p/>' +
      '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' +
      '<w:p><w:r><w:t>after</w:t></w:r></w:p>' +
      '</w:body></w:document>'
    const ir = readDocx(docxFromDocumentXml(documentXml))
    expect(ir.blocks).toEqual<Block[]>([
      { type: 'pageBreak' },
      { type: 'paragraph', runs: [{ text: 'after' }] },
    ])
  })

  it('throws ParseError for non-docx input', () => {
    expect(() => readDocx(new TextEncoder().encode('plain text'))).toThrow()
  })
})

function docxFromDocumentXml(documentXml: string): Uint8Array {
  return writeZip([{ name: 'word/document.xml', data: stringToUtf8(documentXml) }])
}
