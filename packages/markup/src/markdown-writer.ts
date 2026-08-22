import type { Block, DocumentIR, InlineRun } from '@anyconv/core'

export function runsToMarkdown(runs: InlineRun[]): string {
  let out = ''
  for (const run of runs) {
    const leading = run.text.length - run.text.trimStart().length
    const trailing = run.text.length - run.text.trimEnd().length
    const core = run.text.trim()
    if (core === '') {
      out += ' '.repeat(run.text.length)
      continue
    }
    let marked = core.replace(/([\\`*_[\]])/g, '\\$1')
    if (run.code) marked = `\`${core}\``
    if (run.bold) marked = `**${marked}**`
    if (run.italic) marked = `*${marked}*`
    if (run.underline) marked = `<u>${marked}</u>`
    if (run.link !== undefined && run.link !== '') marked = `[${marked}](${run.link})`
    out += `${' '.repeat(leading)}${marked}${' '.repeat(trailing)}`
  }
  return out
}

type ListItemBlock = Extract<Block, { type: 'listItem' }>

function renderListItem(block: ListItemBlock, counters: number[]): string {
  const level = Math.min(Math.max(block.level, 0), 6)
  while (counters.length <= level) counters.push(0)
  counters.length = level + 1
  if (!block.ordered) return `${'  '.repeat(level)}- ${runsToMarkdown(block.runs).trim()}`
  counters[level]++
  return `${'  '.repeat(level)}${counters[level]}. ${runsToMarkdown(block.runs).trim()}`
}

export function writeMarkdown(ir: DocumentIR): string {
  const parts: string[] = []

  if (ir.title !== undefined && ir.title.trim() !== '') {
    parts.push(`# ${ir.title.trim()}`)
  }

  let pendingList: string[] = []
  const counters: number[] = []

  const flushList = (): void => {
    if (pendingList.length === 0) return
    parts.push(pendingList.join('\n'))
    pendingList = []
    counters.length = 0
  }

  for (const block of ir.blocks) {
    switch (block.type) {
      case 'heading':
        flushList()
        parts.push(
          `${'#'.repeat(Math.min(Math.max(block.level, 1), 6))} ${runsToMarkdown(block.runs).trim()}`,
        )
        break
      case 'paragraph': {
        flushList()
        const text = runsToMarkdown(block.runs).replace(/\s+/g, ' ').trim()
        if (text !== '') parts.push(text)
        break
      }
      case 'listItem':
        pendingList.push(renderListItem(block, counters))
        break
      case 'table': {
        flushList()
        const columnCount = Math.max(1, ...block.rows.map((row) => row.length))
        const rowLine = (cells: { runs: InlineRun[] }[]): string =>
          `| ${Array.from({ length: columnCount }, (_, i) =>
            runsToMarkdown(cells[i]?.runs ?? [])
              .replace(/\|/g, '\\|')
              .trim(),
          ).join(' | ')} |`
        if (block.rows.length > 0) {
          parts.push(rowLine(block.rows[0]))
          parts.push(`| ${Array.from({ length: columnCount }, () => '---').join(' | ')} |`)
          for (const row of block.rows.slice(1)) parts.push(rowLine(row))
        }
        break
      }
      case 'pageBreak':
        flushList()
        parts.push('---')
        break
    }
  }
  flushList()

  return `${parts.join('\n\n')}\n`
}
