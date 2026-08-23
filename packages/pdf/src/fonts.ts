export type FontKey =
  | 'helvetica'
  | 'helvetica-bold'
  | 'helvetica-oblique'
  | 'times'
  | 'times-bold'
  | 'times-italic'
  | 'courier'
  | 'courier-bold'
  | 'courier-oblique'

const HELVETICA = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
  611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
  222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
]

const HELVETICA_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667,
  611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556,
  278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
]

const TIMES = [
  250, 333, 408, 500, 500, 833, 778, 180, 333, 333, 500, 564, 250, 333, 250, 278, 500, 500, 500,
  500, 500, 500, 500, 500, 500, 500, 278, 278, 564, 564, 564, 444, 921, 722, 667, 667, 722, 611,
  556, 722, 722, 333, 389, 722, 611, 889, 722, 722, 556, 722, 667, 556, 611, 722, 722, 944, 722,
  722, 611, 333, 278, 333, 469, 500, 333, 444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500,
  278, 778, 500, 500, 500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444, 480, 200, 480, 541,
]

const TIMES_BOLD = [
  250, 333, 555, 500, 500, 1000, 833, 278, 333, 333, 500, 570, 250, 333, 250, 278, 500, 500, 500,
  500, 500, 500, 500, 500, 500, 500, 333, 333, 570, 570, 570, 500, 930, 722, 667, 722, 722, 667,
  611, 778, 778, 389, 500, 778, 667, 944, 722, 778, 611, 778, 722, 556, 667, 722, 722, 1000, 722,
  722, 667, 333, 278, 333, 581, 500, 333, 500, 556, 444, 556, 444, 333, 500, 556, 278, 333, 556,
  278, 833, 556, 500, 556, 556, 444, 389, 333, 556, 500, 722, 500, 500, 444, 394, 220, 394, 520,
]

const TIMES_ITALIC = [
  250, 333, 420, 500, 500, 833, 778, 214, 333, 333, 500, 675, 250, 333, 250, 278, 500, 500, 500,
  500, 500, 500, 500, 500, 500, 500, 333, 333, 675, 675, 675, 500, 920, 611, 611, 667, 722, 611,
  611, 722, 722, 333, 444, 667, 556, 833, 667, 722, 611, 722, 611, 500, 556, 722, 611, 833, 611,
  556, 556, 389, 278, 389, 422, 500, 333, 500, 500, 444, 500, 444, 278, 500, 500, 278, 278, 444,
  278, 722, 500, 500, 500, 500, 389, 389, 278, 500, 444, 667, 444, 444, 389, 400, 275, 400, 541,
]

export const FONT_BASE_NAMES: Record<FontKey, string> = {
  helvetica: 'Helvetica',
  'helvetica-bold': 'Helvetica-Bold',
  'helvetica-oblique': 'Helvetica-Oblique',
  times: 'Times-Roman',
  'times-bold': 'Times-Bold',
  'times-italic': 'Times-Italic',
  courier: 'Courier',
  'courier-bold': 'Courier-Bold',
  'courier-oblique': 'Courier-Oblique',
}

const TABLES: Record<FontKey, number[]> = {
  helvetica: HELVETICA,
  'helvetica-bold': HELVETICA_BOLD,
  'helvetica-oblique': HELVETICA,
  times: TIMES,
  'times-bold': TIMES_BOLD,
  'times-italic': TIMES_ITALIC,
  courier: [],
  'courier-bold': [],
  'courier-oblique': [],
}

export function charWidth(key: FontKey, code: number): number {
  if (key.startsWith('courier')) return 600
  const table = TABLES[key]
  if (code >= 32 && code <= 126) return table[code - 32] ?? 500
  return 500
}

export function textWidth(key: FontKey, text: string, size: number): number {
  let total = 0
  for (let i = 0; i < text.length; i++) {
    total += charWidth(key, text.charCodeAt(i))
  }
  return (total / 1000) * size
}

export interface ClassifiedFont {
  key: FontKey
  bold: boolean
}

export function classifyFont(baseName: string): ClassifiedFont {
  const stripped = baseName.replace(/^[A-Z]{6}\+/, '')
  const lower = stripped.toLowerCase()
  const family = lower.includes('courier')
    ? 'courier'
    : lower.includes('times') ||
        lower.includes('roman') ||
        lower.includes('serif') ||
        lower.includes('georgia') ||
        lower.includes('garamond')
      ? 'times'
      : 'helvetica'
  const bold =
    lower.includes('bold') ||
    lower.includes('black') ||
    lower.includes('heavy') ||
    lower.includes('semibold')
  const italic = lower.includes('italic') || lower.includes('oblique')
  if (bold) return { key: `${family}-bold`, bold: true }
  if (italic) {
    const obliqueKey =
      family === 'times'
        ? 'times-italic'
        : family === 'courier'
          ? 'courier-oblique'
          : 'helvetica-oblique'
    return { key: obliqueKey, bold: false }
  }
  return { key: family, bold: false }
}
