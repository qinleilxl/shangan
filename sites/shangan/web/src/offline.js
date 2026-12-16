import { openBank, unpackCatalogue } from '../../worker/bank.js'
import { serveMedia } from '../../worker/media.js'
import { topicCounts } from '../../worker/topic-pool.mjs'
import { practice, practicePaper, isPractice } from './practice.js'

// Guest-only data. This cache never sees a signed-in answer, grade, ink or API response.
let opening
async function cache(write, fn) {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('shangan-questions', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('files')
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  })
  const db = await opening
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', write ? 'readwrite' : 'readonly')
    const request = fn(tx.objectStore('files'))
    tx.oncomplete = () => resolve(request?.result)
    tx.onabort = () => reject(tx.error || Error('请检查本机可用存储空间。'))
  })
}
const read = (key) => cache(false, (s) => s.get(key))
const store = (key, value) => cache(true, (s) => s.put(value, key))
const range = IDBKeyRange.bound('q/', 'q/\uffff')
const hex = (bytes) => Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('')
const invalid = () => {
  throw Error('离线题库不完整，请重新选择由本项目生成的 Shangan.bank。')
}
const slice = (file) => (start, length) => file.slice(start, start + length).arrayBuffer()

// The directory contains only immutable bank and media objects. Bounds are checked
// before any range is requested from a File or WKWebView handler.
async function openPack(load, file, progress) {
  const header = new TextDecoder().decode(await load(0, 16384)).split('\n')[0]
  const { format, size, directory, revision } = JSON.parse(header)
  if (format !== 'shangan-1' || (file && file.size !== size) || !Number.isSafeInteger(size) || size > 2 ** 31)
    invalid()
  let position = 16384
  for (const [name, [start, length, digest]] of Object.entries(directory)) {
    if (
      !/^(bank\/(index\.gz|papers-\d+\.bin|search-\d+\.gz)|media\/(index|pack-[0-9a-f]{16})\.bin)$/.test(
        name,
      ) ||
      start !== position ||
      !Number.isSafeInteger(length) ||
      length < 1 ||
      length > 8388608
    )
      invalid()
    position += length
    if (file && hex(await crypto.subtle.digest('SHA-256', await load(start, length))) !== digest) invalid()
    progress?.(position / size)
  }
  if (position !== size || !directory['bank/index.gz'] || !directory['media/index.bin']) invalid()
  const bucket = {
    async get(key, options) {
      if (!Object.hasOwn(directory, key)) return null
      const [start, total] = directory[key]
      const { offset, length } = options?.range || { offset: 0, length: total }
      if (
        !Number.isSafeInteger(offset) ||
        !Number.isSafeInteger(length) ||
        offset < 0 ||
        length < 1 ||
        offset + length > total
      )
        invalid()
      const data = await load(start + offset, length)
      if (data.byteLength !== length) invalid()
      return { body: new Response(data).body, arrayBuffer: async () => data, range: options?.range }
    },
  }
  const bank = await openBank(bucket)
  return { ...bank, bucket, kind: 'pack', revision: /^[a-f0-9]{10}$/.test(revision) ? revision : undefined }
}
export async function installPack(file, progress) {
  const pack = await openPack(slice(file), file, progress)
  if (!pack.index.length) invalid()
  await pack.prefetch([pack.index[0].id, pack.index.at(-1).id])
  // Commit only after checking every section. A failed replacement leaves the old pack intact.
  await store('pack', file.slice())
}
export async function hasPack() {
  return !!window.shanganReadPack || !!(await cache(false, (s) => s.getKey('pack')))
}
async function packaged() {
  if (window.shanganReadPack) return openPack(window.shanganReadPack)
  const file = await read('pack')
  if (file) return openPack(slice(file))
}

let offline = false
export function preferLocal(value = true) {
  offline = value
}
export function localOnly() {
  return offline || location.protocol === 'file:' || navigator.onLine === false
}
async function library(path) {
  if (localOnly()) throw Object.assign(Error('当前在本机练习。'), { libraryUnavailable: true })
  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(), path === 'catalogue' ? 4000 : 9000)
  try {
    const response = await fetch('/library/' + path, {
      credentials: 'omit',
      signal: timeout.signal,
      redirect: 'error',
    })
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json'))
      throw Error('题库暂时无法连接。')
    return await response.json()
  } catch {
    throw Object.assign(Error('暂时无法读取在线题库。'), { libraryUnavailable: true })
  } finally {
    clearTimeout(timer)
  }
}
const clone = (q) => ({ ...q, options: q.options.slice() })
function withPractice(source) {
  if (!practice.length) return source
  const local = new Map(practice.map((q) => [q.id, q]))
  source.byPaper.set(practicePaper.id, practicePaper)
  for (const q of practice) source.byId.set(q.id, q)
  return {
    ...source,
    getQ: (id) => (local.has(id) ? clone(local.get(id)) : source.getQ(id)),
    prefetch: (ids) => source.prefetch(ids.filter((id) => !isPractice(id))),
  }
}
async function cached() {
  const saved = await cache(false, (s) => s.getAll(range))
  const byPaper = new Map()
  const index = []
  for (const { question: q, paper } of saved) {
    if (!paper || !q) continue
    if (!byPaper.has(q.paper)) byPaper.set(q.paper, { ...paper, count: 0 })
    byPaper.get(q.paper).count++
    index.push(q)
  }
  index.sort((a, b) => a.num - b.num)
  for (const p of byPaper.values()) if (p.count < p.originalCount) p.title += '（已缓存 ' + p.count + ' 题）'
  if (practice.length) byPaper.set(practicePaper.id, practicePaper)
  index.push(...practice)
  const byId = new Map(index.map((q) => [q.id, q]))
  const paperOf = (q) => byPaper.get(q.paper)
  const isTest = (q) => paperOf(q).subject === '行测' && q.kind !== 'essay'
  return {
    kind: 'cache',
    count: saved.length,
    papers: [...byPaper.values()],
    byPaper,
    index,
    byId,
    paperOf,
    isTest,
    countByTopic: topicCounts(index, isTest),
    search: async (term) =>
      index
        .filter((q) => q.stem.includes(term))
        .slice(0, 501)
        .map((q) => q.id),
    prefetch: async (ids) => {
      if (ids.some((id) => !byId.has(id)))
        throw Error('这份答卷的题目还没存到本机。请导入离线题库或恢复联网后继续，原记录已保留。')
    },
    getQ: (id) => clone(byId.get(id)),
  }
}
async function localSource() {
  const pack = await packaged().catch(() => null)
  return pack ? withPractice(pack) : cached()
}

export async function sourceForDevice() {
  // A stored pack is a fallback, not an override of an explicit online session.
  if (localOnly()) return localSource()
  let meta
  try {
    meta = unpackCatalogue(await library('catalogue'))
  } catch {
    preferLocal()
    return localSource()
  }
  const rows = new Map()
  return withPractice({
    ...meta,
    kind: 'online',
    search: (term) => library('search?q=' + encodeURIComponent(term)),
    async prefetch(ids) {
      const missing = [...new Set(ids)].filter((id) => !rows.has(id))
      while (missing.length) {
        const batch = missing.splice(0, 100)
        const stored = await Promise.all(batch.map((id) => read('q/' + id)))
        const query = new URLSearchParams()
        batch.forEach((id, i) => {
          const hit = stored[i]?.question
          if (hit) rows.set(id, hit)
          else query.append('id', id)
        })
        if (!query.toString()) continue
        const fetched = await library('questions?' + query)
        if (!Array.isArray(fetched) || fetched.some((q) => !meta.byId.has(q.id))) invalid()
        await cache(true, (s) => {
          for (const question of fetched)
            s.put({ question, paper: meta.byPaper.get(question.paper) }, 'q/' + question.id)
        }).catch(() => {})
        for (const q of fetched) rows.set(q.id, q)
      }
      const keep = new Set(ids)
      for (const id of rows.keys()) {
        if (rows.size <= 500) break
        if (!keep.has(id)) rows.delete(id)
      }
    },
    getQ(id) {
      const row = rows.get(id)
      if (!row) throw Error('请重新加载题目。')
      return clone(row)
    },
  })
}
export function bankInfo(bank) {
  if (bank.kind === 'cache') return { kind: bank.kind, count: bank.count }
  if (bank.kind === 'pack') return { kind: bank.kind, count: bank.index.length, revision: bank.revision, papers: bank.papers.length }
}
const imagePath = /\bsrc=["'](\/(?:tarzan-img|formula)\/[\w.-]+)["']/gi
function dataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
async function picture(bank, path) {
  if (bank.bucket) {
    const response = await serveMedia(bank.bucket, path)
    if (response.ok) return dataURL(await response.blob())
  } else {
    const key = 'img/' + path
    const existing = await read(key)
    if (existing) return dataURL(existing)
    if (bank.kind === 'online' && !localOnly()) {
      const ac = new AbortController(),
        timer = setTimeout(() => ac.abort(), 4500)
      try {
        const r = await fetch(path, { credentials: 'omit', signal: ac.signal, redirect: 'error' })
        if (r.ok && /^image\/(png|jpeg|gif|bmp|webp)\b/.test(r.headers.get('content-type'))) {
          const value = await r.blob()
          await store(key, value).catch(() => {})
          return dataURL(value)
        }
      } finally {
        clearTimeout(timer)
      }
    }
  }
}
export async function localImages(bank, result) {
  // Only touch copies of rich text returned to the renderer, never the progress store.
  const images = new Map()
  const visit = (node, apply) => {
    if (!node || typeof node !== 'object') return
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string' && value.includes('<img')) {
        if (apply)
          node[key] = value.replace(imagePath, (full, path) =>
            images.get(path) ? 'src="' + images.get(path) + '"' : full,
          )
        else for (const [, path] of value.matchAll(imagePath)) images.set(path, null)
      } else if (key !== 'answers') visit(value, apply)
    }
  }
  visit(result, false)
  const list = [...images.keys()]
  while (list.length)
    await Promise.all(
      list.splice(0, 8).map(async (path) => {
        images.set(path, await picture(bank, path).catch(() => null))
      }),
    )
  if (images.size) visit(result, true)
  return result
}
