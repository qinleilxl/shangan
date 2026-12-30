import { drawTopic, practiceQuestion, topicPool, topicQuestionKey, topicSubsets, topics, uniqueQuestions } from '../sites/shangan/worker/topic-pool.mjs'
import {
  advanceClock,
  checkAbandon,
  hasProgress,
  initialClock,
  publicSession,
  recoverClock,
  snapshot,
} from './exam-clock.mjs'
import { findMethod, methodCatalogue, methodExample } from './methods.mjs'
import { explain } from './guidance.mjs'
import { checkInkTarget, requireInkQuestion, requireInkWrite, validateInk } from './ink.mjs'
import { randomUUID } from 'node:crypto'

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
export function createStudy(source, db, now = Date.now, ownsBank = false) {
  const { bank, papers, byPaper, index, byId, paperOf, isTest, countByTopic } = source
  const getQ = (id) => practiceQuestion(source, id)
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, state TEXT NOT NULL, ended INTEGER, modified INTEGER);
    CREATE TABLE IF NOT EXISTS question_ink(
      session TEXT NOT NULL, question TEXT NOT NULL, revision TEXT NOT NULL, strokes TEXT NOT NULL,
      PRIMARY KEY(session,question)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS stars(id TEXT PRIMARY KEY, at INTEGER);
    CREATE TABLE IF NOT EXISTS grades(session TEXT, question TEXT, correct INTEGER, at INTEGER, PRIMARY KEY(session, question));
    CREATE INDEX IF NOT EXISTS grade_time ON grades(at);
    CREATE TABLE IF NOT EXISTS prefs(key TEXT PRIMARY KEY, v TEXT);`)
  const pref = (k) => db.prepare('SELECT v FROM prefs WHERE key=?').get(k)?.v
  function listStars() {
    return db
      .prepare('SELECT id FROM stars ORDER BY at DESC')
      .all()
      .map((s) => s.id)
  }
  function listWrong() {
    return db
      .prepare(
        `SELECT question FROM (SELECT question,correct,row_number() OVER(PARTITION BY question ORDER BY at DESC,rowid DESC) AS pos FROM grades) WHERE pos=1 AND correct=0`,
      )
      .all()
      .map((r) => r.question)
      .filter((id) => byId.has(id))
  }
  function save(s) {
    db.prepare('INSERT OR REPLACE INTO sessions VALUES(?,?,?,?)').run(
      s.id,
      JSON.stringify(s),
      s.ended || null,
      now(),
    )
  }
  function record(s, id, t) {
    const q = getQ(id)
    const correct = q.kind === 'essay' ? null : Number(q.answer === s.answers[id])
    db.prepare('INSERT OR IGNORE INTO grades VALUES(?,?,?,?)').run(s.id, id, correct, t)
  }
  function finish(s, time, auto = false) {
    if (s.ended) return s
    db.exec('BEGIN IMMEDIATE')
    try {
      s.ended = time
      if (auto) s.autoFinished = true
      delete s.clock
      s.ids.forEach((id) => {
        if (s.answers[id]?.trim()) record(s, id, time)
      })
      const correct = db.prepare('SELECT count(*) AS n FROM grades WHERE session=? AND correct=1').get(s.id).n
      s.correct = correct
      save(s)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    return s
  }
  function expire() {
    const t = now()
    for (const r of db.prepare('SELECT state FROM sessions WHERE ended IS NULL').all()) {
      const s = JSON.parse(r.state)
      if (recoverClock(s, t)) save(s)
      if (s.deadline && s.deadline <= t) finish(s, s.deadline, true)
    }
  }
  function read(id) {
    const r = db.prepare('SELECT state FROM sessions WHERE id=?').get(id)
    requireThat(r, '没有这条练习记录')
    const s = JSON.parse(r.state)
    const time = now()
    if (recoverClock(s, time)) save(s)
    if (!s.ended && s.deadline && s.deadline <= time) finish(s, s.deadline, true)
    if (s.minutes) s.hasInk = hasInk(s.id)
    return s
  }
  function hasInk(id) {
    return !!db.prepare("SELECT 1 FROM question_ink WHERE session=? AND strokes <> '[]' LIMIT 1").get(id)
  }
  function checkInkOwner(input) {
    checkInkTarget(input)
    const row = db.prepare('SELECT state FROM sessions WHERE id=?').get(input.id)
    requireInkQuestion(row && JSON.parse(row.state), input.question)
  }
  function getInk(input) {
    checkInkOwner(input)
    const row = db
      .prepare('SELECT revision, strokes FROM question_ink WHERE session=? AND question=?')
      .get(input.id, input.question)
    return row ? { revision: row.revision, strokes: JSON.parse(row.strokes) } : { revision: '', strokes: [] }
  }
  function saveInk(input) {
    checkInkOwner(input)
    const serialized = validateInk(input)
    const { id, question, strokes } = input
    if (!input.revision && !strokes.length) {
      requireInkWrite(!db.prepare('SELECT 1 FROM question_ink WHERE session=? AND question=?').get(id, question))
      return { revision: '', strokes }
    }
    // Do not delete a row on clear: a stale device must not resurrect a draft.
    const revision = randomUUID()
    const change = input.revision
      ? db
          .prepare(
            'UPDATE question_ink SET revision=?, strokes=? WHERE session=? AND question=? AND revision=?',
          )
          .run(revision, serialized, id, question, input.revision)
      : db
          .prepare(
            'INSERT INTO question_ink(session,question,revision,strokes) VALUES(?,?,?,?) ON CONFLICT DO NOTHING',
          )
          .run(id, question, revision, serialized)
    requireInkWrite(change.changes === 1)
    return { revision, strokes }
  }
  function reveal(s, id) {
    return Boolean(s.ended || (!s.minutes && s.locked[id]))
  }
  function view(s) {
    const questions = s.ids.map((id) => {
      const q = getQ(id)
      if (reveal(s, id)) return explain(q, s.answers[id], s.method)
      delete q.answer
      delete q.analysis
      // A specific skill can give away the pattern in a mock or a past paper.
      if (s.mode !== 'topic') delete q.skill
      return q
    })
    return { ...publicSession(s, now()), questions }
  }
  function home() {
    expire()
    const today = day(now())
    const days = {},
      done = {},
      recent = []
    let total = 0,
      correct = 0,
      graded = 0
    for (const g of db.prepare('SELECT * FROM grades ORDER BY at').all()) {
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
    for (const row of db
      .prepare('SELECT state,modified FROM sessions ORDER BY ended IS NULL DESC, modified DESC')
      .all()) {
      const record = JSON.parse(row.state)
      if (record.minutes && (!record.ended || record.autoFinished)) {
        record.hasInk = hasInk(record.id)
        if (!hasProgress(record)) continue
      }
      const { ids, answers, marks, locked, ...s } = publicSession(record, now())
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
  function start(input) {
    const { mode, paper, topic, region, subtopic } = input
    const daily = mode === 'daily'
    if (daily) {
      const existing = home().recent.find(
        (s) => s.mode === 'daily' && day(s.started) === day(now()) && !s.ended,
      )
      if (existing) return view(read(existing.id))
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
        const pending = db.prepare("SELECT state FROM sessions WHERE ended IS NULL AND json_extract(state,'$.method')=? ORDER BY modified DESC")
          .all(lesson.id).map(row => JSON.parse(row.state))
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
      id: randomUUID(),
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
    const result = view(s)
    if (input.replaceId !== undefined) {
      const old = read(input.replaceId)
      checkAbandon(old, s)
      discard(old.id, s)
    } else save(s)
    return result
  }
  function discard(id, replacement) {
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('DELETE FROM question_ink WHERE session=?').run(id)
      db.prepare('DELETE FROM sessions WHERE id=? AND ended IS NULL').run(id)
      if (replacement) save(replacement)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  function clock(input) {
    const s = read(input.id)
    const time = now()
    const result = advanceClock(s, input, time)
    if (result === 'discard') discard(s.id)
    else if (result === 'save') save(s)
    return snapshot(s, time)
  }
  function abandon({ id }) {
    const s = read(id)
    checkAbandon(s)
    discard(id)
    return { ok: true }
  }
  function update(input) {
    const s = read(input.id)
    if (s.ended) return { ended: s.ended }
    const { pos, choice, mark, lock } = input
    requireThat(Number.isInteger(pos) && pos >= 0 && pos < s.ids.length, '无效的题号')
    s.pos = pos
    const id = s.ids[pos]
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
    if (s.mode === 'method' && !s.minutes && lock && s.ids.every(key => s.locked[key])) finish(s, now())
    else save(s)
    return { question: reveal(s, id) ? explain(getQ(id), s.answers[id], s.method) : null }
  }
  function search(params) {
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
      rows = bank
        .prepare(
          "SELECT q.id FROM questions q JOIN papers p ON q.paper=p.id WHERE instr(q.stem,?)>0 ORDER BY p.year DESC, p.region='重庆' DESC LIMIT 501",
        )
        .all(query)
        .map((r) => r.id)
    }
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
    methodExample: (id) => methodExample(source, id),
    methods: () => methodCatalogue(source),
    home,
    getInk,
    saveInk,
    start,
    clock,
    abandon,
    update,
    search,
    subsets: (filters) => topicSubsets(source, filters),
    session: (id) => view(read(id)),
    finish: (id) => view(finish(read(id), now())),
    star: ({ id, enabled }) => {
      requireThat(byId.has(id), '无效题目')
      if (enabled) db.prepare('INSERT OR REPLACE INTO stars VALUES(?,?)').run(id, now())
      else db.prepare('DELETE FROM stars WHERE id=?').run(id)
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
      for (const [k, v] of Object.entries({ goal, region }))
        if (v !== undefined) db.prepare('INSERT OR REPLACE INTO prefs VALUES(?,?)').run(k, String(v))
      return home()
    },
    close: () => {
      if (ownsBank) bank.close()
      db.close()
    },
  }
}
