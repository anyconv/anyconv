import { UnrecognizedFormatError } from './errors.js'
import type { Format } from './types.js'

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46]
const ZIP_MAGIC = [0x50, 0x4b]

function startsWith(bytes: Uint8Array, magic: number[], offset = 0): boolean {
  if (bytes.length < offset + magic.length) return false
  return magic.every((byte, i) => bytes[offset + i] === byte)
}

function sniffZip(bytes: Uint8Array): Format | null {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 65536))
  if (head.includes('word/document.xml')) return 'docx'
  if (head.includes('xl/workbook.xml')) return 'xlsx'
  return null
}

function looksLikeHtml(input: string): boolean {
  const trimmed = input.trimStart().slice(0, 1024).toLowerCase()
  if (trimmed.startsWith('<!doctype html') || trimmed.startsWith('<html')) return true
  return /^\s*<(h[1-6]|p|div|span|table|thead|tbody|tr|td|th|ul|ol|li|br|hr|strong|em|b|i|u|code|body|head|section|article)\b/i.test(
    input,
  )
}

function looksLikeMarkdownTable(input: string): boolean {
  const lines = input.split(/\r?\n/)
  return (
    lines.some((line) => /^\s*\|.+\|\s*$/.test(line)) &&
    lines.some((line) => /^\s*\|(\s*:?-+:?\s*\|)+\s*$/.test(line))
  )
}

function looksLikeJson(input: string): boolean {
  const trimmed = input.trimStart()
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return false
  try {
    JSON.parse(trimmed)
    return true
  } catch {
    return false
  }
}

function looksLikeMarkdown(input: string): boolean {
  if (looksLikeMarkdownTable(input)) return true
  const firstLine =
    input
      .split(/\r?\n/)
      .find((line) => line.trim() !== '')
      ?.trimStart() ?? ''
  if (/^#{1,6}\s/.test(firstLine)) return true
  if (/^```/.test(firstLine)) return true
  if (/^[-*+]\s+\S/.test(firstLine)) return true
  return /^\d+[.)]\s+\S/.test(firstLine)
}

function countDelimiterRuns(line: string, delimiter: string): number {
  let count = 0
  let inQuotes = false
  for (let index = 0; index < line.length; index++) {
    const ch = line[index]
    if (ch === '"') inQuotes = !inQuotes
    else if (ch === delimiter && !inQuotes) count++
  }
  return count
}

function looksLikeCsv(input: string): boolean {
  const lines = input
    .trimEnd()
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
  if (lines.length < 2) return false
  const sample = lines.slice(0, 10)
  for (const delimiter of [',', ';', '\t', '|']) {
    const counts = sample.map((line) => countDelimiterRuns(line, delimiter))
    if (counts.every((count) => count >= 1 && count === counts[0])) return true
  }
  return false
}

export function detectFormat(input: Uint8Array | string, hint?: string): Format | null {
  if (hint) {
    const normalized = hint.toLowerCase().replace(/^\./, '')
    const known: Format[] = ['pdf', 'docx', 'xlsx', 'csv', 'json', 'html', 'md', 'txt']
    if (known.includes(normalized as Format)) return normalized as Format
  }
  if (typeof input === 'string') {
    if (looksLikeJson(input)) return 'json'
    if (looksLikeHtml(input)) return 'html'
    if (looksLikeMarkdown(input)) return 'md'
    if (looksLikeCsv(input)) return 'csv'
    return 'txt'
  }
  if (startsWith(input, PDF_MAGIC)) return 'pdf'
  if (startsWith(input, ZIP_MAGIC)) return sniffZip(input)
  throw new UnrecognizedFormatError(
    'Input is binary but does not match any supported format (pdf, docx, xlsx)',
  )
}
