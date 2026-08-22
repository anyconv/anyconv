import type { DocumentIR } from '@anyconv/core'
import { describe, expect, it } from 'vitest'
import { readHtml } from './html-reader.js'
import { writeHtml } from './html-writer.js'
import { readMarkdown } from './markdown-reader.js'
import { writeMarkdown } from './markdown-writer.js'
import { writePlainText } from './text-writer.js'

describe('readHtml', () => {
  it('parses headings, paragraphs and inline formatting', () => {
    const ir = readHtml('<h1>Title</h1><p>Plain <strong>bold</strong> <em>italic</em></p>')
    expect(ir.blocks).toEqual([
      { type: 'heading', level: 1, runs: [{ text: 'Title' }] },
      {
        type: 'paragraph',
        runs: [
          { text: 'Plain ' },
          { text: 'bold', bold: true },
          { text: ' ' },
          { text: 'italic', italic: true },
        ],
      },
    ])
    const text = ir.blocks
      .map((block) =>
        block.type === 'paragraph' ? block.runs.map((run) => run.text).join('') : '',
      )
      .join('')
    expect(text).toBe('Plain bold italic')
  })

  it('decodes html entities', () => {
    const ir = readHtml('<p>Fish &amp; Chips &lt;3 &#65;&#x42;</p>')
    const text = JSON.stringify(ir)
    expect(text).toContain('Fish')
    expect(text).toContain('Chips')
  })

  it('parses unordered and ordered lists', () => {
    const ir = readHtml('<ul><li>alpha</li><li>beta</li></ul><ol><li>one</li><li>two</li></ol>')
    expect(ir.blocks).toEqual([
      { type: 'listItem', ordered: false, level: 0, runs: [{ text: 'alpha' }] },
      { type: 'listItem', ordered: false, level: 0, runs: [{ text: 'beta' }] },
      { type: 'listItem', ordered: true, level: 0, runs: [{ text: 'one' }] },
      { type: 'listItem', ordered: true, level: 0, runs: [{ text: 'two' }] },
    ])
  })

  it('parses tables with header rows', () => {
    const ir = readHtml('<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>')
    expect(ir.blocks).toEqual([
      {
        type: 'table',
        rows: [
          [
            { runs: [{ text: 'A' }], header: true },
            { runs: [{ text: 'B' }], header: true },
          ],
          [{ runs: [{ text: '1' }] }, { runs: [{ text: '2' }] }],
        ],
      },
    ])
  })

  it('drops script content', () => {
    const ir = readHtml('<p>safe</p><script>alert(1)</script><p>more</p>')
    const text = JSON.stringify(ir)
    expect(text).not.toContain('alert')
    expect(text).toContain('safe')
  })
})

describe('writeHtml + readHtml roundtrip', () => {
  it('preserves document structure', () => {
    const ir: DocumentIR = {
      title: 'Doc',
      blocks: [
        { type: 'heading', level: 2, runs: [{ text: 'Section' }] },
        {
          type: 'paragraph',
          runs: [{ text: 'Text with ' }, { text: 'emphasis', bold: true }, { text: '.' }],
        },
        { type: 'listItem', ordered: false, level: 0, runs: [{ text: 'item' }] },
        { type: 'pageBreak' },
        {
          type: 'table',
          rows: [
            [
              { runs: [{ text: 'H' }], header: true },
              { runs: [{ text: 'V' }], header: true },
            ],
            [{ runs: [{ text: 'a < b' }] }, { runs: [{ text: '&' }] }],
          ],
        },
      ],
    }
    const html = writeHtml(ir)
    expect(html).toContain('<title>Doc</title>')
    const roundTripped = readHtml(html)
    expect(roundTripped.blocks).toEqual(ir.blocks.filter((block) => block.type !== 'pageBreak'))
  })
})

describe('writeMarkdown', () => {
  it('renders headings, formatting, lists and tables', () => {
    const ir: DocumentIR = {
      blocks: [
        { type: 'heading', level: 2, runs: [{ text: 'Plan' }] },
        {
          type: 'paragraph',
          runs: [{ text: 'Use ' }, { text: 'anyconv', bold: true }, { text: ' today.' }],
        },
        { type: 'listItem', ordered: false, level: 0, runs: [{ text: 'first' }] },
        { type: 'listItem', ordered: true, level: 0, runs: [{ text: 'step one' }] },
        { type: 'listItem', ordered: true, level: 0, runs: [{ text: 'step two' }] },
        {
          type: 'table',
          rows: [
            [
              { runs: [{ text: 'k' }], header: true },
              { runs: [{ text: 'v' }], header: true },
            ],
            [{ runs: [{ text: 'a|b' }] }, { runs: [{ text: 'c' }] }],
          ],
        },
      ],
    }
    const md = writeMarkdown(ir)
    expect(md).toContain('## Plan')
    expect(md).toContain('**anyconv**')
    expect(md).toContain('- first')
    expect(md).toContain('1. step one')
    expect(md).toContain('2. step two')
    expect(md).toContain('| a\\|b | c |')
    expect(md.split('\n').some((line) => line.trim() === '| --- | --- |')).toBe(true)
  })

  it('escapes markdown special characters in code runs', () => {
    const md = writeMarkdown({
      blocks: [{ type: 'paragraph', runs: [{ text: 'x = 1', code: true }] }],
    })
    expect(md).toContain('`x = 1`')
  })

  it('parses GFM pipe tables with escaped pipes', () => {
    const md = '| k | v |\n| --- | --- |\n| a\\|b | `x` |\n| c | d |'
    const ir = readMarkdown(md)
    expect(ir.blocks).toEqual([
      {
        type: 'table',
        rows: [
          [
            { runs: [{ text: 'k' }], header: true },
            { runs: [{ text: 'v' }], header: true },
          ],
          [{ runs: [{ text: 'a|b' }] }, { runs: [{ text: 'x', code: true }] }],
          [{ runs: [{ text: 'c' }] }, { runs: [{ text: 'd' }] }],
        ],
      },
    ])
  })

  it('roundtrips markdown tables through write -> read', () => {
    const ir: DocumentIR = {
      blocks: [
        { type: 'heading', level: 3, runs: [{ text: 'T' }] },
        {
          type: 'table',
          rows: [
            [
              { runs: [{ text: 'H1' }], header: true },
              { runs: [{ text: 'H2' }], header: true },
            ],
            [{ runs: [{ text: 'pipe | here' }] }, { runs: [{ text: '*lit*', bold: true }] }],
          ],
        },
      ],
    }
    const roundTripped = readMarkdown(writeMarkdown(ir))
    expect(roundTripped.blocks[1]).toEqual(ir.blocks[1])
  })
})

describe('writePlainText', () => {
  it('produces readable plain text with tab tables', () => {
    const ir: DocumentIR = {
      blocks: [
        { type: 'heading', level: 1, runs: [{ text: 'Report' }] },
        { type: 'paragraph', runs: [{ text: 'Body text.' }] },
        {
          type: 'table',
          rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }]],
        },
      ],
    }
    const text = writePlainText(ir)
    expect(text).toContain('Report\nBody text.')
    expect(text).toContain('A\tB')
  })
})
