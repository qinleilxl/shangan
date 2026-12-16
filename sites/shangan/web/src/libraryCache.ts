import { useEffect, useRef, useSyncExternalStore } from 'react'
import { api } from './shared'

const halfHour = 30 * 60_000
type Snapshot<T> = { value?: T; busy: boolean; error: string }

class ReadEntry<T> {
  private current: Snapshot<T> = { busy: false, error: '' }
  private updatedAt = 0
  private pending?: Promise<T>
  private listeners = new Set<() => void>()
  snapshot = () => this.current
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  private publish(snapshot: Snapshot<T>) {
    this.current = snapshot
    this.listeners.forEach(fn => fn())
  }
  read(fetchValue: (old?: T) => Promise<T>, force = false): Promise<T> {
    if (this.pending) return this.pending
    const old = this.current.value
    if (!force && old !== undefined && Date.now() - this.updatedAt < halfHour) return Promise.resolve(old)
    this.pending = Promise.resolve().then(() => fetchValue(old)).then(value => {
      this.updatedAt = Date.now()
      this.publish({ value, busy: false, error: '' })
      return value
    }, error => {
      this.publish({ value: old, busy: false, error: error.message || '读取失败，请重试。' })
      throw error
    }).finally(() => { this.pending = undefined })
    this.publish({ value: old, busy: true, error: '' })
    return this.pending
  }
}

const entries = new Map<string, { revision: string; entry: ReadEntry<unknown> }>()
export function resetLibraryReads() { entries.clear() }
export function libraryEntry<T>(url: string, revision = '') {
  const existing = entries.get(url)
  if (existing?.revision === revision) {
    entries.delete(url)
    entries.set(url, existing)
    return existing.entry as ReadEntry<T>
  }
  const entry = new ReadEntry<T>()
  entries.set(url, { revision, entry: entry as ReadEntry<unknown> })
  if (entries.size > 80) entries.delete(entries.keys().next().value!)
  return entry
}

export function useLibraryRead<T>(url: string, revision = '', enabled = true, load?: (old?: T) => Promise<T>) {
  const entry = libraryEntry<T>(url, revision)
  const state = useSyncExternalStore(entry.subscribe, entry.snapshot)
  const loader = useRef(load)
  loader.current = load
  useEffect(() => {
    if (!enabled) return
    const read = () => {
      if (!document.hidden) void entry.read(loader.current ?? (() => api<T>(url))).catch(() => {})
    }
    read()
    const timer = setInterval(read, halfHour)
    document.addEventListener('visibilitychange', read)
    window.addEventListener('online', read)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', read)
      window.removeEventListener('online', read)
    }
  }, [entry, enabled, url])
  return { ...state, read: (fetchValue: (old?: T) => Promise<T>) => entry.read(fetchValue, true),
    retry: () => { void entry.read(loader.current ?? (() => api<T>(url)), true).catch(() => {}) } }
}
