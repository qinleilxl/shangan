// Local export only. Do not include learning records, account data or other files.
import { readFile, mkdir, open, rename } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { creditsFor } from './bank-credits.mjs'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const base = 'data/site-seed/'
const target = 'data/offline/Shangan.bank'
await mkdir('data/offline', { recursive: true })
const meta = JSON.parse(gunzipSync(await readFile(base + 'bank/index.gz')))
const attribution = creditsFor(meta.papers)
const entries = ['bank/index.gz']
for (const part of new Set(meta.frames.map((f) => f[0]))) entries.push('bank/papers-' + part + '.bin')
for (let n = 0; n < meta.searches; n++) entries.push('bank/search-' + n + '.gz')
const images = await readFile(base + 'media/index.bin')
if (images.readUInt32BE() !== 0x534d4931) throw Error('请先运行 node scripts/site-media.mjs')
entries.push('media/index.bin')
for (let n = 0; n < images.readUInt32BE(4); n++)
  entries.push('media/pack-' + images.subarray(8 + n * 8, 16 + n * 8).toString('hex') + '.bin')
const directory = {}
const output = await open(target + '.tmp', 'w', 0o600)
let offset = 16384
try {
  for (const path of entries) {
    const bytes = await readFile(base + path)
    const hash = createHash('sha256').update(bytes).digest('hex')
    directory[path] = [offset, bytes.length, hash]
    if ((await output.write(bytes, 0, bytes.length, offset)).bytesWritten !== bytes.length)
      throw Error('题库写入不完整')
    offset += bytes.length
  }
  // A content revision is stable across re-exports and changes with any question or image.
  const revision = createHash('sha256').update(JSON.stringify(directory)).digest('hex').slice(0, 10)
  const header = Buffer.from(
    JSON.stringify({ format: 'shangan-1', size: offset, revision, directory, attribution }) + '\n',
  )
  if (header.length > 16384) throw Error('目录过大')
  if ((await output.write(header, 0, header.length, 0)).bytesWritten !== header.length)
    throw Error('题库目录写入不完整')
  await output.sync()
  console.log('题库版本', revision)
} finally {
  await output.close()
}
await rename(target + '.tmp', target)
console.log(target, meta.papers.length, meta.size, offset)
