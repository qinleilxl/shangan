import { createHash } from 'node:crypto'
import { topicCounts } from '../sites/shangan/worker/topic-pool.mjs'
import { DatabaseSync } from 'node:sqlite'
import { createStudy, requireThat } from './core.mjs'

function normalizeContent(value) {
  return (value ?? '').normalize('NFC').trim().replace(/\s+/gu, ' ')
}

function indexTopicDuplicates(bank, byId) {
  const first = new Map()
  const read = bank.prepare(`
    SELECT id, kind, stem, options, material
    FROM questions WHERE paper=? AND kind!='essay' ORDER BY num
  `)
  const papers = bank.prepare("SELECT id FROM papers WHERE subject='行测' ORDER BY id").all()
  for (const { id } of papers) {
    for (const row of read.all(id)) {
      // Option order and media markup can change the meaning of the question.
      const content = [
        row.kind, normalizeContent(row.stem),
        JSON.parse(row.options || '[]').map(normalizeContent), normalizeContent(row.material),
      ]
      const signature = createHash('sha256').update(JSON.stringify(content)).digest('base64')
      const original = first.get(signature)
      if (original === undefined) first.set(signature, row.id)
      else byId.get(row.id).topicDuplicateOf = original
    }
  }
}

export function openBank(bankPath) {
  const bank = new DatabaseSync(bankPath, { readOnly: true })
  const papers = bank
    .prepare(
      "SELECT * FROM papers ORDER BY year DESC, CASE region WHEN '重庆' THEN 0 WHEN '国考' THEN 1 ELSE 2 END, CASE subject WHEN '行测' THEN 0 WHEN '申论' THEN 1 ELSE 2 END, title",
    )
    .all()
  const byPaper = new Map(papers.map((p) => [p.id, p]))
  const index = bank
    .prepare('SELECT id,paper,num,qid,topic,kind,subtopic,materialId FROM questions ORDER BY paper,num')
    .all()
  const byId = new Map(index.map((q) => [q.id, q]))
  const question = bank.prepare('SELECT * FROM questions WHERE id=?')
  const getQ = (id) => {
    const q = question.get(id)
    requireThat(q, '找不到该题，请检查题库版本')
    return { ...q, options: JSON.parse(q.options || '[]'), title: byPaper.get(q.paper).title }
  }
  const paperOf = (q) => byPaper.get(q.paper)
  const isTest = (q) => paperOf(q).subject === '行测' && q.kind !== 'essay'
  indexTopicDuplicates(bank, byId)
  const countByTopic = topicCounts(index, isTest)
  return { bank, papers, byPaper, index, byId, getQ, paperOf, isTest, countByTopic }
}

export function openStudy(source, recordPath, now = Date.now) {
  const ownsBank = typeof source === 'string'
  const bank = ownsBank ? openBank(source) : source
  return createStudy(bank, new DatabaseSync(recordPath), now, ownsBank)
}
