import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { checkMethods } from './methods.mjs'
import { openBank, openStudy } from '../lib/study.mjs'

const source = existsSync('data/bank.db') ? openBank('data/bank.db') : null
const check = (name, fn) =>
  test(name, { skip: source ? false : '需要先导入本地题库' }, (t) => {
    let time = Date.parse('2026-12-08T12:00:00+08:00')
    const s = openStudy(source, ':memory:', () => time)
    t.after(() => s.close())
    return fn(s, (ms) => (time += ms))
  })
test.after(() => source?.bank.close())
if (source?.byPaper.has('sl27-gd2') || existsSync('data/shenlun-2027/edition.json')) {
  check('2027 广东申论按原卷关联材料，保存后可续写，交卷前隐藏参考作答', (s) => {
    const items = [
      ['sl27-gd2', 7, 3, '珠宝产业'],
      ['sl27-gdzf', 3, 1, '预付式消费'],
      ['sl27-gdga', 3, 1, '绿美'],
    ]
    for (const [id, materials, refs, term] of items) {
      const meta = source.byPaper.get(id)
      assert.deepEqual([meta.region, meta.subject, meta.year, meta.minutes], ['广东', '申论', 2027, 150])
      const run = s.start({ mode: 'paper', paper: id })
      assert.equal(run.questions.length, 3)
      assert.equal(run.questions[0].stem.includes(term), true)
      for (const q of run.questions) {
        assert.equal(q.kind, 'essay')
        assert.equal(q.material.match(/<strong>材料\d+<\/strong>/g).length, materials)
        assert.doesNotMatch(q.material, /扫码|参考答案|添加客服|【思路点拨】|审题提示/)
        assert(!('answer' in q) && !('analysis' in q))
      }
      const text = '复核原题和材料。'.repeat(18)
      s.update({ id: run.id, pos: 0, choice: text })
      assert.equal(s.session(run.id).answers[run.ids[0]], text)
      const done = s.finish(run.id)
      assert.equal(done.questions.filter((q) => q.answer?.includes('非官方参考作答')).length, refs)
      assert(done.questions.every((q) => q.analysis.includes('审题提示')))
      assert.equal(s.home().graded, 0)
    }
  })
}
if (existsSync('data/xingce-2027/edition.json')) {
  check('2027 年行测六卷保留原题号，缺题不计分，同题跨卷判分一致', (s) => {
    const counts = { fs: 135, ds: 130, zf: 130, za: 120, zb: 115, zc: 110 }
    const missing = { zf: [84], za: [41, 88, 100, 102], zb: [41, 83, 95, 97], zc: [41, 78, 90, 92] }
    const answers = new Map()
    let warnings = 0
    for (const [code, total] of Object.entries(counts)) {
      const paper = 'xc27-' + code
      const meta = source.byPaper.get(paper)
      assert.deepEqual([meta.subject, meta.year, meta.originalCount], ['行测', 2027, total])
      const run = s.start({ mode: 'paper', paper })
      const expected = Array.from({ length: total }, (_, i) => i + 1).filter((n) => !missing[code]?.includes(n))
      assert.deepEqual(run.questions.map((q) => q.originalNum), expected)
      assert.equal(run.objective, expected.length)
      assert.equal(new Set(run.questions.map((q) => q.topic)).size, 6)
      for (const current of run.questions) {
        assert(!('answer' in current) && !('analysis' in current))
        const q = source.getQ(current.id)
        assert.equal(q.options.length, 4)
        assert.match(q.answer, /^[A-D]$/)
        assert.doesNotMatch([q.stem, q.material, ...q.options].join(''), /https?:|§|<!--|【答案】/)
        if (q.topic === '资料分析') assert(q.material && q.materialId)
        if (q.analysis.includes('答案存疑')) warnings++
        if (answers.has(q.qid)) assert.equal(answers.get(q.qid), q.answer)
        answers.set(q.qid, q.answer)
      }
      s.update({ id: run.id, pos: 0, choice: source.getQ(run.ids[0]).answer })
      assert.equal(s.finish(run.id).correct, 1)
    }
    assert.equal(answers.size, 380)
    assert.equal(warnings, 5)
    assert.match(source.getQ('xc27-zf-85').stem, /<img src="\/tarzan-img\/xc27-/)
    assert.equal(source.getQ('xc27-za-42').material, '')
    assert.equal(source.getQ('xc27-ds-71').answer, 'D')
    assert.equal(source.getQ('xc27-fs-32').answer, 'C')
  })
}
check('重庆市考近五年原卷可查，2026 年模考试题不带答案和解析', (s, tick) => {
  for (let year = 2022; year <= 2026; year++) {
    const p = s.papers.find(
      (p) =>
        p.region === '重庆' && p.subject === '行测' && p.year === year && p.title.includes('公务员录用考试'),
    )
    assert.equal(p.count, 120)
    const run = s.start({ mode: 'paper', paper: p.id, minutes: 120 })
    assert.equal(run.questions.length, 120)
    assert(run.questions.every((q) => !('answer' in q) && !('analysis' in q)))
    assert(run.questions.filter((q) => q.topic === '资料分析').every((q) => q.material))
  }
})
check('模拟计时以服务端为准，超时自动结算，无法追加或重复计分', (s, tick) => {
  const run = s.start({ mode: 'mock', region: '重庆', minutes: 1, count: 120 })
  assert.equal(run.questions.length, 120)
  assert.equal(new Set(run.questions.map((q) => q.qid)).size, 120)
  assert.equal(new Set(run.questions.map((q) => q.topic)).size, 6)
  const id = run.id,
    choice = source.getQ(run.questions[0].id).answer
  const feedback = s.update({ id, pos: 0, choice, lock: true, mark: true })
  assert.equal(feedback.question, null)
  assert(s.session(id).marks[run.questions[0].id])
  assert.equal(s.home().total, 0)
  tick(60001)
  assert.equal(s.update({ id, pos: 1, choice: 'B' }).ended, run.deadline)
  assert.equal(s.session(id).answers[run.questions[1].id], undefined)
  assert.equal(s.finish(id).correct, 1)
  assert.equal(s.finish(id).ended, run.deadline)
  assert.equal(s.home().total, 1)
})
check('专项合并跨卷同题，整卷保留原题顺序', (s) => {
  const a = source.index.find((q) => q.id === '202648-5510052')
  const b = source.index.find((q) => q.id === '202662-5510047')
  assert.notEqual(a.qid, b.qid)
  assert.equal(a.topicDuplicateOf, b.topicDuplicateOf)
  assert.notEqual(a.paper, b.paper)

  const scope = { topic: '判断推理', region: '浙江', year: 2017 }
  const counts = s.subsets(scope)
  assert.equal(counts[0].total, 41)
  const selected = s.start({ mode: 'topic', count: 50, ...scope })
  assert.equal(selected.questions.length, counts[0].total)
  for (const { name, count } of counts)
    assert.equal(s.start({ mode: 'topic', count: 50, ...scope, subtopic: name }).questions.length, count)
  const papers = s.papers.filter((p) => p.region === '浙江' && p.year === 2017 && p.subject === '行测' && /[AB]卷/.test(p.title))
  assert.equal(papers.length, 2)
  for (const paper of papers) {
    const original = source.index.filter((q) => q.paper === paper.id).map((q) => q.id)
    assert.deepEqual(s.start({ mode: 'paper', paper: paper.id }).ids, original)
  }
})

check('专项只抽指定考点，检查锁定、错题重做、收藏及正确率', (s, tick) => {
  const r = s.start({
    mode: 'topic',
    topic: '言语理解与表达',
    subtopic: '逻辑填空',
    year: '2026',
    region: '重庆',
    count: 5,
  })
  assert.equal(r.questions.length, 5)
  assert(r.questions.every((q) => q.title.includes('2026年重庆市') && q.subtopic === '逻辑填空'))
  const q = r.questions[0],
    correct = source.getQ(q.id).answer
  const wrong = correct === 'A' ? 'B' : 'A'
  assert.equal(s.update({ id: r.id, pos: 0, choice: wrong, lock: true }).question.answer, correct)
  s.update({ id: r.id, pos: 0, choice: correct })
  assert.equal(s.finish(r.id).correct, 0)
  assert.deepEqual(s.home().wrong, [q.id])
  assert.deepEqual(s.star({ id: q.id, enabled: true }), [q.id])
  assert.deepEqual(s.star({ id: q.id, enabled: false }), [])
  tick(1000)
  const b = s.start({ mode: 'wrong' })
  s.update({ id: b.id, pos: 0, choice: correct })
  assert.equal(s.finish(b.id).correct, 1)
  assert.deepEqual(s.home().wrong, [])
  assert.deepEqual(s.home().days['2026-12-08'], { n: 2, right: 1, graded: 2 })
})
check('申论材料与长答案可续写，主观题不进入客观题正确率', (s) => {
  const p = s.papers.find((p) => p.subject === '申论' && p.region === '重庆' && p.year === 2026)
  const r = s.start({ mode: 'paper', paper: p.id }),
    q = r.questions[0]
  assert(q.material.length > 500)
  const text = '向部门提交调研报告。'.repeat(100)
  s.update({ id: r.id, pos: 0, choice: text })
  assert.equal(s.session(r.id).answers[q.id], text)
  const result = s.finish(r.id)
  assert.equal(result.objective, 0)
  assert.equal(s.home().graded, 0)
  assert.equal(s.home().total, 1)
  assert.deepEqual(s.home().wrong, [])
})
check('每日一练可续答，个人目标、题目与答题记录按用户分离', (s) => {
  const r = s.start({ mode: 'daily' })
  assert.equal(r.id, s.start({ mode: 'daily' }).id)
  assert.equal(r.questions.length, 10)
  assert(r.questions.every((q) => q.title.includes('重庆')))
  s.prefs({ goal: 55, region: '国考' })
  const other = openStudy(source, ':memory:')
  try {
    assert.equal(other.home().goal, 20)
    assert.equal(other.home().region, '重庆')
    assert.throws(() => other.session(r.id))
    assert.throws(() => s.update({ id: r.id, pos: -1 }))
    assert.throws(() => s.update({ id: r.id, pos: 0, choice: 'a' }))
    assert.throws(() => s.prefs({ goal: 0 }))
  } finally {
    other.close()
  }
})
check('补充行测卷保留原始题号，节选题位不进入作答或计分', (s) => {
  const p = s.papers.find((x) => x.id === 'gwy-11-2025')
  assert(p && p.count === 72 && p.originalCount === 93)
  const r = s.start({ mode: 'paper', paper: p.id })
  assert.equal(r.objective, p.count)
  assert(!r.questions.some((q) => [56, 57, 58].includes(q.originalNum)))
  const diagram = r.questions.find((q) => q.originalNum === 65)
  assert.match(diagram.stem, /<img src="\/tarzan-img\/extra-/)
  assert.deepEqual(diagram.options, ['见图 A', '见图 B', '见图 C', '见图 D'])
  assert.equal(s.finish(r.id).questions.length, 72)
})
check('申论补充来源按题匹配，未核实的跨省参考作答与生成范文不展示', (s) => {
  const national = s.start({ mode: 'paper', paper: '179084' })
  assert(national.questions.every((q) => !q.stem.includes('序号待核') && q.answer === undefined))
  const reviewed = s.finish(national.id)
  assert(reviewed.questions.every((q) => q.answer.includes('非官方答案')))
  const yunnan = s.papers.filter((p) => p.region === '云南' && p.year === 2022 && p.subject === '申论')
  assert.equal(yunnan.length, 2)
  for (const p of yunnan) {
    const r = s.finish(s.start({ mode: 'paper', paper: p.id }).id)
    assert.equal(r.questions.length, 4)
    assert(r.questions.every((q) => q.material.length > 500 && !q.answer && !q.stem.includes('参考答案')))
  }
})

check('白话解析在作答确认后返回，错项反馈与原解析同时保留', (s) => {
  const id = '7525984-16070296'
  const session = s.start({ mode: 'review', ids: [id] })
  assert(!('guide' in session.questions[0]))
  assert.equal(s.update({ id: session.id, pos: 0, choice: 'C' }).question, null)
  const { question } = s.update({ id: session.id, pos: 0, lock: true })
  assert.match(question.guide.mistake, /己和庚/)
  assert.equal(question.analysis, source.getQ(id).analysis)
  assert.equal(question.guide.steps.length, 3)
  assert.deepEqual(s.session(session.id).questions[0].guide, question.guide)
})
check('白话解析在限时交卷之前隐藏，答对后仅展示解题过程', (s) => {
  const { id } = s.start({ mode: 'review', ids: ['8085346-13192164'], minutes: 10 })
  assert.equal(s.update({ id, pos: 0, choice: 'A', lock: true }).question, null)
  assert(!('guide' in s.session(id).questions[0]))
  const { guide } = s.finish(id).questions[0]
  assert(guide.conditional)
  assert(guide.steps.length)
  assert(!guide.mistake)
})

check('解题方法与原卷逐题对应，确认后揭示专属解析并可恢复', async (s) => {
  await checkMethods(s.methods(), (method, extra) => s.start({ mode: 'method', method, ...extra }), s.update, s.session, s.methodExample)
  assert.throws(() => s.start({ mode: 'method', method: 'unknown' }), /找不到/)
})
