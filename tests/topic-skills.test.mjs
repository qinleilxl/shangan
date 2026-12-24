import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { openBank, openStudy } from '../lib/study.mjs'
import { unpackCatalogue } from '../sites/shangan/worker/bank.js'
import { practiceQuestion, topicPool, topicQuestionKey, topicSubsets, topics } from '../sites/shangan/worker/topic-pool.mjs'

const sql = existsSync('data/bank.db') ? openBank('data/bank.db') : null
const check = (name, fn) => test(name, { skip: !sql && '需要先导入本地题库' }, () => fn(sql))
test.after(() => sql?.bank.close())

check('六模块的细分考点覆盖原题，重复题跨卷归类一致，筛选数与出题池相符', (bank) => {
  const catalogue = 'data/site-seed/bank/index.gz'
  const pack = existsSync(catalogue) && unpackCatalogue(JSON.parse(gunzipSync(readFileSync(catalogue))))
  for (const topic of topics) {
    const all = topicPool(bank, { topic })
    const expected = new Set(all.map(topicQuestionKey))
    const groups = topicSubsets(bank, { topic })
    const seen = new Set()
    const names = new Set()
    assert.equal(groups[0].total, expected.size)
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
    if (pack) {
      for (const scope of [{ topic }, { topic, region: '重庆' }, { topic, year: 2026 }, { topic, region: '浙江', year: 2017 }])
        assert.deepEqual(topicSubsets(pack, scope), topicSubsets(bank, scope))
    }
  }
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
