import type { DocumentIR } from '@anyconv/core'
import { latin1ToString } from '@anyconv/core'
import { describe, expect, it } from 'vitest'
import { readPdf } from './reader'
import { writePdf } from './writer'

const SAMPLE_IR: DocumentIR = {
  title: 'Quarterly Report',
  blocks: [
    { type: 'heading', level: 1, runs: [{ text: 'Overview' }] },
    {
      type: 'paragraph',
      runs: [
        { text: 'This document describes ' },
        { text: 'important', bold: true },
        { text: ' findings about the ' },
        { text: 'quarterly results', italic: true },
        { text: '.' },
      ],
    },
    {
      type: 'listItem',
      ordered: false,
      level: 0,
      runs: [{ text: 'Revenue grew by twelve percent' }],
    },
    { type: 'listItem', ordered: false, level: 0, runs: [{ text: 'Costs remained flat' }] },
    { type: 'listItem', ordered: true, level: 0, runs: [{ text: 'First action item' }] },
    { type: 'listItem', ordered: true, level: 0, runs: [{ text: 'Second action item' }] },
    { type: 'pageBreak' },
    { type: 'heading', level: 2, runs: [{ text: 'Details' }] },
    {
      type: 'table',
      rows: [
        [
          { runs: [{ text: 'Region' }], header: true },
          { runs: [{ text: 'Sales' }], header: true },
        ],
        [{ runs: [{ text: 'North' }] }, { runs: [{ text: '120' }] }],
        [{ runs: [{ text: 'South' }] }, { runs: [{ text: '98' }] }],
      ],
    },
  ],
}

describe('writePdf', () => {
  it('produces a pdf starting with the header magic', () => {
    const bytes = writePdf(SAMPLE_IR)
    const head = latin1ToString(bytes.subarray(0, 5))
    expect(head).toBe('%PDF-')
    expect(latin1ToString(bytes.subarray(-6)).trimEnd()).toBe('%%EOF')
  })

  it('creates multiple pages when content overflows', () => {
    const manyParagraphs: DocumentIR = {
      blocks: Array.from({ length: 120 }, (_, i) => ({
        type: 'paragraph' as const,
        runs: [{ text: `Paragraph number ${i} with some filler text to occupy vertical space.` }],
      })),
    }
    const bytes = writePdf(manyParagraphs)
    const pageCount = (latin1ToString(bytes).match(/\/Type \/Page[^s]/g) ?? []).length
    expect(pageCount).toBeGreaterThan(1)
  })
})

describe('readPdf + writePdf roundtrip', () => {
  it('extracts the original text back out', () => {
    const bytes = writePdf(SAMPLE_IR)
    const ir = readPdf(bytes)
    const allText = ir.blocks
      .map((block) =>
        block.type === 'table'
          ? block.rows
              .map((row) => row.map((cell) => cell.runs.map((run) => run.text).join('')).join('|'))
              .join(' ')
          : block.runs === undefined
            ? ''
            : block.runs.map((run) => run.text).join(''),
      )
      .join('\n')
    expect(allText).toContain('Overview')
    expect(allText).toContain('This document describes')
    expect(allText).toContain('important')
    expect(allText).toContain('quarterly results')
    expect(allText).toContain('Revenue grew by twelve percent')
    expect(allText).toContain('Costs remained flat')
    expect(allText).toContain('action item')
  })

  it('detects headings by font size ratio', () => {
    const ir = readPdf(writePdf(SAMPLE_IR))
    const headings = ir.blocks.filter((block) => block.type === 'heading')
    expect(headings.length).toBeGreaterThanOrEqual(2)
  })

  it('handles special characters through sanitization', () => {
    const ir: DocumentIR = {
      blocks: [
        {
          type: 'paragraph',
          runs: [{ text: 'Curly \u201Cquotes\u201D, em\u2014dash and caf\u00E9 accent survive' }],
        },
      ],
    }
    const result = readPdf(writePdf(ir))
    const text = JSON.stringify(result)
    expect(text).toContain('quotes')
    expect(text).toContain('caf')
  })

  it('throws ParseError for non-pdf input', () => {
    expect(() => readPdf(new TextEncoder().encode('definitely not a pdf'))).toThrow()
  })
  it('keeps every row when a table spans page breaks', () => {
    const rows = [
      [
        { runs: [{ text: 'Id' }], header: true },
        { runs: [{ text: 'Value' }], header: true },
      ],
    ]
    for (let i = 0; i < 80; i++) {
      rows.push([{ runs: [{ text: `row-${i}` }] }, { runs: [{ text: `${i}` }] }])
    }
    const ir: DocumentIR = { blocks: [{ type: 'table', rows }] }
    const text = JSON.stringify(readPdf(writePdf(ir)))
    let found = 0
    for (let i = 0; i < 80; i++) {
      if (text.includes(`row-${i}`)) found++
    }
    expect(found).toBe(80)
  })
})
