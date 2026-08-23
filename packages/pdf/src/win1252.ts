const HIGH_MAP: ReadonlyArray<number | null> = [
  0x20ac,
  null,
  0x201a,
  0x0192,
  0x201e,
  0x2026,
  0x2020,
  0x2021,
  0x02c6,
  0x2030,
  0x0160,
  0x2039,
  0x0152,
  null,
  0x017d,
  null,
  null,
  0x2018,
  0x2019,
  0x201c,
  0x201d,
  0x2022,
  0x2013,
  0x2014,
  0x02dc,
  0x2122,
  0x0161,
  0x203a,
  0x0153,
  null,
  0x017e,
  0x0178,
]

const REVERSE = new Map<string, number>()
for (let byte = 0x80; byte <= 0x9f; byte++) {
  const code = HIGH_MAP[byte - 0x80]
  if (code !== null) REVERSE.set(String.fromCharCode(code), byte)
}

export function win1252FromLatin1(text: string): string {
  let needsMapping = false
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code >= 0x80 && code <= 0x9f) {
      needsMapping = true
      break
    }
  }
  if (!needsMapping) return text
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code >= 0x80 && code <= 0x9f) {
      const mapped = HIGH_MAP[code - 0x80]
      out += mapped === null ? text[i] : String.fromCharCode(mapped)
    } else {
      out += text[i]
    }
  }
  return out
}

export function win1252ByteFor(char: string): number | null {
  const code = char.charCodeAt(0)
  if (code <= 0xff) return code
  return REVERSE.get(char) ?? null
}

export function stringToWin1252(text: string): Uint8Array {
  const bytes: number[] = []
  for (let i = 0; i < text.length; i++) {
    const byte = win1252ByteFor(text[i])
    bytes.push(byte ?? 0x3f)
  }
  return new Uint8Array(bytes)
}
