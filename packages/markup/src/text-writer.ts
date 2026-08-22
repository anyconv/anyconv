import type { DocumentIR } from '@anyconv/core'

export function writePlainText(ir: DocumentIR): string {
  const lines: string[] = []

  if (ir.title !== undefined && ir.title.trim() !== '') lines.push(ir.title.trim())

  for (const block of ir.blocks) {
    switch (block.type) {
      case 'heading':
        lines.push(
          block.runs
            .map((run) => run.text)
            .join('')
            .trim(),
        )
        break
      case 'paragraph':
        lines.push(
          block.runs
            .map((run) => run.text)
            .join('')
            .replace(/[ \t]+/g, ' ')
            .trim(),
        )
        break
      case 'listItem': {
        const indent = '  '.repeat(Math.min(Math.max(block.level, 0), 6))
        const text = block.runs
          .map((run) => run.text)
          .join('')
          .trim()
        lines.push(`${indent}${block.ordered ? '- ' : '* '}${text}`)
        break
      }
      case 'table':
        for (const row of block.rows) {
          const cells = row.map((cell) =>
            cell.runs
              .map((run) => run.text)
              .join('')
              .replace(/\s+/g, ' ')
              .trim(),
          )
          while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop()
          lines.push(cells.join('\t'))
        }
        break
      case 'pageBreak':
        lines.push('')
        break
    }
  }

  return `${lines.filter((line, index) => line !== '' || (index > 0 && lines[index - 1] !== '')).join('\n')}\n`
}
