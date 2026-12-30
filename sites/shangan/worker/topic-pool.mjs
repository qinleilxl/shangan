import catalogue from './topic-skills.json' with { type: 'json' }
import { yearMatcher } from './years.mjs'

export const topics = ['政治理论', '常识判断', '言语理解与表达', '数量关系', '判断推理', '资料分析']

export function topicQuestionKey(question) {
  return question.topicDuplicateOf ?? question.id
}

export function uniqueQuestions(rows, key) {
  const seen = new Set()
  return rows.filter((row) => {
    const id = key(row)
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

// This index travels with the app, including the offline reader. Loading it
// requires neither an archive migration nor opening every paper to read its text.
const skills = new Map()
for (const [topic, group, skill, ids] of catalogue) {
  const label = { topic, group, skill }
  for (const id of ids) skills.set(id, label)
}

function classification(q) {
  const label = skills.get(q.qid) ?? skills.get(q.id)
  return label?.topic === q.topic ? label : undefined
}

export function practiceQuestion(source, id) {
  const q = source.getQ(id)
  const label = source.isTest(q) && classification(q)
  return label ? { ...q, subtopic: label.group, skill: label.skill } : q
}

const groupName = (q, label) => label?.group || q.subtopic || '其他考点'

function hasSkill(question, subtopic) {
  if (!subtopic) return true
  const label = classification(question)
  return subtopic === groupName(question, label) || subtopic === label?.skill
}

export function topicPool({ index, papers, paperOf, isTest }, { topic, subtopic, region, year }) {
  let latest = 0
  if (year && !Number(year)) {
    for (const p of papers) {
      if (p.subject === '行测' && (!region || p.region === region)) latest = Math.max(latest, p.year)
    }
  }
  const inYear = yearMatcher(year, latest)
  return index.filter((question) => {
    if (!isTest(question) || (topic && question.topic !== topic)) return false
    if (!hasSkill(question, subtopic)) return false
    const paper = paperOf(question)
    return (!region || paper.region === region) && inYear(paper.year)
  })
}

// Some papers label individual questions in the same passage as another topic.
// In comprehensive practice keep the complete original, including these siblings.
function materialGroups(source, { region, year }) {
  const copies = new Map()
  for (const q of topicPool(source, { region, year })) {
    if (!q.materialId) continue
    const key = JSON.stringify([q.paper, q.materialId])
    if (!copies.has(key)) copies.set(key, [])
    copies.get(key).push(q)
  }
  const result = []
  const originals = new Map()
  for (const questions of copies.values()) {
    if (!questions.some((q) => q.topic === '资料分析')) continue
    questions.sort((a, b) => a.num - b.num)
    // Identical question keys include the material text. This also catches
    // copies given different IDs by different papers in the same archive.
    const keys = questions.map(topicQuestionKey)
    const id = keys.map((key) => originals.get(key)).find(Boolean) ?? questions[0].materialId
    for (const key of keys) originals.set(key, id)
    result.push({ id, questions })
  }
  // Prefer the most complete matching paper when the same passage recurs.
  return uniqueQuestions(result.sort((a, b) => b.questions.length - a.questions.length), group => group.id)
}

export function drawTopic(source, filters, limit, shuffle) {
  if (filters.topic !== '资料分析' || filters.subtopic) {
    const drawn = shuffle(uniqueQuestions(topicPool(source, filters), topicQuestionKey)).slice(0, limit)
    if (filters.topic !== '资料分析') return drawn
    // Sample questions first so other skills cannot use up the requested quota.
    // Only put the sampled questions together, in their original reading order.
    const pages = new Map()
    for (const q of drawn) {
      const key = JSON.stringify([q.paper, q.materialId || q.id])
      if (!pages.has(key)) pages.set(key, [])
      pages.get(key).push(q)
    }
    return [...pages.values()].flatMap(page => page.sort((a, b) => a.num - b.num))
  }
  const groups = shuffle(materialGroups(source, filters))
  if (filters.materialCount != null) {
    return groups.slice(0, filters.materialCount).flatMap((group) => group.questions)
  }
  // Older clients specify a question target. Finish the last passage even
  // when its actual length takes the session past that target.
  const rows = []
  for (const group of groups) {
    rows.push(...group.questions)
    if (!filters.count || rows.length >= limit) break
  }
  return rows
}

export function topicSubsets(source, { topic, region, year }) {
  if (!topic) return []
  const all = uniqueQuestions(topicPool(source, { topic, region, year }), topicQuestionKey)
  const groups = new Map()
  for (const q of all) {
    const label = classification(q)
    // Maths has one overwhelmingly broad parent. Show its concrete skills directly.
    const name = (topic === '数量关系' && label?.skill) || groupName(q, label)
    if (!groups.has(name)) groups.set(name, { count: 0, children: new Map() })
    const group = groups.get(name)
    group.count++
    if (label && name !== label.skill) {
      group.children.set(label.skill, (group.children.get(label.skill) || 0) + 1)
    }
  }
  // Only the unfiltered choice is drawn by passage. Its total can include
  // siblings with another module label, so don't infer it by summing skills.
  const totals = { total: all.length }
  if (topic === '资料分析') {
    const passages = materialGroups(source, { region, year })
    totals.totalMaterials = passages.length
    totals.total = passages.reduce((n, page) => n + page.questions.length, 0)
  }
  const mostFirst = (a, b) => b.count - a.count || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
  return [...groups]
    .map(([name, { count, children }]) => {
      const row = { name, count, ...totals }
      if (children.size) row.skills = [...children].map(([name, count]) => ({ name, count })).sort(mostFirst)
      return row
    })
    .sort(mostFirst)
}

export function topicCounts(index, isTest) {
  const groups = new Map(topics.map((topic) => [topic, new Set()]))
  for (const question of index) {
    if (isTest(question)) groups.get(question.topic)?.add(topicQuestionKey(question))
  }
  return topics.map((topic) => ({ topic, count: groups.get(topic).size }))
}
