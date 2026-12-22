// The catalogue endpoint exposes only paper references. Worked notes stay in the answer guide.
import methods from './method-catalogue.json' with { type: 'json' }

import { figureGuide, figureStages } from './figure-guides.mjs'
import { focusRanges, questionFocus } from './emphasis.mjs'

const byMethod = new Map(methods.map((lesson) => [lesson.id, lesson]))

export function findMethod(id) {
  return byMethod.get(id)
}

export function methodCatalogue({ byId, paperOf, kind }) {
  return methods.map(({ questions, ...lesson }) => ({
    ...lesson,
    questions: (kind === 'cache' && !questions.every(ref => byId.has(ref.id)) ? [] : questions).map(({ id, originalNum }) => {
      const q = byId.get(id)
      if (!q) throw Object.assign(new Error('配套真题未载入：' + id), { status: 503 })
      return { id, originalNum, title: paperOf(q).title }
    }),
  }))
}

// Each diagram follows the named method on this particular archived question.
const diagrams = {
  'growth-fraction': ['7525984-16070256', ['把增速化成分数', '画出今年的份数', '只取增加的那一份'], ['材料给出同比增长 12.4%，接近 12.5% = 1/8。', '把去年画成 8 格，今年就多出约 1 格。137.1 万小时是今年的总量，对应约 9 格。', '增长量约为 137.1 ÷ 9 ≈ 15.2 万小时，四个选项中最接近 15 万小时。']],
  'option-check': ['7525984-16070169', ['试 6 台 A', '改试 5 台 A', '检查处理量'], ['6A + 2B 花 92 万元，超预算', '5A + 3B 花 90 万元，刚好达标', '每月 1680 吨，满足要求']],
  'complement-count': ['7525984-16070165', ['全部选法', '减掉反例', '满足要求'], ['6 人选 3 人，共 20 种', 'A 校全是英语老师，共 4 种', '20 − 4 = 16 种']],
  'contradiction': ['4777527-13504432', ['小周与小郑', '剩下的小王', '确定名次'], ['两句话互相矛盾，必有一真', '唯一真话已用掉，他说的必是假话', '“我不会是亚军”为假，所以他是亚军']],
  'turn-main-idea': ['90530-2402007', ['找到转折', '读到末句', '筛选主旨'], ['“但是”之后出现港口协同问题', '末句提出协同建设、资源整合', '正确选项应当同时保留这两项对策']],
  'parallel-summary': ['4777527-13504433', ['前半段', '后半段', '合在一起'], ['哪些东西属于典籍版本资源', '这些资源有哪些文化价值', '主旨要兼顾资源范畴与文化价值']],
}

// Keep each original formula or figure attached to the surrounding sentence.
function reasoningGroups(html) {
  if (/<(?!\/?(?:p|img|br)\b)[a-z/]/i.test(html)) return [html]
  const sentences = []
  let sentence = ''
  for (const part of html.replace(/<\/p>/gi, ' ').replace(/<p(?:\s[^>]*)?>/gi, '').match(/<[^>]+>|[^<]+/g) || []) {
    if (part.startsWith('<')) { sentence += part; continue }
    // Keep punctuation on the left without a lookbehind (unavailable in iPadOS 16.0–16.3).
    for (const chunk of part.match(/[^。！？；]+[。！？；]?|[。！？；]/gu) || []) {
      sentence += chunk
      if (/[。！？；]$/.test(chunk)) { sentences.push(sentence); sentence = '' }
    }
  }
  if (sentence.trim()) sentences.push(sentence)
  const size = Math.ceil(sentences.length / 3)
  const groups = []
  for (let i = 0; i < sentences.length; i += size) groups.push(sentences.slice(i, i + size).join(''))
  return groups
}

// Only quote signals that appear verbatim in the displayed stem or material.
function questionSignals(question, explanation) {
  const candidates = new Set()
  const text = explanation.replace(/<[^>]*>/g, '')
  for (const match of text.matchAll(/[“「]([^”」]{2,30})[”」]|\d+(?:\.\d+)?(?:[%％]|万小时|亿元|万元|万吨|吨|小时|公里|人|台|倍)|但是|然而|至少|同比|环比|不低于|不超过|只有|如果/g)) {
    candidates.add(match[1] || match[0])
  }
  const sources = [['题干', question.stem], ['材料', question.material || '']]
  const found = []
  for (const phrase of candidates) {
    for (const [label, source] of sources) {
      const node = [...source.matchAll(/<[^>]*>|[^<]+/g)].find(m => !m[0].startsWith('<') && m[0].includes(phrase))
      if (!node) continue
      const start = node.index + node[0].indexOf(phrase)
      if (!found.some(s => s.label === label && start < s.range[1] && s.range[0] < start + phrase.length))
        found.push({ label, text: phrase, range: [start, start + phrase.length] })
      break
    }
    if (found.length === 3) break
  }
  return found
}

export async function methodExample(source, id) {
  const lesson = findMethod(id)
  if (!lesson) throw Object.assign(new Error('找不到这个解题方法'), { status: 404 })
  const guide = figureGuide(id)
  const ref = guide ? lesson.questions.find(question => question.id === guide.question) : lesson.questions[0]
  if (!ref) throw new Error('图解缺少配套真题：' + id)
  await source.prefetch?.([ref.id])
  const q = source.getQ(ref.id)
  const diagram = diagrams[lesson.id]
  const paragraphs = q.analysis.match(/<p(?:\s[^>]*)?>[\s\S]*?<\/p>/gi) || []
  const evidence = paragraphs[ref.paragraph] || (ref.application ? '' : q.analysis)
  const illustrated = diagram?.[0] === q.id
  const groups = illustrated ? [] : reasoningGroups(ref.application || evidence)
  const stages = guide ? figureStages(guide) : illustrated
    ? diagram[1].map((title, i) => ({ title, html: diagram[2][i] }))
    : groups.map((html, i) => ({
        title: groups.length === 1 ? '对照原题推导' : i === 0 ? '找到突破口' : i === groups.length - 1 ? '推得结果' : '展开推导', html
      }))
  return {
    question: { ...q, focus: questionFocus(q) },
    cue: lesson.steps[0],
    signals: questionSignals(q, ref.application || evidence),
    stages: stages.map(stage => ({ ...stage, focus: focusRanges(stage.html, q.answer, 1) })),
    evidenceFocus: focusRanges(evidence, q.answer),
    parts: q.id === '7525984-16070256' && ['growth-fraction', 'g20'].includes(id)
      ? { base: 8, gain: 1, caption: '基期约 8 份，增长约 1 份，现期合计约 9 份。' } : null,
    application: ref.application || '',
    evidence,
    diagram: diagram?.[0] === q.id ? diagram[1].map((label, i) => ({ label, text: diagram[2][i] })) : [],
  }
}
