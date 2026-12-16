import duplicates from './topic-duplicates.json' with { type: 'json' }
import { topicCounts } from './topic-pool.mjs'

// Private R2 storage. Only the immutable catalogue survives between requests.
// No Worker request, R2 stream or in-flight I/O promise is shared between invocations.
const catalogues = new WeakMap()
const MAX_HITS = 501

const fail = () => {
  throw Object.assign(new Error('题库文件暂不可用，请稍后重试'), { status: 503 })
}

async function object(bucket, name, range) {
  const result = await bucket.get('bank/' + name, range ? { range } : undefined)
  if (!result) fail()
  return result
}

function decode(stream) {
  return new Response(stream.pipeThrough(new DecompressionStream('gzip'))).json()
}

async function file(bucket, name) {
  const result = await object(bucket, name)
  return decode(result.body ?? new Response(await result.arrayBuffer()).body)
}

async function catalogue(bucket) {
  return unpackCatalogue(await file(bucket, 'index.gz'))
}

export function unpackCatalogue({ version, papers, frames, blocks, dict, size, searches }) {
  if (version !== 1 || papers.length !== frames.length) fail()
  const byPaper = new Map()
  const locations = new Map()
  for (let i = 0; i < papers.length; i++) {
    byPaper.set(papers[i].id, papers[i])
    locations.set(papers[i].id, frames[i])
  }
  const index = new Array(size)
  const byId = new Map()
  let cursor = 0
  for (const [which, fields] of blocks) {
    const paper = papers[which].id
    for (let i = 0, num = 1; i < fields.length; i += 6, num++) {
      const q = {
        id: fields[i],
        paper,
        num,
        qid: fields[i + 1],
        topic: dict[fields[i + 2]],
        kind: dict[fields[i + 3]],
        subtopic: dict[fields[i + 4]],
        materialId: dict[fields[i + 5]],
      }
      if (Object.hasOwn(duplicates, q.id)) q.topicDuplicateOf = duplicates[q.id]
      index[cursor++] = q
      byId.set(q.id, q)
    }
  }
  if (cursor !== size || byId.size !== size) fail()
  const paperOf = (q) => byPaper.get(q.paper)
  const isTest = (q) => paperOf(q).subject === '行测' && q.kind !== 'essay'
  const countByTopic = topicCounts(index, isTest)
  return { papers, byPaper, index, byId, paperOf, isTest, countByTopic, searches, locations }
}

export async function openBank(bucket) {
  let meta = catalogues.get(bucket)
  if (!meta) {
    meta = await catalogue(bucket)
    catalogues.set(bucket, meta)
  }
  const { index, byId, paperOf, locations, searches } = meta
  const rows = new Map()

  function lookup(id) {
    const q = byId.get(id)
    if (!q) throw Object.assign(new Error('找不到该题，请检查题库版本'), { status: 400 })
    return q
  }

  async function search(query) {
    if (query == null) return []
    const needle = String(query)
    const ids = []
    // Shards are in SQLite's original tie order. Discard the previous shard before reading the next.
    for (let n = 0; n < searches; n++) {
      const [stems, hits] = await file(bucket, 'search-' + n + '.gz')
      for (let i = 0; i < hits.length; i += 2) {
        if (stems[hits[i + 1]].includes(needle)) {
          ids.push(index[hits[i]].id)
          if (ids.length === MAX_HITS) return ids
        }
      }
    }
    return ids
  }

  async function readPart({ part, start, end, frames }) {
    // One contiguous range for all selected papers in this file. Only decompress the requested frames.
    const result = await object(bucket, 'papers-' + part + '.bin', { offset: start, length: end - start })
    const bytes = await result.arrayBuffer()
    if (bytes.byteLength !== end - start) fail()
    for (const [offset, frame] of frames) {
      const compressed = new Uint8Array(bytes, offset - start, frame.length)
      const [materials, questions] = await decode(new Response(compressed).body)
      for (const q of frame.selected) {
        const [stem, options, answer, analysis, material, originalNum] = questions[q.num - 1]
        rows.set(q.id, {
          id: q.id,
          paper: q.paper,
          num: q.num,
          topic: q.topic,
          stem,
          options,
          answer,
          analysis,
          material: materials[material],
          kind: q.kind,
          qid: q.qid,
          subtopic: q.subtopic,
          originalNum,
          materialId: q.materialId,
          title: paperOf(q).title,
        })
      }
    }
  }

  async function prefetch(ids) {
    const parts = new Map()
    for (const id of new Set(ids)) {
      if (rows.has(id)) continue
      const q = lookup(id)
      const [part, offset, length] = locations.get(q.paper)
      let group = parts.get(part)
      if (!group) {
        group = { part, start: offset, end: offset + length, frames: new Map() }
        parts.set(part, group)
      }
      group.start = Math.min(group.start, offset)
      group.end = Math.max(group.end, offset + length)
      if (!group.frames.has(offset)) group.frames.set(offset, { length, selected: [] })
      group.frames.get(offset).selected.push(q)
    }
    // Bound concurrent compressed ranges and outstanding R2 reads, including a nationwide mock.
    const groups = [...parts.values()]
    for (let i = 0; i < groups.length; i += 3) await Promise.all(groups.slice(i, i + 3).map(readPart))
  }

  function getQ(id) {
    const row = rows.get(id)
    if (!row) {
      lookup(id)
      throw Object.assign(new Error('请先加载当前练习的题目'), { code: 'BANK_PREFETCH', ids: [id] })
    }
    // A caller can safely withhold the answer or reorder options without mutating the shared record.
    return { ...row, options: row.options.slice() }
  }

  return {
    papers: meta.papers,
    byPaper: meta.byPaper,
    index,
    byId,
    paperOf,
    isTest: meta.isTest,
    countByTopic: meta.countByTopic,
    bank: { search, close: () => rows.clear() },
    search,
    getQ,
    prefetch,
  }
}
