import { describe, expect, it } from 'vitest'
import { deflateRawStored } from './deflate.js'
import { inflateRaw, inflateZlib } from './inflate.js'

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

function toBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

function utf8ToString(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes)
}

describe('inflateRaw', () => {
  it('decodes a real zlib fixed-huffman stream', () => {
    const compressed = toBytes('cb48cdc9c95748494dcb492c495528cf2fca490100')
    expect(utf8ToString(inflateRaw(compressed))).toBe('hello deflate world')
  })

  it('decodes a real zlib dynamic-huffman stream with back-references', () => {
    const compressed = toBytes('4bccab4ccecf2b53481ca547e9517a941ea547e9517a941ea5a942a7e6a5d40100')
    const original = `${'anyconv '.repeat(300)}end~`
    expect(inflateRaw(compressed)).toEqual(utf8(original))
  })

  it('decodes stored deflate blocks produced by our encoder', () => {
    const data = utf8('stored block roundtrip')
    expect(inflateRaw(deflateRawStored(data))).toEqual(data)
  })

  it('roundtrips multi-block data larger than 64 KiB', () => {
    const data = new Uint8Array(200000)
    for (let i = 0; i < data.length; i++) {
      data[i] = (i * 31 + (i % 251)) & 0xff
    }
    expect(inflateRaw(deflateRawStored(data))).toEqual(data)
  })

  it('handles empty input', () => {
    const data = new Uint8Array(0)
    expect(inflateRaw(deflateRawStored(data))).toEqual(data)
  })

  it('rejects garbage input', () => {
    expect(() => inflateRaw(toBytes('ffff'))).toThrow()
  })
})

describe('inflateZlib', () => {
  it('strips the zlib wrapper and inflates', () => {
    const raw = deflateRawStored(utf8('wrapped payload'))
    const zlibbed = new Uint8Array(raw.length + 6)
    zlibbed[0] = 0x78
    zlibbed[1] = 0x01
    zlibbed.set(raw, 2)
    const adler = 0xdeadbeef
    zlibbed[zlibbed.length - 4] = (adler >>> 24) & 0xff
    zlibbed[zlibbed.length - 3] = (adler >>> 16) & 0xff
    zlibbed[zlibbed.length - 2] = (adler >>> 8) & 0xff
    zlibbed[zlibbed.length - 1] = adler & 0xff
    expect(utf8ToString(inflateZlib(zlibbed))).toBe('wrapped payload')
  })
})
