import type { Block, DocumentIR, DocxWriteOptions, InlineRun, TableCell } from '@anyconv/core'
import { escapeXml, stringToUtf8, writeZip } from '@anyconv/core'
import type { ZipEntry } from '@anyconv/core'

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

const PAGE_WIDTH_TWIPS = 11906
const PAGE_HEIGHT_TWIPS = 16838
const MARGIN_TWIPS = 1134
const HEADING_HALF_POINTS = [32, 28, 26, 24, 22, 22]

const TABLE_BORDERS =
  '<w:tblBorders>' +
  '<w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/>' +
  '<w:left w:val="single" w:sz="4" w:space="0" w:color="auto"/>' +
  '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/>' +
  '<w:right w:val="single" w:sz="4" w:space="0" w:color="auto"/>' +
  '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/>' +
  '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/>' +
  '</w:tblBorders>'

interface DocStyle {
  fontFamily: string
  fontSizeHalfPoints: number
}

function runPropsXml(run: InlineRun): string {
  let props = ''
  if (run.bold) props += '<w:b/>'
  if (run.italic) props += '<w:i/>'
  if (run.underline) props += '<w:u w:val="single"/>'
  if (run.code) props += '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>'
  return props === '' ? '' : `<w:rPr>${props}</w:rPr>`
}

function runXml(run: InlineRun): string {
  const props = runPropsXml(run)
  const parts: string[] = []
  const segments = run.text.split('\n')
  for (let i = 0; i < segments.length; i++) {
    if (i > 0) parts.push('<w:br/>')
    const segment = segments[i]
    if (segment.length > 0 || segments.length === 1) {
      parts.push(`<w:t xml:space="preserve">${escapeXml(segment)}</w:t>`)
    }
  }
  if (parts.length === 0) return ''
  return `<w:r>${props}${parts.join('')}</w:r>`
}

function runsXml(runs: InlineRun[]): string {
  let xml = ''
  for (const run of runs) {
    xml += runXml(run)
  }
  return xml
}

function paragraphXml(pPrInner: string, runs: InlineRun[]): string {
  const pPr = pPrInner === '' ? '' : `<w:pPr>${pPrInner}</w:pPr>`
  return `<w:p>${pPr}${runsXml(runs)}</w:p>`
}

function listItemProps(level: number, ordered: boolean): string {
  const ilvl = Math.min(Math.max(level, 0), 8)
  return `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${ordered ? 2 : 1}"/></w:numPr>`
}

function tableCellXml(cell: TableCell, widthTwips: number): string {
  const shading = cell.header ? '<w:shd w:val="clear" w:fill="E7E6E6"/>' : ''
  const tcPr = `<w:tcPr><w:tcW w:w="${widthTwips}" w:type="dxa"/>${shading}</w:tcPr>`
  const runs = cell.header ? cell.runs.map((run) => ({ ...run, bold: true })) : cell.runs
  return `<w:tc>${tcPr}${paragraphXml('', runs)}</w:tc>`
}

function tableXml(rows: TableCell[][]): string {
  const columnCount = Math.max(1, ...rows.map((row) => row.length))
  const contentWidth = PAGE_WIDTH_TWIPS - 2 * MARGIN_TWIPS
  const columnWidth = Math.floor(contentWidth / columnCount)
  let grid = ''
  for (let i = 0; i < columnCount; i++) grid += `<w:gridCol w:w="${columnWidth}"/>`
  let trs = ''
  for (const row of rows) {
    const isHeaderRow = row.some((cell) => cell?.header)
    const trPr = isHeaderRow ? '<w:trPr><w:tblHeader/></w:trPr>' : ''
    let cells = ''
    for (let i = 0; i < columnCount; i++) {
      const cell = row[i] ?? { runs: [] }
      cells += tableCellXml(cell, columnWidth)
    }
    trs += `<w:tr>${trPr}${cells}</w:tr>`
  }
  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>${TABLE_BORDERS}</w:tblPr><w:tblGrid>${grid}</w:tblGrid>${trs}</w:tbl>`
}

function blockXml(block: Block): string {
  switch (block.type) {
    case 'heading': {
      const level = Math.min(Math.max(block.level, 1), 6)
      return paragraphXml(`<w:pStyle w:val="Heading${level}"/>`, block.runs)
    }
    case 'paragraph':
      return paragraphXml('', block.runs)
    case 'listItem':
      return paragraphXml(listItemProps(block.level, block.ordered), block.runs)
    case 'table':
      return tableXml(block.rows)
    case 'pageBreak':
      return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
  }
}

function numberingXml(): string {
  let abstractNums = ''
  for (const [abstractId, numFmt, lvlText] of [
    ['0', 'bullet', '•'],
    ['1', 'decimal', '%1.'],
  ] as const) {
    let levels = ''
    for (let level = 0; level < 9; level++) {
      const indent = 720 * (level + 1)
      const text = numFmt === 'decimal' ? `${level + 1}.` : lvlText
      levels +=
        `<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="${numFmt}"/>` +
        `<w:lvlText w:val="${escapeXml(text)}"/><w:lvlJc w:val="left"/>` +
        `<w:pPr><w:ind w:left="${indent}" w:hanging="360"/></w:pPr></w:lvl>`
    }
    abstractNums += `<w:abstractNum w:abstractNumId="${abstractId}"><w:multiLevelType w:val="hybridMultilevel"/>${levels}</w:abstractNum>`
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="${W_NS}">${abstractNums}<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`
}

function stylesXml(style: DocStyle): string {
  let styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${W_NS}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${style.fontFamily}" w:hAnsi="${style.fontFamily}"/><w:sz w:val="${style.fontSizeHalfPoints}"/><w:szCs w:val="${style.fontSizeHalfPoints}"/></w:rPr></w:rPrDefault></w:docDefaults>`
  for (let level = 1; level <= 6; level++) {
    const size = HEADING_HALF_POINTS[level - 1]
    styles += `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="${level - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`
  }
  return `${styles}</w:styles>`
}

export function writeDocx(ir: DocumentIR, options?: DocxWriteOptions): Uint8Array {
  const style: DocStyle = {
    fontFamily: options?.fontFamily ?? 'Calibri',
    fontSizeHalfPoints: Math.round((options?.fontSize ?? 11) * 2),
  }

  const body = ir.blocks.map(blockXml).join('')
  const sectPr =
    `<w:sectPr><w:pgSz w:w="${PAGE_WIDTH_TWIPS}" w:h="${PAGE_HEIGHT_TWIPS}"/>` +
    `<w:pgMar w:top="${MARGIN_TWIPS}" w:right="${MARGIN_TWIPS}" w:bottom="${MARGIN_TWIPS}" w:left="${MARGIN_TWIPS}"/></w:sectPr>`
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W_NS}"><w:body>${body}${sectPr}</w:body></w:document>`

  const entries: ZipEntry[] = [
    {
      name: '[Content_Types].xml',
      data: stringToUtf8(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
          '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
          '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
          '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
          '</Types>',
      ),
    },
    {
      name: '_rels/.rels',
      data: stringToUtf8(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
          '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
          '</Relationships>',
      ),
    },
    ...(ir.title === undefined
      ? []
      : ([
          {
            name: 'docProps/core.xml',
            data: stringToUtf8(
              `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(ir.title)}</dc:title></cp:coreProperties>`,
            ),
          },
        ] satisfies ZipEntry[])),
    {
      name: 'word/_rels/document.xml.rels',
      data: stringToUtf8(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' +
          '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
          '</Relationships>',
      ),
    },
    { name: 'word/document.xml', data: stringToUtf8(documentXml) },
    { name: 'word/numbering.xml', data: stringToUtf8(numberingXml()) },
    { name: 'word/styles.xml', data: stringToUtf8(stylesXml(style)) },
  ]
  return writeZip(entries)
}
