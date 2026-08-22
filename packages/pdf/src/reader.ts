import type { Block, DocumentIR } from '@anyconv/core'
import { ParseError, inflateZlib, latin1ToString } from '@anyconv/core'
import { textWidth } from './fonts.js'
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

interface TextItem {
  text: string
  x: number
  y: number
  size: number
}

interface LineGroup {
  lines: string[]
  size: number
  y: number
}

interface FontState {
  map: Map<number, string> | null
  codeBytes: number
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
        } catch {
          void 0
        }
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

function parseToUnicode(text: string): FontState {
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
    const toUnicode = store.resolve(dictOf(fontDict).get('ToUnicode'))
    if (isStream(toUnicode as PdfValue)) {
      try {
        states.set(key, parseToUnicode(latin1ToString(decodePdfStream(toUnicode as PdfStream))))
      } catch {
        void 0
      }
    }
    if (!states.has(key)) states.set(key, { map: null, codeBytes: 1 })
  }
  return states
}

function decodeGlyphs(state: FontState, raw: string): string {
  if (state.map === null) return raw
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
    else if (step === 1) out += String.fromCharCode(bytes[i])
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

  const showPiece = (raw: string, cursorX: number): number => {
    if (fontSize <= 0) return cursorX
    const scale = Math.hypot(textMatrix[0], textMatrix[1])
    const effectiveSize = fontSize * scale
    const state = fonts.get(currentFontKey) ?? { map: null, codeBytes: 1 }
    const decoded = decodeGlyphs(state, raw)
    if (decoded.length > 0) {
      items.push({ text: decoded, x: cursorX, y: textMatrix[5], size: effectiveSize })
    }
    return cursorX + textWidth('helvetica', decoded, effectiveSize)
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

function groupIntoLines(items: TextItem[]): LineGroup[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x)
  const groups: LineGroup[] = []
  let current: TextItem[] = []
  let currentY = 0
  let currentSize = 0

  const flush = (): void => {
    if (current.length === 0) return
    current.sort((a, b) => a.x - b.x)
    let text = ''
    let prevEnd = 0
    for (const item of current) {
      if (text !== '') {
        const gap = item.x - prevEnd
        if (gap > item.size * 0.18) text += ' '
      }
      text += item.text
      prevEnd = item.x + textWidth('helvetica', item.text, item.size)
    }
    const trimmed = text.trim()
    if (trimmed !== '') {
      groups.push({ lines: [trimmed], size: currentSize, y: currentY })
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

function blocksFromGroups(groups: LineGroup[], bodySize: number): Block[] {
  const blocks: Block[] = []
  let paragraphLines: string[] = []
  let previousWasHeading = false
  let previous: LineGroup | null = null

  const flushParagraph = (): void => {
    if (paragraphLines.length === 0) return
    const text = paragraphLines.join(' ').replace(/\s+/g, ' ').trim()
    if (text !== '') blocks.push({ type: 'paragraph', runs: [{ text }] })
    paragraphLines = []
  }

  for (const group of groups) {
    const ratio = group.size / bodySize
    const level = ratio >= 1.7 ? 1 : ratio >= 1.45 ? 2 : ratio >= 1.25 ? 3 : 0
    let startsNewBlock = previous === null || level > 0 || previousWasHeading
    if (!startsNewBlock && previous !== null) {
      const verticalGap = previous.y - group.y
      const expectedHeight = previous.size * 1.35
      if (verticalGap > expectedHeight * 1.3) startsNewBlock = true
    }
    if (startsNewBlock) flushParagraph()

    if (level > 0) {
      blocks.push({ type: 'heading', level, runs: [{ text: group.lines.join(' ') }] })
      previousWasHeading = true
    } else {
      paragraphLines.push(...group.lines)
      previousWasHeading = false
    }
    previous = group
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
      } catch {
        void 0
      }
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

  const blocks: Block[] = []
  for (const pageDict of pageDicts) {
    const fonts = loadFontStates(store, pageDict)
    const rawContents = pageDict.get('Contents')
    const contentsValue = store.resolve(rawContents)
    const contentParts: Uint8Array[] = []
    const collect = (value: unknown): void => {
      const resolved = store.resolve(value)
      if (isStream(resolved as PdfValue)) {
        try {
          contentParts.push(decodePdfStream(resolved as PdfStream))
        } catch {
          void 0
        }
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
      const bodySize = medianSize(groups)
      blocks.push(...blocksFromGroups(groups, bodySize))
    } catch (error) {
      throw new ParseError('pdf', error instanceof Error ? error.message : String(error))
    }
  }

  return { blocks }
}
