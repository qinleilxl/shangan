// Offline only. The private Worker reader uses Web APIs and needs no Node or SQLite runtime.
import { mkdirSync, openSync, closeSync, readSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { openBank as openSqlite } from '../lib/study.mjs'

const data = fileURLToPath(new URL('../data/', import.meta.url))
const output = join(data, 'site-seed/bank')
const db = openSqlite(join(data, 'bank.db'))
const { bank, papers, index, countByTopic } = db
const bankOnly = process.argv.includes('--bank-only')
const SQL =
  "SELECT q.id FROM questions q JOIN papers p ON q.paper=p.id WHERE instr(q.stem,?)>0 ORDER BY p.year DESC, p.region='重庆' DESC LIMIT 501"
const partLimit = 1280 * 1024
const encode = (value) => gzipSync(JSON.stringify(value), { level: 7 })
let total = 0,
  files = 0,
  largest = 0

function write(name, data) {
  assert.match(name, /^[a-z0-9.-]+$/)
  assert(data.length > 0 && data.length < 8 * 1024 * 1024)
  writeFileSync(join(output, name), data)
  total += data.length
  largest = Math.max(largest, data.length)
  files++
}

function packPapers() {
  const read = bank.prepare('SELECT * FROM questions WHERE paper=? ORDER BY num')
  const frames = new Array(papers.length)
  let part = 0,
    offset = 0,
    chunks = []
  const flush = () => {
    if (offset) write('papers-' + part++ + '.bin', Buffer.concat(chunks, offset))
    offset = 0
    chunks = []
  }
  // Co-locate tests from the same region, retaining the original display order in the catalogue.
  const order = papers.map((_, i) => i)
  const key = (i) => papers[i].subject + '/' + papers[i].region
  order.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))
  for (const which of order) {
    const paper = papers[which]
    const materials = new Map()
    const questions = read.all(paper.id).map((row, i) => {
      assert.equal(row.num, i + 1)
      if (!materials.has(row.material)) materials.set(row.material, materials.size)
      return [
        row.stem,
        JSON.parse(row.options || '[]'),
        row.answer,
        row.analysis,
        materials.get(row.material),
        row.originalNum,
      ]
    })
    assert.equal(questions.length, paper.count)
    const frame = encode([[...materials.keys()], questions])
    assert(frame.length <= partLimit)
    if (offset + frame.length > partLimit) flush()
    frames[which] = [part, offset, frame.length]
    chunks.push(frame)
    offset += frame.length
  }
  flush()
  return frames
}

function packSearch() {
  // Empty needle matches every row. SQLite decides the order of ties within each year/region.
  const sql = SQL.replace('SELECT q.id ', 'SELECT q.id,q.stem ').replace('LIMIT 501', 'LIMIT -1')
  const ordinals = new Map(index.map((q, i) => [q.id, i]))
  let n = 0,
    shards = 0
  const stems = new Map()
  let hits = []
  function flush() {
    if (hits.length) write('search-' + shards++ + '.gz', encode([[...stems.keys()], hits]))
    stems.clear()
    hits = []
  }
  for (const { id, stem } of bank.prepare(sql).all('')) {
    assert(ordinals.has(id))
    if (!stems.has(stem)) stems.set(stem, stems.size)
    hits.push(ordinals.get(id), stems.get(stem))
    if (++n % 16000 === 0) flush()
  }
  flush()
  assert.equal(n, index.length)
  return shards
}

function packIndex(frames, searches) {
  const dict = new Map()
  const intern = (s) => {
    if (!dict.has(s)) dict.set(s, dict.size)
    return dict.get(s)
  }
  const paperIds = new Map(papers.map((p, i) => [p.id, i]))
  const blocks = []
  let previous, fields
  for (const q of index) {
    if (previous !== q.paper) {
      previous = q.paper
      fields = []
      blocks.push([paperIds.get(q.paper), fields])
    }
    assert.equal(q.num, fields.length / 6 + 1)
    fields.push(q.id, q.qid, intern(q.topic), intern(q.kind), intern(q.subtopic), intern(q.materialId))
  }
  write(
    'index.gz',
    encode({
      version: 1,
      papers,
      frames,
      // Portable v1 archives count appearances. Clients deduplicate for practice on read.
      // Keep this stable so re-exporting identical questions does not prompt an update.
      countByTopic: bankOnly
        ? countByTopic.map(({ topic }) => ({
            topic,
            count: index.filter((q) => q.topic === topic && db.isTest(q)).length,
          }))
        : countByTopic,
      dict: [...dict.keys()],
      blocks,
      searches,
      size: index.length,
    }),
  )
}

function packTopicDuplicates() {
  const aliases = index.filter((question) => question.topicDuplicateOf !== undefined)
  const entries = aliases.map((question) => [question.id, question.topicDuplicateOf])
  const location = new URL('../sites/shangan/worker/topic-duplicates.json', import.meta.url)
  writeFileSync(location, JSON.stringify(Object.fromEntries(entries)) + '\n')
  console.log('Topic duplicate aliases', entries.length)
}

// Run with --test to verify the exact files that will be seeded, without overwriting them.
async function verify() {
  const { openBank } = await import('../sites/shangan/worker/bank.js')
  const reads = []
  const bucket = {
    async get(name, options) {
      assert.match(name, /^bank\/[a-z0-9.-]+$/)
      const path = join(data, 'site-seed', name)
      const range = options?.range
      let bytes
      if (name.endsWith('.bin')) {
        assert(range && range.length <= partLimit)
        const fd = openSync(path, 'r')
        try {
          bytes = Buffer.alloc(range.length)
          assert.equal(readSync(fd, bytes, 0, range.length, range.offset), range.length)
        } finally {
          closeSync(fd)
        }
      } else {
        assert(!range)
        bytes = readFileSync(path)
      }
      reads.push({ name, length: bytes.length })
      return new Response(bytes)
    },
  }

  const src = await openBank(bucket)
  assert.equal(reads.length, 1)
  assert.deepEqual(src.papers, JSON.parse(JSON.stringify(papers)))
  assert.deepEqual(src.countByTopic, countByTopic)
  assert.equal(src.index.length, index.length)
  for (let i = 0; i < index.length; i++) {
    const q = src.index[i]
    assert.deepEqual(q, { ...index[i] })
    assert.equal(src.byId.get(q.id), q)
    assert.equal(src.byPaper.get(q.paper), src.paperOf(q))
    assert.equal(src.isTest(q), db.isTest(index[i]))
  }
  assert.throws(() => src.getQ('unknown'), { status: 400 })
  assert.throws(() => src.getQ(index[0].id), { code: 'BANK_PREFETCH', ids: [index[0].id] })
  await assert.rejects(src.prefetch(['unknown']), { status: 400 })
  const sql = bank.prepare(SQL)
  const terms = [
    '的',
    '重庆',
    '1998',
    '<img',
    '%',
    '_',
    'Beijing',
    'beijing',
    '长江',
    '不存在的关键词_&!',
    '自然保护区',
    '',
  ]
  for (const term of terms) {
    const hits = await src.bank.search(term)
    assert.deepEqual(
      hits,
      sql.all(term).map((row) => row.id),
      term,
    )
    await src.prefetch(hits.slice(0, 20))
    for (const id of hits.slice(0, 20)) assert.deepEqual(src.getQ(id), db.getQ(id))
    src.bank.close()
  }

  // Fixed-seed sampling makes subrequest and byte counts reproducible.
  let seed = 20261208
  const eligible = src.index.filter(src.isTest)
  const ids = new Set()
  while (ids.size < 135) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    ids.add(eligible[seed % eligible.length].id)
  }
  reads.length = 0
  await src.prefetch([...ids])
  const requests = reads.length
  const transfer = reads.reduce((sum, r) => sum + r.length, 0)
  assert.equal(new Set(reads.map((r) => r.name)).size, requests)
  assert(requests < 45)
  await src.prefetch([...ids])
  assert.equal(reads.length, requests)
  for (const id of ids) {
    const row = src.getQ(id)
    delete row.answer
    row.options[0] = '改变返回对象'
    assert.deepEqual(src.getQ(id), db.getQ(id))
  }
  const other = await openBank(bucket)
  assert.equal(reads.length, requests)
  assert.throws(() => other.getQ(ids.values().next().value), { code: 'BANK_PREFETCH' })
  src.bank.close()

  let count = 0
  for (let i = 0; i < src.index.length;) {
    const group = []
    const paper = src.index[i].paper
    while (i < src.index.length && src.index[i].paper === paper) group.push(src.index[i++].id)
    reads.length = 0
    await src.prefetch(group)
    assert.equal(reads.length, 1)
    for (const id of group) {
      assert.deepEqual(src.getQ(id), db.getQ(id), id)
      count++
    }
    src.bank.close()
  }
  assert.equal(count, index.length)
  console.log(
    JSON.stringify({
      papers: papers.length,
      questions: count,
      searches: terms.length,
      mock135: { requests, transfer },
    }),
  )
}

try {
  if (process.argv.includes('--test')) {
    await verify()
  } else if (process.argv.includes('--topic-index')) {
    packTopicDuplicates()
  } else {
    if (!bankOnly) packTopicDuplicates()
    mkdirSync(output, { recursive: true })
    packIndex(packPapers(), packSearch())
    console.log(JSON.stringify({ papers: papers.length, questions: index.length, files, total, largest }))
  }
} finally {
  bank.close()
}
