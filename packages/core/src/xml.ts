export interface XmlNode {
  tag: string
  attrs: Record<string, string>
  children: (XmlNode | string)[]
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}

function decodeEntities(text: string): string {
  if (!text.includes('&')) return text
  let out = ''
  let index = 0
  while (index < text.length) {
    const amp = text.indexOf('&', index)
    if (amp < 0) {
      out += text.slice(index)
      break
    }
    out += text.slice(index, amp)
    const semi = text.indexOf(';', amp)
    if (semi < 0) throw new Error('unterminated entity reference')
    const body = text.slice(amp + 1, semi)
    if (body.startsWith('#x') || body.startsWith('#X')) {
      out += String.fromCodePoint(Number.parseInt(body.slice(2), 16))
    } else if (body.startsWith('#')) {
      out += String.fromCodePoint(Number.parseInt(body.slice(1), 10))
    } else {
      const named = NAMED_ENTITIES[body]
      if (named === undefined) throw new Error(`unknown entity "&${body};"`)
      out += named
    }
    index = semi + 1
  }
  return out
}

interface ScannerState {
  source: string
  pos: number
}

function skipMisc(state: ScannerState): void {
  for (;;) {
    const rest = state.source
    if (state.pos >= rest.length) return
    if (rest.startsWith('<?', state.pos)) {
      const end = rest.indexOf('?>', state.pos)
      if (end < 0) throw new Error('unterminated processing instruction')
      state.pos = end + 2
    } else if (rest.startsWith('<!--', state.pos)) {
      const end = rest.indexOf('-->', state.pos)
      if (end < 0) throw new Error('unterminated comment')
      state.pos = end + 3
    } else if (rest.startsWith('<!DOCTYPE', state.pos)) {
      let depth = 0
      let i = state.pos
      while (i < rest.length) {
        const ch = rest[i]
        if (ch === '[') depth++
        else if (ch === ']') depth--
        else if (ch === '>' && depth <= 0) break
        i++
      }
      if (i >= rest.length) throw new Error('unterminated DOCTYPE')
      state.pos = i + 1
    } else {
      return
    }
  }
}

function readTagName(state: ScannerState): string {
  const start = state.pos
  while (state.pos < state.source.length && !/[\s/>]/.test(state.source[state.pos])) {
    state.pos++
  }
  if (state.pos === start) throw new Error(`invalid tag name at position ${start}`)
  return state.source.slice(start, state.pos)
}

function readAttrName(state: ScannerState): string {
  const start = state.pos
  while (state.pos < state.source.length && !/[\s=>]/.test(state.source[state.pos])) {
    state.pos++
  }
  if (state.pos === start) throw new Error(`invalid attribute name at position ${start}`)
  return state.source.slice(start, state.pos)
}

function skipWhitespace(state: ScannerState): void {
  while (state.pos < state.source.length && /\s/.test(state.source[state.pos])) {
    state.pos++
  }
}

function readAttrValue(state: ScannerState): string {
  const quote = state.source[state.pos]
  if (quote !== '"' && quote !== "'")
    throw new Error(`attribute value must be quoted at ${state.pos}`)
  state.pos++
  const end = state.source.indexOf(quote, state.pos)
  if (end < 0) throw new Error('unterminated attribute value')
  const value = state.source.slice(state.pos, end)
  state.pos = end + 1
  return decodeEntities(value)
}

function parseAttrs(state: ScannerState): {
  attrs: Record<string, string>
  selfClosing: boolean
} {
  const attrs: Record<string, string> = {}
  for (;;) {
    skipWhitespace(state)
    const ch = state.source[state.pos]
    if (ch === '/') {
      if (state.source[state.pos + 1] !== '>') throw new Error('malformed self-closing tag')
      state.pos += 2
      return { attrs, selfClosing: true }
    }
    if (ch === '>') {
      state.pos++
      return { attrs, selfClosing: false }
    }
    if (ch === undefined) throw new Error('unexpected end of input in tag')
    const name = readAttrName(state)
    skipWhitespace(state)
    if (state.source[state.pos] !== '=') {
      attrs[name] = ''
      continue
    }
    state.pos++
    skipWhitespace(state)
    attrs[name] = readAttrValue(state)
  }
}

function parseElement(state: ScannerState): XmlNode {
  state.pos++
  const tag = readTagName(state)
  const { attrs, selfClosing } = parseAttrs(state)
  const node: XmlNode = { tag, attrs, children: [] }
  if (selfClosing) return node
  for (;;) {
    const lt = state.source.indexOf('<', state.pos)
    if (lt < 0) throw new Error(`unclosed element "${tag}"`)
    if (lt > state.pos) {
      node.children.push(decodeEntities(state.source.slice(state.pos, lt)))
    }
    state.pos = lt
    if (state.source.startsWith('</', state.pos)) {
      const closeEnd = state.source.indexOf('>', state.pos)
      if (closeEnd < 0) throw new Error('unterminated closing tag')
      const closeTag = state.source.slice(state.pos + 2, closeEnd).trim()
      if (closeTag !== tag)
        throw new Error(`mismatched closing tag "</${closeTag}>" for "<${tag}>"`)
      state.pos = closeEnd + 1
      return node
    }
    if (state.source.startsWith('<![CDATA[', state.pos)) {
      const end = state.source.indexOf(']]>', state.pos)
      if (end < 0) throw new Error('unterminated CDATA section')
      node.children.push(state.source.slice(state.pos + 9, end))
      state.pos = end + 3
      continue
    }
    if (state.source.startsWith('<!--', state.pos) || state.source.startsWith('<?', state.pos)) {
      skipMisc(state)
      continue
    }
    if (state.source.startsWith('<!', state.pos))
      throw new Error('unexpected declaration inside element')
    node.children.push(parseElement(state))
  }
}

export function parseXml(source: string): XmlNode {
  const state: ScannerState = { source, pos: 0 }
  skipMisc(state)
  const root = parseElement(state)
  skipWhitespace(state)
  if (state.pos !== source.length) throw new Error('unexpected trailing content after root element')
  return root
}

export function isElement(node: XmlNode | string): node is XmlNode {
  return typeof node !== 'string'
}

export function children(node: XmlNode, tag?: string): XmlNode[] {
  const result: XmlNode[] = []
  for (const child of node.children) {
    if (isElement(child) && (tag === undefined || child.tag === tag)) result.push(child)
  }
  return result
}

export function firstChild(node: XmlNode, tag: string): XmlNode | undefined {
  for (const child of node.children) {
    if (isElement(child) && child.tag === tag) return child
  }
  return undefined
}

export function descendants(node: XmlNode, tag: string): XmlNode[] {
  const result: XmlNode[] = []
  const visit = (current: XmlNode): void => {
    for (const child of current.children) {
      if (!isElement(child)) continue
      if (child.tag === tag) result.push(child)
      visit(child)
    }
  }
  visit(node)
  return result
}

export function attr(node: XmlNode, name: string): string | undefined {
  return node.attrs[name]
}

export function textOf(node: XmlNode | string): string {
  if (typeof node === 'string') return node
  let out = ''
  for (const child of node.children) out += textOf(child)
  return out
}

export function escapeXml(text: string): string {
  let out = ''
  for (const ch of text) {
    if (ch === '&') out += '&amp;'
    else if (ch === '<') out += '&lt;'
    else if (ch === '>') out += '&gt;'
    else if (ch === '"') out += '&quot;'
    else if (ch === "'") out += '&apos;'
    else out += ch
  }
  return out
}
