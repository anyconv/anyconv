export type Format = 'pdf' | 'docx' | 'xlsx' | 'csv' | 'json' | 'html' | 'md' | 'txt'

export interface InlineRun {
  text: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  code?: boolean
  link?: string
}

export interface TableCell {
  runs: InlineRun[]
  header?: boolean
}

export type Block =
  | { type: 'heading'; level: number; runs: InlineRun[] }
  | { type: 'paragraph'; runs: InlineRun[] }
  | { type: 'listItem'; ordered: boolean; level: number; runs: InlineRun[] }
  | { type: 'table'; rows: TableCell[][] }
  | { type: 'pageBreak' }

export interface DocumentIR {
  title?: string
  blocks: Block[]
}

export interface SheetData {
  name: string
  rows: unknown[][]
}

export interface PdfMargins {
  top?: number
  bottom?: number
  left?: number
  right?: number
}

export interface PdfHeaderFooter {
  text?: string
  fontSize?: number
  align?: 'left' | 'center' | 'right'
}

export interface PdfPageNumbers {
  enabled?: boolean
  template?: string
  fontSize?: number
  align?: 'left' | 'center' | 'right'
}

export interface PdfWriteOptions {
  pageSize?: 'A4' | 'Letter'
  orientation?: 'portrait' | 'landscape'
  margin?: number | PdfMargins
  padding?: number | PdfMargins
  fontSize?: number
  fontFamily?: 'helvetica' | 'times' | 'courier'
  header?: string | PdfHeaderFooter
  footer?: string | PdfHeaderFooter
  showPageNumbers?: boolean
  pageNumbers?: boolean | PdfPageNumbers
}

export interface DocxWriteOptions {
  fontFamily?: string
  fontSize?: number
}

export interface XlsxWriteOptions {
  sheetName?: string
  sheetNames?: string[]
  sheets?: SheetData[]
}

export interface CsvOptions {
  delimiter?: string
}

export interface ConvertOptions {
  to: Format
  from?: Format
  filename?: string
  pdf?: PdfWriteOptions
  docx?: DocxWriteOptions
  xlsx?: XlsxWriteOptions
  csv?: CsvOptions
}

export interface ConvertResult<TData = Uint8Array | string | unknown> {
  data: TData
  mime: string
  filename: string
  from: Format
  to: Format
}

export const MIME_TYPES: Record<Format, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  json: 'application/json',
  html: 'text/html',
  md: 'text/markdown',
  txt: 'text/plain',
}
