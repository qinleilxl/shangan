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

export function topicPool({ index, paperOf, isTest }, { topic, subtopic, region, year }) {
  const selectedYear = year ? Number(year) : 0
  return index.filter((question) => {
    if (!isTest(question) || (topic && question.topic !== topic) || (subtopic && question.subtopic !== subtopic))
      return false
    const paper = paperOf(question)
    return (!region || paper.region === region) && (!year || paper.year === selectedYear)
  })
}

export function topicSubsets(source, { topic, region, year }) {
  if (!topic) return []
  const all = new Set()
  const byName = new Map()
  for (const question of topicPool(source, { topic, region, year })) {
    const id = topicQuestionKey(question)
    all.add(id)
    if (!byName.has(question.subtopic)) byName.set(question.subtopic, new Set())
    byName.get(question.subtopic).add(id)
  }
  // The same content can be classified under two subtopics.
  return [...byName].map(([name, ids]) => ({ name, count: ids.size, total: all.size }))
    .sort((a, b) => b.count - a.count)
}

export function topicCounts(index, isTest) {
  const groups = new Map(topics.map((topic) => [topic, new Set()]))
  for (const question of index) {
    if (isTest(question)) groups.get(question.topic)?.add(topicQuestionKey(question))
  }
  return topics.map((topic) => ({ topic, count: groups.get(topic).size }))
}
