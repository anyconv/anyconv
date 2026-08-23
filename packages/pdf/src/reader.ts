import type { Block, DocumentIR, InlineRun, TableCell } from '@anyconv/core'
import { ParseError, inflateZlib, latin1ToString } from '@anyconv/core'
import { classifyFont, textWidth } from './fonts.js'
import type { FontKey } from './fonts.js'
import {
  PdfParser,
  decodeHexString,
  decodeLiteralString,
  dictEntries,
  isDict,
  isName,
  isRef,
  isStream,
} from './objects.js'
import type { PdfStream, PdfValue } from './objects.js'
import { win1252FromLatin1 } from './win1252.js'

interface TextItem {
  text: string
  x: number
  endX: number
  y: number
  size: number
  bold: boolean
}

interface LineGroup {
  lines: string[]
  runs: InlineRun[]
  items: TextItem[]
  size: number
  y: number
  x: number
  endX: number
  bold: boolean
}

interface FontState {
  map: Map<number, string> | null
  codeBytes: number
  fontKey: FontKey
  bold: boolean
}

const DEFAULT_FONT_STATE: FontState = {
  map: null,
  codeBytes: 1,
  fontKey: 'helvetica',
  bold: false,
}

function nameOf(value: unknown): string | null {
  return isName(value as PdfValue) ? (value as { name: string }).name : null
}

function numberOf(value: unknown): number | null {
  return typeof value === 'number' ? value : null
}

function dictOf(value: unknown): Map<string, unknown> {
  if (isDict(value as PdfValue) || isStream(value as PdfValue)) {
    return dictEntries(value as PdfValue) as unknown as Map<string, unknown>
  }
  return new Map()
}

function filterNames(dict: Map<string, unknown>): string[] {
  const filter = dict.get('Filter')
  if (isName(filter as PdfValue)) return [(filter as { name: string }).name]
  if (Array.isArray(filter)) {
    return filter.map((entry) => nameOf(entry)).filter((name): name is string => name !== null)
  }
  return []
}

function decodePdfStream(stream: PdfStream): Uint8Array {
  let current = stream.data
  for (const filter of filterNames(stream.dict)) {
    if (filter === 'FlateDecode') {
      try {
        current = inflateZlib(current)
      } catch (error) {
        throw new ParseError('pdf', error instanceof Error ? error.message : String(error))
      }
    } else {
      throw new ParseError('pdf', `unsupported stream filter "${filter}"`)
    }
  }
  return current
}

class ObjectStore {
  private readonly offsets = new Map<number, number>()
  private readonly embedded = new Map<number, PdfValue>()
  private readonly cache = new Map<number, PdfValue>()
  private readonly parser: PdfParser

  constructor(parser: PdfParser) {
    this.parser = parser
    const text = parser.text
    for (const match of text.matchAll(/(\d+)\s+\d+\s+obj\b/g)) {
      this.offsets.set(Number.parseInt(match[1], 10), match.index)
    }
    this.processObjectStreams()
  }

  private processObjectStreams(): void {
    for (const offset of [...this.offsets.values()]) {
      let loaded: ReturnType<PdfParser['parseObjectAt']>
      try {
        loaded = this.parser.parseObjectAt(offset)
      } catch {
        continue
      }
      if (!isStream(loaded.value)) continue
      const dict = loaded.value.dict
      if (nameOf(dict.get('Type')) !== 'ObjStm') continue
      let data: Uint8Array
      try {
        data = decodePdfStream(loaded.value)
      } catch {
        continue
      }
      const count = numberOf(dict.get('N')) ?? 0
      const first = numberOf(dict.get('First')) ?? 0
      const innerText = latin1ToString(data)
      const pairs: Array<{ num: number; off: number }> = []
      let cursor = 0
      for (let i = 0; i < count; i++) {
        const pairMatch = /^(\d+)\s+(\d+)\s*/.exec(innerText.slice(cursor))
        if (!pairMatch) break
        pairs.push({
          num: Number.parseInt(pairMatch[1], 10),
          off: Number.parseInt(pairMatch[2], 10),
        })
        cursor += pairMatch[0].length
      }
      const innerParser = new PdfParser(data)
      for (const pair of pairs) {
        try {
          const result = innerParser.parseValue(first + pair.off)
          this.embedded.set(pair.num, result.value)
        } catch {}
      }
    }
  }

  get(num: number): PdfValue | undefined {
    const cached = this.embedded.get(num) ?? this.cache.get(num)
    if (cached !== undefined) return cached
    const offset = this.offsets.get(num)
    if (offset === undefined) return undefined
    try {
      const loaded = this.parser.parseObjectAt(offset)
      this.cache.set(num, loaded.value)
      return loaded.value
    } catch {
      return undefined
    }
  }

  resolve(value: unknown, depth = 0): unknown {
    if (depth > 32) return value
    if (isRef(value as PdfValue)) {
      const ref = value as { kind: 'ref'; num: number }
      const target = this.get(ref.num)
      if (target === undefined) return value
      return this.resolve(target, depth + 1)
    }
    return value
  }

  hasObjects(): boolean {
    return this.offsets.size > 0 || this.embedded.size > 0
  }

  allOffsets(): number[] {
    return [...this.offsets.values()]
  }
}

interface CMapState {
  map: Map<number, string> | null
  codeBytes: number
}

function parseToUnicode(text: string): CMapState {
  const map = new Map<number, string>()
  let codeBytes = 1
  const spaceRange = /begincodespacerange\s+<([0-9A-Fa-f]+)>/.exec(text)
  if (spaceRange) codeBytes = Math.min(Math.max(spaceRange[1].length / 2, 1), 4)

  const hexToUtf16 = (hex: string): string => {
    let out = ''
    for (let i = 0; i + 3 < hex.length + 1; i += 4) {
      out += String.fromCharCode(Number.parseInt(hex.slice(i, i + 4).padEnd(4, '0'), 16))
    }
    return out
  }

  const charBlocks = text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)
  for (const block of charBlocks) {
    for (const entry of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<(([0-9A-Fa-f]+)?)>/g)) {
      const key = Number.parseInt(entry[1], 16)
      if (Number.isInteger(key)) map.set(key, hexToUtf16(entry[2] ?? ''))
    }
  }

  const rangeBlocks = text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)
  for (const block of rangeBlocks) {
    const body = block[1]
    const arrayRanges = body.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([^\]]*)\]/g)
    for (const range of arrayRanges) {
      const low = Number.parseInt(range[1], 16)
      const high = Number.parseInt(range[2], 16)
      const targets = [...range[3].matchAll(/<([0-9A-Fa-f]+)>/g)].map((m) => m[1])
      if (high - low > 65535) continue
      for (let code = low; code <= high; code++) {
        const index = code - low
        if (index < targets.length) map.set(code, hexToUtf16(targets[index]))
      }
    }
    const remaining = body.replace(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[[^\]]*\]/g, '')
    const baseRanges = remaining.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)
    for (const range of baseRanges) {
      const low = Number.parseInt(range[1], 16)
      const high = Number.parseInt(range[2], 16)
      if (high - low > 65535) continue
      const base = Number.parseInt(range[3], 16)
      for (let code = low; code <= high; code++) {
        map.set(code, String.fromCharCode(base + (code - low)))
      }
    }
  }
  if (map.size === 0) return { map: null, codeBytes }
  return { map, codeBytes }
}

function loadFontStates(
  store: ObjectStore,
  pageDict: Map<string, unknown>,
): Map<string, FontState> {
  const states = new Map<string, FontState>()
  const resources = store.resolve(pageDict.get('Resources'))
  const fonts = store.resolve(dictOf(resources).get('Font'))
  for (const [key, fontValue] of dictOf(fonts)) {
    const fontDict = store.resolve(fontValue)
    let fontState: FontState = { ...DEFAULT_FONT_STATE }
    const baseFont = nameOf(store.resolve(dictOf(fontDict).get('BaseFont')))
    if (baseFont !== null) {
      const classified = classifyFont(baseFont)
      fontState = { ...fontState, fontKey: classified.key, bold: classified.bold }
    }
    const toUnicode = store.resolve(dictOf(fontDict).get('ToUnicode'))
    if (isStream(toUnicode as PdfValue)) {
      try {
        fontState = { ...fontState, ...parseToUnicode(latin1ToString(decodePdfStream(toUnicode as PdfStream))) }
      } catch {}
    }
    states.set(key, fontState)
  }
  return states
}

function decodeGlyphs(state: FontState, raw: string): string {
  if (state.map === null) return win1252FromLatin1(raw)
  const bytes: number[] = []
  for (let i = 0; i < raw.length; i++) bytes.push(raw.charCodeAt(i) & 0xff)
  let out = ''
  const step = Math.max(1, Math.min(state.codeBytes, 4))
  for (let i = 0; i < bytes.length; i += step) {
    let key = 0
    for (let j = 0; j < step && i + j < bytes.length; j++) {
      key = key * 256 + bytes[i + j]
    }
    const mapped = state.map.get(key)
    if (mapped !== undefined) out += mapped
    else if (step === 1) out += win1252FromLatin1(String.fromCharCode(bytes[i]))
  }
  return out
}

type Token =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'hex'; v: string }
  | { t: 'name'; v: string }
  | { t: 'op'; v: string }
  | { t: 'arr'; items: Token[] }

function tokenizeContent(text: string): Token[] {
  const tokens: Token[] = []
  const containerStack: Token[][] = [tokens]
  let pos = 0

  const skipWs = (): void => {
    while (pos < text.length) {
      const ch = text[pos]
      if (ch === '%') {
        while (pos < text.length && text[pos] !== '\n' && text[pos] !== '\r') pos++
      } else if (/[\s]/.test(ch)) {
        pos++
      } else {
        break
      }
    }
  }

  while (pos < text.length) {
    skipWs()
    if (pos >= text.length) break
    const current = containerStack[containerStack.length - 1]
    const ch = text[pos]

    if (ch === '(') {
      const result = decodeLiteralString(text, pos + 1)
      current.push({ t: 'str', v: result.value })
      pos = result.end
      continue
    }
    if (ch === '<' && text[pos + 1] === '<') {
      pos += 2
      continue
    }
    if (ch === '<') {
      const close = text.indexOf('>', pos)
      if (close < 0) break
      current.push({ t: 'hex', v: decodeHexString(text.slice(pos + 1, close)) })
      pos = close + 1
      continue
    }
    if (ch === '/') {
      const match = /^[^\s/[<>()%{}]+/.exec(text.slice(pos + 1))
      const name = match ? match[0] : ''
      current.push({ t: 'name', v: name })
      pos += 1 + name.length
      continue
    }
    if (ch === '[') {
      const arrayToken: Token = { t: 'arr', items: [] }
      current.push(arrayToken)
      containerStack.push(arrayToken.items)
      pos++
      continue
    }
    if (ch === ']') {
      if (containerStack.length > 1) containerStack.pop()
      pos++
      continue
    }
    if (ch === "'" || ch === '"') {
      current.push({ t: 'op', v: ch })
      pos++
      continue
    }
    if (ch === '{' || ch === '}') {
      pos++
      continue
    }

    const numberMatch = /^[-+]?(\d+\.?\d*|\.\d+)/.exec(text.slice(pos))
    if (numberMatch) {
      current.push({ t: 'num', v: Number(numberMatch[0]) })
      pos += numberMatch[0].length
      continue
    }
    const wordMatch = /^[A-Za-z0-9*]+/.exec(text.slice(pos))
    if (wordMatch) {
      current.push({ t: 'op', v: wordMatch[0] })
      pos += wordMatch[0].length
      continue
    }
    pos++
  }
  return tokens
}

type Matrix = [number, number, number, number, number, number]

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

function compose(first: Matrix, second: Matrix): Matrix {
  return [
    first[0] * second[0] + first[1] * second[2],
    first[0] * second[1] + first[1] * second[3],
    first[2] * second[0] + first[3] * second[2],
    first[2] * second[1] + first[3] * second[3],
    first[4] * second[0] + first[5] * second[2] + second[4],
    first[4] * second[1] + first[5] * second[3] + second[5],
  ]
}

function interpretContent(content: Uint8Array, fonts: Map<string, FontState>): TextItem[] {
  const text = latin1ToString(content)
  const tokens = tokenizeContent(text)
  const operands: unknown[] = []
  const items: TextItem[] = []
  let lineMatrix: Matrix = [...IDENTITY] as Matrix
  let textMatrix: Matrix = [...IDENTITY] as Matrix
  let fontSize = 0
  let leading = 0
  let currentFontKey = ''
  let currentState: FontState = { ...DEFAULT_FONT_STATE }

  const showPiece = (raw: string, cursorX: number): number => {
    if (fontSize <= 0) return cursorX
    const scale = Math.hypot(textMatrix[0], textMatrix[1])
    const effectiveSize = fontSize * scale
    const decoded = decodeGlyphs(currentState, raw)
    if (decoded.length > 0) {
      const endX = cursorX + textWidth(currentState.fontKey, decoded, effectiveSize)
      items.push({
        text: decoded,
        x: cursorX,
        endX,
        y: textMatrix[5],
        size: effectiveSize,
        bold: currentState.bold,
      })
      return endX
    }
    return cursorX + textWidth(currentState.fontKey, decoded, effectiveSize)
  }

  const newline = (): void => {
    lineMatrix = compose([1, 0, 0, 1, 0, -leading], lineMatrix)
    textMatrix = [...lineMatrix] as Matrix
  }

  for (const token of tokens) {
    if (token.t !== 'op') {
      operands.push(token)
      continue
    }
    const isNumToken = (value: unknown): value is { t: 'num'; v: number } =>
      typeof value === 'object' && value !== null && (value as Token).t === 'num'
    const isTextToken = (value: unknown): value is { t: 'str' | 'hex'; v: string } =>
      typeof value === 'object' &&
      value !== null &&
      ((value as Token).t === 'str' || (value as Token).t === 'hex')
    const isNameToken = (value: unknown): value is { t: 'name'; v: string } =>
      typeof value === 'object' && value !== null && (value as Token).t === 'name'
    const isArrayToken = (value: unknown): value is { t: 'arr'; items: Token[] } =>
      typeof value === 'object' && value !== null && (value as Token).t === 'arr'

    const popNum = (): number => {
      const value = operands.pop()
      return isNumToken(value) ? value.v : 0
    }
    const popStr = (): string => {
      const value = operands.pop()
      return isTextToken(value) ? value.v : ''
    }
    switch (token.v) {
      case 'BT':
        lineMatrix = [...IDENTITY] as Matrix
        textMatrix = [...IDENTITY] as Matrix
        break
      case 'Tf': {
        fontSize = popNum()
        const keyToken = operands.pop()
        currentFontKey = isNameToken(keyToken) ? keyToken.v : ''
        currentState = fonts.get(currentFontKey) ?? { ...DEFAULT_FONT_STATE }
        break
      }
      case 'TL':
        leading = popNum()
        break
      case 'Td': {
        const ty = popNum()
        const tx = popNum()
        lineMatrix = compose([1, 0, 0, 1, tx, ty], lineMatrix)
        textMatrix = [...lineMatrix] as Matrix
        break
      }
      case 'TD': {
        const ty = popNum()
        popNum()
        leading = -ty
        lineMatrix = compose([1, 0, 0, 1, 0, ty], lineMatrix)
        textMatrix = [...lineMatrix] as Matrix
        break
      }
      case 'T*':
        newline()
        break
      case 'Tm': {
        const f = popNum()
        const e = popNum()
        const d = popNum()
        const c = popNum()
        const b = popNum()
        const a = popNum()
        lineMatrix = [a, b, c, d, e, f]
        textMatrix = [a, b, c, d, e, f]
        break
      }
      case 'Tj': {
        const start = textMatrix[4]
        const end = showPiece(popStr(), start)
        textMatrix[4] = end
        break
      }
      case "'":
        newline()
        {
          const start = textMatrix[4]
          textMatrix[4] = showPiece(popStr(), start)
        }
        break
      case '"':
        popNum()
        popNum()
        newline()
        {
          const start = textMatrix[4]
          textMatrix[4] = showPiece(popStr(), start)
        }
        break
      case 'TJ': {
        const arrayToken = operands.pop()
        if (isArrayToken(arrayToken)) {
          let cursorX = textMatrix[4]
          for (const element of arrayToken.items) {
            if (element.t === 'str' || element.t === 'hex') {
              cursorX = showPiece(element.v, cursorX)
            } else if (element.t === 'num' && fontSize > 0) {
              cursorX -= (element.v / 1000) * fontSize
            }
          }
          textMatrix[4] = cursorX
        }
        break
      }
      default:
        break
    }
    operands.length = 0
  }
  return items
}

function runsFromItems(sorted: TextItem[]): { runs: InlineRun[]; text: string; boldChars: number } {
  const runs: InlineRun[] = []
  let text = ''
  let prevEnd = 0
  let boldChars = 0
  let totalChars = 0
  for (const item of sorted) {
    const isSpacer = item.text === '\u00A0'
    const clean = item.text.replace(/\s+/g, '')
    if (!isSpacer && clean.length === 0 && item.text.trim() === '') continue
    if (!isSpacer && item.bold) boldChars += clean.length
    if (!isSpacer) totalChars += clean.length
    const spaceBefore =
      text !== '' && item.x - prevEnd > Math.max(item.size * 0.15, item.size * 0.02 + 1)
    const last = runs[runs.length - 1]
    if (last !== undefined && last.bold === item.bold) {
      if (spaceBefore && !last.text.endsWith(' ') && !item.text.startsWith(' ')) {
        last.text += ' '
        text += ' '
      }
      last.text += item.text
      text += item.text
    } else {
      const prefix = spaceBefore ? ' ' : ''
      runs.push({
        text: `${prefix}${item.text}`,
        ...(item.bold ? { bold: true } : {}),
      })
      text += `${prefix}${item.text}`
    }
    prevEnd = item.endX
  }
  return { runs, text, boldChars: totalChars > 0 ? boldChars : 0 }
}

function groupIntoLines(items: TextItem[]): LineGroup[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x)
  const groups: LineGroup[] = []
  let current: TextItem[] = []
  let currentY = 0
  let currentSize = 0

  const flush = (): void => {
    if (current.length === 0) return
    current.sort((a, b) => a.x - b.x)
    const { runs, text, boldChars } = runsFromItems(current)
    const trimmed = text.replace(/\s+/g, ' ').trim()
    if (trimmed !== '') {
      groups.push({
        lines: [trimmed],
        runs,
        items: [...current],
        size: currentSize,
        y: currentY,
        x: current[0].x,
        endX: current[current.length - 1].endX,
        bold: boldChars * 2 >= trimmed.length,
      })
    }
    current = []
  }

  for (const item of sorted) {
    if (item.text.trim() === '') continue
    const tolerance = Math.max(2, item.size * 0.45)
    if (current.length === 0 || Math.abs(item.y - currentY) <= tolerance) {
      if (current.length === 0) currentY = item.y
      currentSize = Math.max(currentSize, item.size)
      current.push(item)
    } else {
      flush()
      currentY = item.y
      currentSize = item.size
      current.push(item)
    }
  }
  flush()
  return groups
}

function medianSize(groups: LineGroup[]): number {
  if (groups.length === 0) return 11
  const counts = new Map<number, number>()
  for (const group of groups) {
    const rounded = Math.round(group.size * 2) / 2
    counts.set(rounded, (counts.get(rounded) ?? 0) + group.lines.join(' ').length)
  }
  let best = 11
  let bestCount = -1
  for (const [size, count] of counts) {
    if (count > bestCount) {
      best = size
      bestCount = count
    }
  }
  return best
}

const UNORDERED_MARKER =
  /^[\u2022\u25CF\u25CB\u25E6\u25AA\u25A0\u25A1\u2023\u2043\u00B7\u2219\uF0B7o]\s+/u
const DASH_MARKER = /^[-\u2013\u2014*]\s+(?!\d)/u
const ORDERED_MARKER = /^(?:\d{1,3}|[a-zA-Z])[.)]\s+/u

interface ListMatch {
  ordered: boolean
  markerLength: number
}

function matchListMarker(text: string): ListMatch | null {
  const unordered = UNORDERED_MARKER.exec(text)
  if (unordered !== null) return { ordered: false, markerLength: unordered[0].length }
  const dash = DASH_MARKER.exec(text)
  if (dash !== null) return { ordered: false, markerLength: dash[0].length }
  const ordered = ORDERED_MARKER.exec(text)
  if (ordered !== null) {
    if (/^(19|20)\d{2}\s/.test(text)) return null
    return { ordered: true, markerLength: ordered[0].length }
  }
  return null
}

function stripMarkerPrefix(runs: InlineRun[], markerLength: number): InlineRun[] {
  let remaining = markerLength
  const out: InlineRun[] = []
  for (const run of runs) {
    if (remaining > 0) {
      if (run.text.length <= remaining) {
        remaining -= run.text.length
        continue
      }
      const rest = run.text.slice(remaining).replace(/^\s+/, '')
      if (rest !== '') out.push({ ...run, text: rest })
      remaining = 0
    } else {
      out.push(run)
    }
  }
  return out
}

interface TableMatch {
  rows: TableCell[][]
  end: number
}

function clusterAnchors(xs: number[], tolerance: number): number[] {
  const sorted = [...xs].sort((a, b) => a - b)
  const anchors: number[] = []
  let clusterStart = sorted[0]
  let clusterEnd = sorted[0]
  for (const x of sorted.slice(1)) {
    if (x - clusterEnd <= tolerance) {
      clusterEnd = x
    } else {
      anchors.push((clusterStart + clusterEnd) / 2)
      clusterStart = x
      clusterEnd = x
    }
  }
  anchors.push((clusterStart + clusterEnd) / 2)
  return anchors
}

function tryTable(groups: LineGroup[], start: number): TableMatch | null {
  const first = groups[start]
  if (first.items.length < 2) return null
  if (matchListMarker(first.lines[0]) !== null) return null
  const tolerance = Math.max(3, first.size * 0.9)
  const anchors = clusterAnchors(
    first.items.map((item) => item.x),
    first.size * 0.8,
  )
  if (anchors.length < 2) return null
  if (anchors[anchors.length - 1] - anchors[0] < first.size * 2.5) return null

  const rows: TextItem[][][] = []
  let currentRow: TextItem[][] | null = null
  let usedColumns = 0
  let index = start
  while (index < groups.length) {
    const group = groups[index]
    if (matchListMarker(group.lines[0]) !== null) break
    const assigned: (TextItem[] | null)[] = Array.from({ length: anchors.length }, () => null)
    let covered = 0
    for (const item of group.items) {
      let best = -1
      let bestDist = tolerance
      for (let c = 0; c < anchors.length; c++) {
        const dist = Math.abs(item.x - anchors[c])
        if (dist <= bestDist) {
          bestDist = dist
          best = c
        }
      }
      if (best >= 0) {
        let bucket = assigned[best]
        if (bucket === null) {
          bucket = []
          assigned[best] = bucket
          covered++
        }
        bucket.push(item)
      }
    }
    if (covered === 0) break
    if (covered >= 2 || (assigned[0] !== null && currentRow === null)) {
      if (currentRow !== null) rows.push(currentRow)
      currentRow = assigned as TextItem[][]
      for (let c = 0; c < anchors.length; c++) if (currentRow[c] !== null) usedColumns |= 1 << c
    } else if (currentRow !== null && assigned[0] !== null && covered === 1) {
      for (let c = 0; c < anchors.length; c++) {
        const extra = assigned[c]
        if (extra === null) continue
        const target = currentRow[0]
        if (target === undefined || target === null) {
          currentRow[0] = extra
          continue
        }
        const lastItem = target[target.length - 1]
        if (lastItem !== undefined && !lastItem.text.endsWith(' ')) lastItem.text += ' '
        target.push(...extra)
      }
    } else {
      break
    }
    index++
  }
  if (currentRow !== null) rows.push(currentRow)

  const columnCount = anchors.length
  const populatedRows = rows.filter(
    (row) => row.filter((cells) => cells !== null && cells.length > 0).length >= 1,
  )
  const meaningfulColumns = [...Array(columnCount).keys()].filter((c) => (usedColumns & (1 << c)) !== 0)
  if (
    populatedRows.length < 2 ||
    meaningfulColumns.length < 2 ||
    index - start < 2
  ) {
    return null
  }

  const tableRows: TableCell[][] = []
  for (const row of populatedRows) {
    const tableRow: TableCell[] = []
    for (let c = 0; c < columnCount; c++) {
      const cells = row[c]
      if (cells === undefined || cells === null || cells.length === 0) {
        tableRow.push({ runs: [{ text: '' }] })
        continue
      }
      cells.sort((a, b) => a.x - b.x)
      const { runs } = runsFromItems(cells)
      let normalized = runs
        .map((run) => ({ ...run, text: run.text.replace(/\s+/g, ' ').trim() }))
        .filter((run) => run.text !== '')
      if (normalized.length > 1) {
        const merged = normalized.map((r) => r.text).join(' ').replace(/\s+/g, ' ').trim()
        const anyBold = normalized.some((r) => r.bold)
        normalized = merged !== '' ? [{ text: merged, ...(anyBold ? { bold: true } : {}) }] : []
      }
      tableRow.push({
        runs: normalized.length > 0 ? normalized : [{ text: '' }],
        ...(tableRows.length === 0 ? { header: true } : {}),
      })
    }
    tableRows.push(tableRow)
  }
  if (meaningfulColumns.length < columnCount) {
    return { rows: tableRows.map((row) => row.filter((_, c) => (usedColumns & (1 << c)) !== 0)), end: index }
  }
  return { rows: tableRows, end: index }
}

function isAllCaps(text: string): boolean {
  const letters = text.replace(/[^A-Za-z]/g, '')
  if (letters.length < 3) return false
  return letters === letters.toUpperCase()
}

function getPageHeight(pageDict: Map<string, unknown>, store: ObjectStore): number {
  const boxKeys: string[] = ['MediaBox', 'CropBox']
  for (const key of boxKeys) {
    const box = store.resolve(pageDict.get(key))
    if (Array.isArray(box) && box.length >= 4) {
      const top = Number(box[3])
      const bottom = Number(box[1])
      if (Number.isFinite(top) && Number.isFinite(bottom)) {
        const height = top - bottom
        if (height > 100 && height < 3000) return height
      }
    }
  }
  return 792
}

function edgeBand(y: number, height: number): 'top' | 'bottom' | null {
  if (y > height * 0.9) return 'top'
  if (y < height * 0.1) return 'bottom'
  return null
}

function normalizeEdgeKey(text: string, band: string): string {
  return `${band}|${text.replace(/\s+/g, ' ').trim().toLowerCase()}`
}

function appendRuns(target: InlineRun[], incoming: InlineRun[]): void {
  for (const run of incoming) {
    const last = target[target.length - 1]
    if (last !== undefined && last.bold === run.bold) {
      last.text += ` ${run.text}`
    } else {
      target.push({ ...(run.bold ? { bold: true } : {}), text: run.text })
    }
  }
}

function blocksFromGroups(groups: LineGroup[], bodySize: number): Block[] {
  const blocks: Block[] = []
  const pageLeft = groups.length > 0 ? Math.min(...groups.map((group) => group.x)) : 0
  let paragraphLines: InlineRun[][] = []
  let previousWasHeading = false
  let previous: LineGroup | null = null
  let listBaseX: number | null = null

  const flushParagraph = (): void => {
    if (paragraphLines.length === 0) return
    const runs: InlineRun[] = []
    for (const line of paragraphLines) appendRuns(runs, line)
    const normalized = runs.map((run) => ({ ...run, text: run.text.replace(/\s+/g, ' ').trim() }))
    const filtered = normalized.filter((run) => run.text !== '')
    if (filtered.length > 0) blocks.push({ type: 'paragraph', runs: filtered })
    paragraphLines = []
  }

  let index = 0
  let lastListItem: { block: Extract<Block, { type: 'listItem' }>; group: LineGroup } | null = null
  while (index < groups.length) {
    const group = groups[index]

    const table = tryTable(groups, index)
    if (table !== null) {
      flushParagraph()
      blocks.push({ type: 'table', rows: table.rows })
      listBaseX = null
      lastListItem = null
      previousWasHeading = false
      previous = groups[table.end - 1]
      index = table.end
      continue
    }

    const text = group.lines.join(' ')
    const marker = matchListMarker(text)
    const ratio = group.size / bodySize
    let level = ratio >= 1.7 ? 1 : ratio >= 1.4 ? 2 : ratio >= 1.22 ? 3 : 0
    if (
      level === 0 &&
      ratio >= 1.05 &&
      (group.bold || isAllCaps(text)) &&
      text.length <= 60 &&
      text.split(' ').length <= 8 &&
      !/[.,;:]$/.test(text)
    ) {
      level = 3
    }

    if (
      marker === null &&
      level === 0 &&
      lastListItem !== null &&
      !previousWasHeading
    ) {
      const verticalGap = lastListItem.group.y - group.y
      const expectedHeight = lastListItem.group.size * 1.35
      if (verticalGap <= expectedHeight * 1.3) {
        appendRuns(lastListItem.block.runs, group.runs)
        previous = group
        index++
        continue
      }
    }

    if (marker !== null) {
      flushParagraph()
      if (listBaseX === null) listBaseX = group.x
      const itemLevel = group.x - listBaseX > group.size * 2.5 ? 1 : 0
      const itemBlock: Extract<Block, { type: 'listItem' }> = {
        type: 'listItem',
        ordered: marker.ordered,
        level: itemLevel,
        runs: stripMarkerPrefix(group.runs, marker.markerLength),
      }
      blocks.push(itemBlock)
      lastListItem = { block: itemBlock, group }
      previousWasHeading = false
      previous = group
      index++
      continue
    }

    lastListItem = null

    let startsNewBlock = previous === null || level > 0 || previousWasHeading
    if (!startsNewBlock && previous !== null) {
      const verticalGap = previous.y - group.y
      const expectedHeight = previous.size * 1.35
      if (verticalGap > expectedHeight * 1.3) startsNewBlock = true
    }
    if (startsNewBlock) flushParagraph()

    if (level > 0) {
      blocks.push({ type: 'heading', level, runs: group.runs })
      previousWasHeading = true
    } else {
      paragraphLines.push(group.runs)
      previousWasHeading = false
    }
    previous = group
    index++
  }
  flushParagraph()
  return blocks
}

export function readPdf(bytes: Uint8Array): DocumentIR {
  let parser: PdfParser
  try {
    parser = new PdfParser(bytes)
  } catch (error) {
    throw new ParseError('pdf', error instanceof Error ? error.message : String(error))
  }

  const store = new ObjectStore(parser)
  if (!store.hasObjects()) throw new ParseError('pdf', 'no pdf objects found')

  let catalog: unknown = null
  const trailerOffset = parser.findTrailerOffset()
  if (trailerOffset >= 0) {
    const trailerResult = parser.parseValue(trailerOffset + 'trailer'.length)
    const trailerDict = dictOf(trailerResult.value)
    if (trailerDict.has('Encrypt')) {
      throw new ParseError('pdf', 'encrypted documents are not supported')
    }
    catalog = store.resolve(trailerDict.get('Root'))
  }
  if (catalog === null || !isDict(catalog as PdfValue)) {
    for (const offset of store.allOffsets()) {
      try {
        const loaded = parser.parseObjectAt(offset)
        if (nameOf(dictOf(loaded.value).get('Type')) === 'Catalog') {
          catalog = loaded.value
          break
        }
      } catch {}
    }
  }
  if (catalog === null) throw new ParseError('pdf', 'document catalog not found')

  const pagesRoot = store.resolve(dictOf(catalog as PdfValue).get('Pages'))
  const pageDicts: Map<string, unknown>[] = []
  const walkPages = (node: unknown, depth: number): void => {
    if (depth > 64 || pageDicts.length > 5000) return
    const nodeDict = dictOf(node)
    if (nameOf(nodeDict.get('Type')) === 'Page' || !nodeDict.has('Kids')) {
      pageDicts.push(nodeDict)
      return
    }
    const kids = store.resolve(nodeDict.get('Kids'))
    if (Array.isArray(kids)) {
      for (const kid of kids) walkPages(store.resolve(kid), depth + 1)
    }
  }
  walkPages(pagesRoot, 0)

  const perPage: Array<{ groups: LineGroup[]; bodySize: number; height: number }> = []
  for (const pageDict of pageDicts) {
    const fonts = loadFontStates(store, pageDict)
    const height = getPageHeight(pageDict, store)
    const rawContents = pageDict.get('Contents')
    const contentsValue = store.resolve(rawContents)
    const contentParts: Uint8Array[] = []
    const collect = (value: unknown): void => {
      const resolved = store.resolve(value)
      if (isStream(resolved as PdfValue)) {
        try {
          contentParts.push(decodePdfStream(resolved as PdfStream))
        } catch {}
      } else if (Array.isArray(resolved)) {
        for (const part of resolved) collect(part)
      }
    }
    collect(contentsValue)

    const totalLength = contentParts.reduce((sum, part) => sum + part.length, 0)
    if (totalLength === 0) continue
    const merged = new Uint8Array(totalLength)
    let offset = 0
    for (const part of contentParts) {
      merged.set(part, offset)
      offset += part.length
    }

    try {
      const items = interpretContent(merged, fonts)
      const groups = groupIntoLines(items)
      const bodySize = groups.length > 0 ? medianSize(groups) : 11
      perPage.push({ groups, bodySize, height })
    } catch (error) {
      throw new ParseError('pdf', error instanceof Error ? error.message : String(error))
    }
  }

  if (perPage.length >= 2) {
    const edgeKeyPages = new Map<string, Set<number>>()
    for (let pageIndex = 0; pageIndex < perPage.length; pageIndex++) {
      const { groups, height } = perPage[pageIndex]
      for (let groupIndex = 0; groupIndex < groups.length; groupIndex++) {
        const group = groups[groupIndex]
        const band = edgeBand(group.y, height)
        if (band === null) continue
        if (tryTable(groups, groupIndex) !== null) continue
        const key = normalizeEdgeKey(group.lines[0], band)
        if (key.length < 6) continue
        let pages = edgeKeyPages.get(key)
        if (pages === undefined) {
          pages = new Set<number>()
          edgeKeyPages.set(key, pages)
        }
        pages.add(pageIndex)
      }
    }
    const repeatingKeys = new Set<string>()
    for (const [key, pages] of edgeKeyPages) {
      if (pages.size >= 2) repeatingKeys.add(key)
    }

    if (repeatingKeys.size > 0) {
      for (const entry of perPage) {
        const original = [...entry.groups]
        entry.groups = entry.groups.filter((group, groupIndex) => {
          const band = edgeBand(group.y, entry.height)
          if (band === null) return true
          if (tryTable(entry.groups, groupIndex) !== null) return true
          const key = normalizeEdgeKey(group.lines[0], band)
          return !repeatingKeys.has(key)
        })
        if (entry.groups.length === 0 && original.length > 0) entry.groups = original
        entry.bodySize = entry.groups.length > 0 ? medianSize(entry.groups) : entry.bodySize
      }
    }
  }

  const blocks: Block[] = []
  for (const { groups, bodySize } of perPage) {
    if (groups.length === 0) continue
    blocks.push(...blocksFromGroups(groups, bodySize))
  }

  return { blocks }
}
