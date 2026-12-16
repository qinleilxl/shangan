import type { Session, Question } from '../../sites/shangan/web/src/shared'

export const solved: Question[] = [
  {
    id: 'sample-logic',
    title: '手写试练 · 条件推理',
    topic: '判断推理',
    kind: 'single',
    stem: '学习小组规定，交了读书报告的同学都能领取书签。小渝领到了书签。只根据这条规定，下面哪项一定成立？',
    options: [
      '小渝一定交了读书报告',
      '小渝一定没交读书报告',
      '不能确定小渝是否交了读书报告',
      '领到书签的同学都交了读书报告',
    ],
    originalNum: 1,
    material: '',
    subtopic: '逻辑判断',
    answer: 'C',
    analysis:
      '规定只说交报告的人能领书签，没有说别人不能领。例如，负责签到的同学也可能领到书签。看到结果就想倒推唯一原因，这一步叫“肯后”，线索还不够。',
    guide: {
      conditional: true,
      steps: [
        '圈出规则的方向。交报告 → 能领书签。',
        '现在只知道小渝领到了书签。还有其他领取途径吗？题目没有排除。',
      ],
      terms: [],
    },
  },
  {
    id: 'sample-growth',
    title: '手写试练 · 资料分析',
    topic: '资料分析',
    kind: 'single',
    stem: '去年春季，图书馆借出了 800 本书。今年春季借出 1,000 本。今年春季的借阅量同比增长了多少？',
    options: ['15%', '20%', '25%', '30%'],
    originalNum: 2,
    material: '',
    subtopic: '增长率',
    answer: 'C',
    analysis: '同比就是与上年同一时期比较。先减出多借了 200 本，再用 200 除以去年的 800，得到 25%。',
  },
]
solved.forEach((q, i) => {
  const phrase = i ? '再用 200 除以去年的 800，得到 25%' : '看到结果就想倒推唯一原因'
  const n = q.analysis!.indexOf(phrase)
  q.focus = { analysis: [[n, n + phrase.length]], reference: [] }
})
export function sample(): Session {
  const now = Date.now()
  return {
    id: 'pencil-practice',
    title: '手写体验 · 原创练习',
    mode: 'sample',
    started: now,
    serverNow: now,
    ended: null,
    pos: 0,
    minutes: 0,
    deadline: null,
    answered: 0,
    count: 2,
    correct: 0,
    objective: 2,
    essay: false,
    answers: {},
    marks: {},
    locked: {},
    stars: [],
    questions: solved.map(({ answer, analysis, guide, focus, ...q }) => q),
  }
}
