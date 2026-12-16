// Keep identical in the SQLite app and the standalone Sites Worker.
// Only an explicit resume starts a new timer. Viewing a session never starts one.
const silenceLimit = 30_000 // three missed foreground pulses
const duration = (s) => s.minutes * 60_000
function check(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status })
}

export function initialClock(minutes, timing, now) {
  // Existing native clients identify a timed exam solely by its non-null deadline.
  if (!minutes || timing === undefined) return { deadline: minutes ? now + minutes * 60_000 : null }
  check(timing === 'daily' || timing === 'strict', '请选择日常模考或严格模考')
  return { timing, remainingMs: minutes * 60_000, deadline: null }
}

export function hasProgress(s) {
  return !!s.hasInk || Object.values(s.marks).some(Boolean) || Object.values(s.answers).some((a) => a.trim())
}

export function snapshot(s, now) {
  const total = duration(s)
  const remainingMs =
    s.deadline == null
      ? (s.remainingMs ?? total)
      : Math.max(0, Math.min(total, s.deadline - (s.ended ?? now)))
  return {
    serverNow: now,
    ended: s.ended,
    deadline: s.deadline,
    ...(total ? { timing: s.timing, remainingMs, elapsedMs: total - remainingMs } : {}),
  }
}

export function publicSession(s, now) {
  const { clock, ...data } = s
  return { ...data, ...snapshot(s, now) }
}

function pause(s, at) {
  s.remainingMs = snapshot(s, at).remainingMs
  s.deadline = null
}

// A suspended app may never deliver its final pause. Freeze at its last
// acknowledged foreground event. A deadline within the active lease still wins.
export function recoverClock(s, now) {
  if (s.ended || !s.deadline || s.timing !== 'daily') return false
  const last = s.clock.last
  if (now - last <= silenceLimit || s.deadline <= last + silenceLimit) return false
  pause(s, last)
  s.clock.interrupted = true
  return true
}

export function advanceClock(s, input, now) {
  const { action, clockId, seq, leaving } = input
  check(s.minutes && ['resume', 'pause', 'pulse'].includes(action), '无效的计时操作')
  check(
    typeof clockId === 'string' &&
      /^[a-zA-Z0-9_-]{1,100}$/.test(clockId) &&
      Number.isSafeInteger(seq) &&
      seq > 0,
    '无效的计时请求',
  )
  if (s.ended) return 'ignored'
  const clock = (s.clock ??= { owner: null, recent: [] })
  if (action === 'pulse' && clock.owner !== clockId)
    check(false, '这份试卷已在其他窗口或设备继续，请重新打开。', 409)
  // A pagehide can beat its own resume to the server. Remember the newest
  // sequence per view, including pauses from views that no longer own the timer.
  const previous = clock.recent.find(([id]) => id === clockId)
  if (previous && previous[1] >= seq) return 'ignored'
  clock.recent = [[clockId, seq], ...clock.recent.filter(([id]) => id !== clockId)].slice(0, 8)
  if (action === 'resume') clock.owner = clockId
  if (clock.owner && clock.owner !== clockId) return 'save'
  if (action === 'pause') {
    if (s.timing === 'daily' && s.deadline) pause(s, now)
    clock.interrupted = false
    if (leaving === true && !hasProgress(s)) return 'discard'
  } else if (action === 'resume' || s.deadline || clock.interrupted) {
    if (!s.deadline) {
      if (clock.last == null) s.started = now
      s.deadline = now + s.remainingMs
    }
    clock.last = now
    clock.interrupted = false
  }
  return 'save'
}

export function checkAbandon(s, replacement) {
  check(s.minutes && !s.ended, '只能放弃未交卷的限时答卷')
  if (replacement)
    check(
      replacement.minutes &&
        replacement.mode === 'paper' &&
        s.mode === 'paper' &&
        s.paper &&
        replacement.paper === s.paper,
      '只能重新开始同一套试卷',
    )
}
