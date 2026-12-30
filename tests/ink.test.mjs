import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openBank, openStudy } from '../lib/study.mjs'
import { validateInk } from '../lib/ink.mjs'

const stroke = {
  id: 'stroke-1',
  area: 'stem',
  tool: 'pen',
  color: '#2040BE',
  width: 2.5,
  points: [
    [0, 1, 0.4],
    [1, 0.12, 1],
  ],
}
const status = (code) => (e) => e.status === code

test('手写格式和体积限制，SQLite 与独立 Worker 共用相同校验', () => {
  assert.equal(readFileSync('lib/ink.mjs', 'utf8'), readFileSync('sites/shangan/worker/ink.mjs', 'utf8'))
  const save = (strokes) => validateInk({ id: 'test', question: 'q', revision: '', strokes })
  for (const area of ['stem', 'options', 'option-D', 'material', 'paper', 'analysis']) {
    const input = [{ ...stroke, area }]
    assert.deepEqual(JSON.parse(save(input)), input)
  }
  for (const tool of ['monoline', 'fountainPen', 'brush', 'pencil', 'marker', 'underline', 'crayon']) {
    const input = [
      { ...stroke, area: 'page', aspect: 1.25, tool, pattern: 'dashed', tip: 0.75, sensitivity: 0.25 },
      { ...stroke, id: 'legacy' },
    ]
    assert.deepEqual(JSON.parse(save(input)), input)
  }
  for (const invalid of [
    { area: 'page' },
    { area: 'page', aspect: 0 },
    { area: 'page', aspect: 99999999 },
    { aspect: 0.8 },
    { pattern: 'zigzag' },
    { tip: -0.1 },
    { tip: '1' },
    { sensitivity: 1.01 },
    { sensitivity: null },
    { sensitivity: 0.2, tip: 1, extra: true },
    { id: '?' },
    { color: 'red' },
    { width: 0 },
    { width: 37 },
    { tool: 'erase' },
    { area: 'option-ab' },
    { points: [] },
    { points: [[0, 1]] },
    { points: [[1.01, 0, 0]] },
    { points: [[0, 0, -1]] },
    { points: [[NaN, 1, 0.4]] },
    { points: [['1', 0, 0.4]] },
    { answer: 'A' },
  ])
    assert.throws(() => save([{ ...stroke, ...invalid }]), status(400))
  assert.throws(() => save([stroke, stroke]), status(400))
  assert.throws(() => save(new Array(4097).fill(stroke)), status(413))
  assert.throws(() => save([{ ...stroke, points: new Array(120001).fill([0, 0, 0]) }]), status(413))
  const points = new Array(60000).fill([0.12345, 0.24567, 0.78])
  assert(save([{ ...stroke, points }]).length > 1024 * 1024)
  assert.throws(() => save([{ ...stroke, points: points.concat(points) }]), status(413))
})

test(
  '不同账号、答卷与题目隔离，双连接旧版本冲突，交卷后仍可读写',
  {
    skip: !existsSync('data/bank.db') && '需要本地题库',
  },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'ink-sqlite-'))
    const source = openBank('data/bank.db')
    const owner = openStudy(source, join(dir, 'owner.db'))
    const second = openStudy(source, join(dir, 'owner.db'))
    const other = openStudy(source, ':memory:')
    t.after(() => {
      owner.close()
      second.close()
      other.close()
      source.bank.close()
      rmSync(dir, { recursive: true, force: true })
    })
    const ids = ['8085346-13192164', '7525984-16070296']
    const s = owner.start({ mode: 'review', ids })
    const another = owner.start({ mode: 'review', ids })
    const target = { id: s.id, question: ids[0] }
    const body = { ...target, revision: '', strokes: [stroke] }
    assert.deepEqual(owner.getInk(target), { revision: '', strokes: [] })
    assert.deepEqual(owner.saveInk({ ...body, strokes: [] }), { revision: '', strokes: [] })
    const first = owner.saveInk(body)
    assert(first.revision)
    assert.deepEqual(second.getInk(target), first)
    assert.throws(() => second.saveInk(body), status(409))
    assert.throws(() => second.saveInk({ ...body, strokes: [] }), status(409))
    assert.throws(() => other.getInk(target), status(404))
    assert.throws(() => other.saveInk(body), status(404))
    assert.throws(() => owner.saveInk({ ...body, question: 'other' }), status(404))
    assert.throws(() => owner.getInk({ ...target, id: '../owner' }), status(400))
    assert.deepEqual(owner.getInk({ ...target, question: ids[1] }), { revision: '', strokes: [] })
    assert.deepEqual(owner.getInk({ ...target, id: another.id }), { revision: '', strokes: [] })
    const update = second.saveInk({
      ...target,
      ...first,
      strokes: [{ ...stroke, tool: 'marker', area: 'option-A' }],
    })
    assert.throws(() => owner.saveInk({ ...target, ...first }), status(409))
    assert.notEqual(first.revision, update.revision)
    assert.deepEqual(owner.getInk(target), update)
    const result = owner.finish(s.id)
    assert.equal(result.correct, 0)
    assert.equal(owner.home().total, 0)
    assert(!JSON.stringify(result).includes('stroke-1'))
    const empty = owner.saveInk({ ...target, revision: update.revision, strokes: [] })
    assert(empty.revision && empty.revision !== update.revision)
    assert.deepEqual(second.getInk(target), empty)
    assert.throws(() => second.saveInk(body), status(409))
    assert.throws(() => second.saveInk({ ...target, ...update }), status(409))
  },
)

test('只保存手写即可从学习记录续答，擦净后可按空白卷退出', { skip: !existsSync('data/bank.db') }, (t) => {
  const s = openStudy('data/bank.db', ':memory:')
  t.after(() => s.close())
  const question = '8085346-13192164'
  const { id } = s.start({ mode: 'review', ids: [question], minutes: 5, timing: 'daily' })
  const clock = (action, seq, leaving = false) => s.clock({ id, clockId: 'ipad', seq, action, leaving })
  clock('resume', 1)
  const draw = s.saveInk({ id, question, revision: '', strokes: [stroke] })
  clock('pause', 2, true)
  assert(s.home().recent[0].hasInk && !s.home().recent[0].answered)
  clock('resume', 3)
  s.saveInk({ id, question, revision: draw.revision, strokes: [] })
  clock('pause', 4, true)
  assert.equal(s.home().recent.length, 0)
  assert.throws(() => s.session(id), /没有这条/)
})
