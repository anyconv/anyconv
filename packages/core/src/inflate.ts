interface HuffmanTable {
  counts: Int32Array
  symbols: Int32Array
}

const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
  163, 195, 227, 258,
]
const LENGTH_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
]
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049,
  3073, 4097, 6145, 8193, 12289, 16385, 24577,
]
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
]
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]

class BitReader {
  readonly data: Uint8Array
  private pos = 0
  private bitBuf = 0
  private bitCnt = 0

  constructor(data: Uint8Array) {
    this.data = data
  }

  get byteLength(): number {
    return this.data.length
  }

  get rawBytes(): Uint8Array {
    return this.data
  }

  readBits(n: number): number {
    while (this.bitCnt < n) {
      if (this.pos >= this.data.length) throw new Error('unexpected end of deflate stream')
      this.bitBuf |= this.data[this.pos++] << this.bitCnt
      this.bitCnt += 8
    }
    const value = this.bitBuf & ((1 << n) - 1)
    this.bitBuf >>>= n
    this.bitCnt -= n
    return value
  }

  alignToByte(): void {
    const drop = this.bitCnt % 8
    if (drop > 0) this.readBits(drop)
  }

  get bytePosition(): number {
    return this.pos - Math.floor(this.bitCnt / 8)
  }

  set bytePosition(value: number) {
    this.pos = value
    this.bitBuf = 0
    this.bitCnt = 0
  }
}

function buildHuffman(lengths: ArrayLike<number>): HuffmanTable {
  const counts = new Int32Array(16)
  for (let i = 0; i < lengths.length; i++) counts[lengths[i]]++
  counts[0] = 0
  const offsets = new Int32Array(16)
  for (let len = 1; len < 16; len++) offsets[len] = offsets[len - 1] + counts[len - 1]
  const symbols = new Int32Array(lengths.length)
  for (let symbol = 0; symbol < lengths.length; symbol++) {
    if (lengths[symbol] > 0) symbols[offsets[lengths[symbol]]++] = symbol
  }
  return { counts, symbols }
}

function decodeSymbol(reader: BitReader, table: HuffmanTable): number {
  let code = 0
  let first = 0
  let index = 0
  for (let len = 1; len <= 15; len++) {
    code |= reader.readBits(1)
    const count = table.counts[len]
    if (code - first < count) return table.symbols[index + (code - first)]
    index += count
    first = (first + count) << 1
    code <<= 1
  }
  throw new Error('invalid deflate huffman code')
}

class OutputBuffer {
  private bytes: Uint8Array
  private length = 0

  constructor(initialCapacity: number) {
    this.bytes = new Uint8Array(Math.max(256, initialCapacity))
  }

  ensure(extra: number): void {
    if (this.length + extra <= this.bytes.length) return
    let capacity = this.bytes.length * 2
    while (capacity < this.length + extra) capacity *= 2
    const next = new Uint8Array(capacity)
    next.set(this.bytes.subarray(0, this.length))
    this.bytes = next
  }

  pushByte(byte: number): void {
    this.ensure(1)
    this.bytes[this.length++] = byte
  }

  copyMatch(distance: number, length: number): void {
    if (distance <= 0 || distance > this.length) throw new Error('invalid deflate distance')
    this.ensure(length)
    let from = this.length - distance
    for (let i = 0; i < length; i++) {
      this.bytes[this.length++] = this.bytes[from++]
    }
  }

  append(data: Uint8Array): void {
    this.ensure(data.length)
    this.bytes.set(data, this.length)
    this.length += data.length
  }

  result(): Uint8Array {
    return this.bytes.slice(0, this.length)
  }
}

function inflateStoredBlock(reader: BitReader, out: OutputBuffer): void {
  reader.alignToByte()
  const start = reader.bytePosition
  if (start + 4 > reader.byteLength) throw new Error('truncated stored block header')
  const len = reader.readBits(16)
  const nlen = reader.readBits(16)
  if ((len ^ 0xffff) !== nlen) throw new Error('invalid stored block lengths')
  const dataStart = reader.bytePosition
  if (dataStart + len > reader.byteLength) throw new Error('truncated stored block data')
  out.append(reader.rawBytes.subarray(dataStart, dataStart + len))
  reader.bytePosition = dataStart + len
}

function inflateHuffmanBlock(
  reader: BitReader,
  out: OutputBuffer,
  literal: HuffmanTable,
  dist: HuffmanTable,
): void {
  while (true) {
    const symbol = decodeSymbol(reader, literal)
    if (symbol < 256) {
      out.pushByte(symbol)
    } else if (symbol === 256) {
      return
    } else {
      const lengthIndex = symbol - 257
      if (lengthIndex >= LENGTH_BASE.length) throw new Error('invalid length symbol')
      const length = LENGTH_BASE[lengthIndex] + reader.readBits(LENGTH_EXTRA[lengthIndex])
      const distSymbol = decodeSymbol(reader, dist)
      if (distSymbol >= DIST_BASE.length) throw new Error('invalid distance symbol')
      const distance = DIST_BASE[distSymbol] + reader.readBits(DIST_EXTRA[distSymbol])
      out.copyMatch(distance, length)
    }
  }
}

function fixedLiteralTable(): HuffmanTable {
  const lengths = new Uint8Array(288)
  for (let i = 0; i <= 143; i++) lengths[i] = 8
  for (let i = 144; i <= 255; i++) lengths[i] = 9
  for (let i = 256; i <= 279; i++) lengths[i] = 7
  for (let i = 280; i <= 287; i++) lengths[i] = 8
  return buildHuffman(lengths)
}

function fixedDistanceTable(): HuffmanTable {
  return buildHuffman(new Uint8Array(30).fill(5))
}

const FIXED_LITERAL = fixedLiteralTable()
const FIXED_DISTANCE = fixedDistanceTable()

function readDynamicTables(reader: BitReader): [HuffmanTable, HuffmanTable] {
  const hlit = reader.readBits(5) + 257
  const hdist = reader.readBits(5) + 1
  const hclen = reader.readBits(4) + 4
  const clenLengths = new Uint8Array(19)
  for (let i = 0; i < hclen; i++) clenLengths[CODE_LENGTH_ORDER[i]] = reader.readBits(3)
  const clenTable = buildHuffman(clenLengths)
  const lengths = new Uint8Array(hlit + hdist)
  let index = 0
  while (index < lengths.length) {
    const symbol = decodeSymbol(reader, clenTable)
    if (symbol < 16) {
      lengths[index++] = symbol
    } else if (symbol === 16) {
      if (index === 0) throw new Error('length repeat with no previous length')
      const previous = lengths[index - 1]
      const repeat = 3 + reader.readBits(2)
      for (let i = 0; i < repeat && index < lengths.length; i++) lengths[index++] = previous
    } else if (symbol === 17) {
      index += 3 + reader.readBits(3)
    } else if (symbol === 18) {
      index += 11 + reader.readBits(7)
    } else {
      throw new Error('invalid code length symbol')
    }
  }
  if (index !== lengths.length) throw new Error('code length overflow')
  return [buildHuffman(lengths.subarray(0, hlit)), buildHuffman(lengths.subarray(hlit))]
}

export function inflateRaw(data: Uint8Array): Uint8Array {
  const reader = new BitReader(data)
  const out = new OutputBuffer(Math.max(256, Math.ceil(data.length * 3)))
  let isFinal = false
  while (!isFinal) {
    isFinal = reader.readBits(1) === 1
    const blockType = reader.readBits(2)
    if (blockType === 0) {
      inflateStoredBlock(reader, out)
    } else if (blockType === 1) {
      inflateHuffmanBlock(reader, out, FIXED_LITERAL, FIXED_DISTANCE)
    } else if (blockType === 2) {
      const [literal, dist] = readDynamicTables(reader)
      inflateHuffmanBlock(reader, out, literal, dist)
    } else {
      throw new Error('invalid deflate block type')
    }
  }
  return out.result()
}

export function inflateZlib(data: Uint8Array): Uint8Array {
  if (data.length < 6 || (data[0] & 0x0f) !== 8) throw new Error('not a zlib stream')
  return inflateRaw(data.subarray(2, data.length - 4))
}
