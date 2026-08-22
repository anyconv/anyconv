import type { Block, DocumentIR, InlineRun, TableCell } from '@anyconv/core'
import {
  ParseError,
  attr,
  children,
  descendants,
  firstChild,
  isElement,
  parseXml,
  readZip,
  textOf,
  utf8ToString,
} from '@anyconv/core'
import type { XmlNode } from '@anyconv/core'

interface ReadContext {
  numbering: Map<string, boolean>
}

interface RunCollector {
  runs: InlineRun[]
  pageBreak: boolean
}

interface ParagraphContent {
  runs: InlineRun[]
  pageBreak: boolean
  hasText: boolean
}

const HEADING_STYLE_PATTERN = /^heading([1-6])$/i

function loadNumbering(files: Map<string, Uint8Array>): Map<string, boolean> {
  const result = new Map<string, boolean>()
  const data = files.get('word/numbering.xml')
  if (!data) return result
  let root: XmlNode
  try {
    root = parseXml(utf8ToString(data))
  } catch {
    return result
  }
  const numberingRoot = root.tag === 'w:numbering' ? root : firstChild(root, 'w:numbering')
  if (!numberingRoot) return result
  const abstractFormats = new Map<string, boolean>()
  for (const abstractNum of children(numberingRoot, 'w:abstractNum')) {
    const abstractId = attr(abstractNum, 'w:abstractNumId')
    if (abstractId === undefined) continue
    for (const lvl of children(abstractNum, 'w:lvl')) {
      if (attr(lvl, 'w:ilvl') !== '0') continue
      const numFmt = firstChild(lvl, 'w:numFmt')
      const format = numFmt ? attr(numFmt, 'w:val') : undefined
      abstractFormats.set(abstractId, format !== undefined && format !== 'bullet')
      break
    }
  }
  for (const num of children(numberingRoot, 'w:num')) {
    const numId = attr(num, 'w:numId')
    const abstractRef = firstChild(num, 'w:abstractNumId')
    const abstractId = abstractRef ? attr(abstractRef, 'w:val') : undefined
    if (numId === undefined || abstractId === undefined) continue
    const ordered = abstractFormats.get(abstractId)
    if (ordered !== undefined) result.set(numId, ordered)
  }
  return result
}

function isFlagOn(element: XmlNode | undefined): boolean {
  if (!element) return false
  const value = attr(element, 'w:val')
  if (value === undefined) return true
  return value !== 'false' && value !== '0' && value !== 'none' && value !== 'off'
}

function isCodeFont(runProps: XmlNode | undefined): boolean {
  if (!runProps) return false
  const fonts = firstChild(runProps, 'w:rFonts')
  if (!fonts) return false
  const ascii = attr(fonts, 'w:ascii') ?? attr(fonts, 'w:hAnsi') ?? ''
  return ascii.includes('Consolas') || ascii.includes('Courier')
}

function runPropsFrom(
  runElement: XmlNode,
): Pick<InlineRun, 'bold' | 'italic' | 'underline' | 'code'> {
  const rPr = firstChild(runElement, 'w:rPr')
  if (!rPr) return {}
  const props: Pick<InlineRun, 'bold' | 'italic' | 'underline' | 'code'> = {}
  if (isFlagOn(firstChild(rPr, 'w:b'))) props.bold = true
  if (isFlagOn(firstChild(rPr, 'w:i'))) props.italic = true
  if (isFlagOn(firstChild(rPr, 'w:u'))) props.underline = true
  if (isCodeFont(rPr)) props.code = true
  return props
}

function sameProps(
  a: Pick<InlineRun, 'bold' | 'italic' | 'underline' | 'code'>,
  b: Pick<InlineRun, 'bold' | 'italic' | 'underline' | 'code'>,
): boolean {
  return (
    a.bold === b.bold && a.italic === b.italic && a.underline === b.underline && a.code === b.code
  )
}

function pushText(
  collector: RunCollector,
  props: Pick<InlineRun, 'bold' | 'italic' | 'underline' | 'code'>,
  text: string,
): void {
  if (text.length === 0) return
  collector.runs.push({ text, ...props })
}

function contentFromRun(runElement: XmlNode, collector: RunCollector): void {
  const props = runPropsFrom(runElement)
  for (const child of runElement.children) {
    if (!isElement(child)) continue
    if (child.tag === 'w:t') {
      pushText(collector, props, textOf(child))
    } else if (child.tag === 'w:tab') {
      pushText(collector, props, '\t')
    } else if (child.tag === 'w:br' || child.tag === 'w:cr') {
      if (attr(child, 'w:type') === 'page') {
        collector.pageBreak = true
      } else {
        pushText(collector, props, '\n')
      }
    }
  }
}

function contentFromParagraph(paragraph: XmlNode): ParagraphContent {
  const collector: RunCollector = { runs: [], pageBreak: false }
  for (const child of paragraph.children) {
    if (!isElement(child)) continue
    if (child.tag === 'w:r') {
      contentFromRun(child, collector)
    } else if (child.tag === 'w:hyperlink') {
      for (const run of children(child, 'w:r')) contentFromRun(run, collector)
    }
  }
  const runs: InlineRun[] = []
  for (const run of collector.runs) {
    const previous = runs[runs.length - 1]
    if (previous && sameProps(previous, run)) {
      previous.text += run.text
    } else {
      runs.push({ ...run })
    }
  }
  return { runs, pageBreak: collector.pageBreak, hasText: runs.length > 0 }
}

function paragraphBlocks(paragraph: XmlNode, context: ReadContext): Block[] {
  const pPr = firstChild(paragraph, 'w:pPr')
  const styleElement = pPr ? firstChild(pPr, 'w:pStyle') : undefined
  const styleValue = styleElement ? (attr(styleElement, 'w:val') ?? '') : ''
  const outline = pPr ? firstChild(pPr, 'w:outlineLvl') : undefined
  const outlineValue = outline ? attr(outline, 'w:val') : undefined
  const numPr = pPr ? firstChild(pPr, 'w:numPr') : undefined

  const content = contentFromParagraph(paragraph)
  const blocks: Block[] = []
  if (content.pageBreak) blocks.push({ type: 'pageBreak' })
  if (!content.hasText) return blocks

  const headingMatch = HEADING_STYLE_PATTERN.exec(styleValue.replace(/\s+/g, ''))
  if (headingMatch) {
    blocks.push({ type: 'heading', level: Number(headingMatch[1]), runs: content.runs })
    return blocks
  }
  if (outlineValue !== undefined && outlineValue !== '') {
    const level = Math.min(Math.max(Number.parseInt(outlineValue, 10) + 1, 1), 6)
    blocks.push({ type: 'heading', level, runs: content.runs })
    return blocks
  }

  if (numPr) {
    const ilvlElement = firstChild(numPr, 'w:ilvl')
    const numIdElement = firstChild(numPr, 'w:numId')
    const ilvlValue = ilvlElement ? attr(ilvlElement, 'w:val') : undefined
    const numIdValue = numIdElement ? attr(numIdElement, 'w:val') : undefined
    blocks.push({
      type: 'listItem',
      ordered: numIdValue !== undefined && (context.numbering.get(numIdValue) ?? false),
      level: ilvlValue !== undefined ? Number.parseInt(ilvlValue, 10) : 0,
      runs: content.runs,
    })
    return blocks
  }

  blocks.push({ type: 'paragraph', runs: content.runs })
  return blocks
}

function tableBlock(table: XmlNode): Block {
  const rows: TableCell[][] = []
  for (const tr of children(table, 'w:tr')) {
    const trPr = firstChild(tr, 'w:trPr')
    const isHeaderRow = trPr ? firstChild(trPr, 'w:tblHeader') !== undefined : false
    const cells: TableCell[] = []
    for (const tc of children(tr, 'w:tc')) {
      const runs: InlineRun[] = []
      for (const paragraph of children(tc, 'w:p')) {
        const content = contentFromParagraph(paragraph)
        if (runs.length > 0 && content.runs.length > 0) runs.push({ text: ' ' })
        runs.push(...content.runs)
      }
      cells.push(isHeaderRow ? { runs, header: true } : { runs })
    }
    rows.push(cells)
  }
  return { type: 'table', rows }
}

function blocksFrom(element: XmlNode, context: ReadContext): Block[] {
  if (element.tag === 'w:p') return paragraphBlocks(element, context)
  if (element.tag === 'w:tbl') return [tableBlock(element)]
  if (element.tag === 'w:sectPr' || element.tag === 'w:sectPrChange') return []
  const blocks: Block[] = []
  for (const child of element.children) {
    if (isElement(child)) blocks.push(...blocksFrom(child, context))
  }
  return blocks
}

export function readDocx(bytes: Uint8Array): DocumentIR {
  let files: Map<string, Uint8Array>
  try {
    files = new Map(readZip(bytes).map((entry) => [entry.name, entry.data] as const))
  } catch (error) {
    throw new ParseError('docx', error instanceof Error ? error.message : String(error))
  }
  const documentData = files.get('word/document.xml')
  if (!documentData) throw new ParseError('docx', 'missing word/document.xml')

  let root: XmlNode
  try {
    root = parseXml(utf8ToString(documentData))
  } catch (error) {
    throw new ParseError('docx', error instanceof Error ? error.message : String(error))
  }

  const body = firstChild(root, 'w:body') ?? root
  const context: ReadContext = { numbering: loadNumbering(files) }
  const blocks: Block[] = []
  for (const child of body.children) {
    if (isElement(child)) blocks.push(...blocksFrom(child, context))
  }
  const coreData = files.get('docProps/core.xml')
  if (coreData) {
    try {
      const coreRoot = parseXml(utf8ToString(coreData))
      const titleElement = firstChild(coreRoot, 'dc:title') ?? descendants(coreRoot, 'dc:title')[0]
      const title = titleElement !== undefined ? textOf(titleElement).trim() : ''
      if (title !== '') return { title, blocks }
    } catch {
      void 0
    }
  }
  return { blocks }
}
