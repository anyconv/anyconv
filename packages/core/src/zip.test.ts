import { describe, expect, it } from 'vitest'
import { readZip, writeZip } from './zip.js'

describe('zip roundtrip', () => {
  it('writes and reads back multiple entries', () => {
    const entries = [
      {
        name: '[Content_Types].xml',
        data: new TextEncoder().encode('<?xml version="1.0"?><Types/>'),
      },
      {
        name: 'word/document.xml',
        data: new TextEncoder().encode('<w:document><w:body><w:p/></w:body></w:document>'),
      },
      { name: 'media/blob.bin', data: new Uint8Array([0, 1, 2, 255, 254, 0, 0, 7]) },
    ]
    const zipBytes = writeZip(entries)
    expect(zipBytes[0]).toBe(0x50)
    expect(zipBytes[1]).toBe(0x4b)
    const readBack = readZip(zipBytes)
    expect(readBack.map((entry) => entry.name)).toEqual(entries.map((entry) => entry.name))
    for (let i = 0; i < entries.length; i++) {
      expect(readBack[i].data).toEqual(entries[i].data)
    }
  })

  it('handles unicode entry names via utf-8 flag', () => {
    const entries = [{ name: 'docÃ©.xml', data: new Uint8Array([1, 2, 3]) }]
    const readBack = readZip(writeZip(entries))
    expect(readBack[0].name).toBe('docÃ©.xml')
    expect(readBack[0].data).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('handles empty payload entries', () => {
    const entries = [
      { name: 'empty.bin', data: new Uint8Array(0) },
      { name: 'x.xml', data: new TextEncoder().encode('<a/>') },
    ]
    const readBack = readZip(writeZip(entries))
    expect(readBack[0].name).toBe('empty.bin')
    expect(readBack[0].data).toEqual(new Uint8Array(0))
    expect(readBack[1].data).toEqual(new TextEncoder().encode('<a/>'))
  })

  it('throws on non-zip input', () => {
    expect(() => readZip(new TextEncoder().encode('not a zip file at all'))).toThrow(
      'end of central directory not found',
    )
  })
})
