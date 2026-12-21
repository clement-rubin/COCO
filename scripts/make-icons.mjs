// Génère les icônes de l'app installable : `node scripts/make-icons.mjs`
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'

const PURPLE = [0x6a, 0x3f, 0xa0] // couleur de la saison d'hiver (styles/coco.css)
const WHITE = [255, 255, 255]

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buffer) => {
  let c = 0xffffffff
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

function png(size, pixel) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // 8 bits par canal
  header[9] = 6 // RGBA
  const stride = size * 4 + 1
  const rows = Buffer.alloc(stride * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) rows.set(pixel(x, y), y * stride + 1 + x * 4)
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

const mix = (a, b, t) => a.map((value, i) => Math.round(value * (1 - t) + b[i] * t))
const cover = (distance, radius) => Math.min(1, Math.max(0, radius - distance + 0.5)) // bord lissé

function plate(size, scale) {
  const unit = size * scale
  return png(size, (x, y) => {
    const d = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2)
    let color = mix(PURPLE, WHITE, cover(d, unit * 0.34))
    color = mix(color, PURPLE, cover(d, unit * 0.22))
    return [...color, 255]
  })
}

mkdirSync('public/icons', { recursive: true })
writeFileSync('public/icons/icon-192.png', plate(192, 1))
writeFileSync('public/icons/icon-512.png', plate(512, 1))
writeFileSync('public/icons/icon-maskable-512.png', plate(512, 0.8))
writeFileSync('public/icons/apple-touch-icon.png', plate(180, 1))
console.log('Icônes écrites dans public/icons')
