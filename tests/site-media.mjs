// Exercise the actual Worker handler against a local range-only R2 substitute.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { listImages, mediaDirectory } from '../scripts/site-media.mjs'
import { serveMedia } from '../sites/shangan/worker/media.js'

const paths = listImages()
const files = readdirSync(mediaDirectory)
assert.ok(files.length <= 80)
const coverage = JSON.parse(readFileSync(new URL('../data/coverage.json', import.meta.url), 'utf8'))
assert.equal(paths.size, coverage.localImages)
let total = 0,
  max = 0,
  reads = 0,
  indexReads = 0,
  last = '',
  pack
const hits = new Map(),
  types = new Map()
for (const name of files) {
  assert.match(name, /^(?:index|pack-[a-f0-9]{16})\.bin$/)
  const bytes = statSync(join(mediaDirectory, name)).size
  assert.ok(bytes <= 8 * 1024 * 1024)
  max = Math.max(max, bytes)
  total += bytes
}
const mockR2 = {
  async get(key, options) {
    if (key === 'media/index.bin') {
      assert.equal(options, undefined)
      indexReads++
      const index = readFileSync(join(mediaDirectory, 'index.bin'))
      return { arrayBuffer: async () => Uint8Array.from(index).buffer }
    }
    assert.match(key, /^media\/pack-[a-f0-9]{16}\.bin$/)
    assert.deepEqual(Object.keys(options), ['range'])
    const { offset, length } = options.range
    if (key !== last) {
      pack = readFileSync(join(mediaDirectory, key.slice(6)))
      last = key
    }
    assert.ok(offset >= 0 && length > 0 && offset + length <= pack.length)
    hits.set(key, (hits.get(key) || 0) + 1)
    reads++
    const bytes = pack.subarray(offset, offset + length)
    return {
      body: new ReadableStream({
        start(c) {
          c.enqueue(bytes)
          c.close()
        },
      }),
      range: { offset, length },
    }
  },
}
const known = paths.keys().next().value
for (const bad of [
  '/media/index.bin',
  '/tarzan-img/../index.png',
  '/formula/foo.jpg?x=x',
  '/formula/x.png',
]) {
  const res = await serveMedia(mockR2, bad)
  assert.equal(res.status, 404)
  assert.match(res.headers.get('cache-control'), /private/)
}
assert.equal(reads, 0)
assert.equal((await serveMedia({ get: async () => null }, known)).status, 404)
assert.equal((await serveMedia({ get: (key, opts) => (opts ? null : mockR2.get(key)) }, known)).status, 404)
for (const [src, file] of paths) {
  const original = readFileSync(file)
  const response = await serveMedia(mockR2, src)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-length'), String(original.length))
  assert.ok(response.headers.get('cache-control').includes('private'))
  assert.ok(response.headers.get('cache-control').includes('no-store'))
  const type = { 8950: 'png', ffd8: 'jpeg', 4749: 'gif', '424d': 'bmp', 5249: 'webp' }[
    original.subarray(0, 2).toString('hex')
  ]
  assert.ok(type)
  assert.equal(response.headers.get('content-type'), 'image/' + type)
  types.set(type, (types.get(type) || 0) + 1)
  assert.ok(Buffer.from(await response.arrayBuffer()).equals(original), '还原后的图片与源文件不一致')
}
assert.equal(indexReads, 2) // Two mock bindings had an index. The main binding read it just once.
assert.equal(reads, paths.size)
assert.equal(hits.size, files.length - 1)
assert.ok(Math.min(...hits.values()) > 1)
console.log(
  JSON.stringify({
    images: paths.size,
    rangeReads: reads,
    files: files.length,
    totalBytes: total,
    maxBytes: max,
    minimumImagesPerPack: Math.min(...hits.values()),
    types: Object.fromEntries(types),
  }),
)
