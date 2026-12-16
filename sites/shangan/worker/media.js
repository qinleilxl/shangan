// The calling Worker authenticates the visitor before invoking this module.
// Keep only the completed binary index, never a cross-request R2 body or pending I/O.
const catalogs = new WeakMap()
const encoder = new TextEncoder()
const mime = ['image/png', 'image/jpeg', 'image/gif', 'image/bmp', 'image/webp']
const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
}
const missing = () => new Response(null, { status: 404, headers })

async function catalog(bucket) {
  const known = catalogs.get(bucket)
  if (known && known.until > Date.now()) return known
  const obj = await bucket.get('media/index.bin')
  if (!obj) return null
  const table = new DataView(await obj.arrayBuffer())
  if (table.byteLength < 8 || table.getUint32(0) !== 0x534d4931) return null
  const count = table.getUint32(4)
  const first = 8 + count * 8
  if (count > 256 || first >= table.byteLength || (table.byteLength - first) % 18) return null
  const packs = []
  for (let i = 0; i < count; i++) {
    const bytes = new Uint8Array(table.buffer, 8 + 8 * i, 8)
    const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
    packs.push('media/pack-' + id + '.bin')
  }
  const result = { table, first, packs, until: Date.now() + 300000 }
  catalogs.set(bucket, result)
  return result
}

// The index is sorted by the first eight bytes of each canonical URL's SHA-256.
function findEntry({ table, first, packs }, digest) {
  let low = 0,
    high = (table.byteLength - first) / 18
  while (low < high) {
    const mid = (low + high) >>> 1
    const pos = first + mid * 18
    const current = table.getBigUint64(pos)
    if (current < digest) low = mid + 1
    else if (current > digest) high = mid
    else {
      const key = packs[table.getUint8(pos + 8)]
      const type = mime[table.getUint8(pos + 9)]
      const offset = table.getUint32(pos + 10)
      const length = table.getUint32(pos + 14)
      if (!key || !type || !length || offset + length > 8388608) return null
      return { key, type, offset, length }
    }
  }
  return null
}

export async function serveMedia(bucket, path) {
  if (!/^\/(?:tarzan-img|formula)\/[\w.-]+\.(?:jpg|jpeg|png|gif|bmp|jfif|webp)$/i.test(path)) return missing()
  const index = await catalog(bucket)
  if (!index) return missing()
  const digest = new DataView(await crypto.subtle.digest('SHA-256', encoder.encode(path)))
  const entry = findEntry(index, digest.getBigUint64(0))
  if (!entry) return missing()
  const { key, type, offset, length } = entry
  const obj = await bucket.get(key, { range: { offset, length } })
  if (!obj?.body) return missing()
  if (obj.range && (obj.range.offset !== offset || obj.range.length !== length)) return missing()
  return new Response(obj.body, {
    headers: { ...headers, 'Content-Type': type, 'Content-Length': String(length) },
  })
}
