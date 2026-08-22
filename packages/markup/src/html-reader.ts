import type { Block, DocumentIR, InlineRun, TableCell } from '@anyconv/core'

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '\u2013',
  mdash: '\u2014',
  hellip: '\u2026',
}

export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x?[0-9A-Fa-f]+|[a-zA-Z]+);/g, (match, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = Number.parseInt(body.slice(2), 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    if (body.startsWith('#')) {
      const code = Number.parseInt(body.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    return NAMED_ENTITIES[body] ?? match
  })
}

interface TableState {
  rows: TableCell[][]
  headerFlags: boolean[]
  cellOpen: boolean
  cellIsHeader: boolean
  cellRuns: InlineRun[]
}

interface ReaderState {
  blocks: Block[]
  paragraph: InlineRun[]
  listStack: boolean[]
  table: TableState | null
  formatStack: Array<Partial<InlineRun>>
}

function mergeRuns(runs: InlineRun[]): InlineRun[] {
  const merged: InlineRun[] = []
  for (const run of runs) {
    if (run.text.length === 0) continue
    const previous = merged[merged.length - 1]
    if (
      previous &&
      previous.bold === run.bold &&
      previous.italic === run.italic &&
      previous.underline === run.underline &&
      previous.code === run.code &&
      previous.link === run.link
    ) {
      previous.text += run.text
    } else {
      merged.push({ ...run })
    }
  }
  return merged
}

function currentFormat(state: ReaderState): Partial<InlineRun> {
  const merged: Partial<InlineRun> = {}
  for (const entry of state.formatStack) Object.assign(merged, entry)
  return merged
}

function pushText(state: ReaderState, rawText: string): void {
  const text = decodeHtmlEntities(rawText)
  if (state.table?.cellOpen) {
    const normalized = text.replace(/\s+/g, ' ')
    if (normalized.trim() !== '') {
      state.table.cellRuns.push({ text: normalized, ...currentFormat(state) })
    }
    return
  }
  for (const chunk of text.split(/(\s+)/)) {
    if (chunk === '') continue
    if (/^\s+$/.test(chunk)) {
      const runs = state.paragraph
      if (runs.length > 0 && !runs[runs.length - 1].text.endsWith(' ')) {
        runs.push({ text: ' ', ...currentFormat(state) })
      }
    } else {
      state.paragraph.push({ text: chunk, ...currentFormat(state) })
    }
  }
}

function flushParagraph(state: ReaderState): void {
  const runs = mergeRuns(state.paragraph)
  state.paragraph = []
  const text = runs
    .map((run) => run.text)
    .join('')
    .trim()
  if (text === '') return
  state.blocks.push({ type: 'paragraph', runs })
}

function flushListItem(state: ReaderState): void {
  const runs = mergeRuns(state.paragraph)
  state.paragraph = []
  const text = runs
    .map((run) => run.text)
    .join('')
    .trim()
  if (text === '') return
  state.blocks.push({
    type: 'listItem',
    ordered: state.listStack[state.listStack.length - 1] ?? false,
    level: Math.max(state.listStack.length - 1, 0),
    runs,
  })
}

function closeCell(state: ReaderState): void {
  if (!state.table?.cellOpen) return
  const lastRow = state.table.rows.length - 1
  if (lastRow >= 0) {
    state.table.rows[lastRow].push({
      runs: mergeRuns(state.table.cellRuns),
      ...(state.table.cellIsHeader ? { header: true } : {}),
    })
    if (state.table.cellIsHeader) state.table.headerFlags[lastRow] = true
  }
  state.table.cellOpen = false
  state.table.cellRuns = []
}

function closeTable(state: ReaderState): void {
  if (!state.table) return
  closeCell(state)
  const rows = state.table.rows.filter(
    (row, index) => row.length > 0 || state.table?.headerFlags[index],
  )
  if (rows.length > 0) state.blocks.push({ type: 'table', rows })
  state.table = null
}

export function readHtml(html: string): DocumentIR {
  const state: ReaderState = {
    blocks: [],
    paragraph: [],
    listStack: [],
    table: null,
    formatStack: [],
  }

  let index = 0
  while (index < html.length) {
    const lt = html.indexOf('<', index)
    if (lt < 0) {
      pushText(state, html.slice(index))
      break
    }
    if (lt > index) pushText(state, html.slice(index, lt))

    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt)
      index = end < 0 ? html.length : end + 3
      continue
    }

    const close = html.indexOf('>', lt)
    if (close < 0) break
    const tagContent = html.slice(lt + 1, close).trim()
    index = close + 1

    if (tagContent === '' || tagContent.startsWith('!') || tagContent.startsWith('?')) continue

    const isClosing = tagContent.startsWith('/')
    const tag = (/^\/?\s*([a-zA-Z][a-zA-Z0-9]*)/.exec(tagContent)?.[1] ?? '').toLowerCase()

    if (isClosing) {
      switch (tag) {
        case 'p':
        case 'div':
        case 'blockquote':
        case 'pre':
          flushParagraph(state)
          break
        case 'li':
          flushListItem(state)
          break
        case 'ul':
        case 'ol':
          flushParagraph(state)
          if (state.listStack.length > 0) state.listStack.pop()
          break
        case 'table':
          closeTable(state)
          break
        case 'tr':
          closeCell(state)
          break
        case 'td':
        case 'th':
          closeCell(state)
          break
        case 'b':
        case 'strong':
        case 'i':
        case 'em':
        case 'u':
        case 'code':
        case 'span':
        case 'a':
          if (state.formatStack.length > 0) state.formatStack.pop()
          break
        default:
          break
      }
      continue
    }

    switch (tag) {
      case 'script':
      case 'style':
      case 'title': {
        if (!isClosing) {
          const closeMatch = new RegExp(`</${tag}\\s*>`, 'i').exec(html.slice(index))
          index = closeMatch ? index + closeMatch.index + closeMatch[0].length : html.length
        }
        break
      }
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6': {
        flushParagraph(state)
        const level = Number(tag[1])
        const endMatch = new RegExp(`</${tag}\\s*>`, 'i').exec(html.slice(index))
        if (!endMatch) {
          index = html.length
          break
        }
        const inner = html.slice(index, index + endMatch.index)
        const runs = mergeRuns(collectInline(inner))
        if (runs.some((run) => run.text.trim() !== '')) {
          state.blocks.push({ type: 'heading', level, runs })
        }
        index += endMatch.index + endMatch[0].length
        break
      }
      case 'p':
      case 'div':
      case 'blockquote':
      case 'pre':
      case 'hr':
        flushParagraph(state)
        break
      case 'br':
        state.paragraph.push({ text: ' ', ...currentFormat(state) })
        break
      case 'ul':
        flushParagraph(state)
        state.listStack.push(false)
        break
      case 'ol':
        flushParagraph(state)
        state.listStack.push(true)
        break
      case 'li':
        if (state.listStack.length > 0) flushListItem(state)
        else flushParagraph(state)
        break
      case 'table':
        flushParagraph(state)
        state.table = {
          rows: [],
          headerFlags: [],
          cellOpen: false,
          cellIsHeader: false,
          cellRuns: [],
        }
        break
      case 'tr':
        if (state.table) {
          closeCell(state)
          state.table.rows.push([])
          state.table.headerFlags.push(false)
        }
        break
      case 'td':
      case 'th':
        if (state.table && state.table.rows.length > 0) {
          closeCell(state)
          state.table.cellOpen = true
          state.table.cellIsHeader = tag === 'th'
          state.table.cellRuns = []
        }
        break
      case 'b':
      case 'strong':
        state.formatStack.push({ bold: true })
        break
      case 'i':
      case 'em':
        state.formatStack.push({ italic: true })
        break
      case 'u':
        state.formatStack.push({ underline: true })
        break
      case 'code':
        state.formatStack.push({ code: true })
        break
      case 'span':
        state.formatStack.push({})
        break
      case 'a': {
        const href = /href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tagContent)
        const link = href ? (href[1] ?? href[2] ?? href[3] ?? '') : ''
        state.formatStack.push(link === '' ? {} : { link })
        break
      }
      default:
        break
    }
  }
  flushParagraph(state)

  return { blocks: state.blocks }
}

function collectInline(html: string): InlineRun[] {
  const runs: InlineRun[] = []
  const stack: Array<Partial<InlineRun>> = []

  const format = (): Partial<InlineRun> => {
    const merged: Partial<InlineRun> = {}
    for (const entry of stack) Object.assign(merged, entry)
    return merged
  }

  let index = 0
  while (index < html.length) {
    const lt = html.indexOf('<', index)
    if (lt < 0) {
      const text = decodeHtmlEntities(html.slice(index)).replace(/\s+/g, ' ')
      if (text !== '') runs.push({ text, ...format() })
      break
    }
    if (lt > index) {
      const text = decodeHtmlEntities(html.slice(index, lt)).replace(/\s+/g, ' ')
      if (text !== '') runs.push({ text, ...format() })
    }
    const close = html.indexOf('>', lt)
    if (close < 0) break
    const tagContent = html.slice(lt + 1, close).trim()
    index = close + 1
    if (tagContent === '' || tagContent.startsWith('!')) continue
    if (tagContent.startsWith('/')) {
      stack.pop()
      continue
    }
    const tag = (/^([a-zA-Z][a-zA-Z0-9]*)/.exec(tagContent)?.[1] ?? '').toLowerCase()
    if (tag === 'b' || tag === 'strong') stack.push({ bold: true })
    else if (tag === 'i' || tag === 'em') stack.push({ italic: true })
    else if (tag === 'u') stack.push({ underline: true })
    else if (tag === 'code') stack.push({ code: true })
    else if (tag === 'br') runs.push({ text: ' ', ...format() })
    else if (tag === 'a') {
      const href = /href\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tagContent)
      stack.push(href ? { link: href[1] ?? href[2] ?? '' } : {})
    } else stack.push({})
  }
  return runs
}
