import type { Block, DocumentIR, InlineRun } from '@anyconv/core'

export function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function runsToHtml(runs: InlineRun[]): string {
  let out = ''
  for (const run of runs) {
    let text = escapeHtmlText(run.text)
    if (run.code) text = `<code>${text}</code>`
    if (run.bold) text = `<strong>${text}</strong>`
    if (run.italic) text = `<em>${text}</em>`
    if (run.underline) text = `<u>${text}</u>`
    if (run.link !== undefined && run.link !== '')
      text = `<a href="${escapeHtmlText(run.link)}">${text}</a>`
    out += text
  }
  return out
}

type ListItemBlock = Extract<Block, { type: 'listItem' }>

function listBlocksToHtml(items: ListItemBlock[]): string {
  let out = ''
  let index = 0
  while (index < items.length) {
    const ordered = items[index].ordered
    const level = items[index].level
    const tag = ordered ? 'ol' : 'ul'
    let inner = ''
    while (
      index < items.length &&
      items[index].level >= level &&
      items[index].ordered === ordered
    ) {
      if (items[index].level > level) {
        const nestedLevel = items[index].level
        const nested: ListItemBlock[] = []
        while (index < items.length && items[index].level >= nestedLevel) {
          nested.push(items[index])
          index++
        }
        inner += listBlocksToHtml(nested).trimEnd()
        continue
      }
      inner += `<li>${runsToHtml(items[index].runs)}</li>\n`
      index++
    }
    out += `<${tag}>\n${inner}</${tag}>\n`
  }
  return out
}

export function writeHtml(ir: DocumentIR): string {
  const title = ir.title ?? 'Document'
  const bodyParts: string[] = []
  let listBuffer: Extract<Block, { type: 'listItem' }>[] = []

  const flushList = (): void => {
    if (listBuffer.length === 0) return
    bodyParts.push(listBlocksToHtml(listBuffer))
    listBuffer = []
  }

  for (const block of ir.blocks) {
    switch (block.type) {
      case 'heading':
        flushList()
        bodyParts.push(`<h${block.level}>${runsToHtml(block.runs)}</h${block.level}>`)
        break
      case 'paragraph':
        flushList()
        bodyParts.push(`<p>${runsToHtml(block.runs)}</p>`)
        break
      case 'listItem':
        listBuffer.push(block)
        break
      case 'table': {
        flushList()
        const [firstRow, ...restRows] = block.rows
        const hasHeader = firstRow?.some((cell) => cell.header) ?? false
        let html = '<table>\n'
        if (hasHeader) {
          html += `<thead>\n<tr>${firstRow.map((cell) => `<th>${runsToHtml(cell.runs)}</th>`).join('')}</tr>\n</thead>\n`
        }
        html += '<tbody>\n'
        for (const row of hasHeader ? restRows : block.rows) {
          html += `<tr>${row.map((cell) => `<td>${runsToHtml(cell.runs)}</td>`).join('')}</tr>\n`
        }
        html += '</tbody>\n</table>'
        bodyParts.push(html)
        break
      }
      case 'pageBreak':
        flushList()
        bodyParts.push('<hr/>')
        break
    }
  }
  flushList()

  return (
    `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8"/>\n<title>${escapeHtmlText(title)}</title>\n</head>\n<body>\n` +
    `${bodyParts.join('\n')}\n</body>\n</html>\n`
  )
}
