// A document only ever belongs to one attempt and one question. Keep unfinished
// work in the tab's session storage until the server acknowledges its revision.
export type Point = [number, number, number]
export type Stroke = {
  id: string
  tool: 'pen' | 'marker'
  color: string
  width: number
  area: string
  points: Point[]
}
type Snapshot = { revision: string; strokes: Stroke[] }
const writes = new Map<string, Promise<void>>()

async function request(url: string, body?: object): Promise<Snapshot> {
  const r = await fetch(
    url,
    body
      ? {
          method: 'POST',
          body: JSON.stringify(body),
          headers: { 'Content-Type': 'application/json' },
        }
      : { cache: 'no-store' },
  )
  if (r.status === 401) window.dispatchEvent(new Event('expired'))
  if (!r.headers.get('content-type')?.includes('application/json')) throw new Error('请检查网络或重新登录')
  const value = await r.json()
  if (!r.ok) throw Object.assign(new Error(value.error || '无法保存草稿'), { status: r.status })
  return value
}

export class InkDocument {
  revision = ''
  strokes: Stroke[] = []
  private undoStack: Stroke[][] = []
  private redoStack: Stroke[][] = []
  private timer?: number
  private dirty = false
  private loading = false
  ready = false
  conflict = false
  saving = false
  error = ''
  private key: string
  private target: { id: string; question: string }
  change = () => {}
  constructor(id: string, question: string) {
    this.target = { id, question }
    this.key = 'shangan:ink:' + id + ':' + question
  }
  get canUndo() {
    return !!this.undoStack.length
  }
  get canRedo() {
    return !!this.redoStack.length
  }
  get pending() {
    return this.dirty || this.saving
  }
  private backup() {
    try {
      if (this.dirty)
        sessionStorage.setItem(this.key, JSON.stringify({ revision: this.revision, strokes: this.strokes }))
      else sessionStorage.removeItem(this.key)
    } catch {
      // Private browsing or a full local quota must not interrupt a server save.
    }
  }
  private async latest() {
    await writes.get(this.key)
    return request('/api/ink?' + new URLSearchParams(this.target))
  }
  async load() {
    if (this.loading || this.conflict) return
    if (this.pending) {
      this.flush()
      return
    }
    this.loading = true
    try {
      const seen = this.strokes
      const remote = await this.latest()
      // A background read must never displace a drawing made during this request.
      if (this.pending || this.strokes !== seen) return
      let draft: Snapshot | undefined
      if (!this.ready) {
        try {
          draft = JSON.parse(sessionStorage.getItem(this.key) || 'null')
        } catch {}
      }
      if (this.ready && this.revision === remote.revision) {
        this.error = ''
        return
      }
      this.ready = true
      this.undoStack = []
      this.redoStack = []
      this.error = ''
      this.revision = remote.revision
      this.strokes = remote.strokes
      if (
        draft &&
        Array.isArray(draft.strokes) &&
        JSON.stringify(draft.strokes) !== JSON.stringify(remote.strokes)
      ) {
        this.strokes = draft.strokes
        this.dirty = true
        this.conflict = draft.revision !== remote.revision
        if (!this.conflict) this.flush()
      } else this.backup()
    } catch {
      this.error = '笔迹读取失败'
    } finally {
      this.loading = false
      this.change()
    }
  }
  // Never overwrite a conflicting save. Merging takes the union of stroke IDs,
  // including erasures undone on either side, only on the user's explicit choice.
  async resolve(merge: boolean) {
    if (this.loading) return
    this.loading = true
    try {
      const remote = await this.latest()
      const ids = new Set(remote.strokes.map((s) => s.id))
      const added = merge ? this.strokes.filter((s) => !ids.has(s.id)) : []
      this.strokes = [...remote.strokes, ...added]
      this.revision = remote.revision
      this.conflict = false
      this.dirty = added.length > 0
      this.undoStack = []
      this.redoStack = []
      this.error = ''
      this.backup()
      this.flush()
    } catch {
      this.error = '笔迹读取失败'
    } finally {
      this.loading = false
      this.change()
    }
  }
  commit(next: Stroke[], action: 'edit' | 'undo' | 'redo' = 'edit') {
    if (!this.ready || this.conflict) return
    if (action === 'undo') this.redoStack.push(this.strokes)
    else {
      this.undoStack.push(this.strokes)
      if (this.undoStack.length > 32) this.undoStack.shift()
      if (action === 'edit') this.redoStack = []
    }
    this.strokes = next
    this.error = ''
    this.dirty = true
    this.backup()
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => this.flush(), 350)
    this.change()
  }
  undo() {
    if (this.canUndo) this.commit(this.undoStack.pop()!, 'undo')
  }
  redo() {
    if (this.canRedo) this.commit(this.redoStack.pop()!, 'redo')
  }
  async savePending() {
    this.flush()
    await writes.get(this.key)
    if (this.pending || this.conflict) throw new Error(this.error || '请先同步本题笔迹')
  }
  flush() {
    clearTimeout(this.timer)
    if (!this.ready || !this.dirty || this.saving || this.conflict) return
    this.saving = true
    this.error = ''
    this.change()
    const save = async () => {
      try {
        while (this.dirty) {
          const strokes = this.strokes
          const result = await request('/api/ink', { ...this.target, strokes, revision: this.revision })
          this.revision = result.revision
          this.dirty = this.strokes !== strokes
          this.backup()
        }
      } catch (e) {
        const error = e as Error & { status?: number }
        this.conflict = error.status === 409
        this.error = error.status ? error.message : '草稿未保存，请重试'
      } finally {
        this.saving = false
        writes.delete(this.key)
        this.change()
      }
    }
    writes.set(this.key, save())
  }
}
