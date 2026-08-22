export function deflateRawStored(data: Uint8Array): Uint8Array {
  const maxBlock = 65535
  const blockCount = Math.max(1, Math.ceil(data.length / maxBlock))
  const out = new Uint8Array(5 * blockCount + data.length)
  let offset = 0
  for (let i = 0; i < blockCount; i++) {
    const start = i * maxBlock
    const end = Math.min(start + maxBlock, data.length)
    const len = end - start
    out[offset++] = i === blockCount - 1 ? 1 : 0
    out[offset++] = len & 0xff
    out[offset++] = (len >>> 8) & 0xff
    const nlen = ~len & 0xffff
    out[offset++] = nlen & 0xff
    out[offset++] = (nlen >>> 8) & 0xff
    out.set(data.subarray(start, end), offset)
    offset += len
  }
  return out.subarray(0, offset)
}
