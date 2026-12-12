// Generates the PNG icons with no dependencies (raw RGBA → zlib → PNG).
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const c = Buffer.alloc(4)
  c.writeUInt32BE(crc(td))
  return Buffer.concat([len, td, c])
}

function png(size, maskable) {
  const px = Buffer.alloc(size * size * 4)
  const cx = size / 2
  const s = size / 512
  const set = (x, y, [r, g, b]) => {
    const i = (y * size + x) * 4
    px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255
  }
  const bg = [11, 18, 16], green = [61, 220, 132], amber = [245, 196, 81]
  const k = maskable ? 0.72 : 1
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let col = bg
      const d = Math.hypot(x - cx, y - cx) / (s * k)
      if (d <= 164 && d >= 136) col = green
      else if (d <= 62) col = green
      const d2 = Math.hypot(x - (cx + 96 * s * k), y - (cx - 96 * s * k)) / (s * k)
      if (d2 <= 22) col = amber
      set(x, y, col)
    }
  }
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

mkdirSync('public', { recursive: true })
writeFileSync('public/icon-192.png', png(192, false))
writeFileSync('public/icon-512.png', png(512, true))
writeFileSync('public/apple-touch-icon.png', png(180, false))
console.log('icons written')
