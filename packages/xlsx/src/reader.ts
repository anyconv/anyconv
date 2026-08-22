import type { SheetData } from '@anyconv/core'
import {
  ParseError,
  attr,
  children,
  firstChild,
  isElement,
  parseXml,
  readZip,
  textOf,
  utf8ToString,
} from '@anyconv/core'
import type { XmlNode } from '@anyconv/core'

function columnFromRef(ref: string): number {
  let col = 0
  for (const ch of ref) {
    if (ch >= 'A' && ch <= 'Z') col = col * 26 + (ch.charCodeAt(0) - 64)
    else if (ch >= 'a' && ch <= 'z') col = col * 26 + (ch.charCodeAt(0) - 96)
    else break
  }
  return col - 1
}

function rowFromRef(ref: string): number {
  const digits = ref.replace(/[^0-9]/g, '')
  return digits === '' ? 0 : Number.parseInt(digits, 10) - 1
}

function loadSharedStrings(files: Map<string, Uint8Array>): string[] {
  const data = files.get('xl/sharedStrings.xml')
  if (!data) return []
  let root: XmlNode
  try {
    root = parseXml(utf8ToString(data))
  } catch {
    return []
  }
  return children(root, 'x:si').map((si) => {
    let out = ''
    const visit = (node: XmlNode): void => {
      for (const child of node.children) {
        if (!isElement(child)) continue
        if (child.tag === 'x:t') out += textOf(child)
        else visit(child)
      }
    }
    visit(si)
    return out
  })
}

function cellValue(cell: XmlNode, sharedStrings: string[]): unknown {
  const type = attr(cell, 't')
  if (type === 'inlineStr') {
    const is = firstChild(cell, 'x:is')
    return is === undefined ? null : textOf(is)
  }
  const vElement = firstChild(cell, 'x:v')
  const raw = vElement !== undefined ? textOf(vElement) : ''
  if (raw === '') return null
  if (type === 's') {
    const index = Number.parseInt(raw, 10)
    return Number.isInteger(index) && index >= 0 && index < sharedStrings.length
      ? sharedStrings[index]
      : null
  }
  if (type === 'b') return raw === '1' || raw.toLowerCase() === 'true'
  if (type === 'str' || type === 'e') return raw
  const num = Number(raw)
  return Number.isFinite(num) ? num : raw
}

function parseSheet(xml: string, sharedStrings: string[]): unknown[][] {
  const root = parseXml(xml)
  const sheetData = firstChild(root, 'x:sheetData')
  if (sheetData === undefined) return []
  const rows: unknown[][] = []
  for (const rowElement of children(sheetData, 'x:row')) {
    const rowAttr = attr(rowElement, 'r')
    const rowIndex = rowAttr !== undefined ? rowFromRef(rowAttr) : rows.length
    while (rows.length <= rowIndex) rows.push([])
    for (const cell of children(rowElement, 'x:c')) {
      const ref = attr(cell, 'r')
      const colIndex = ref !== undefined ? columnFromRef(ref) : rows[rowIndex].length
      while (rows[rowIndex].length <= colIndex) rows[rowIndex].push(null)
      rows[rowIndex][colIndex] = cellValue(cell, sharedStrings)
    }
  }
  return rows
}

export function readXlsx(bytes: Uint8Array): SheetData[] {
  let files: Map<string, Uint8Array>
  try {
    files = new Map(readZip(bytes).map((entry) => [entry.name, entry.data] as const))
  } catch (error) {
    throw new ParseError('xlsx', error instanceof Error ? error.message : String(error))
  }

  const workbookData = files.get('xl/workbook.xml')
  if (!workbookData) throw new ParseError('xlsx', 'missing xl/workbook.xml')

  let workbook: XmlNode
  try {
    workbook = parseXml(utf8ToString(workbookData))
  } catch (error) {
    throw new ParseError('xlsx', error instanceof Error ? error.message : String(error))
  }

  const relTargets = new Map<string, string>()
  const relsData = files.get('xl/_rels/workbook.xml.rels')
  if (relsData) {
    try {
      const relsRoot = parseXml(utf8ToString(relsData))
      for (const rel of children(relsRoot, 'Relationship')) {
        const id = attr(rel, 'Id')
        const target = attr(rel, 'Target')
        if (id !== undefined && target !== undefined) {
          relTargets.set(id, target.replace(/^\//, '').replace(/^xl\//, ''))
        }
      }
    } catch {
      void 0
    }
  }

  const sharedStrings = loadSharedStrings(files)
  const sheetsElement = firstChild(workbook, 'x:sheets')
  const sheetElements = sheetsElement !== undefined ? children(sheetsElement, 'x:sheet') : []

  const result: SheetData[] = []
  sheetElements.forEach((sheetElement, index) => {
    const name = attr(sheetElement, 'name') ?? `Sheet${index + 1}`
    const rid = attr(sheetElement, 'r:id') ?? attr(sheetElement, 'id') ?? `rId${index + 1}`
    const target = relTargets.get(rid) ?? `worksheets/sheet${index + 1}.xml`
    const sheetData = files.get(`xl/${target}`)
    if (!sheetData) throw new ParseError('xlsx', `missing worksheet part for "${name}"`)
    try {
      result.push({ name, rows: parseSheet(utf8ToString(sheetData), sharedStrings) })
    } catch (error) {
      throw new ParseError('xlsx', error instanceof Error ? error.message : String(error))
    }
  })
  return result
}
