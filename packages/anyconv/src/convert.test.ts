import type { DocumentIR } from '@anyconv/core'
import { UnsupportedConversionError, latin1ToString } from '@anyconv/core'
import { readDocx } from '@anyconv/docx'
import { readPdf, writePdf } from '@anyconv/pdf'
import { readXlsx, writeXlsx } from '@anyconv/xlsx'
import { describe, expect, it } from 'vitest'
import { convert } from './convert.js'

const DOC_IR: DocumentIR = {
  title: 'Report',
  blocks: [
    { type: 'heading', level: 1, runs: [{ text: 'Overview' }] },
    { type: 'paragraph', runs: [{ text: 'Growth was strong.' }] },
  ],
}

const ROWS = [
  ['name', 'score'],
  ['alice', 91],
  ['bob', 85],
]

describe('convert: data pipelines', () => {
  it('records -> xlsx -> json roundtrip', async () => {
    const records = [
      { name: 'alice', score: 91 },
      { name: 'bob', score: 85 },
    ]
    const result = await convert(records, { to: 'xlsx' })
    expect(result.data).toBeInstanceOf(Uint8Array)
    expect(result.filename).toBe('converted.xlsx')
    const sheets = readXlsx(result.data as Uint8Array)
    const back = await convert(writeXlsx(sheets), { to: 'json' })
    expect(back.data).toEqual([
      { name: 'alice', score: 91 },
      { name: 'bob', score: 85 },
    ])
  })

  it('csv string -> json with coercion', async () => {
    const csvText = 'name,active,score\n"smith, john",true,42.5\nquiet,false,-3\n'
    const result = await convert(csvText, { to: 'json', filename: 'people' })
    expect(result.filename).toBe('people.json')
    expect(result.mime).toBe('application/json')
    expect(result.data).toEqual([
      { name: 'smith, john', active: true, score: 42.5 },
      { name: 'quiet', active: false, score: -3 },
    ])
  })

  it('json array-of-arrays -> csv quoting', async () => {
    const json = JSON.stringify([
      ['a', 'b'],
      ['x,y', 'say "hi"'],
    ])
    const result = await convert(json, { to: 'csv' })
    expect(result.data).toBe('a,b\r\n"x,y","say ""hi"""\r\n')
  })

  it('xlsx -> pdf via table bridge', async () => {
    const xlsxBytes = writeXlsx([{ name: 'Scores', rows: ROWS }])
    const result = await convert(xlsxBytes, { to: 'pdf' })
    const text = latin1ToString(result.data as Uint8Array)
    expect(text.startsWith('%PDF-')).toBe(true)
    expect(text).toContain('name')
    expect(text).toContain('alice')
  })

  it('records -> docx contains a table when read back', async () => {
    const result = await convert(
      ROWS.map(([name, score]) => ({ name, score })),
      { to: 'docx' },
    )
    const ir = readDocx(result.data as Uint8Array)
    const tables = ir.blocks.filter((block) => block.type === 'table')
    expect(tables).toHaveLength(1)
  })
})

describe('convert: document pipelines', () => {
  it('pdf -> txt extracts text', async () => {
    const pdfBytes = writePdf(DOC_IR)
    const result = await convert(pdfBytes, { to: 'txt' })
    expect(typeof result.data).toBe('string')
    expect(result.data as string).toContain('Overview')
    expect(result.data as string).toContain('Growth was strong.')
  })

  it('pdf -> docx keeps content readable by our docx reader', async () => {
    const pdfBytes = writePdf(DOC_IR)
    const result = await convert(pdfBytes, { to: 'docx' })
    expect((result.data as Uint8Array)[0]).toBe(0x50)
    const ir = readDocx(result.data as Uint8Array)
    const allText = ir.blocks
      .map((block) => (block.runs ? block.runs.map((run) => run.text).join('') : ''))
      .join('\n')
    expect(allText).toContain('Overview')
    expect(allText).toContain('Growth was strong.')
  })

  it('html -> markdown', async () => {
    const html = '<h2>Plan</h2><p>Ship <strong>fast</strong>.</p>'
    const result = await convert(html, { to: 'md' })
    expect(result.from).toBe('html')
    expect(result.to).toBe('md')
    expect(result.data as string).toContain('## Plan')
    expect(result.data as string).toContain('**fast**')
  })

  it('markdown -> docx headings survive', async () => {
    const md = '# Title\n\n- bullet one\n- bullet two\n\n1. first\n2. second\n'
    const result = await convert(md, { to: 'docx' })
    const ir = readDocx(result.data as Uint8Array)
    const headings = ir.blocks.filter((block) => block.type === 'heading')
    expect(headings).toHaveLength(1)
    const listItems = ir.blocks.filter((block) => block.type === 'listItem')
    expect(listItems).toHaveLength(4)
  })

  it('docx -> html roundtrip through IR', async () => {
    const { writeDocx } = await import('@anyconv/docx')
    const docxBytes = writeDocx(DOC_IR)
    const result = await convert(docxBytes, { to: 'html' })
    const html = result.data as string
    expect(html).toContain('<h1>')
    expect(html).toContain('<h1>Overview</h1>')
  })

  it('txt -> pdf renders every line', async () => {
    const result = await convert('Line one.\n\nLine two.', { to: 'pdf', from: 'txt' })
    expect(latin1ToString(result.data as Uint8Array).startsWith('%PDF-')).toBe(true)
    const ir = readPdf(result.data as Uint8Array)
    expect(ir.blocks.length).toBeGreaterThanOrEqual(2)
  })
})

describe('convert: requested matrix paths', () => {
  const csvText = 'region,sales\nnorth,120\nsouth,98'
  const markdown = '# Plan\n\nShip **fast**.\n\n- first\n- second\n'

  it('csv -> xlsx produces a readable workbook', async () => {
    const result = await convert(csvText, { to: 'xlsx', filename: 'sales.xlsx' })
    const bytes = result.data as Uint8Array
    expect(bytes[0]).toBe(0x50)
    expect(bytes[1]).toBe(0x4b)
    const sheets = readXlsx(bytes)
    expect(sheets[0].name).toBe('Sheet1')
    expect(sheets[0].rows[0]).toEqual(['region', 'sales'])
    expect(sheets[0].rows[1][1]).toBe(120)
  })

  it('csv -> pdf renders the table', async () => {
    const result = await convert(csvText, { to: 'pdf' })
    const raw = latin1ToString(result.data as Uint8Array)
    expect(raw.startsWith('%PDF-')).toBe(true)
    expect(raw).toContain('(region)')
    expect(raw).toContain('(north)')
    const gridRects = (raw.match(/ re f/g) ?? []).length
    expect(gridRects).toBeGreaterThan(6)
  })

  it('md -> pdf keeps headings and list content', async () => {
    const result = await convert(markdown, { to: 'pdf' })
    expect(latin1ToString(result.data as Uint8Array).startsWith('%PDF-')).toBe(true)
    const ir = readPdf(result.data as Uint8Array)
    const headings = ir.blocks.filter((block) => block.type === 'heading')
    expect(headings.length).toBeGreaterThanOrEqual(1)
    const text = JSON.stringify(ir)
    expect(text).toContain('Plan')
    expect(text).toContain('first')
  })

  it('html -> pdf renders heading text', async () => {
    const html = '<h2>Billing</h2><p>Invoice total <strong>420</strong>.</p>'
    const result = await convert(html, { to: 'pdf' })
    expect(latin1ToString(result.data as Uint8Array).startsWith('%PDF-')).toBe(true)
    const ir = readPdf(result.data as Uint8Array)
    const text = JSON.stringify(ir)
    expect(text).toContain('Billing')
    expect(text).toContain('Invoice total')
  })
})

describe('convert: reverse quadrant and explicit doc pairs', () => {
  const htmlTable = '<table><tr><th>k</th><th>v</th></tr><tr><td>width</td><td>42</td></tr></table>'
  const markdownTable = '# Data\n\n| k | v |\n| --- | --- |\n| width | 42 |\n'
  const tsvText = 'k\tv\nwidth\t42'

  it('pdf -> html renders heading text', async () => {
    const result = await convert(writePdf(DOC_IR), { to: 'html' })
    const html = result.data as string
    expect(html).toMatch(/<h1[^>]*>.*Overview.*<\/h1>/)
    expect(html).toContain('Growth was strong.')
  })

  it('md -> html keeps headings, lists and formatting', async () => {
    const md = '# Title\n\n- item\n\nShip **fast**.\n'
    const html = await convert(md, { to: 'html' })
    const text = html.data as string
    expect(text).toContain('<h1>Title</h1>')
    expect(text).toContain('<li>item</li>')
    expect(text).toContain('<strong>fast</strong>')
  })

  it('html table -> xlsx roundtrip through readXlsx', async () => {
    const result = await convert(htmlTable, { to: 'xlsx' })
    const sheets = readXlsx(result.data as Uint8Array)
    expect(sheets[0].rows).toEqual([
      ['k', 'v'],
      ['width', '42'],
    ])
  })

  it('docx table -> csv string', async () => {
    const { writeDocx } = await import('@anyconv/docx')
    const docxBytes = writeDocx({
      blocks: [
        {
          type: 'table',
          rows: [
            [
              { runs: [{ text: 'name' }], header: true },
              { runs: [{ text: 'qty' }], header: true },
            ],
            [{ runs: [{ text: 'bolts' }] }, { runs: [{ text: '12' }] }],
          ],
        },
      ],
    })
    const result = await convert(docxBytes, { to: 'csv' })
    expect(result.data).toBe('name,qty\r\nbolts,12\r\n')
  })

  it('md pipe table -> json (values stay strings)', async () => {
    const result = await convert(markdownTable, { to: 'json' })
    expect(result.from).toBe('md')
    expect(result.data).toEqual([{ k: 'width', v: '42' }])
  })

  it('md table -> xlsx -> md table roundtrip', async () => {
    const xlsxResult = await convert(markdownTable, { to: 'xlsx' })
    const backToMd = await convert(xlsxResult.data as Uint8Array, {
      to: 'md',
      filename: 'data.md',
    })
    const md = backToMd.data as string
    expect(md).toContain('| k | v |')
    expect(md).toContain('| width | 42 |')
  })

  it('tsv input auto-detects as csv and coerces numbers', async () => {
    const result = await convert(tsvText, { to: 'json' })
    expect(result.from).toBe('csv')
    expect(result.data).toEqual([{ k: 'width', v: 42 }])
  })

  it('document without tables rejects data targets with a clear error', async () => {
    const { writeDocx } = await import('@anyconv/docx')
    const plainDocx = writeDocx({
      blocks: [{ type: 'paragraph', runs: [{ text: 'no tables here' }] }],
    })
    await expect(convert(plainDocx, { to: 'xlsx' })).rejects.toBeInstanceOf(
      UnsupportedConversionError,
    )
  })
})

describe('convert: edges and errors', () => {
  it('rejects unsupported pairs like pdf -> xlsx', async () => {
    const pdfBytes = writePdf(DOC_IR)
    await expect(convert(pdfBytes, { to: 'xlsx' })).rejects.toBeInstanceOf(
      UnsupportedConversionError,
    )
  })

  it('passes identical formats through untouched', async () => {
    const result = await convert('a,b\n1,2', { to: 'csv' })
    expect(result.from).toBe('csv')
    expect(result.to).toBe('csv')
    expect(result.data).toBe('a,b\n1,2')
  })

  it('honors explicit from override over detection', async () => {
    const looksLikeJsonButIsTxt = '[not] {valid} json'
    const result = await convert(looksLikeJsonButIsTxt, { to: 'txt', from: 'txt' })
    expect(result.from).toBe('txt')
    expect(result.data).toBe(looksLikeJsonButIsTxt)
  })

  it('throws for undetectable binary garbage without from hint', async () => {
    await expect(convert(new Uint8Array([1, 2, 3, 4, 5]), { to: 'txt' })).rejects.toThrow()
  })

  it('derives filenames from File-like inputs when provided a filename option', async () => {
    const result = await convert('hello', { to: 'md', filename: 'notes.md' })
    expect(result.filename).toBe('notes.md')
  })
})
