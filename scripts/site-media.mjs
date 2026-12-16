// Offline export for the private Sites R2 binding. No credentials or network needed.
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const DATA = join(ROOT, 'data')
export const mediaDirectory = join(DATA, 'site-seed/media')
const limit = 8 * 1024 * 1024
const sha = (data) => createHash('sha256').update(data).digest().subarray(0, 8)

export function listImages() {
  const bank = new DatabaseSync(join(DATA, 'bank.db'), { readOnly: true })
  const images = new Map()
  try {
    const scan = bank.prepare(`SELECT rowid AS seq,stem,options,material,answer,analysis
      FROM questions WHERE rowid>? ORDER BY rowid LIMIT 256`)
    let cursor = 0
    while (true) {
      const batch = scan.all(cursor)
      if (!batch.length) break
      for (const row of batch) {
        cursor = row.seq
        for (const text of [row.material, row.stem, ...JSON.parse(row.options), row.answer, row.analysis]) {
          for (const [, src] of text.matchAll(/<img\b[^>]*?\bsrc=["']([^"']+)["']/gi)) {
            if (!src.startsWith('/') || images.has(src)) continue
            const match = /^\/(tarzan-img|formula)\/([\w.-]+\.(?:png|jpg|jpeg|webp|bmp|jfif|gif))$/i.exec(src)
            if (!match) throw new Error('题库含无法识别的配图路径')
            const [, type, name] = match
            const primary = join(DATA, 'tarzan-img', name)
            const file =
              type === 'tarzan-img' && existsSync(primary)
                ? primary
                : join(DATA, 'xingce/90-图片', type === 'formula' ? '公式图' : '题目图', name)
            images.set(src, file)
          }
        }
      }
    }
  } finally {
    bank.close()
  }
  if (!images.size) throw new Error('未找到题库图片')
  return images
}

// Derive the stored type from the payload. Some source files use a different extension.
function imageType(bytes) {
  if (bytes.readUInt32BE(0) === 0x89504e47) return 0
  if (bytes.readUInt16BE(0) === 0xffd8) return 1
  if (bytes.toString('ascii', 0, 3) === 'GIF') return 2
  if (bytes.toString('ascii', 0, 2) === 'BM') return 3
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 4
  throw new Error('未知的图片格式')
}

function generate() {
  const images = listImages()
  const packs = [],
    rows = [],
    written = new Set()
  let pending = [],
    size = 0,
    total = 0,
    maximum = 0
  mkdirSync(mediaDirectory, { recursive: true, mode: 0o700 })
  function write(name, data) {
    if (data.length > limit || written.has(name)) throw new Error('题图分包超限或重名')
    const dest = join(mediaDirectory, name)
    const tmp = dest + '.' + process.pid + '.tmp'
    writeFileSync(tmp, data, { mode: 0o600 })
    renameSync(tmp, dest)
    written.add(name)
    maximum = Math.max(maximum, data.length)
    total += data.length
  }
  function flush() {
    if (!pending.length) return
    if (pending.length < 2) throw new Error('单包内图片数不足')
    const bytes = Buffer.concat(pending, size)
    const hash = sha(bytes)
    write('pack-' + hash.toString('hex') + '.bin', bytes)
    packs.push(hash)
    pending = []
    size = 0
  }
  // SMI1: uint32 pack count, 8 bytes per pack ID, then sorted fixed-width rows.
  // Row: URL SHA-256 prefix (8), pack number (1), MIME code (1), offset (4), length (4).
  for (const [src, file] of images) {
    const bytes = readFileSync(file)
    if (bytes.length + size > limit) flush()
    if (packs.length >= 79) throw new Error('题图分包数量超过预算')
    const row = Buffer.alloc(18)
    sha(src).copy(row)
    row[8] = packs.length
    row[9] = imageType(bytes)
    row.writeUInt32BE(size, 10)
    row.writeUInt32BE(bytes.length, 14)
    rows.push(row)
    pending.push(bytes)
    size += bytes.length
  }
  flush()
  rows.sort(Buffer.compare)
  for (let i = 1; i < rows.length; ++i) {
    if (rows[i - 1].subarray(0, 8).equals(rows[i].subarray(0, 8))) throw new Error('题图路径指纹冲突')
  }
  const header = Buffer.alloc(8)
  header.write('SMI1')
  header.writeUInt32BE(packs.length, 4)
  const index = Buffer.concat([header, ...packs, ...rows])
  write('index.bin', index)
  for (const name of readdirSync(mediaDirectory)) {
    if (/^pack-[0-9a-f]{16}\.bin$/.test(name) && !written.has(name)) unlinkSync(join(mediaDirectory, name))
  }
  console.log(
    JSON.stringify({
      images: images.size,
      files: written.size,
      packs: packs.length,
      indexBytes: index.length,
      totalBytes: total,
      maxBytes: maximum,
    }),
  )
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) generate()
