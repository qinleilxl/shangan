import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

// In-memory cloud storage, read-only question fixtures, no real accounts.
export function testBucket() {
  const files = new Map()
  const bucket = {
    async list({ prefix }) {
      return {
        truncated: false,
        objects: [...files]
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, v]) => ({ key, customMetadata: v.customMetadata })),
      }
    },
    async get(key, { range } = {}) {
      let item = files.get(key)
      if (!item && /^(bank|media)\/[a-z0-9.-]+$/.test(key))
        item = { data: await readFile('data/site-seed/' + key), etag: key }
      if (!item) return null
      const bytes = range ? item.data.subarray(range.offset, range.offset + range.length) : item.data
      return Object.assign(new Response(bytes), { etag: item.etag, range })
    },
    async put(key, data, { onlyIf, customMetadata } = {}) {
      assert.match(key, /^private\//)
      const prev = files.get(key)
      if (
        (onlyIf?.etagMatches && onlyIf.etagMatches !== prev?.etag) ||
        (onlyIf?.etagDoesNotMatch === '*' && prev)
      )
        return null
      const etag = crypto.randomUUID()
      files.set(key, { data: Buffer.from(data), etag, customMetadata })
      return { etag }
    },
    async head(key) {
      return files.get(key)
    },
  }
  return { bucket, files }
}
