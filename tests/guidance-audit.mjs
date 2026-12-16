import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { explain } from '../lib/guidance.mjs'
import { readFileSync } from 'node:fs'
const db = new DatabaseSync('data/bank.db', { readOnly: true })
let reviewed = 0,
  conditional = 0,
  matched = 0,
  walkthroughs = 0,
  cq = 0,
  all = 0
const terms = {}
const stmt = db.prepare(
  'select q.rowid as seq,q.id,qid,stem,analysis,kind,answer,topic,subtopic,region,year from questions q join papers p on p.id=q.paper where q.rowid>? order by q.rowid limit 512',
)
let cursor = 0
while (true) {
  const batch = stmt.all(cursor)
  if (!batch.length) break
  for (const q of batch) {
    all++
    cursor = q.seq
    const result = explain(q, 'A')
    const g = result.guide
    if (q.kind === 'essay') assert(!g)
    if (q.kind !== 'essay' && /肯前|肯后|否前|否后|[肯否]定[前后]件/.test(q.analysis)) {
      matched++
      assert(g?.conditional, q.id)
      if (q.region === '重庆' && q.year >= 2022 && q.year <= 2026) {
        assert(g.steps.length >= 2, q.id)
        cq++
      }
    }
    if (g) {
      reviewed++
      if (g.conditional) conditional++
      if (g.steps) {
        walkthroughs++
        for (const choice of 'ABCD')
          assert.equal(Boolean(explain(q, choice).guide.mistake), choice !== q.answer, q.id)
      }
      for (const [term] of g.terms) terms[term] = (terms[term] || 0) + 1
      assert.equal(result.analysis, q.analysis)
    }
  }
}
console.log({ all, reviewed, conditional, matched, walkthroughs, cq, terms })
for (const path of ['lib/walkthroughs.mjs', 'lib/guidance.mjs', 'web/src/Guide.tsx', 'web/src/guide.css']) {
  assert.equal(
    readFileSync(path, 'utf8'),
    readFileSync('sites/shangan/' + path.replace('lib/', 'worker/'), 'utf8'),
    path,
  )
}
db.close()
