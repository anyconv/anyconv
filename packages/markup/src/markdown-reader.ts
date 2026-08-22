import type { Block, DocumentIR, InlineRun } from '@anyconv/core'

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

  while (index < text.length) {
    const rest = text.slice(index)

    const linkMatch = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(rest)
    if (linkMatch) {
      applyToLast({ link: linkMatch[2] })
      tokens[tokens.length - 1].text += linkMatch[1]
      index += linkMatch[0].length
      continue
    }
    const boldMatch = /^\*\*(.+?)\*\*/.exec(rest)
    if (boldMatch) {
      applyToLast({ bold: true })
      tokens[tokens.length - 1].text += boldMatch[1]
      index += boldMatch[0].length
      continue
    }
    const codeMatch = /^`([^`]+)`/.exec(rest)
    if (codeMatch) {
      applyToLast({ code: true })
      tokens[tokens.length - 1].text += codeMatch[1]
      index += codeMatch[0].length
      continue
    }
    const emMatch = /^\*([^*\s][^*]*)\*/.exec(rest)
    if (emMatch) {
      applyToLast({ italic: true })
      tokens[tokens.length - 1].text += emMatch[1]
      index += emMatch[0].length
      continue
    }
    const underscoreMatch = /^_([^_\s][^_]*)_/.exec(rest)
    if (underscoreMatch) {
      applyToLast({ italic: true })
      tokens[tokens.length - 1].text += underscoreMatch[1]
      index += underscoreMatch[0].length
      continue
    }
    tokens[tokens.length - 1].text += text[index]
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
  let listCounters: number[] = []

  const flushParagraph = (): void => {
    if (paragraphLines.length === 0) return
    const runs = parseInline(paragraphLines.join(' ').replace(/\s+/g, ' ').trim())
    if (runs.some((run) => run.text.trim() !== '')) {
      blocks.push({ type: 'paragraph', runs })
    }
    paragraphLines = []
  }

  for (const line of lines) {
    const headingMatch = /^(#{1,6})\s+(.*)$/.exec(line)
    if (headingMatch) {
      flushParagraph()
      listCounters = []
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        runs: parseInline(headingMatch[2].trim()),
      })
      continue
    }

    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      flushParagraph()
      listCounters = []
      blocks.push({ type: 'pageBreak' })
      continue
    }

    const bulletMatch = /^(\s*)[-*+]\s+(.*)$/.exec(line)
    if (bulletMatch) {
      flushParagraph()
      const level = Math.floor(bulletMatch[1].length / 2)
      while (listCounters.length <= level) listCounters.push(0)
      listCounters.length = level + 1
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
      while (listCounters.length <= level) listCounters.push(0)
      listCounters.length = level + 1
      listCounters[level]++
      void listCounters
      blocks.push({
        type: 'listItem',
        ordered: true,
        level,
        runs: parseInline(orderedMatch[3]),
      })
      continue
    }

    if (line.trim() === '') {
      flushParagraph()
      listCounters = []
      continue
    }

    paragraphLines.push(line.trim())
  }
  flushParagraph()

  return { blocks }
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
