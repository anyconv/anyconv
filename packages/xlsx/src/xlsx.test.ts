import type { SheetData } from '@anyconv/core'
import { stringToUtf8, writeZip } from '@anyconv/core'
import { describe, expect, it } from 'vitest'
import { readXlsx } from './reader'
import { writeXlsx } from './writer'

const SAMPLE_SHEETS: SheetData[] = [
  {
    name: 'People',
    rows: [
      ['name', 'age', 'active'],
      ['Alice', 30, true],
      ['Bob', 25.5, false],
      ['Carol', null, true],
    ],
  },
  {
    name: 'Ünicode ✓',
    rows: [
      ['emoji', 'text'],
      ['🎉', 'café <&> "quoted"'],
    ],
  },
]

describe('writeXlsx + readXlsx roundtrip', () => {
  it('preserves sheets, names and typed values', () => {
    const bytes = writeXlsx(SAMPLE_SHEETS)
    expect(bytes[0]).toBe(0x50)
    expect(bytes[1]).toBe(0x4b)
    expect(readXlsx(bytes)).toEqual(SAMPLE_SHEETS)
  })

  it('roundtrips a single sheet with default name', () => {
    const sheets: SheetData[] = [
      {
        name: 'Sheet1',
        rows: [
          [1, 'a'],
          [2, 'b'],
        ],
      },
    ]
    expect(readXlsx(writeXlsx(sheets))).toEqual(sheets)
  })

  it('applies the sheetName option to the first sheet', () => {
    const bytes = writeXlsx([{ name: 'Original', rows: [[1]] }], { sheetName: 'Renamed' })
    expect(readXlsx(bytes)[0].name).toBe('Renamed')
  })

  it('handles empty workbooks', () => {
    const bytes = writeXlsx([])
    const readBack = readXlsx(bytes)
    expect(readBack).toHaveLength(1)
    expect(readBack[0].rows).toEqual([])
  })

  it('handles sparse grids with gaps', () => {
    const rows: unknown[][] = []
    rows.push(['A'])
    rows.push([])
    rows[0].push(null, 'D')
    const sheets: SheetData[] = [{ name: 'Sparse', rows: [['a', null, null, 'd'], []] }]
    const readBack = readXlsx(writeXlsx(sheets))
    expect(readBack[0].rows).toEqual([['a', null, null, 'd'], []])
    void rows
  })
})

describe('readXlsx robustness', () => {
  it('throws ParseError on non-xlsx input', () => {
    expect(() => readXlsx(new TextEncoder().encode('not an xlsx'))).toThrow()
  })

  it('reads shared-string cells', () => {
    const sharedStringsXml =
      '<?xml version="1.0"?><x:sst xmlns:x="urn:x" count="2">' +
      '<x:si><x:t>Alpha</x:t></x:si><x:si><x:r><x:t>Be</x:t></x:r><x:r><x:t>ta</x:t></x:r></x:si></x:sst>'
    const sheet1Xml =
      '<?xml version="1.0"?><x:worksheet xmlns:x="urn:x"><x:sheetData>' +
      '<x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="s"><x:v>1</x:v></x:c></x:row>' +
      '</x:sheetData></x:worksheet>'
    const workbookXml =
      '<?xml version="1.0"?><x:workbook xmlns:x="urn:x" xmlns:r="urn:r"><x:sheets>' +
      '<x:sheet name="S" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>'
    const relsXml =
      '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'
    const bytes = writeZip([
      { name: 'xl/workbook.xml', data: stringToUtf8(workbookXml) },
      { name: 'xl/_rels/workbook.xml.rels', data: stringToUtf8(relsXml) },
      { name: 'xl/sharedStrings.xml', data: stringToUtf8(sharedStringsXml) },
      { name: 'xl/worksheets/sheet1.xml', data: stringToUtf8(sheet1Xml) },
    ])
    expect(readXlsx(bytes)[0].rows).toEqual([['Alpha', 'Beta']])
  })
})
