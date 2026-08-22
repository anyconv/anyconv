import { ParseError } from './errors.js'

const DELIMITER_CANDIDATES = [',', ';', '\t', '|']

export function sniffDelimiter(text: string): string {
  const sampleLine = text.split(/\r?\n/).find((line) => line.trim() !== '') ?? ''
  let best = ','
  let bestCount = -1
  for (const candidate of DELIMITER_CANDIDATES) {
    const count = sampleLine.split(candidate).length - 1
    if (count > bestCount) {
      best = candidate
      bestCount = count
    }
  }
  return bestCount === 0 ? ',' : best
}

export function coerceCell(raw: string): unknown {
  const trimmed = raw.trim()
  if (trimmed === '') return ''
  const lowered = trimmed.toLowerCase()
  if (lowered === 'true') return true
  if (lowered === 'false') return false
  if (/^(0|-?[1-9]\d*)$/.test(trimmed)) return Number.parseInt(trimmed, 10)
  if (/^-?\d*\.\d+$/.test(trimmed)) return Number.parseFloat(trimmed)
  if (/^-?\d+(\.\d+)?[eE][+-]?\d+$/.test(trimmed)) return Number.parseFloat(trimmed)
  return raw
}

export function parseCsv(text: string, delimiter?: string): unknown[][] {
  const delim = delimiter ?? sniffDelimiter(text)
  if (delim.length !== 1) throw new ParseError('csv', 'delimiter must be a single character')

  const rows: unknown[][] = []
  let row: unknown[] = []
  let field = ''
  let inQuotes = false
  let index = 0

  const endField = (): void => {
    row.push(coerceCell(field))
    field = ''
  }
  const endRow = (): void => {
    endField()
    if (!(row.length === 1 && row[0] === '')) rows.push(row)
    row = []
  }

  while (index < text.length) {
    const ch = text[index]
    if (inQuotes) {
      if (ch === '"') {
        if (text[index + 1] === '"') {
          field += '"'
          index += 2
          continue
        }
        inQuotes = false
        index++
        continue
      }
      field += ch
      index++
      continue
    }
    if (ch === '"') {
      inQuotes = true
      index++
      continue
    }
    if (ch === delim) {
      endField()
      index++
      continue
    }
    if (ch === '\n' || ch === '\r') {
      endRow()
      if (ch === '\r' && text[index + 1] === '\n') index += 2
      else index++
      continue
    }
    field += ch
    index++
  }
  if (field !== '' || row.length > 0) endRow()
  return rows
}

export function stringifyCsvCell(value: unknown, delimiter: string): string {
  if (value === null || value === undefined) return ''
  const text = value instanceof Date ? value.toISOString() : String(value)
  if (
    text.includes(delimiter) ||
    text.includes('"') ||
    text.includes('\n') ||
    text.includes('\r')
  ) {
    return `"${text.replace(/"/g, '""')}"`
  }
  return text
}

export function stringifyCsv(rows: unknown[][], delimiter = ','): string {
  const lines = rows.map((row) =>
    row.map((cell) => stringifyCsvCell(cell, delimiter)).join(delimiter),
  )
  return `${lines.join('\r\n')}\r\n`
}
