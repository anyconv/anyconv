import { latin1ToString } from '@anyconv/core'

const WHITESPACE = new Set([0, 9, 10, 12, 13, 32])
const DELIMITERS = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37])

function isWhitespace(code: number): boolean {
  return WHITESPACE.has(code)
}

function isDelimiter(code: number): boolean {
  return DELIMITERS.has(code)
}

export interface PdfName {
  kind: 'name'
  name: string
}

export interface PdfRef {
  kind: 'ref'
  num: number
  gen: number
}

export interface PdfDict {
  kind: 'dict'
  entries: Map<string, PdfValue>
}

export interface PdfStream {
  kind: 'stream'
  dict: Map<string, PdfValue>
  data: Uint8Array
}

export type PdfValue =
  | number
  | string
  | boolean
  | null
  | PdfName
  | PdfRef
  | PdfValue[]
  | PdfDict
  | PdfStream

export function isDict(value: PdfValue): value is PdfDict {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && value.kind === 'dict'
  )
}

export function isStream(value: PdfValue): value is PdfStream {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && value.kind === 'stream'
  )
}

export function isRef(value: PdfValue): value is PdfRef {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && value.kind === 'ref'
  )
}

export function isName(value: PdfValue): value is PdfName {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && value.kind === 'name'
  )
}

export function dictEntries(value: PdfValue): Map<string, PdfValue> {
  if (isDict(value)) return value.entries
  if (isStream(value)) return value.dict
  return new Map()
}

export function decodeNameEscape(text: string): string {
  return text.replace(/#([0-9A-Fa-f]{2})/g, (_, hex) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  )
}

export function decodeLiteralString(source: string, start: number): { value: string; end: number } {
  let out = ''
  let depth = 1
  let i = start
  while (i < source.length) {
    const ch = source[i]
    if (ch === '\\') {
      const next = source[i + 1]
      if (next === undefined) break
      if (next === 'n') {
        out += '\n'
        i += 2
      } else if (next === 'r') {
        out += '\r'
        i += 2
      } else if (next === 't') {
        out += '\t'
        i += 2
      } else if (next === 'b') {
        out += '\b'
        i += 2
      } else if (next === 'f') {
        out += '\f'
        i += 2
      } else if (next >= '0' && next <= '7') {
        let octal = ''
        let j = i + 1
        while (j < source.length && octal.length < 3 && source[j] >= '0' && source[j] <= '7') {
          octal += source[j]
          j++
        }
        out += String.fromCharCode(Number.parseInt(octal, 8))
        i = j
      } else if (next === '\r') {
        i += 2
        if (source[i] === '\n') i++
      } else if (next === '\n') {
        i += 1
      } else {
        out += next
        i += 2
      }
      continue
    }
    if (ch === '(') depth++
    else if (ch === ')') {
      depth--
      if (depth === 0) return { value: out, end: i + 1 }
    }
    out += ch
    i++
  }
  return { value: out, end: i }
}

export function decodeHexString(body: string): string {
  const cleaned = body.replace(/[^0-9A-Fa-f]/g, '')
  const padded = cleaned.length % 2 === 0 ? cleaned : `${cleaned}0`
  let out = ''
  for (let i = 0; i < padded.length; i += 2) {
    out += String.fromCharCode(Number.parseInt(padded.slice(i, i + 2), 16))
  }
  return out
}

export class PdfParser {
  private readonly source: string
  readonly raw: Uint8Array

  constructor(raw: Uint8Array) {
    this.raw = raw
    this.source = latin1ToString(raw)
  }

  get text(): string {
    return this.source
  }

  skipWhitespaceAndComments(start: number): number {
    let pos = start
    while (pos < this.source.length) {
      const code = this.source.charCodeAt(pos)
      if (isWhitespace(code)) {
        pos++
      } else if (code === 37) {
        while (pos < this.source.length && this.source[pos] !== '\n' && this.source[pos] !== '\r') {
          pos++
        }
      } else {
        break
      }
    }
    return pos
  }

  parseValue(start: number): { value: PdfValue; end: number } {
    const pos = this.skipWhitespaceAndComments(start)
    if (pos >= this.source.length) return { value: null, end: pos }
    const ch = this.source[pos]

    if (ch === '/') {
      let end = pos + 1
      while (
        end < this.source.length &&
        !isWhitespace(this.source.charCodeAt(end)) &&
        !isDelimiter(this.source.charCodeAt(end))
      ) {
        end++
      }
      return {
        value: { kind: 'name', name: decodeNameEscape(this.source.slice(pos + 1, end)) },
        end,
      }
    }

    if (ch === '(') {
      const result = decodeLiteralString(this.source, pos + 1)
      return { value: result.value, end: result.end }
    }

    if (ch === '<' && this.source[pos + 1] !== '<') {
      const close = this.source.indexOf('>', pos)
      if (close < 0) return { value: '', end: pos + 1 }
      return { value: decodeHexString(this.source.slice(pos + 1, close)), end: close + 1 }
    }

    if (ch === '<' && this.source[pos + 1] === '<') {
      return this.parseDict(pos)
    }

    if (ch === '[') {
      const items: PdfValue[] = []
      let cursor = pos + 1
      for (;;) {
        cursor = this.skipWhitespaceAndComments(cursor)
        if (cursor >= this.source.length) break
        if (this.source[cursor] === ']') {
          cursor++
          break
        }
        const item = this.parseValue(cursor)
        items.push(item.value)
        cursor = item.end
      }
      return { value: items, end: cursor }
    }

    if (ch === ']' || ch === '>' || ch === '{' || ch === '}') {
      return { value: null, end: pos + 1 }
    }

    const tokenMatch = /^[^\s/[{\]<>()%]+/.exec(this.source.slice(pos))
    const token = tokenMatch ? tokenMatch[0] : this.source[pos]
    const tokenEnd = pos + token.length

    if (token === 'true') return { value: true, end: tokenEnd }
    if (token === 'false') return { value: false, end: tokenEnd }
    if (token === 'null') return { value: null, end: tokenEnd }

    const numberValue = Number(token)
    if (!Number.isNaN(numberValue) && /^[-+.\d]+$/.test(token)) {
      const refMatch = /^\s+(\d+)\s+R\b/.exec(this.source.slice(tokenEnd, tokenEnd + 64))
      if (/^-?\d+$/.test(token) && refMatch) {
        return {
          value: {
            kind: 'ref',
            num: Number.parseInt(token, 10),
            gen: Number.parseInt(refMatch[1], 10),
          },
          end: tokenEnd + refMatch[0].length,
        }
      }
      return { value: numberValue, end: tokenEnd }
    }

    return { value: { kind: 'name', name: token }, end: tokenEnd }
  }

  private parseDict(pos: number): { value: PdfDict; end: number } {
    const entries = new Map<string, PdfValue>()
    let cursor = pos + 2
    for (;;) {
      cursor = this.skipWhitespaceAndComments(cursor)
      if (cursor >= this.source.length) break
      if (this.source.startsWith('>>', cursor)) {
        cursor += 2
        break
      }
      if (this.source[cursor] !== '/') {
        cursor++
        continue
      }
      const keyResult = this.parseValue(cursor)
      const key = isName(keyResult.value) ? keyResult.value.name : ''
      const valueResult = this.parseValue(keyResult.end)
      entries.set(key, valueResult.value)
      cursor = valueResult.end
    }
    return { value: { kind: 'dict', entries }, end: cursor }
  }

  parseObjectAt(offset: number): { num: number; gen: number; value: PdfValue } {
    const match = /^(\d+)\s+(\d+)\s+obj\b/.exec(this.source.slice(offset, offset + 64))
    if (!match) throw new Error(`no object at offset ${offset}`)
    const num = Number.parseInt(match[1], 10)
    const gen = Number.parseInt(match[2], 10)
    const valueResult = this.parseValue(offset + match[0].length)

    let cursor = this.skipWhitespaceAndComments(valueResult.end)
    if (this.source.startsWith('stream', cursor)) {
      cursor += 'stream'.length
      if (this.source[cursor] === '\r') cursor++
      if (this.source[cursor] === '\n') cursor++
      const dataStart = cursor
      const endStream = this.source.indexOf('endstream', dataStart)
      let dataEnd = endStream < 0 ? this.raw.length : endStream
      if (dataEnd > dataStart && this.source[dataEnd - 1] === '\n') dataEnd--
      if (dataEnd > dataStart && this.source[dataEnd - 1] === '\r') dataEnd--
      const dict =
        isDict(valueResult.value) || isStream(valueResult.value)
          ? dictEntries(valueResult.value)
          : new Map<string, PdfValue>()
      return {
        num,
        gen,
        value: {
          kind: 'stream',
          dict,
          data: this.raw.subarray(dataStart, dataEnd),
        } satisfies PdfStream,
      }
    }

    return { num, gen, value: valueResult.value }
  }

  findTrailerOffset(): number {
    return this.source.lastIndexOf('trailer')
  }
}
