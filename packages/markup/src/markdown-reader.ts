import type { Block, DocumentIR, InlineRun, TableCell } from '@anyconv/core'

interface InlineToken {
  text: string
  bold?: boolean
  italic?: boolean
  code?: boolean
  link?: string
}

function parseInline(text: string): InlineRun[] {
  const tokens: InlineToken[] = [{ text: '' }]
  let index = 0

  const applyToLast = (props: Partial<InlineToken>): void => {
    const last = tokens[tokens.length - 1]
    if (last.text === '') Object.assign(last, props)
    else tokens.push({ text: '', ...props })
  }

  const appendPlain = (value: string): void => {
    const last = tokens[tokens.length - 1]
    const hasFormat =
      last.bold === true || last.italic === true || last.code === true || last.link !== undefined
    if (hasFormat) tokens.push({ text: value })
    else last.text += value
  }

  const unescapeMarkdown = (value: string): string => value.replace(/\\(.)/g, '$1')

  const appendUnescaped = (value: string): void => {
    tokens[tokens.length - 1].text += unescapeMarkdown(value)
  }

  while (index < text.length) {
    if (text[index] === '\\' && index + 1 < text.length) {
      appendPlain(text[index + 1])
      index += 2
      continue
    }
    const rest = text.slice(index)

    const linkMatch = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(rest)
    if (linkMatch) {
      applyToLast({ link: linkMatch[2] })
      appendUnescaped(linkMatch[1])
      index += linkMatch[0].length
      continue
    }
    const boldMatch = /^\*\*(.+?)\*\*/.exec(rest)
    if (boldMatch) {
      applyToLast({ bold: true })
      appendUnescaped(boldMatch[1])
      index += boldMatch[0].length
      continue
    }
    const codeMatch = /^`([^`]+)`/.exec(rest)
    if (codeMatch) {
      applyToLast({ code: true })
      appendUnescaped(codeMatch[1])
      index += codeMatch[0].length
      continue
    }
    const strongMatch = /^__(.+?)__/.exec(rest)
    if (strongMatch) {
      applyToLast({ bold: true })
      appendUnescaped(strongMatch[1])
      index += strongMatch[0].length
      continue
    }
    const emMatch = /^\*([^*\s][^*]*)\*/.exec(rest)
    if (emMatch) {
      applyToLast({ italic: true })
      appendUnescaped(emMatch[1])
      index += emMatch[0].length
      continue
    }
    const underscoreMatch = /^_([^_\s][^_]*)_/.exec(rest)
    if (underscoreMatch) {
      applyToLast({ italic: true })
      appendUnescaped(underscoreMatch[1])
      index += underscoreMatch[0].length
      continue
    }
    appendPlain(text[index])
    index++
  }

  return tokens
    .filter((token) => token.text !== '')
    .map((token) => ({
      text: token.text,
      ...(token.bold ? { bold: true } : {}),
      ...(token.italic ? { italic: true } : {}),
      ...(token.code ? { code: true } : {}),
      ...(token.link ? { link: token.link } : {}),
    }))
}

export function readMarkdown(markdown: string): DocumentIR {
  const blocks: Block[] = []
  const lines = markdown.split(/\r?\n/)
  let paragraphLines: string[] = []

  const flushParagraph = (): void => {
    if (paragraphLines.length === 0) return
    const runs = parseInline(paragraphLines.join(' ').replace(/\s+/g, ' ').trim())
    if (runs.some((run) => run.text.trim() !== '')) {
      blocks.push({ type: 'paragraph', runs })
    }
    paragraphLines = []
  }

  let skipUntil = 0
  for (const [index, line] of lines.entries()) {
    if (index < skipUntil) continue
    const headingMatch = /^(#{1,6})\s+(.*)$/.exec(line)
    if (headingMatch) {
      flushParagraph()
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        runs: parseInline(headingMatch[2].trim()),
      })
      continue
    }

    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      flushParagraph()
      blocks.push({ type: 'pageBreak' })
      continue
    }

    const bulletMatch = /^(\s*)[-*+]\s+(.*)$/.exec(line)
    if (bulletMatch) {
      flushParagraph()
      const level = Math.floor(bulletMatch[1].length / 2)
      blocks.push({
        type: 'listItem',
        ordered: false,
        level,
        runs: parseInline(bulletMatch[2]),
      })
      continue
    }

    const orderedMatch = /^(\s*)(\d+)[.)]\s+(.*)$/.exec(line)
    if (orderedMatch) {
      flushParagraph()
      const level = Math.floor(orderedMatch[1].length / 2)
      blocks.push({
        type: 'listItem',
        ordered: true,
        level,
        runs: parseInline(orderedMatch[3]),
      })
      continue
    }

    if (isPipeRow(line) && index + 1 < lines.length && isSeparatorRow(lines[index + 1])) {
      flushParagraph()
      const rows: TableCell[][] = [
        splitPipeRow(line).map((cell) => ({ runs: parseInline(cell), header: true })),
      ]
      let tableIndex = index + 2
      while (tableIndex < lines.length && isPipeRow(lines[tableIndex])) {
        rows.push(splitPipeRow(lines[tableIndex]).map((cell) => ({ runs: parseInline(cell) })))
        tableIndex++
      }
      blocks.push({ type: 'table', rows })
      skipUntil = tableIndex
      continue
    }

    if (line.trim() === '') {
      flushParagraph()
      continue
    }

    paragraphLines.push(line.trim())
  }
  flushParagraph()

  return { blocks }
}

function splitPipeRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'))
}

function isPipeRow(line: string): boolean {
  const trimmed = line.trim()
  return trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length > 1
}

function isSeparatorRow(line: string): boolean {
  return /^\s*\|(\s*:?-+:?\s*\|)+\s*$/.test(line)
}

export function readText(text: string): DocumentIR {
  const blocks: Block[] = []
  for (const chunk of text.split(/\n{2,}/)) {
    const trimmed = chunk.replace(/^\n+|\n+$/g, '')
    if (trimmed.trim() === '') continue
    blocks.push({ type: 'paragraph', runs: [{ text: trimmed }] })
  }
  return { blocks }
}
