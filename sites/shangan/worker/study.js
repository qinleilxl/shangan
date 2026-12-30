import { drawTopic, practiceQuestion, topicPool, topicQuestionKey, topicSubsets, topics, uniqueQuestions } from './topic-pool.mjs'
import {
  advanceClock,
  checkAbandon,
  hasProgress,
  initialClock,
  publicSession,
  recoverClock,
  snapshot,
} from './exam-clock.mjs'
import { findMethod } from './methods.mjs'
import { explain } from './guidance.mjs'
const day = (t) => new Date(t + 8 * 3600000).toISOString().slice(0, 10)
export { topics }
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
export function requireThat(ok, message) {
  if (!ok) throw Object.assign(new Error(message), { status: 400 })
}
export function createStudy(source, state, change, now = Date.now, hasInk = async () => false) {
  const { bank, papers, byPaper, index, byId, paperOf, isTest, countByTopic } = source
  const getQ = (id) => practiceQuestion(source, id)
  const pref = (k) => state.prefs[k]
  const listStars = () => state.stars
  function listWrong() {
    const recent = new Map()
    for (const g of state.grades) {
      const prev = recent.get(g.question)
      if (!prev || prev.at <= g.at) recent.set(g.question, g)
    }
    return [...recent.values()]
      .filter((g) => g.correct === 0 && byId.has(g.question))
      .sort((a, b) => b.at - a.at)
      .map((g) => g.question)
  }
  function save(s) {
    s.modified = now()
    state.sessions[s.id] = s
    change()
  }
  function record(s, id, t) {
    const q = getQ(id)
    const correct = q.kind === 'essay' ? null : Number(q.answer === s.answers[id])
    state.grades.push({ session: s.id, question: id, correct, at: t })
  }
  async function finish(s, time, auto = false) {
    if (s.ended) return s
    const graded = new Set(state.grades.filter((g) => g.session === s.id).map((g) => g.question))
    const answered = s.ids.filter((id) => s.answers[id]?.trim() && !graded.has(id))
    await source.prefetch(answered)
    s.ended = time
    if (auto) s.autoFinished = true
    delete s.clock
    for (const id of answered) record(s, id, time)
    s.correct = state.grades.filter((g) => g.session === s.id && g.correct === 1).length
    save(s)
    return s
  }
  // Older guest sessions may predate the question cache. Keep them for the
  // next reconnect or import without blocking offline practice or grading them.
  const missingLocally = s => (source.kind === 'cache' || source.kind === 'pack') && s.ids.some(id => !byId.has(id))
  async function expire() {
    const time = now()
    for (const s of Object.values(state.sessions)) {
      if (missingLocally(s)) continue
      if (recoverClock(s, time)) change()
      if (!s.ended && s.deadline && s.deadline <= time) await finish(s, s.deadline, true)
    }
  }
  async function read(id) {
    requireThat(typeof id === 'string' && Object.hasOwn(state.sessions, id), '没有这条练习记录')
    const s = state.sessions[id]
    const time = now()
    if (recoverClock(s, time)) change()
    if (!s.ended && s.deadline && s.deadline <= time) await finish(s, s.deadline, true)
    return s
  }
  function reveal(s, id) {
    return Boolean(s.ended || (!s.minutes && s.locked[id]))
  }
  async function view(s) {
    await source.prefetch(s.ids)
    const questions = s.ids.map((id) => {
      const q = getQ(id)
      if (reveal(s, id)) return explain(q, s.answers[id], s.method)
      delete q.answer
      delete q.analysis
      // A specific skill can give away the pattern in a mock or a past paper.
      if (s.mode !== 'topic') delete q.skill
      return q
    })
    return { ...publicSession(s, now()), questions, stars: listStars() }
  }
  async function home() {
    await expire()
    const today = day(now())
    const days = {},
      done = {},
      recent = []
    let total = 0,
      correct = 0,
      graded = 0
    for (const g of state.grades) {
      const d = day(g.at)
      const stats = (days[d] ??= { n: 0, graded: 0, right: 0 })
      stats.n++
      total++
      const q = byId.get(g.question)
      if (q && isTest(q)) (done[q.topic] ??= new Set()).add(topicQuestionKey(q))
      if (g.correct !== null) {
        stats.graded++
        stats.right += g.correct
        graded++
        correct += g.correct
      }
    }
    const sorted = Object.values(state.sessions).sort(
      (a, b) => Number(!!a.ended) - Number(!!b.ended) || b.modified - a.modified,
    )
    for (const row of sorted) {
      if (missingLocally(row)) continue
      const { ids, answers, marks, locked, ...s } = publicSession(row, now())
      if (row.minutes && (!row.ended || row.autoFinished) && !hasProgress(row)) {
        if (!(await hasInk(row.id))) continue
        s.hasInk = true
      }
      recent.push({
        ...s,
        count: ids.length,
        answered: Object.values(answers).filter((a) => a.trim()).length,
        modified: row.modified,
      })
    }
    let streak = 0
    for (let t = now() - (days[today] ? 0 : 86400000); days[day(t)]; t -= 86400000) streak++
    return {
      today,
      serverNow: now(),
      days,
      total,
      correct,
      graded,
      streak,
      goal: Number(pref('goal')) || 20,
      region: pref('region') || '重庆',
      recent,
      stars: listStars(),
      wrong: listWrong(),
      topics: countByTopic.map((c) => ({ ...c, done: done[c.topic]?.size || 0 })),
    }
  }
  async function start(input) {
    const { mode, paper, topic, region, subtopic } = input
    const daily = mode === 'daily'
    if (daily) {
      const existing = (await home()).recent.find(
        (s) => s.mode === 'daily' && day(s.started) === day(now()) && !s.ended,
      )
      if (existing) return view(await read(existing.id))
    }
    const p = byPaper.get(paper)
    let title,
      rows,
      limit = Number(input.count) || 10
    requireThat([5, 10, 15, 20, 30, 50, 60, 100, 120, 135].includes(limit), '请选择可用题量')
    if (mode === 'paper') {
      requireThat(p, '未找到试卷')
      rows = index.filter((q) => q.paper === paper)
      title = p.title
    } else if (mode === 'method') {
      const lesson = findMethod(input.method)
      requireThat(lesson, '找不到这个解题方法')
      rows = lesson.questions.map(({ id }) => byId.get(id))
      requireThat(rows.every(Boolean), '配套真题未完整载入')
      if (input.quick === true) {
        requireThat(!input.minutes, '逐题练习不计时')
        const pos = rows.findIndex(q => q.id === input.question)
        requireThat(input.question == null || pos >= 0, '这道题不属于当前方法')
        const pending = Object.values(state.sessions).filter(s => !s.ended && s.method === lesson.id)
          .sort((a, b) => b.started - a.started)
        const existing = pending.find(run => run.quick && !run.minutes && run.ids.length === rows.length &&
          run.ids.every((id, i) => id === rows[i].id))
        if (existing) {
          if (pos >= 0) { existing.pos = pos; save(existing) }
          return view(existing)
        }
      }
      title = lesson.title + ' · 真题练习'
    } else if (mode === 'wrong' || mode === 'stars' || mode === 'review') {
      const allowed = mode === 'wrong' ? listWrong() : mode === 'stars' ? listStars() : input.ids
      requireThat(Array.isArray(allowed), '请先选题')
      rows = allowed.map((id) => byId.get(id)).filter((q) => q && (!topic || topic === q.topic))
      if (input.ids) rows = rows.filter((q) => input.ids.includes(q.id))
      rows = Array.from(new Set(rows)).slice(0, 150)
      title = { wrong: '错题重练', stars: '收藏练习', review: '真题练习' }[mode]
    } else {
      requireThat(['daily', 'topic', 'mock'].includes(mode), '无效的练习方式')
      if (mode === 'topic') {
        if (topic === '资料分析' && !subtopic && input.materialCount != null) {
          const n = input.materialCount
          requireThat(Number.isInteger(n) && n >= 1 && n <= 30, '请选择 1 至 30 篇材料')
        }
        rows = drawTopic(source, input, limit, shuffle)
        requireThat(rows.length > 0, topic === '资料分析' && !subtopic
          ? '当前范围暂无可练材料，请调整筛选条件'
          : '当前范围暂无可练题目，请调整地区或年份')
        title = (subtopic || topic || '行测综合') + (input.minutes ? '专项测试' : '专项练习')
      } else {
        let pool = topicPool(source, input)
        if (daily) {
          limit = 10
          const selected = pref('region') || '重庆'
          const local = pool.filter((q) => paperOf(q).region === selected)
          const recent = local.filter((q) => paperOf(q).year >= 2022)
          if (local.length >= limit) pool = recent.length >= limit ? recent : local
        }
        const unique = uniqueQuestions(shuffle(pool), (q) => q.qid || q.id)
        requireThat(unique.length > 0, '当前范围暂无可练题目，请调整地区或年份')
        const weights = [15, 10, 30, 10, 35, 20]
        rows = []
        let cumulative = 0
        topics.forEach((name, i) => {
          cumulative += weights[i]
          const size = Math.round((cumulative * limit) / 120) - rows.length
          const candidates = unique.filter((q) => q.topic === name)
          // Keep questions sharing the same source material next to one another.
          if (name === '资料分析') {
            const groups = new Map()
            for (const q of candidates) {
              const key = q.materialId || q.id
              if (!groups.has(key)) groups.set(key, [])
              groups.get(key).push(q)
            }
            candidates.splice(
              0,
              candidates.length,
              ...[...groups.values()].flatMap((g) => g.sort((a, b) => a.num - b.num)),
            )
          }
          rows.push(...candidates.slice(0, size))
        })
        if (rows.length < limit)
          rows.push(...unique.filter((q) => !rows.includes(q)).slice(0, limit - rows.length))
        title = daily ? '每日一练' : (region || '全国') + '行测模拟考试'
      }
    }
    requireThat(rows.length, '这个范围还没有题目')
    const minutes = Number(input.minutes || 0)
    requireThat(
      Number.isInteger(minutes) && minutes >= 0 && minutes <= 300 && (mode !== 'mock' || minutes > 0),
      '请设置 1 至 300 分钟的考试时长',
    )
    const t = now()
    const s = {
      id: crypto.randomUUID(),
      mode,
      title,
      paper: p?.id,
      ...(mode === 'method' ? { method: input.method, ...(input.quick === true ? { quick: true } : {}) } : {}),
      ids: rows.map((q) => q.id),
      started: t,
      ...initialClock(minutes, input.timing, t),
      minutes,
      answers: {},
      marks: {},
      locked: {},
      pos: mode === 'method' && input.quick && input.question ? rows.findIndex(q => q.id === input.question) : 0,
      objective: rows.filter((q) => q.kind !== 'essay').length,
      essay: rows.every((q) => q.kind === 'essay'),
      ended: null,
    }
    const result = await view(s)
    if (input.replaceId !== undefined) {
      const old = await read(input.replaceId)
      checkAbandon(old, s)
      delete state.sessions[old.id]
    }
    save(s)
    return result
  }
  async function clock(input) {
    const s = await read(input.id)
    const time = now()
    const result = advanceClock(s, input, time)
    if (result === 'discard' && !(await hasInk(s.id))) {
      delete state.sessions[s.id]
      change()
    } else if (result !== 'ignored') save(s)
    return snapshot(s, time)
  }
  async function abandon({ id }) {
    const s = await read(id)
    checkAbandon(s)
    delete state.sessions[id]
    change()
    return { ok: true }
  }
  async function update(input) {
    const s = await read(input.id)
    if (s.ended) return { ended: s.ended }
    const { pos, choice, mark, lock } = input
    requireThat(Number.isInteger(pos) && pos >= 0 && pos < s.ids.length, '无效的题号')
    s.pos = pos
    const id = s.ids[pos]
    if (
      typeof input.base === 'string' &&
      ((choice !== undefined &&
        choice !== s.answers[id] &&
        (s.locked[id] || input.base !== (s.answers[id] || ''))) ||
        (lock && choice === undefined && input.base !== (s.answers[id] || '')))
    )
      throw Object.assign(new Error('这道题已在其他设备更新，请保留当前文字并刷新后核对。'), { status: 409 })
    if (choice !== undefined || lock || reveal(s, id)) await source.prefetch([id])
    if (mark !== undefined) s.marks[id] = Boolean(mark)
    if (choice !== undefined && !s.locked[id]) {
      const q = getQ(id)
      requireThat(typeof choice === 'string' && choice.length <= 10000, '作答过长')
      if (q.kind !== 'essay') {
        requireThat(
          (q.kind === 'multi' || choice.length <= 1) &&
            [...choice].every((c) => c >= 'A' && c.charCodeAt(0) - 65 < q.options.length) &&
            choice === [...new Set(choice)].sort().join(''),
          '无效的选项',
        )
      }
      s.answers[id] = choice
    }
    if (lock && !s.minutes && !s.locked[id]) {
      requireThat(s.answers[id]?.trim(), '请先作答')
      s.locked[id] = true
      record(s, id, now())
    }
    if (s.mode === 'method' && !s.minutes && lock && s.ids.every(key => s.locked[key])) await finish(s, now())
    else save(s)
    return { question: reveal(s, id) ? explain(getQ(id), s.answers[id], s.method) : null }
  }
  // Project just one graded question from the original attempt. Never start,
  // resume, submit or move a cursor while looking at a mistake.
  async function inkHistory({ question, attempt }, wrongOnly) {
    if (wrongOnly) requireThat(listWrong().includes(question), '这道题已不在错题本，请刷新列表。')
    requireThat(byId.has(question), '原题暂时无法读取。')
    const wrong = new Set(state.grades.filter(g => g.question === question && g.correct === 0).map(g => g.session))
    const attempts = Object.values(state.sessions)
      .filter(s => s.ids.includes(question) && reveal(s, question))
      .sort((a, b) => b.started - a.started)
      .map(s => ({
        id: s.id, title: s.title, started: s.started,
        number: s.ids.indexOf(question) + 1, wrong: wrong.has(s.id),
      }))
    const eligible = wrongOnly ? attempts.filter(item => item.wrong) : attempts
    requireThat(eligible.length, '未找到已批阅的原答卷，请从学习记录核对。')
    const requested = attempt && eligible.find(item => item.id === attempt)
    requireThat(!attempt || requested, '未找到这次作答。')
    // Check this question, not just the session. Keep the original order and
    // limit concurrent storage reads even for questions retried many times.
    const versions = []
    for (let i = 0; i < attempts.length; i += 5) {
      const batch = attempts.slice(i, i + 5)
      const present = await Promise.all(batch.map(item => hasInk(item.id, question)))
      versions.push(...batch.filter((_, index) => present[index]))
    }
    // A mistake is still readable without a drawing. Its answer and metadata
    // are independent of the list of saved drawings.
    const selected = wrongOnly
      ? requested || versions.find(item => item.wrong) || eligible[0]
      : versions.find(item => item.id === attempt) || versions[0]
    requireThat(selected, '这道题还没有保存的笔迹。')
    const s = state.sessions[selected.id]
    await source.prefetch([question])
    const choice = s.answers[question] ?? ''
    return {
      id: s.id, title: s.title, mode: 'inkHistory', started: s.started, ended: s.ended,
      pos: 0, serverNow: now(), questions: [explain(getQ(question), choice, s.method)],
      answers: { [question]: choice }, marks: {}, reviewAttempt: selected, reviewAttempts: versions,
    }
  }
  async function search(params) {
    const query = String(params.q || '')
      .trim()
      .slice(0, 80)
    const ids = params.list === 'wrong' ? listWrong() : params.list === 'stars' ? listStars() : null
    const skip = Math.max(0, Number(params.offset) || 0)
    let rows
    if (ids) {
      rows = ids
        .map((id) => byId.get(id))
        .filter((q) => q && (!params.topic || params.topic === q.topic))
        .map((q) => q.id)
    } else {
      requireThat(query.length, '输入题干关键词搜索')
      rows = await source.search(query)
    }
    await source.prefetch(rows.slice(skip, skip + 20))
    return {
      count: rows.length,
      rows: rows.slice(skip, skip + 20).map((id) => {
        const { stem, title, topic, originalNum } = getQ(id)
        return { id, stem, title, topic, originalNum }
      }),
    }
  }
  return {
    papers,
    home,
    start,
    clock,
    abandon,
    update,
    search,
    inkHistory,
    subsets: (filters) => topicSubsets(source, filters),
    session: async (id) => {
      const s = await read(id)
      const result = await view(s)
      if (s.minutes && !s.ended) result.hasInk = await hasInk(s.id)
      return result
    },
    finish: async (id) => view(await finish(await read(id), now())),
    star: ({ id, enabled }) => {
      requireThat(byId.has(id), '无效题目')
      state.stars = state.stars.filter((key) => key !== id)
      if (enabled) state.stars.unshift(id)
      change()
      return listStars()
    },
    prefs: ({ goal, region }) => {
      if (goal !== undefined)
        requireThat(Number.isInteger(goal) && goal > 0 && goal <= 1000, '目标应在 1 到 1000 之间')
      if (region !== undefined)
        requireThat(
          papers.some((p) => p.region === region && p.subject === '行测'),
          '无效地区',
        )
      if (goal !== undefined) state.prefs.goal = goal
      if (region !== undefined) state.prefs.region = region
      change()
      return home()
    },
  }
}
