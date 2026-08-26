import type {
  Block,
  ConvertOptions,
  ConvertResult,
  DocumentIR,
  Format,
  SheetData,
} from '@anyconv/core'
import {
  MIME_TYPES,
  UnrecognizedFormatError,
  UnsupportedConversionError,
  detectFormat,
  parseCsv,
  stringifyCsv,
  utf8ToString,
} from '@anyconv/core'

type PdfEngine = typeof import('@anyconv/pdf')
type DocxEngine = typeof import('@anyconv/docx')
type XlsxEngine = typeof import('@anyconv/xlsx')
type MarkupEngine = typeof import('@anyconv/markup')

const loadPdf = (): Promise<PdfEngine> => import('@anyconv/pdf')
const loadDocx = (): Promise<DocxEngine> => import('@anyconv/docx')
const loadXlsx = (): Promise<XlsxEngine> => import('@anyconv/xlsx')
const loadMarkup = (): Promise<MarkupEngine> => import('@anyconv/markup')

export type ConvertInput =
  | Uint8Array
  | string
  | ArrayBuffer
  | Record<string, unknown>[]
  | unknown[][]
  | SheetData
  | SheetData[]

const DOC_FORMATS: readonly Format[] = ['pdf', 'docx', 'html', 'md', 'txt']
const DATA_FORMATS: readonly Format[] = ['xlsx', 'csv', 'json']

export type BinaryTarget = Extract<Format, 'pdf' | 'docx' | 'xlsx'>
export type TextTarget = Extract<Format, 'html' | 'md' | 'txt' | 'csv'>

type NormalizedInput =
  | { kind: 'bytes'; bytes: Uint8Array }
  | { kind: 'text'; text: string }
  | { kind: 'records'; records: Record<string, unknown>[] }
  | { kind: 'rows'; rows: unknown[][] }
  | { kind: 'sheets'; sheets: SheetData[] }
  | { kind: 'sheet'; sheet: SheetData }

function isBlob(value: unknown): value is Blob {
  return typeof Blob !== 'undefined' && value instanceof Blob
}

function isSheetData(value: unknown): value is SheetData {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as SheetData).name === 'string' &&
    Array.isArray((value as SheetData).rows)
  )
}

function isSheetDataArray(value: unknown): value is SheetData[] {
  return Array.isArray(value) && value.length > 0 && value.every(isSheetData)
}

function isRowsArray(value: unknown): value is unknown[][] {
  return Array.isArray(value) && value.length > 0 && value.every((entry) => Array.isArray(entry))
}

async function normalizeInput(input: ConvertInput): Promise<NormalizedInput> {
  if (typeof input === 'string') return { kind: 'text', text: input }
  if (input instanceof Uint8Array) return { kind: 'bytes', bytes: input }
  if (input instanceof ArrayBuffer) return { kind: 'bytes', bytes: new Uint8Array(input) }
  if (isBlob(input)) return { kind: 'bytes', bytes: new Uint8Array(await input.arrayBuffer()) }
  if (isSheetData(input)) return { kind: 'sheet', sheet: input }
  if (Array.isArray(input)) {
    if (input.length === 0) return { kind: 'records', records: [] }
    if (isSheetDataArray(input)) return { kind: 'sheets', sheets: input }
    if (isRowsArray(input)) return { kind: 'rows', rows: input }
    return { kind: 'records', records: input as Record<string, unknown>[] }
  }
  throw new UnsupportedConversionError(typeof input, 'any supported format')
}

function resolveFromFormat(source: NormalizedInput, explicit?: Format): Format {
  if (explicit !== undefined) return explicit
  if (
    source.kind === 'records' ||
    source.kind === 'rows' ||
    source.kind === 'sheets' ||
    source.kind === 'sheet'
  )
    return 'json'
  const detected = detectFormat(source.kind === 'bytes' ? source.bytes : source.text)
  if (detected === null) {
    throw new UnrecognizedFormatError('input is text but its format could not be determined')
  }
  return detected
}

function requireBytes(source: NormalizedInput): Uint8Array {
  if (source.kind === 'bytes') return source.bytes
  throw new UnsupportedConversionError('this input type', 'a binary format')
}

function requireText(source: NormalizedInput): string {
  if (source.kind === 'text') return source.text
  if (source.kind === 'bytes') return utf8ToString(source.bytes)
  throw new UnsupportedConversionError('record arrays', 'a text format')
}

function sheetsFromJsonValue(value: unknown): SheetData[] {
  if (Array.isArray(value)) {
    const objects = value.filter(
      (entry): entry is Record<string, unknown> =>
        typeof entry === 'object' && entry !== null && !Array.isArray(entry),
    )
    if (objects.length === value.length && value.length > 0) {
      const header: string[] = []
      for (const record of objects) {
        for (const key of Object.keys(record)) {
          if (!header.includes(key)) header.push(key)
        }
      }
      const rows: unknown[][] = [header]
      for (const record of objects) {
        rows.push(header.map((key) => record[key] ?? null))
      }
      return [{ name: 'Sheet1', rows }]
    }
    if (value.every((entry) => Array.isArray(entry))) {
      return [{ name: 'Sheet1', rows: value as unknown[][] }]
    }
    return [{ name: 'Sheet1', rows: [] }]
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const entries = Object.entries(value as Record<string, unknown>)
    return [{ name: 'Sheet1', rows: [['key', 'value'], ...entries.map(([k, v]) => [k, v])] }]
  }
  throw new UnsupportedConversionError('this JSON shape', 'a tabular format')
}

function sheetsToJsonValue(sheets: SheetData[]): unknown {
  const sheetToObject = (sheet: SheetData): unknown => {
    const [headerRow, ...dataRows] = sheet.rows
    if (headerRow === undefined) return []
    const headers = headerRow.map((cell, index) =>
      typeof cell === 'string' ? cell : `col${index + 1}`,
    )
    return dataRows.map((row) => {
      const record: Record<string, unknown> = {}
      headers.forEach((key, index) => {
        record[key] = row[index] ?? null
      })
      return record
    })
  }
  if (sheets.length === 1) return sheets[0] !== undefined ? sheetToObject(sheets[0]) : []
  const result: Record<string, unknown> = {}
  for (const sheet of sheets) result[sheet.name] = sheetToObject(sheet)
  return result
}

export function sheetsToIr(sheets: SheetData[]): DocumentIR {
  const blocks: Block[] = []
  const multiple = sheets.length > 1
  for (const sheet of sheets) {
    if (multiple && sheet.name.trim() !== '') {
      blocks.push({ type: 'heading', level: 2, runs: [{ text: sheet.name }] })
    }
    if (sheet.rows.length > 0) {
      blocks.push({
        type: 'table',
        rows: sheet.rows.map((row, rowIndex) =>
          row.map((value) => ({
            runs: [{ text: value === null || value === undefined ? '' : String(value) }],
            ...(rowIndex === 0 ? ({ header: true } as const) : {}),
          })),
        ),
      })
    }
  }
  return { blocks }
}

const TABLE_SOURCE_FORMATS: readonly Format[] = ['docx', 'html', 'md']

export function irToSheets(ir: DocumentIR): SheetData[] {
  const tables = ir.blocks.filter(
    (block): block is Extract<Block, { type: 'table' }> => block.type === 'table',
  )
  if (tables.length === 0) {
    throw new UnsupportedConversionError('document without tables', 'a spreadsheet format')
  }
  return tables.map((table, index) => ({
    name: index === 0 ? 'Sheet1' : `Table${index + 1}`,
    rows: table.rows.map((row) => row.map((cell) => cell.runs.map((run) => run.text).join(''))),
  }))
}

async function readSheets(source: NormalizedInput, from: Format): Promise<SheetData[]> {
  if (source.kind === 'rows') return [{ name: 'Sheet1', rows: source.rows }]
  if (source.kind === 'sheet') return [source.sheet]
  if (source.kind === 'sheets') return source.sheets
  switch (from) {
    case 'xlsx':
      return (await loadXlsx()).readXlsx(requireBytes(source))
    case 'csv':
      return [{ name: 'Sheet1', rows: parseCsv(requireText(source)) }]
    case 'json': {
      if (source.kind === 'records') return sheetsFromJsonValue(source.records)
      let parsed: unknown
      try {
        parsed = JSON.parse(requireText(source))
      } catch (_error) {
        throw new UnsupportedConversionError('invalid JSON', 'a JSON array or object')
      }
      return sheetsFromJsonValue(parsed)
    }
    default:
      throw new UnsupportedConversionError(from, 'a data format')
  }
}

async function readDocument(source: NormalizedInput, from: Format): Promise<DocumentIR> {
  switch (from) {
    case 'pdf':
      return (await loadPdf()).readPdf(requireBytes(source))
    case 'docx':
      return (await loadDocx()).readDocx(requireBytes(source))
    case 'html':
      return (await loadMarkup()).readHtml(requireText(source))
    case 'md':
      return (await loadMarkup()).readMarkdown(requireText(source))
    case 'txt':
      return (await loadMarkup()).readText(requireText(source))
    default:
      throw new UnsupportedConversionError(from, 'a document format')
  }
}

async function writeDocument(
  ir: DocumentIR,
  to: Format,
  options: ConvertOptions,
): Promise<Uint8Array | string> {
  switch (to) {
    case 'pdf':
      return (await loadPdf()).writePdf(ir, options.pdf)
    case 'docx':
      return (await loadDocx()).writeDocx(ir, options.docx)
    case 'html':
      return (await loadMarkup()).writeHtml(ir)
    case 'md':
      return (await loadMarkup()).writeMarkdown(ir)
    case 'txt':
      return (await loadMarkup()).writePlainText(ir)
    default:
      throw new UnsupportedConversionError('documents', to)
  }
}

async function writeSheets(
  sheets: SheetData[],
  to: Format,
  options: ConvertOptions,
): Promise<Uint8Array | string | unknown> {
  switch (to) {
    case 'xlsx': {
      let targetSheets = sheets
      if (options.xlsx?.sheets !== undefined) targetSheets = options.xlsx.sheets
      if (options.xlsx?.sheetNames !== undefined) {
        const names = options.xlsx.sheetNames
        targetSheets = targetSheets.map((sheet, index) => ({
          ...sheet,
          name: names[index] ?? sheet.name,
        }))
      }
      return (await loadXlsx()).writeXlsx(targetSheets, options.xlsx)
    }
    case 'csv':
      return stringifyCsv(sheets[0]?.rows ?? [], options.csv?.delimiter ?? ',')
    case 'json':
      return sheetsToJsonValue(sheets)
    default:
      throw new UnsupportedConversionError('spreadsheets', to)
  }
}

function resolveFilename(input: ConvertInput, options: ConvertOptions): string {
  let base = options.filename
  if (base === undefined) {
    base = typeof File !== 'undefined' && input instanceof File ? input.name : 'converted'
    base = base.replace(/\.[A-Za-z0-9]+$/, '')
    if (base === '') base = 'converted'
  }
  const suffix = `.${options.to}`
  return base.endsWith(suffix) ? base : `${base}${suffix}`
}

export function supportedConversions(): [Format, Format][] {
  const pairs: [Format, Format][] = []
  for (const from of DOC_FORMATS) {
    for (const to of DOC_FORMATS) {
      if (from !== to) pairs.push([from, to])
    }
  }
  for (const from of DATA_FORMATS) {
    for (const to of [...DATA_FORMATS, ...DOC_FORMATS]) {
      if (from !== to) pairs.push([from, to])
    }
  }
  for (const from of TABLE_SOURCE_FORMATS) {
    for (const to of DATA_FORMATS) pairs.push([from, to])
  }
  return pairs
}

const SUPPORTED_PAIRS = new Set(supportedConversions().map(([from, to]) => `${from}>${to}`))

export async function convert(
  input: ConvertInput,
  options: ConvertOptions & { to: BinaryTarget },
): Promise<ConvertResult<Uint8Array>>
export async function convert(
  input: ConvertInput,
  options: ConvertOptions & { to: TextTarget },
): Promise<ConvertResult<string>>
export async function convert(
  input: ConvertInput,
  options: ConvertOptions & { to: 'json' },
): Promise<ConvertResult<unknown>>
export async function convert(input: ConvertInput, options: ConvertOptions): Promise<ConvertResult>
export async function convert(
  input: ConvertInput,
  options: ConvertOptions,
): Promise<ConvertResult> {
  const { to } = options
  if (!DOC_FORMATS.includes(to) && !DATA_FORMATS.includes(to)) {
    throw new UnsupportedConversionError('unknown format', to)
  }

  const source = await normalizeInput(input)
  const from = resolveFromFormat(source, options.from)

  if (from !== to && !SUPPORTED_PAIRS.has(`${from}>${to}`)) {
    throw new UnsupportedConversionError(from, to)
  }

  const filename = resolveFilename(input, options)
  const mime = MIME_TYPES[to]

  if (from === to) {
    const data =
      source.kind === 'bytes'
        ? source.bytes.slice()
        : source.kind === 'text'
          ? source.text
          : source.kind === 'records'
            ? source.records.map((record) => ({ ...record }))
            : source.kind === 'rows'
              ? source.rows.map((row) => [...row])
              : source.kind === 'sheet'
                ? { ...source.sheet, rows: source.sheet.rows.map((row) => [...row]) }
                : source.sheets.map((sheet) => ({
                    ...sheet,
                    rows: sheet.rows.map((row) => [...row]),
                  }))
    return { data, mime, filename, from, to }
  }

  let data: Uint8Array | string | unknown
  if (DATA_FORMATS.includes(from)) {
    const sheets = await readSheets(source, from)
    data = DATA_FORMATS.includes(to)
      ? await writeSheets(sheets, to, options)
      : await writeDocument(sheetsToIr(sheets), to, options)
  } else {
    const ir = await readDocument(source, from)
    data = DATA_FORMATS.includes(to)
      ? await writeSheets(irToSheets(ir), to, options)
      : await writeDocument(ir, to, options)
  }

  return { data, mime, filename, from, to }
}
