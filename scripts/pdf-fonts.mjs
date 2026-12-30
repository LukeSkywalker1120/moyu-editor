import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

// The original font uses 32-bit offsets and some glyph records end at odd
// byte positions. fontkit's PDF subset writer may use 16-bit loca offsets
// (measured in pairs of bytes), rounding those positions down. Align each
// record before subsetting so every subset has representable glyph offsets.
export function alignFont(source) {
  const tables = []
  for (let i = 0; i < source.readUInt16BE(4); i++) {
    const record = 12 + i * 16
    const start = source.readUInt32BE(record + 8)
    const size = source.readUInt32BE(record + 12)
    tables.push({
      record,
      tag: source.toString('ascii', record, record + 4),
      bytes: Buffer.from(source.subarray(start, start + size)),
    })
  }
  const get = (tag) => tables.find((t) => t.tag === tag)
  const head = get('head').bytes
  if (head.readInt16BE(50) === 0) return source
  const count = get('maxp').bytes.readUInt16BE(4)
  const glyf = get('glyf')
  const loca = get('loca').bytes
  const padded = Buffer.alloc(glyf.bytes.length + count)
  let offset = 0
  for (let i = 0; i < count; i++) {
    const start = loca.readUInt32BE(i * 4),
      end = loca.readUInt32BE((i + 1) * 4)
    loca.writeUInt32BE(offset, i * 4)
    glyf.bytes.copy(padded, offset, start, end)
    offset += end - start
    offset += offset % 2
  }
  loca.writeUInt32BE(offset, count * 4)
  glyf.bytes = padded.subarray(0, offset)

  // Repack at four-byte table boundaries and update sfnt checksums.
  const header = 12 + tables.length * 16
  const aligned = (n) => Math.ceil(n / 4) * 4
  const output = Buffer.alloc(header + tables.reduce((n, t) => n + aligned(t.bytes.length), 0))
  source.copy(output, 0, 0, header)
  function checksum(start, length) {
    let sum = 0
    for (let p = start; p < start + length; p += 4) sum = (sum + output.readUInt32BE(p)) >>> 0
    return sum
  }
  head.writeUInt32BE(0, 8)
  let cursor = header
  for (const { record, bytes } of tables) {
    bytes.copy(output, cursor)
    output.writeUInt32BE(checksum(cursor, bytes.length), record + 4)
    output.writeUInt32BE(cursor, record + 8)
    output.writeUInt32BE(bytes.length, record + 12)
    cursor += aligned(bytes.length)
  }
  const headOffset = output.readUInt32BE(get('head').record + 8)
  output.writeUInt32BE((0xb1b0afba - checksum(0, output.length)) >>> 0, headOffset + 8)
  return output
}

export function prepareFonts() {
  mkdirSync('public/fonts', { recursive: true })
  for (const weight of ['400Regular', '700Bold']) {
    const file = 'NotoSansSC_' + weight + '.ttf'
    const input = readFileSync('node_modules/@expo-google-fonts/noto-sans-sc/' + weight + '/' + file)
    writeFileSync('public/fonts/' + file, alignFont(input))
  }
}
