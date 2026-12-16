import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { openBank, openStudy } from '../lib/study.mjs'
import { createStudy } from '../sites/shangan/worker/study.js'

const source = existsSync('data/bank.db') ? openBank('data/bank.db') : null
test.after(() => source?.bank.close())
test('独立部署的计时规则一致', () => {
  assert.equal(
    readFileSync('lib/exam-clock.mjs', 'utf8'),
    readFileSync('sites/shangan/worker/exam-clock.mjs', 'utf8'),
  )
})
function check(name, run) {
  for (const backend of ['SQLite', 'Worker']) {
    test(backend + ' · ' + name, { skip: !source && '需要题库' }, async (t) => {
      let time = 1796666666000
      const now = () => time
      const state = { sessions: {}, grades: [], stars: [], prefs: {} }
      const s =
        backend === 'SQLite'
          ? openStudy(source, ':memory:', now)
          : createStudy({ ...source, prefetch() {} }, state, () => {}, now)
      t.after(() => s.close?.())
      await run(s, (dt) => (time += dt))
    })
  }
}
const config = { mode: 'paper', paper: '7525984', minutes: 120, timing: 'daily' }
const clock = (s, id, action, seq, clockId = 'web', leaving = false) =>
  s.clock({ id, action, clockId, seq, leaving })

check('未进入题面不计时，翻题不算进度，明确退出空白卷后不留记录', async (s, tick) => {
  for (const timing of ['daily', 'strict']) {
    const { id } = await s.start({ ...config, timing })
    tick(86400000)
    const ready = await s.session(id)
    assert.equal(ready.deadline, null)
    assert.equal(ready.remainingMs, 7200000)
    assert.equal(ready.elapsedMs, 0)
    assert.equal((await s.home()).recent.length, 0)
    await clock(s, id, 'resume', 1)
    await s.update({ id, pos: 3, mark: false, choice: '' })
    await clock(s, id, 'pause', 2, 'web', true)
    await assert.rejects(async () => s.session(id), /没有这条/)
    assert.equal((await s.home()).recent.length, 0)
  }
})
check('答题、标记与位置保留，暂停跨天及加载期间不扣时，报告仅统计作答用时', async (s, tick) => {
  const { id, ids } = await s.start(config)
  await clock(s, id, 'resume', 1)
  tick(12345)
  await s.update({ id, pos: 2, mark: true })
  const paused = await clock(s, id, 'pause', 2, 'web', true)
  assert.equal(paused.elapsedMs, 12345)
  assert.equal(paused.deadline, null)
  tick(86400000)
  const summary = (await s.home()).recent[0]
  assert.equal(summary.answered, 0)
  assert.equal(summary.remainingMs, 7200000 - 12345)
  const restored = await s.session(id)
  assert.equal(restored.pos, 2)
  assert.equal(restored.marks[ids[2]], true)
  assert(!restored.questions.some((q) => q.answer || q.analysis || q.guide))
  tick(30000)
  const active = await clock(s, id, 'resume', 1, 'ipad')
  assert.equal(active.remainingMs, paused.remainingMs)
  tick(7655)
  await s.update({ id, pos: 3, choice: 'A', lock: true })
  await clock(s, id, 'pause', 2, 'ipad')
  assert.equal((await s.home()).total, 0)
  const session = await s.session(id)
  assert.equal(session.answers[ids[3]], 'A')
  assert.equal(session.questions[3].answer, undefined)
  tick(86400000)
  const done = await s.finish(id)
  assert.equal(done.elapsedMs, 20000)
  assert.equal((await s.home()).total, 1)
  assert.equal((await s.finish(id)).ended, done.ended)
  await assert.rejects(async () => s.abandon({ id }), /未交卷/)
})
check('旧设备、乱序和重复请求不会错误启停，意外中断后保留上次前台时间', async (s, tick) => {
  const { id } = await s.start(config)
  await clock(s, id, 'pause', 2)
  assert.equal((await clock(s, id, 'resume', 1)).deadline, null)
  const start = await clock(s, id, 'resume', 3)
  tick(10000)
  assert.equal((await clock(s, id, 'resume', 3)).deadline, start.deadline)
  await s.update({ id, pos: 0, choice: 'B' })
  await clock(s, id, 'pulse', 4)
  tick(86400000)
  const stopped = (await s.home()).recent[0]
  assert.equal(stopped.deadline, null)
  assert.equal(stopped.elapsedMs, 10000)
  const back = await clock(s, id, 'pulse', 5)
  assert(back.deadline > start.deadline)
  await clock(s, id, 'resume', 1, 'ipad')
  await clock(s, id, 'pause', 6, 'web', true)
  await assert.rejects(async () => clock(s, id, 'pulse', 7), { status: 409 })
  tick(3210)
  const paused = await clock(s, id, 'pause', 2, 'ipad')
  assert.equal(paused.elapsedMs, 13210)
  assert.equal((await clock(s, id, 'resume', 1, 'ipad')).deadline, null)
  assert.equal((await s.session(id)).clock, undefined)
})
check('两种模式均会到时自动交卷，严格模式退出、重复进入不延长截止时间', async (s, tick) => {
  for (const timing of ['daily', 'strict']) {
    const { id, ids } = await s.start({ ...config, timing, minutes: 1 })
    const start = await clock(s, id, 'resume', 1)
    await s.update({ id, pos: 1, choice: 'B' })
    if (timing === 'strict') {
      tick(1000)
      assert.equal((await clock(s, id, 'pause', 2, 'web', true)).deadline, start.deadline)
      tick(39000)
      assert.equal((await clock(s, id, 'resume', 3)).deadline, start.deadline)
    } else {
      for (let i = 2; i < 6; i++) {
        tick(10000)
        await clock(s, id, 'pulse', i)
      }
    }
    tick(20001)
    assert.equal((await s.update({ id, pos: 2, choice: 'C' })).ended, start.deadline)
    const done = await s.session(id)
    assert.equal(done.elapsedMs, 60000)
    assert.equal(done.answers[ids[2]], undefined)
    assert.equal((await clock(s, id, 'resume', 8)).ended, start.deadline)
  }
})
check('重新开始仅替换同卷，放弃不计分，不能放弃已交卷或普通练习', async (s) => {
  const { id } = await s.start(config)
  await s.update({ id, pos: 0, choice: 'B' })
  await assert.rejects(async () => s.start({ ...config, replaceId: id, paper: 'gwy-11-2025' }), /同一套/)
  assert.equal((await s.home()).recent[0].id, id)
  const fresh = await s.start({ ...config, replaceId: id, timing: 'strict' })
  assert.notEqual(fresh.id, id)
  assert.deepEqual(fresh.answers, {})
  assert.equal(fresh.deadline, null)
  await assert.rejects(async () => s.session(id), /没有这条/)
  await s.update({ id: fresh.id, pos: 0, mark: true })
  await s.abandon({ id: fresh.id })
  assert.equal((await s.home()).recent.length, 0)
  assert.equal((await s.home()).total, 0)
  const other = await s.start({ mode: 'daily' })
  await assert.rejects(async () => s.abandon({ id: other.id }), /限时答卷/)
  assert.equal((await s.home()).recent[0].id, other.id)
})
