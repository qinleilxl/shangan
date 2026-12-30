import { MAX_INK_BYTES, checkInkTarget, requireInkQuestion, requireInkWrite, validateInk } from './ink.mjs'
import { transact } from './progress.js'

const prefixFor = (record, id) => record.replace(/\.json\.gz$/, '') + '/ink/' + id + '/'

// Ink is stored independently. Check for non-empty drawings before hiding a
// blank attempt, including older objects written before metadata was available.
export async function hasInk(bucket, record, id, question) {
  const prefix = prefixFor(record, id)
  if (question) {
    const key = prefix + question + '.json'
    const info = await bucket.head(key)
    if (!info) return false
    const flag = info.customMetadata?.hasInk
    if (flag === '1' || flag === '0') return flag === '1'
    const row = await bucket.get(key)
    return !!row && (await row.json()).strokes.length > 0
  }
  let cursor
  do {
    const page = await bucket.list({ prefix, cursor, include: ['customMetadata'] })
    for (const item of page.objects) {
      if (item.customMetadata?.hasInk === '1') return true
      if (item.customMetadata?.hasInk === '0') continue
      const row = await bucket.get(item.key)
      if (row && (await row.json()).strokes.length) return true
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return false
}

async function readBody(request) {
  const oversized = () => Object.assign(new Error('单题草稿不能超过 2 MiB'), { status: 413 })
  if (Number(request.headers.get('content-length')) > MAX_INK_BYTES) throw oversized()
  const reader = request.body?.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let raw = ''
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_INK_BYTES) {
      await reader.cancel()
      throw oversized()
    }
    raw += decoder.decode(value, { stream: true })
  }
  try {
    return JSON.parse(raw + decoder.decode())
  } catch {
    throw Object.assign(new Error('草稿格式无效'), { status: 400 })
  }
}

export async function inkRequest(request, bucket, record, params) {
  const saving = request.method === 'POST'
  const input = saving ? await readBody(request) : params
  checkInkTarget(input)
  const { id, question, revision, strokes } = input
  // Validate membership against the signed-in account, without reading paper contents,
  // updating grades, or retrying a draft write as part of a progress transaction.
  await transact(bucket, record, (state) => {
    const session = Object.hasOwn(state.sessions, id) ? state.sessions[id] : null
    requireInkQuestion(session, question)
  })
  const key = prefixFor(record, id) + question + '.json'
  if (!saving) {
    const row = await bucket.get(key)
    return row ? { revision: row.etag, strokes: (await row.json()).strokes } : { revision: '', strokes: [] }
  }
  const serialized = validateInk(input)
  // An undo before the first save needs no object. An explicit clear of
  // an existing drawing must still advance its revision for other devices.
  if (!revision && !strokes.length) {
    requireInkWrite(!(await bucket.head(key)))
    return { revision: '', strokes }
  }
  // Include a nonce so undo, clear and identical successive payloads get new ETags.
  const content = '{"nonce":"' + crypto.randomUUID() + '","strokes":' + serialized + '}'
  const stored = await bucket.put(key, content, {
    customMetadata: { hasInk: strokes.length ? '1' : '0' },
    onlyIf: revision ? { etagMatches: revision } : { etagDoesNotMatch: '*' },
    httpMetadata: { contentType: 'application/json', cacheControl: 'private, no-store' },
  })
  if (!stored && input.importing === true && !revision && id.startsWith('guest-')) {
    const prior = await bucket.get(key)
    if (prior && JSON.stringify((await prior.json()).strokes) === serialized) return { revision: prior.etag }
  }
  requireInkWrite(stored)
  return { revision: stored.etag, strokes }
}
