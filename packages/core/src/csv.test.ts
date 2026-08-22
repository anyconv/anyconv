import { describe, expect, it } from 'vitest'
import { coerceCell, parseCsv, sniffDelimiter, stringifyCsv } from './csv.js'

describe('parseCsv', () => {
  it('parses simple rows', () => {
    expect(parseCsv('a,b,c\n1,2,3')).toEqual([
      ['a', 'b', 'c'],
      [1, 2, 3],
    ])
  })

  it('handles quoted fields with embedded delimiters and newlines', () => {
    const rows = parseCsv('name,note\n"smith, john","line one\nline two"')
    expect(rows).toEqual([
      ['name', 'note'],
      ['smith, john', 'line one\nline two'],
    ])
  })

  it('unescapes doubled quotes', () => {
    expect(parseCsv('"say ""hi"""')).toEqual([['say "hi"']])
  })

  it('handles CRLF line endings and trailing empty fields', () => {
    expect(parseCsv('a,b\r\n1,\r\n')).toEqual([
      ['a', 'b'],
      [1, ''],
    ])
  })

  it('sniffs semicolon and tab delimiters', () => {
    expect(sniffDelimiter('a;b;c\n1;2;3')).toBe(';')
    expect(sniffDelimiter('a\tb\n1\t2')).toBe('\t')
  })

  it('honors an explicit delimiter override', () => {
    expect(parseCsv('a|b\n1|2', '|')).toEqual([
      ['a', 'b'],
      [1, 2],
    ])
  })
})

describe('coerceCell', () => {
  it('converts numbers, booleans and preserves strings', () => {
    expect(coerceCell('42')).toBe(42)
    expect(coerceCell('-3.5')).toBe(-3.5)
    expect(coerceCell('TRUE')).toBe(true)
    expect(coerceCell('false')).toBe(false)
    expect(coerceCell('007')).toBe('007')
    expect(coerceCell('hello')).toBe('hello')
    expect(coerceCell('')).toBe('')
  })
})

describe('stringifyCsv', () => {
  it('quotes only when necessary', () => {
    expect(
      stringifyCsv([
        ['plain', 'with,comma'],
        ['with"quote', 'with\nnewline'],
      ]),
    ).toBe('plain,"with,comma"\r\n"with""quote","with\nnewline"\r\n')
  })

  it('roundtrips through the parser', () => {
    const original = [
      ['name', 'score', 'active'],
      ['alice, jr', 91, true],
      ['bob "the builder"', null, false],
    ]
    const parsed = parseCsv(stringifyCsv(original))
    expect(parsed[0]).toEqual(original[0])
    expect(parsed[1][0]).toBe('alice, jr')
  })
})
