import type { SheetData, XlsxWriteOptions } from '@anyconv/core'
import { escapeXml, stringToUtf8, writeZip } from '@anyconv/core'
import type { ZipEntry } from '@anyconv/core'

const X_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

function columnLetters(index: number): string {
  let n = index + 1
  let out = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    out = String.fromCharCode(65 + rem) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

function cellRef(row: number, col: number): string {
  return `${columnLetters(col)}${row + 1}`
}

function cellXml(value: unknown, row: number, col: number): string {
  const ref = cellRef(row, col)
  if (value === null || value === undefined) return ''
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `<x:c r="${ref}"><x:v>${value}</x:v></x:c>`
  }
  if (typeof value === 'boolean') {
    return `<x:c r="${ref}" t="b"><x:v>${value ? 1 : 0}</x:v></x:c>`
  }
  const text = value instanceof Date ? value.toISOString() : String(value)
  return `<x:c r="${ref}" t="inlineStr"><x:is><x:t xml:space="preserve">${escapeXml(text)}</x:t></x:is></x:c>`
}

function sheetXml(sheet: SheetData): string {
  const columnCount = sheet.rows.reduce((max, row) => Math.max(max, row.length), 0)
  const widths: number[] = []
  for (let col = 0; col < columnCount; col++) {
    let width = 0
    for (const row of sheet.rows) {
      const value = row[col]
      if (value === null || value === undefined) continue
      width = Math.max(width, (value instanceof Date ? value.toISOString() : String(value)).length)
    }
    widths.push(Math.min(width + 2, 50))
  }
  const cols =
    columnCount === 0
      ? ''
      : `<x:cols>${widths
          .map((w, i) => `<x:col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
          .join('')}</x:cols>`

  let rowsXml = ''
  sheet.rows.forEach((row, rowIndex) => {
    let cellsXml = ''
    row.forEach((value, colIndex) => {
      cellsXml += cellXml(value, rowIndex, colIndex)
    })
    rowsXml += `<x:row r="${rowIndex + 1}">${cellsXml}</x:row>`
  })

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><x:worksheet xmlns:x="${X_NS}">${cols}<x:sheetData>${rowsXml}</x:sheetData></x:worksheet>`
}

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><x:styleSheet xmlns:x="${X_NS}"><x:fonts count="1"><x:font><x:sz val="11"/><x:name val="Calibri"/></x:font></x:fonts><x:fills count="2"><x:fill><x:patternFill patternType="none"/></x:fill><x:fill><x:patternFill patternType="gray125"/></x:fill></x:fills><x:borders count="1"><x:border/></x:borders><x:cellStyleXfs count="1"><x:xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></x:cellStyleXfs><x:cellXfs count="1"><x:xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></x:cellXfs></x:styleSheet>`

export function writeXlsx(sheets: SheetData[], options?: XlsxWriteOptions): Uint8Array {
  const resolved: SheetData[] =
    sheets.length === 0 ? [{ name: 'Sheet1', rows: [] }] : sheets.map((sheet, _i) => ({ ...sheet }))
  if (options?.sheetName !== undefined && resolved.length > 0) {
    resolved[0] = { ...resolved[0], name: options.sheetName }
  }
  if (options?.sheetNames !== undefined) {
    for (let i = 0; i < resolved.length && i < options.sheetNames.length; i++) {
      const name = options.sheetNames[i]
      if (name !== undefined && name.trim() !== '') resolved[i] = { ...resolved[i], name }
    }
  }
  if (options?.sheets !== undefined && options.sheets.length > 0) {
    return writeXlsx(options.sheets, { ...options, sheets: undefined, sheetNames: undefined })
  }

  const entries: ZipEntry[] = []
  let sheetsOverride = ''
  let workbookRels = ''
  const worksheetEntries: ZipEntry[] = []

  resolved.forEach((sheet, index) => {
    const number = index + 1
    const safeName = sheet.name.replace(/[\\/*?:[\]]/g, '_').slice(0, 31) || `Sheet${number}`
    sheetsOverride += `<x:sheet name="${escapeXml(safeName)}" sheetId="${number}" r:id="rId${number}"/>`
    workbookRels += `<Relationship Id="rId${number}" Type="${R_NS}/worksheet" Target="worksheets/sheet${number}.xml"/>`
    worksheetEntries.push({
      name: `xl/worksheets/sheet${number}.xml`,
      data: stringToUtf8(sheetXml({ ...sheet, name: safeName })),
    })
  })

  entries.push(
    {
      name: '[Content_Types].xml',
      data: stringToUtf8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${resolved
          .map(
            (_, i) =>
              `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
          )
          .join('')}</Types>`,
      ),
    },
    {
      name: '_rels/.rels',
      data: stringToUtf8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R_NS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      ),
    },
    {
      name: 'xl/workbook.xml',
      data: stringToUtf8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><x:workbook xmlns:x="${X_NS}" xmlns:r="${R_NS}"><x:sheets>${sheetsOverride}</x:sheets></x:workbook>`,
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: stringToUtf8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${workbookRels}</Relationships>`,
      ),
    },
    { name: 'xl/styles.xml', data: stringToUtf8(STYLES_XML) },
    ...worksheetEntries,
  )

  return writeZip(entries)
}
