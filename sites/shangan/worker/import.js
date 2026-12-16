import { requireThat } from './study.js'
import { findMethod } from './methods.mjs'

const valid = (value) => requireThat(value, '本机学习记录格式有误，请保留本机副本。')
const timestamp = (n) => Number.isSafeInteger(n) && n > 0 && n < 8640000000000000
const object = (x) => x && typeof x === 'object' && !Array.isArray(x)

// Import only known fields. Rebuild scores from the bank, and use a separate
// content-addressed id so a retry cannot overwrite a live cloud session.
export async function importGuest(source, state, change, body) {
  if (!body.session) {
    const { stars, prefs } = body
    valid(Array.isArray(stars) && stars.every((id) => source.byId.has(id)) && object(prefs))
    if (prefs.goal !== undefined) valid(Number.isInteger(prefs.goal) && prefs.goal > 0 && prefs.goal <= 1000)
    if (prefs.region !== undefined)
      valid(source.papers.some((p) => p.region === prefs.region && p.subject === '行测'))
    state.stars = [...new Set([...state.stars, ...stars])]
    for (const key of ['goal', 'region']) if (prefs[key] !== undefined) state.prefs[key] ??= prefs[key]
    change()
    return { ok: true }
  }
  const raw = body.session
  const { ids, mode, title, minutes, started, modified, ended, pos, timing, method } = raw
  valid(typeof raw.id === 'string' && /^[a-f0-9-]{36}$/.test(raw.id))
  valid(['daily', 'paper', 'mock', 'topic', 'method', 'review', 'stars', 'wrong'].includes(mode))
  valid(typeof title === 'string' && title.length <= 500 && timestamp(started) && timestamp(modified))
  valid(ended === null || timestamp(ended))
  valid(Array.isArray(ids) && ids.length && ids.length <= 500 && new Set(ids).size === ids.length)
  valid(ids.every((key) => source.byId.has(key)) && Number.isInteger(pos) && pos >= 0 && pos < ids.length)
  valid(Number.isInteger(minutes) && minutes >= 0 && minutes <= 300)
  valid(timing === undefined || ['strict', 'daily'].includes(timing))
  valid(object(raw.answers) && object(raw.marks) && object(raw.locked) && Array.isArray(body.grades))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(raw)))
  const id = 'guest-' + Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  if (Object.hasOwn(state.sessions, id)) return { id }
  const objective = ids.filter((key) => source.byId.get(key).kind !== 'essay').length
  const s = {
    id,
    ids,
    mode,
    title,
    minutes,
    started,
    modified,
    ended,
    pos,
    objective,
    essay: !objective,
    deadline: null,
    answers: {},
    marks: {},
    locked: {},
  }
  if (mode === 'paper') {
    valid(source.byPaper.has(raw.paper) && ids.every((key) => source.byId.get(key).paper === raw.paper))
    s.paper = raw.paper
  }
  if (mode === 'method') {
    valid(typeof method === 'string' && findMethod(method))
    s.method = method
    s.quick = raw.quick === true
  }
  if (minutes) {
    if (timing) s.timing = timing
    valid(raw.deadline == null || timestamp(raw.deadline))
    if (timing === 'daily') {
      // Login switches views. Pause an active daily timer at its last local heartbeat.
      const last = raw.clock?.last
      if (raw.deadline && !ended) valid(timestamp(last))
      const remaining = raw.deadline && !ended ? raw.deadline - last : raw.remainingMs
      valid(Number.isFinite(remaining))
      s.remainingMs = Math.max(0, Math.min(minutes * 60000, remaining))
      if (ended) s.deadline = raw.deadline
    } else {
      s.deadline = raw.deadline
      if (raw.remainingMs != null) {
        valid(Number.isFinite(raw.remainingMs) && raw.remainingMs >= 0 && raw.remainingMs <= minutes * 60000)
        s.remainingMs = raw.remainingMs
      }
    }
  }
  if (ended && raw.autoFinished === true) s.autoFinished = true
  const times = new Map(body.grades.filter((g) => g && timestamp(g.at)).map((g) => [g.question, g.at]))
  const graded = []
  for (const key of ids) {
    if (raw.marks[key] === true) s.marks[key] = true
    if (!Object.hasOwn(raw.answers, key)) continue
    const answer = raw.answers[key]
    valid(typeof answer === 'string' && answer.length <= 10000)
    s.answers[key] = answer
    if (!minutes && raw.locked[key] === true) s.locked[key] = true
    if ((ended || s.locked[key]) && answer.trim()) graded.push(key)
  }
  await source.prefetch(graded)
  let correctCount = 0
  for (const key of graded) {
    const q = source.getQ(key)
    const correct = q.kind === 'essay' ? null : Number(q.answer === s.answers[key])
    if (correct) correctCount++
    state.grades.push({ session: id, question: key, correct, at: times.get(key) ?? ended ?? modified })
  }
  if (ended) s.correct = correctCount
  state.sessions[id] = s
  change()
  return { id }
}
