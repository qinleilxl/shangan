import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { openBank, openStudy } from '../lib/study.mjs'
import { unpackCatalogue } from '../sites/shangan/worker/bank.js'
import { drawTopic, practiceQuestion, topicPool, topicQuestionKey, topicSubsets, topics } from '../sites/shangan/worker/topic-pool.mjs'
import { matchesYear, toggleYear } from '../sites/shangan/worker/years.mjs'

const sql = existsSync('data/bank.db') ? openBank('data/bank.db') : null
const check = (name, fn) => test(name, { skip: !sql && '需要先导入本地题库' }, () => fn(sql))
test.after(() => sql?.bank.close())

check('六模块的细分考点覆盖原题，重复题跨卷归类一致，筛选数与出题池相符', (bank) => {
  const catalogue = 'data/site-seed/bank/index.gz'
  const pack = existsSync(catalogue) && unpackCatalogue(JSON.parse(gunzipSync(readFileSync(catalogue))))
  for (const topic of topics) {
    if (pack) {
      for (const scope of [{ topic }, { topic, region: '重庆' }, { topic, year: 2026 },
        { topic, region: '重庆', year: '2026,2024' }, { topic, region: '浙江', year: 2017 }, { topic, region: '重庆', year: '近三年' }])
        assert.deepEqual(topicSubsets(pack, scope), topicSubsets(bank, scope))
    }
    const all = topicPool(bank, { topic })
    const expected = new Set(all.map(topicQuestionKey))
    const groups = topicSubsets(bank, { topic })
    const seen = new Set()
    const names = new Set()
    if (topic !== '资料分析') assert.equal(groups[0].total, expected.size)
    for (const group of groups) {
      const children = group.skills || [group]
      assert.equal(group.count, children.reduce((n, s) => n + s.count, 0))
      for (const skill of children) {
        assert(!names.has(skill.name), skill.name)
        names.add(skill.name)
        const rows = topicPool(bank, { topic, subtopic: skill.name })
        const ids = new Set(rows.map(topicQuestionKey))
        assert.equal(ids.size, skill.count)
        for (const id of ids) {
          assert(!seen.has(id), id)
          seen.add(id)
        }
        const example = practiceQuestion(bank, rows[0].id)
        assert.equal(example.skill, skill.name)
        if (group.skills) assert.equal(example.subtopic, group.name)
      }
    }
    assert.deepEqual(seen, expected)
    assert(names.size >= 10, topic)
  }
})

test('整篇包含所有原题，不受题数、题号间隔、分类或试卷副本影响', () => {
  const topic = '资料分析'
  const make = (paper, materialId, num, subtopic = '综合', label = topic) =>
    ({ paper, materialId, num, subtopic, topic: label, id: paper + '-' + num })
  const index = [
    make('a', 'text', 7), make('b', 'text', 11), make('a', 'text', 1, '增长'),
    make('a', 'text', 2, '其他', '数量关系'), make('a', 'short', 9), make('a', '', 10),
  ]
  const source = { index, isTest: () => true, paperOf: () => ({}) }
  const rows = topicSubsets(source, { topic })
  assert.equal(rows[0].total, 4)
  assert.equal(rows[0].totalMaterials, 2)
  assert.equal(rows.find(row => row.name === '增长').count, 1)
  const draw = (filters) => drawTopic(source, { topic, ...filters }, 5, items => items).map(q => q.id)
  assert.deepEqual(draw({ subtopic: '增长' }), ['a-1'])
  assert.deepEqual(draw({ materialCount: 1 }), ['a-1', 'a-2', 'a-7'])
  assert.deepEqual(draw({ materialCount: 6 }), ['a-1', 'a-2', 'a-7', 'a-9'])
})

check('资料分析综合练习保留整篇，题型与考点只抽命中题，续答与题数一致', (bank) => {
  const study = openStudy(bank, ':memory:')
  const topic = '资料分析'
  try {
    const scope = { mode: 'topic', topic, materialCount: 30 }
    for (const [region, year, sizes] of [['广西', 2026, [6, 6, 6]], ['海南', 2026, [4, 5, 5]], ['上海', 2025, [5, 5]]]) {
      const filters = { ...scope, region, year }
      const [row] = study.subsets(filters)
      const run = study.start(filters)
      assert.equal(row.totalMaterials, sizes.length)
      assert.equal(row.total, run.questions.length)
      assert.deepEqual(study.session(run.id).ids, run.ids)
      const groups = Object.values(Object.groupBy(run.questions, q => q.materialId))
      assert.deepEqual(groups.map(g => g.length).sort(), sizes)
      assert.deepEqual(groups.flat().map(q => q.id), run.ids)
      for (const group of groups) {
        const first = group[0]
        const original = bank.index.filter(q => q.paper === first.paper && q.materialId === first.materialId)
        assert.deepEqual(group.map(q => q.id), original.map(q => q.id))
        assert(group.every(q => q.material && q.material === first.material && !q.answer && !q.analysis))
      }
    }
    const filters = { mode: 'topic', topic, count: 100, region: '重庆', year: '近三年' }
    const rows = study.subsets(filters)
    const latest = Math.max(...bank.papers.filter(p => p.region === '重庆' && p.subject === '行测').map(p => p.year))
    for (const row of rows) {
      for (const option of [row, ...row.skills || []]) {
        const run = study.start({ ...filters, subtopic: option.name })
        assert.equal(run.questions.length, option.count)
        const groups = Object.values(Object.groupBy(run.questions, q => q.materialId))
        assert(!('materials' in option))
        assert.deepEqual(groups.flat().map(q => q.id), run.ids)
        for (const group of groups) {
          assert(group.every(q => q.material && (q.subtopic === option.name || q.skill === option.name)))
          assert(group.every((q, i) => !i || q.num > group[i - 1].num))
          assert(group.every(q => bank.paperOf(q).year >= latest - 2 && bank.paperOf(q).year <= latest))
        }
      }
    }
    const selected = { ...filters, year: '2026,2024', count: 5 }
    const [summary] = study.subsets(selected)
    assert.deepEqual([summary.totalMaterials, summary.total], [10, 50])
    const targeted = study.start({ ...selected, subtopic: '增长量计算' })
    assert.equal(targeted.questions.length, 3)
    assert.deepEqual(targeted.questions.map(q => bank.paperOf(q).year).sort(), [2024, 2026, 2026])
    assert(targeted.questions.every(q => q.skill === '增长量计算' && q.material))
    assert.deepEqual(study.session(targeted.id).ids, targeted.ids)
    const capped = study.start({ ...selected, subtopic: '增长' })
    assert.equal(capped.questions.length, 5)
    assert(capped.questions.every(q => q.subtopic === '增长' && q.material))
    assert.throws(() => study.start({ ...scope, materialCount: 0 }), /篇材料/)
    const legacy = study.start({ mode: 'topic', topic, region: '广西', year: 2026, count: 5 })
    assert.equal(legacy.questions.length, 6)
  } finally {
    study.close()
  }
})

test('近年按地区和行测最新年计算，不因缺卷补入更早年份', () => {
  const papers = [2027, 2024, 2022, 2020, 2019, 2028].map((year, i) =>
    ({ year, subject: i === 5 ? '申论' : '行测', region: i ? '重庆' : '浙江' }))
  const source = { papers, index: papers, paperOf: p => p, isTest: p => p.subject === '行测' }
  const years = year => topicPool(source, { region: '重庆', year }).map(p => p.year)
  assert.deepEqual(years('近三年'), [2024, 2022])
  assert.deepEqual(years('近五年'), [2024, 2022, 2020])
  assert.deepEqual(years('2019'), [2019])
  assert.deepEqual(years('2024,2020'), [2024, 2020])
  assert.deepEqual(years(''), [2024, 2022, 2020, 2019])
  assert.equal(matchesYear(2025, '近三年', 2024), false)
})

test('具体年份可多选，快捷范围互斥，取消最后一个年份回到全部', () => {
  const multi = toggleYear(toggleYear('近三年', '2024'), '2026')
  assert.equal(multi, '2026,2024')
  assert.equal(toggleYear(multi, '近五年'), '近五年')
  assert.equal(toggleYear('近五年', '近三年'), '近三年')
  assert.equal(toggleYear(multi, ''), '')
  assert.equal(toggleYear(multi, '2026'), '2024')
  assert.equal(toggleYear('2024', '2024'), '')
})

check('原题、标签、抽题、判分和续答一致，选择题型仍可练习所有子类', (bank) => {
  const study = openStudy(bank, ':memory:')
  try {
    const cases = [
      ['7525984-16070156', '五年规划'], ['7525984-16069951', '唯物辩证法'],
      ['7525984-16070166', '物理原理'], ['7525984-16069971', '医学与健康'],
      ['173524-4928034', '削弱论证'], ['113355-3523381', '立体组合与旋转'],
      ['181570-5101840', '标题选择'], ['7525984-16070168', '概率问题'],
      ['7525984-16070162', '排列组合'], ['7525984-16070229', '增长量计算'],
      ['7525984-16070255', '年均增长量'], ['7525984-16070259', '综合判断'],
    ]
    for (const [id, name] of cases)
      if (bank.byId.has(id)) assert.equal(practiceQuestion(bank, id).skill, name, id)
    const mock = study.start({ mode: 'mock', minutes: 60, count: 10 })
    assert(mock.questions.every(q => !q.skill && !q.answer && !q.analysis))
    const scope = { topic: '数量关系', region: '重庆' }
    const counts = study.subsets(scope)
    assert(!counts.some(s => s.name === '数学运算'))
    assert(counts.length >= 15)
    for (const name of ['工程问题', '行程问题', '几何问题', '概率问题', '数字推理']) {
      const available = counts.find(s => s.name === name).count
      const run = study.start({ mode: 'topic', count: 50, ...scope, subtopic: name })
      assert.equal(run.questions.length, Math.min(50, available))
      assert(run.questions.every(q => q.skill === name && q.topic === scope.topic))
      assert.equal(study.update({ id: run.id, pos: 0, choice: 'A', lock: true }).question.skill, name)
      assert.equal(study.session(run.id).questions[0].skill, name)
    }
    const language = { mode: 'topic', topic: '言语理解与表达', count: 10 }
    const broad = study.start({ ...language, subtopic: '片段阅读' })
    assert(broad.questions.every(q => q.subtopic === '片段阅读' && q.skill))
    const narrow = study.start({ ...language, subtopic: '标题选择' })
    assert(narrow.questions.every(q => q.subtopic === '片段阅读' && q.skill === '标题选择'))
    assert.deepEqual(study.subsets({ ...scope, year: 1900 }), [])
    assert.throws(() => study.start({ ...language, subtopic: '增长量计算' }), /暂无可练题目/)
  } finally {
    study.close()
  }
})

test('未收录的新卷和独立练习保留原始分类，不与真题混用', () => {
  const topic = '数量关系'
  const index = [{ id: 'local', qid: 'local', topic, subtopic: '基础练习' }]
  const source = { index, getQ: () => index[0], isTest: () => true, paperOf: () => ({}) }
  assert.deepEqual(topicSubsets(source, { topic }), [{ name: '基础练习', count: 1, total: 1 }])
  assert.equal(practiceQuestion(source, 'local'), index[0])
})
