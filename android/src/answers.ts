import { api, type Question, type Session } from '../../sites/shangan/web/src/shared'
import { solved } from './sample'

type Edit = { pos: number; choice?: string; mark?: boolean; lock?: boolean }

// Preserve order across quick page changes. Only the acknowledged answer is
// used as a base, never the optimistic value currently visible on screen.
export class Answers {
  private edits: Edit[] = []
  private writing?: Promise<void>
  private timer?: number
  private base: Record<string, string>
  private listeners = new Set<() => void>()
  version = 0
  issue = ''
  conflict?: { remote: Session; edit: Edit }
  savingStar = false
  constructor(public session: Session) {
    this.base = { ...session.answers }
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  getVersion = () => this.version
  private emit() {
    this.version++
    this.listeners.forEach((f) => f())
  }
  private get local() {
    return this.session.mode === 'sample'
  }
  get pending() {
    return this.edits.length > 0
  }
  get confirming() {
    return this.edits.some((e) => e.lock && e.pos === this.session.pos)
  }
  private reveal(q: Question) {
    this.session = {
      ...this.session,
      questions: this.session.questions.map((item) => (item.id === q.id ? q : item)),
    }
  }
  move(pos: number, edit: Omit<Edit, 'pos'> = {}) {
    const s = this.session,
      q = s.questions[pos]
    if (!q || this.conflict) return
    this.session = { ...s, pos }
    const { choice, mark, lock } = edit
    if (!s.ended) {
      if (choice !== undefined) this.session.answers = { ...s.answers, [q.id]: choice }
      if (mark !== undefined) this.session.marks = { ...s.marks, [q.id]: mark }
      if (this.local) {
        if (lock) this.reveal(solved[pos])
      } else {
        const last = this.edits.at(-1)
        if (last?.pos === pos && !last.lock && this.edits.length > (this.writing ? 1 : 0))
          Object.assign(last, edit)
        else this.edits.push({ pos, ...edit })
        clearTimeout(this.timer)
        if (!this.issue)
          this.timer = window.setTimeout(
            () => void this.flush().catch(() => {}),
            q.kind === 'essay' && choice !== undefined ? 350 : 0,
          )
      }
    }
    this.emit()
  }
  private async drain() {
    this.issue = ''
    while (this.edits.length) {
      const next = this.edits[0],
        s = this.session,
        q = s.questions[next.pos]
      try {
        const result = await api<{ question?: Question; ended?: number }>('/api/update', {
          id: s.id,
          base: this.base[q.id] || '',
          ...next,
        })
        // The final lock in method practice also grades the run, even when
        // /api/update only returns the question. Keep any navigation during sync.
        const method = s.mode === 'method' && !s.minutes
        const lastLock =
          method && next.lock && s.questions.every((item) => item.id === q.id || item.answer !== undefined)
        if (result.ended || lastLock) {
          const latest = await this.latest()
          if (latest.ended) {
            if (method) latest.pos = this.session.pos
            this.replace(latest)
            return
          }
        }
        if (next.choice !== undefined) this.base[q.id] = next.choice
        if (result.question) this.reveal(result.question)
        this.edits.shift()
        this.emit()
      } catch (e) {
        this.issue = (e as Error).message
        if (this.issue.includes('其他设备')) {
          const remote = await this.latest()
          this.conflict = { remote, edit: next }
          this.session = { ...this.session, pos: next.pos }
        }
        throw e
      }
    }
  }
  async flush() {
    clearTimeout(this.timer)
    if (this.conflict) throw Error(this.issue)
    if (this.pending && !this.writing) {
      this.writing = this.drain().finally(() => {
        this.writing = undefined
        this.emit()
      })
    }
    await this.writing
  }
  resolve(local: boolean) {
    if (!this.conflict) return
    const { remote, edit } = this.conflict,
      q = remote.questions[edit.pos]
    if (remote.ended) {
      this.replace(remote)
      return
    }
    this.base[q.id] = remote.answers[q.id] || ''
    if (!local) {
      this.session.answers = { ...this.session.answers, [q.id]: this.base[q.id] }
      this.reveal(q)
      this.edits = this.edits.filter((change) => {
        if (change.pos !== edit.pos) return true
        delete change.choice
        delete change.lock
        return change.mark !== undefined
      })
    } else edit.choice = this.session.answers[q.id] || ''
    this.conflict = undefined
    this.issue = ''
    this.emit()
    void this.flush().catch(() => {})
  }
  latest() {
    return api<Session>('/api/session?id=' + encodeURIComponent(this.session.id))
  }
  replace(next: Session) {
    this.session = next
    this.base = { ...next.answers }
    this.issue = ''
    this.conflict = undefined
    this.edits = []
    this.emit()
  }
  async refresh(current: () => boolean) {
    if (this.local || this.session.ended) return
    await this.flush()
    const v = this.version,
      next = await this.latest()
    if (current() && this.version === v && !this.pending) this.replace(next)
  }
  async star() {
    if (this.savingStar || this.local) return
    const s = this.session,
      id = s.questions[s.pos].id
    this.savingStar = true
    this.emit()
    try {
      const stars = await api<string[]>('/api/star', { id, enabled: !s.stars.includes(id) })
      this.session = { ...this.session, stars }
    } finally {
      this.savingStar = false
      this.emit()
    }
  }
  async finish() {
    const s = this.session
    this.replace(
      this.local
        ? { ...s, ended: Date.now(), questions: solved }
        : await api<Session>('/api/finish', { id: s.id }),
    )
  }
}
