import catalogue from './topic-skills.json' with { type: 'json' }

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

export function topicPool({ index, paperOf, isTest }, { topic, subtopic, region, year }) {
  const selectedYear = year ? Number(year) : 0
  return index.filter((question) => {
    if (!isTest(question) || (topic && question.topic !== topic)) return false
    if (subtopic) {
      const label = classification(question)
      if (subtopic !== groupName(question, label) && subtopic !== label?.skill) return false
    }
    const paper = paperOf(question)
    return (!region || paper.region === region) && (!year || paper.year === selectedYear)
  })
}

export function topicSubsets(source, { topic, region, year }) {
  if (!topic) return []
  const all = new Set()
  const groups = new Map()
  for (const question of topicPool(source, { topic, region, year })) {
    const id = topicQuestionKey(question)
    all.add(id)
    const label = classification(question)
    // Maths has one overwhelmingly broad parent. Show its concrete skills directly.
    const name = (topic === '数量关系' && label?.skill) || groupName(question, label)
    if (!groups.has(name)) groups.set(name, { ids: new Set(), children: new Map() })
    const { ids, children } = groups.get(name)
    ids.add(id)
    if (label && name !== label.skill) {
      if (!children.has(label.skill)) children.set(label.skill, new Set())
      children.get(label.skill).add(id)
    }
  }
  const mostFirst = (a, b) => b.count - a.count || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
  return [...groups].map(([name, { ids, children }]) => {
    const row = { name, count: ids.size, total: all.size }
    if (children.size)
      row.skills = [...children].map(([name, set]) => ({ name, count: set.size })).sort(mostFirst)
    return row
  }).sort(mostFirst)
}

export function topicCounts(index, isTest) {
  const groups = new Map(topics.map((topic) => [topic, new Set()]))
  for (const question of index) {
    if (isTest(question)) groups.get(question.topic)?.add(topicQuestionKey(question))
  }
  return topics.map((topic) => ({ topic, count: groups.get(topic).size }))
}
