import { deviceStore, type User } from '../../../sites/shangan/web/src/shared'
import type { Stroke } from './model'

export type Snapshot = { revision: string; strokes: Stroke[] }
export type Draft = Snapshot & { baseline: boolean }
export interface Storage {
  read(): Promise<Draft | undefined>
  save(draft?: Draft): Promise<void>
  exchange?(snapshot?: Snapshot): Promise<Snapshot>
}
let opening: Promise<IDBDatabase> | undefined
async function store<T>(operation: (s: IDBObjectStore) => IDBRequest<T>, write = false) {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('shangan-android-ink', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('drafts')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => {
      opening = undefined
      reject(req.error)
    }
  })
  const db = await opening
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction('drafts', write ? 'readwrite' : 'readonly')
    const req = operation(tx.objectStore('drafts'))
    tx.oncomplete = () => resolve(req.result)
    tx.onabort = () => reject(tx.error)
  })
}
export function storage(user: User | null, id: string, question: string): Storage {
  const key = [user ? (user.cloud ? 'account:' + user.account : 'guest') : 'sample', id, question]
  return {
    read: () => store((s) => s.get(key)),
    async save(value) {
      if (value) await store((s) => s.put(value, key), true)
      else await store((s) => s.delete(key), true)
    },
    exchange: !user
      ? undefined
      : async (snapshot) => {
          const url = snapshot ? '/api/ink' : '/api/ink?' + new URLSearchParams({ id, question })
          const body = snapshot ? { id, question, ...snapshot } : undefined
          // Ink can reach 2 MiB, well above fetch's keepalive quota.
          const payload = body && JSON.stringify(body)
          if (payload && payload.length > 2 * 1024 * 1024) throw Error('单题笔迹超过 2 MiB，请擦除部分笔画。')
          if (user.cloud && !user.account) throw Error('请重新登录')
          const result = user.cloud
            ? await fetch(url, {
                method: body ? 'POST' : 'GET',
                body: payload,
                cache: 'no-store',
                headers: {
                  'X-Study-Account': user.account!,
                  ...(body && { 'Content-Type': 'application/json' }),
                },
                redirect: 'error',
              })
            : await (await deviceStore()).localRequest(url, body)
          const data = await result.json()
          if (!result.ok) throw Object.assign(Error(data.error || '同步失败'), { status: result.status })
          return data
        },
  }
}
const union = (remote: Stroke[], local: Stroke[]) => {
  const seen = new Set(remote.map((s) => s.id))
  return [...remote, ...local.filter((s) => !seen.has(s.id))]
}
const same = (a: Stroke[], b: Stroke[]) => a.length === b.length && a.every((s, i) => s.id === b[i].id)

// A workspace keeps one notebook per question. Writes are serialized, including
// a late acknowledgement arriving while the user is on a different page.
export class Notebook {
  strokes: Stroke[] = []
  undoStack: Stroke[][] = []
  redoStack: Stroke[][] = []
  conflict?: Snapshot
  ready = false
  dirty = false
  error = ''
  saving = false
  private baseline = false
  private revision = ''
  private timer?: number
  private transfer?: Promise<void>
  private writing: Promise<void> = Promise.resolve()
  private localError = false
  private opening?: Promise<void>
  private listeners = new Set<() => void>()
  private version = 0
  constructor(private disk: Storage) {}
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
  get status() {
    if (this.conflict) return '草稿有冲突，点按核对'
    if (this.localError) return '本机保存失败，请勿退出'
    if (this.error) return this.error
    if (!this.ready || this.saving) return '正在同步草稿…'
    if (this.dirty) return '草稿待同步'
    return this.disk.exchange ? '草稿已同步' : '保存在本机'
  }
  get failed() {
    return !!this.conflict || !!this.error || this.localError
  }
  get needsSaving() {
    return this.dirty || !!this.conflict || this.localError
  }
  private cache() {
    const draft =
      this.dirty || !this.disk.exchange
        ? { revision: this.revision, baseline: this.baseline, strokes: this.strokes }
        : undefined
    this.writing = this.writing
      .then(() => this.disk.save(draft))
      .then(
        () => {
          if (this.localError) {
            this.localError = false
            this.emit()
          }
        },
        () => {
          this.localError = true
          this.emit()
        },
      )
  }
  private async restore() {
    try {
      const d = await this.disk.read()
      if (d) {
        this.revision = d.revision
        this.strokes = d.strokes
        this.baseline = d.baseline
        this.dirty = !!this.disk.exchange
      }
      this.ready = true
      this.error = ''
    } catch {
      this.error = '本机草稿读取失败，请重试'
    }
    this.emit()
  }
  async open() {
    if (!this.ready) {
      this.opening ??= this.restore()
      await this.opening
      this.opening = undefined
    }
    if (this.ready) await this.sync(true)
  }
  private apply(strokes: Stroke[]) {
    this.strokes = strokes
    this.dirty = !!this.disk.exchange
    this.error = ''
    this.cache()
    clearTimeout(this.timer)
    if (this.dirty) this.timer = window.setTimeout(() => void this.sync(), 550)
    this.emit()
  }
  change(strokes: Stroke[]) {
    if (!this.ready || this.conflict || strokes === this.strokes) return
    this.undoStack.push(this.strokes)
    if (this.undoStack.length > 24) this.undoStack.shift()
    this.redoStack = []
    this.apply(strokes)
  }
  undo() {
    if (this.conflict || !this.undoStack.length) return
    this.redoStack.push(this.strokes)
    this.apply(this.undoStack.pop()!)
  }
  redo() {
    if (this.conflict || !this.redoStack.length) return
    this.undoStack.push(this.strokes)
    this.apply(this.redoStack.pop()!)
  }
  resolve(merge: boolean) {
    const remote = this.conflict
    if (!remote) return
    this.conflict = undefined
    this.undoStack = []
    this.redoStack = []
    this.revision = remote.revision
    this.strokes = merge ? union(remote.strokes, this.strokes) : remote.strokes
    this.dirty = !same(remote.strokes, this.strokes)
    this.cache()
    this.emit()
    void this.sync()
  }
  private receive(remote: Snapshot) {
    if (!this.baseline) {
      // New ink may arrive during the first read. Rebase both undo timelines.
      const join = (local: Stroke[]) => union(remote.strokes, local)
      this.strokes = join(this.strokes)
      this.undoStack = this.undoStack.map(join)
      this.redoStack = this.redoStack.map(join)
      this.baseline = true
    } else if (this.dirty && this.revision !== remote.revision && !same(remote.strokes, this.strokes)) {
      this.conflict = remote
      return
    } else if (!this.dirty && this.revision !== remote.revision) {
      this.strokes = remote.strokes
      this.undoStack = []
      this.redoStack = []
    }
    this.revision = remote.revision
    this.dirty = !same(this.strokes, remote.strokes)
    this.cache()
    this.emit()
  }
  private async exchange(refresh: boolean) {
    const send = this.disk.exchange!
    try {
      if (!this.baseline || refresh) this.receive(await send())
      while (this.dirty && !this.conflict) {
        const sent = this.strokes
        const next = await send({ strokes: sent, revision: this.revision })
        this.revision = next.revision
        this.dirty = sent !== this.strokes
        this.cache()
      }
    } catch (e) {
      if ((e as { status?: number }).status === 409) {
        try {
          this.receive(await send())
          return
        } catch {}
      }
      this.error = (e as Error).message || '草稿未同步，请重试'
    }
  }
  async sync(refresh = false) {
    clearTimeout(this.timer)
    if (this.opening) await this.opening
    if (!this.ready || this.conflict) return
    if (this.localError) this.cache()
    if (this.disk.exchange && !this.transfer && (refresh || this.dirty)) {
      this.saving = true
      this.error = ''
      this.transfer = this.exchange(refresh).finally(() => {
        this.saving = false
        this.transfer = undefined
        this.emit()
      })
      this.emit()
    }
    await this.transfer
    await this.writing
  }
}
