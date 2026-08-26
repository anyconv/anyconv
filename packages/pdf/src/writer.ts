import type {
  Block,
  DocumentIR,
  InlineRun,
  PdfHeaderFooter,
  PdfMargins,
  PdfPageNumbers,
  PdfWriteOptions,
  TableCell,
} from '@anyconv/core'
import { FONT_BASE_NAMES, textWidth } from './fonts.js'
import type { FontKey } from './fonts.js'
import { stringToWin1252, win1252ByteFor } from './win1252.js'

const PAGE_SIZES = {
  A4: [595.28, 841.89],
  Letter: [612, 792],
} as const

const HEADING_SCALE = [1.9, 1.55, 1.3, 1.15, 1.05, 1]
const LINE_HEIGHT = 1.4
const CELL_PADDING = 3
const DEFAULT_MARGIN = 57
const HEADER_FOOTER_FONT_SIZE = 9
const HEADER_Y_OFFSET = 15
const FOOTER_Y_OFFSET = 15

function resolveMargins(options: PdfWriteOptions | undefined): {
  top: number
  bottom: number
  left: number
  right: number
} {
  const source = options?.margin ?? options?.padding
  if (typeof source === 'number')
    return { top: source, bottom: source, left: source, right: source }
  if (source !== undefined && typeof source === 'object') {
    return {
      top: source.top ?? DEFAULT_MARGIN,
      bottom: source.bottom ?? DEFAULT_MARGIN,
      left: source.left ?? DEFAULT_MARGIN,
      right: source.right ?? DEFAULT_MARGIN,
    }
  }
  return {
    top: DEFAULT_MARGIN,
    bottom: DEFAULT_MARGIN,
    left: DEFAULT_MARGIN,
    right: DEFAULT_MARGIN,
  }
}

function normalizeHeaderFooter(
  value: string | PdfHeaderFooter | undefined,
): Required<PdfHeaderFooter> | null {
  if (value === undefined) return null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return null
    return { text: trimmed, fontSize: HEADER_FOOTER_FONT_SIZE, align: 'center' }
  }
  const text = value.text?.trim() ?? ''
  if (text === '') return null
  return {
    text,
    fontSize: value.fontSize ?? HEADER_FOOTER_FONT_SIZE,
    align: value.align ?? 'center',
  }
}

function normalizePageNumbers(
  options: PdfWriteOptions | undefined,
): Required<PdfPageNumbers> | null {
  const raw = options?.pageNumbers ?? options?.showPageNumbers
  if (raw === undefined || raw === false) return null
  if (raw === true)
    return {
      enabled: true,
      template: 'Page {page} of {total}',
      fontSize: HEADER_FOOTER_FONT_SIZE,
      align: 'center',
    }
  if (typeof raw === 'object') {
    if (raw.enabled === false) return null
    return {
      enabled: true,
      template: raw.template ?? 'Page {page} of {total}',
      fontSize: raw.fontSize ?? HEADER_FOOTER_FONT_SIZE,
      align: raw.align ?? 'center',
    }
  }
  return null
}

function formatPageNumbers(template: string, page: number, total: number): string {
  return template.replaceAll('{page}', String(page)).replaceAll('{total}', String(total))
}

type Face = Pick<InlineRun, 'bold' | 'italic' | 'underline' | 'code'>
type Family = 'helvetica' | 'times' | 'courier'

function faceFont(family: Family, face: Face): FontKey {
  if (face.code) return face.bold ? 'courier-bold' : 'courier'
  if (family === 'times') return face.bold ? 'times-bold' : face.italic ? 'times-italic' : 'times'
  if (face.bold) return 'helvetica-bold'
  if (face.italic) return 'helvetica-oblique'
  return 'helvetica'
}

export function sanitizeText(text: string): string {
  let out = ''
  for (const ch of text) {
    if (ch === ' ' || ch === ' ') {
      out += ' '
      continue
    }
    out += win1252ByteFor(ch) !== null ? ch : '?'
  }
  return out
}

function escapePdfString(text: string): string {
  let out = ''
  for (const ch of sanitizeText(text)) {
    if (ch === '\\' || ch === '(' || ch === ')') out += `\\${ch}`
    else out += ch
  }
  return out
}

function segmentWidth(run: InlineRun, size: number, family: Family): number {
  return textWidth(faceFont(family, run), run.text, size)
}

function splitIntoWords(runs: InlineRun[]): InlineRun[] {
  const words: InlineRun[] = []
  for (const run of runs) {
    for (const piece of run.text.split(/(\s+)/)) {
      if (piece.length > 0) words.push({ ...run, text: piece })
    }
  }
  return words
}

function wrapRuns(
  runs: InlineRun[],
  maxWidth: number,
  size: number,
  family: Family,
): InlineRun[][] {
  const words = splitIntoWords(runs).map((word) => ({
    word,
    width: segmentWidth(word, size, family),
  }))
  const lines: InlineRun[][] = []
  let current: { word: InlineRun; width: number }[] = []
  let currentWidth = 0
  for (const entry of words) {
    const isWhitespace = /^\s*$/.test(entry.word.text)
    if (!isWhitespace && currentWidth + entry.width > maxWidth && current.length > 0) {
      lines.push(current.map((item) => item.word))
      current = []
      currentWidth = 0
      if (isWhitespace) continue
    }
    current.push(entry)
    currentWidth += entry.width
  }
  if (current.length > 0) lines.push(current.map((item) => item.word))
  return lines
}

class Layout {
  readonly width: number
  readonly height: number
  readonly margins: { top: number; bottom: number; left: number; right: number }
  readonly bottom: number
  readonly family: Family
  readonly bodySize: number
  readonly header: Required<PdfHeaderFooter> | null
  readonly footer: Required<PdfHeaderFooter> | null
  readonly pageNumbers: Required<PdfPageNumbers> | null
  readonly usedFonts: FontKey[] = []
  private finishedPages: string[][] = []
  private currentParts: string[] = []
  private y: number

  constructor(options: PdfWriteOptions | undefined) {
    const size = PAGE_SIZES[options?.pageSize ?? 'A4']
    const landscape = options?.orientation === 'landscape'
    this.width = landscape ? size[1] : size[0]
    this.height = landscape ? size[0] : size[1]
    this.margins = resolveMargins(options)
    this.bottom = this.margins.bottom
    this.family = options?.fontFamily ?? 'helvetica'
    this.bodySize = options?.fontSize ?? 11
    this.header = normalizeHeaderFooter(options?.header)
    this.footer = normalizeHeaderFooter(options?.footer)
    this.pageNumbers = normalizePageNumbers(options)
    this.y = this.height - this.margins.top
  }

  get contentWidth(): number {
    return this.width - this.margins.left - this.margins.right
  }

  get atTop(): boolean {
    return this.y >= this.height - this.margins.top - 0.01
  }

  fontRef(key: FontKey): string {
    let index = this.usedFonts.indexOf(key)
    if (index < 0) {
      index = this.usedFonts.length
      this.usedFonts.push(key)
    }
    return `F${index + 1}`
  }

  newPage(): void {
    this.finishedPages.push(this.currentParts)
    this.currentParts = []
    this.y = this.height - this.margins.top
  }

  ensureSpace(needed: number): void {
    if (this.y - needed < this.bottom) this.newPage()
  }

  advance(amount: number): void {
    this.ensureSpace(amount)
    this.y -= amount
  }

  drawLine(runs: InlineRun[], size: number, indent: number): void {
    const lines = wrapRuns(runs, this.contentWidth - indent, size, this.family)
    const lineHeight = size * LINE_HEIGHT
    for (const lineRuns of lines) {
      this.ensureSpace(lineHeight)
      let x = this.margins.left + indent
      for (const run of lineRuns) {
        if (/^\s+$/.test(run.text)) {
          x += segmentWidth(run, size, this.family)
          continue
        }
        const fontName = this.fontRef(faceFont(this.family, run))
        this.currentParts.push(
          `BT /${fontName} ${size.toFixed(2)} Tf ${x.toFixed(2)} ${(this.y - size).toFixed(2)} Td (${escapePdfString(run.text)}) Tj ET`,
        )
        if (run.underline) {
          this.fillRect(x, this.y - size - 1.5, segmentWidth(run, size, this.family), 0.6, 0)
        }
        x += segmentWidth(run, size, this.family)
      }
      this.y -= lineHeight
    }
  }

  fillRect(x: number, y: number, w: number, h: number, gray: number): void {
    this.currentParts.push(
      `${gray.toFixed(3)} g ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`,
    )
  }

  drawTableRow(
    cells: TableCell[],
    columnWidths: number[],
    isHeader: boolean,
    repeatAsHeader: boolean,
  ): void {
    const size = this.bodySize
    const lineHeight = size * LINE_HEIGHT
    const padV = CELL_PADDING
    const wrappedCells = columnWidths.map((colWidth, colIndex) => {
      const cell = cells[colIndex] ?? { runs: [] }
      const runs = isHeader ? cell.runs.map((run) => ({ ...run, bold: true })) : cell.runs
      return wrapRuns(runs, colWidth - 2 * CELL_PADDING, size, this.family)
    })
    const rowCount = Math.max(...wrappedCells.map((lines) => lines.length))
    const rowHeight = rowCount * lineHeight + 2 * padV

    if (this.y - rowHeight < this.bottom) {
      this.newPage()
      if (repeatAsHeader && !isHeader) {
        this.drawTableRow(cells, columnWidths, true, false)
      }
    }

    const rowTop = this.y
    if (isHeader) {
      this.fillRect(this.margins.left, rowTop - rowHeight, this.contentWidth, rowHeight, 0.88)
    }
    let x = this.margins.left
    for (let colIndex = 0; colIndex < columnWidths.length; colIndex++) {
      const cellX = x + CELL_PADDING
      const cellLines = wrappedCells[colIndex]
      for (let lineIndex = 0; lineIndex < cellLines.length; lineIndex++) {
        const baseline = rowTop - padV - size - lineIndex * lineHeight
        let textX = cellX
        for (const run of cellLines[lineIndex]) {
          if (/^\s+$/.test(run.text)) {
            textX += segmentWidth(run, size, this.family)
            continue
          }
          const effectiveFace: Face = isHeader ? { ...run, bold: true } : run
          const fontName = this.fontRef(faceFont(this.family, effectiveFace))
          this.currentParts.push(
            `BT /${fontName} ${size.toFixed(2)} Tf ${textX.toFixed(2)} ${baseline.toFixed(2)} Td (${escapePdfString(run.text)}) Tj ET`,
          )
          textX += segmentWidth(run, size, this.family)
        }
      }
      x += columnWidths[colIndex]
    }

    const borderColor = 0.65
    this.fillRect(this.margins.left, rowTop, this.contentWidth, 0.5, borderColor)
    this.fillRect(this.margins.left, rowTop - rowHeight, this.contentWidth, 0.5, borderColor)
    let vx = this.margins.left
    this.fillRect(vx, rowTop - rowHeight, 0.5, rowHeight, borderColor)
    for (const colWidth of columnWidths) {
      vx += colWidth
      this.fillRect(vx, rowTop - rowHeight, 0.5, rowHeight, borderColor)
    }

    this.y = rowTop - rowHeight
  }

  private renderLine(text: string, y: number, fontSize: number, align: string): string {
    const sanitized = sanitizeText(text)
    const fontName = this.fontRef('helvetica')
    const width = textWidth('helvetica', sanitized, fontSize)
    let x = this.margins.left
    if (align === 'center') x = (this.width - width) / 2
    else if (align === 'right') x = this.width - this.margins.right - width
    return `BT /${fontName} ${fontSize.toFixed(2)} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${escapePdfString(sanitized)}) Tj ET`
  }

  pageContents(): string[] {
    const rawPages = this.finishedPages.map((parts) => parts.join('\n'))
    rawPages.push(this.currentParts.join('\n'))
    const total = rawPages.length
    return rawPages.map((content, index) => {
      const page = index + 1
      const parts: string[] = []
      if (this.header !== null) {
        parts.push(
          this.renderLine(
            this.header.text,
            this.height - HEADER_Y_OFFSET,
            this.header.fontSize,
            this.header.align,
          ),
        )
      }
      if (content.trim() !== '') parts.push(content)
      const hasFooter = this.footer !== null
      const hasNumbers = this.pageNumbers !== null
      if (hasFooter && this.footer !== null) {
        const footer = this.footer
        const y =
          hasNumbers && this.pageNumbers !== null
            ? FOOTER_Y_OFFSET + this.pageNumbers.fontSize + 4
            : FOOTER_Y_OFFSET
        parts.push(this.renderLine(footer.text, y, footer.fontSize, footer.align))
      }
      if (hasNumbers && this.pageNumbers !== null) {
        const pageNumbers = this.pageNumbers
        const text = formatPageNumbers(pageNumbers.template, page, total)
        parts.push(this.renderLine(text, FOOTER_Y_OFFSET, pageNumbers.fontSize, pageNumbers.align))
      }
      return parts.join('\n')
    })
  }
}

function headingSize(level: number, bodySize: number): number {
  const clamped = Math.min(Math.max(level, 1), 6)
  return Math.round(bodySize * HEADING_SCALE[clamped - 1] * 2) / 2
}

function drawBlocks(layout: Layout, blocks: Block[]): void {
  let listCounters: number[] = []

  for (const block of blocks) {
    switch (block.type) {
      case 'heading': {
        const size = headingSize(block.level, layout.bodySize)
        const gapBefore = layout.atTop ? 0 : size * 0.55
        layout.advance(gapBefore)
        layout.drawLine(
          block.runs.map((run) => ({ ...run, bold: true })),
          size,
          0,
        )
        layout.advance(size * 0.25)
        break
      }
      case 'paragraph': {
        layout.drawLine(block.runs, layout.bodySize, 0)
        layout.advance(layout.bodySize * 0.6)
        break
      }
      case 'listItem': {
        const level = Math.min(Math.max(block.level, 0), 8)
        while (listCounters.length <= level) listCounters.push(0)
        listCounters.length = level + 1
        const counter = block.ordered ? ++listCounters[level] : 0
        const marker = block.ordered ? `${counter}.` : '\u2022'
        const indent = level * 16 + 14
        const markerRuns: InlineRun[] = [
          { text: `${marker} `, bold: block.runs.some((r) => r.bold) },
        ]
        layout.drawLine([...markerRuns, ...block.runs], layout.bodySize, indent - 12)
        layout.advance(layout.bodySize * 0.15)
        break
      }
      case 'table': {
        const columnCount = Math.max(1, ...block.rows.map((row) => row.length))
        const weights = Array.from({ length: columnCount }, (_, col) => {
          let maxLen = 4
          for (const row of block.rows) {
            const cell = row[col]
            if (cell) {
              for (const run of cell.runs) maxLen = Math.max(maxLen, run.text.length)
            }
          }
          return maxLen
        })
        const totalWeight = weights.reduce((sum, w) => sum + w, 0)
        const columnWidths = weights.map((weight) =>
          Math.max((layout.contentWidth * weight) / totalWeight, 40),
        )
        const scale = layout.contentWidth / columnWidths.reduce((sum, w) => sum + w, 0)
        const normalized = columnWidths.map((w) => w * scale)
        block.rows.forEach((row, rowIndex) => {
          const isFirst = rowIndex === 0
          layout.drawTableRow(row, normalized, isFirst && row.some((c) => c?.header), isFirst)
        })
        layout.advance(layout.bodySize * 0.5)
        break
      }
      case 'pageBreak':
        layout.newPage()
        break
    }
    if (block.type !== 'listItem') listCounters = []
  }
}

function latin1ToBytes(text: string): Uint8Array {
  return stringToWin1252(text)
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0
  for (const part of parts) total += part.length
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

type PdfObject = { kind: 'plain'; body: string } | { kind: 'stream'; content: string }

export function writePdf(ir: DocumentIR, options?: PdfWriteOptions): Uint8Array {
  const layout = new Layout(options)

  const blocks = [...ir.blocks]
  if (ir.title !== undefined && ir.title.trim() !== '') {
    blocks.unshift({ type: 'heading', level: 1, runs: [{ text: ir.title }] })
  }
  drawBlocks(layout, blocks)
  const contents = layout.pageContents()

  const objects: PdfObject[] = []
  const fontCount = layout.usedFonts.length
  const firstFontObject = 3
  const firstPageObject = firstFontObject + fontCount

  objects.push({ kind: 'plain', body: '<< /Type /Catalog /Pages 2 0 R >>' })
  const kids = contents.map((_, i) => `${firstPageObject + i * 2} 0 R`).join(' ')
  objects.push({
    kind: 'plain',
    body: `<< /Type /Pages /Kids [${kids}] /Count ${contents.length} >>`,
  })
  for (const key of layout.usedFonts) {
    objects.push({
      kind: 'plain',
      body: `<< /Type /Font /Subtype /Type1 /BaseFont /${FONT_BASE_NAMES[key]} /Encoding /WinAnsiEncoding >>`,
    })
  }
  const fontDict = layout.usedFonts.map((_, i) => `/F${i + 1} ${firstFontObject + i} 0 R`).join(' ')
  const resources = `<< /Font << ${fontDict} >> >>`

  contents.forEach((content, i) => {
    const pageObjectNumber = firstPageObject + i * 2
    const streamObjectNumber = pageObjectNumber + 1
    objects.push({
      kind: 'plain',
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${layout.width.toFixed(2)} ${layout.height.toFixed(2)}] /Resources ${resources} /Contents ${streamObjectNumber} 0 R >>`,
    })
    objects.push({ kind: 'stream', content: `${content}\n` })
  })

  const header = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'
  const chunks: Uint8Array[] = [latin1ToBytes(header)]
  let offset = header.length
  const xrefOffsets: number[] = []

  objects.forEach((objectEntry, index) => {
    const objectNumber = index + 1
    xrefOffsets.push(offset)
    const body =
      objectEntry.kind === 'plain'
        ? `${objectEntry.body}`
        : `<< /Length ${objectEntry.content.length} >>\nstream\n${objectEntry.content}endstream`
    const serialized = `${objectNumber} 0 obj\n${body}\nendobj\n`
    chunks.push(latin1ToBytes(serialized))
    offset += serialized.length
  })

  const xrefOffset = offset
  const totalObjects = objects.length + 1
  let xrefSection = `xref\n0 ${totalObjects}\n0000000000 65535 f \n`
  for (const entryOffset of xrefOffsets) {
    xrefSection += `${String(entryOffset).padStart(10, '0')} 00000 n \n`
  }
  xrefSection += `trailer\n<< /Size ${totalObjects} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  chunks.push(latin1ToBytes(xrefSection))

  return concatBytes(chunks)
}
