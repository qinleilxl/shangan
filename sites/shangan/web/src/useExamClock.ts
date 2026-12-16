import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { api, type Session } from './shared'

type Clock = Pick<Session, 'deadline' | 'remainingMs' | 'ended' | 'serverNow'>
type Controls = { leave: () => Promise<void>; retry: () => void }

// Reading a session never starts it. Own the clock for the lifetime of this
// exam screen, independently of answer writes and background session refreshes.
export function useExamClock(
  initial: Session,
  ended: boolean,
  restore?: (current: () => boolean) => Promise<void>,
) {
  const restorePage = useEffectEvent(async (current: () => boolean) => restore?.(current))
  const { id, timing, minutes, started } = initial
  const managed = !!timing && minutes > 0 && !ended
  const controls = useRef<Controls | null>(null)
  const [ready, setReady] = useState(!managed)
  const [error, setError] = useState('')
  const [expired, setExpired] = useState(false)
  const inSeconds = (ms: number) => Math.max(0, minutes ? Math.ceil(ms / 1000) : Math.floor(ms / 1000))
  const [seconds, setSeconds] = useState(() =>
    inSeconds(
      minutes
        ? (initial.remainingMs ?? (initial.deadline ? initial.deadline - initial.serverNow : minutes * 60000))
        : initial.serverNow - started,
    ),
  )
  useEffect(() => {
    if (ended) return
    if (!managed) {
      // Untimed practice and attempts created before pause support.
      const offset = initial.serverNow - Date.now()
      const timer = setInterval(() => {
        const now = Date.now() + offset
        setSeconds(inSeconds(initial.deadline ? initial.deadline - now : now - started))
        if (initial.deadline && now >= initial.deadline) setExpired(true)
      }, 500)
      return () => clearInterval(timer)
    }

    const clockId = crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-')
    const hidden = () => document.hidden || document.visibilityState !== 'visible'
    let seq = 0
    let live = true
    let visible = false
    let needsRefresh = hidden()
    let preparing = false
    let leaving = false
    let running = false
    let awaiting = false
    let deadline = 0
    let nextPulse = 0
    let frame = 0
    let generation = 0

    async function send(action: 'resume' | 'pause' | 'pulse', explicit = false) {
      const ticket = ++seq
      awaiting = true
      try {
        const result = await api<Clock>('/api/clock', { id, action, clockId, seq: ticket, leaving: explicit })
        if (!live || ticket !== seq || leaving) return
        setError('')
        if (result.ended) {
          running = false
          setExpired(true)
          setSeconds(0)
          return
        }
        const remaining = result.deadline ? result.deadline - result.serverNow : result.remainingMs!
        deadline = Date.now() + remaining
        nextPulse = Date.now() + 10000
        running = visible && !!result.deadline
        setSeconds(inSeconds(remaining))
        setReady(running)
      } catch (e) {
        if (explicit) throw e
        if (!live || ticket !== seq) return
        running = false
        setReady(false)
        needsRefresh = true
        setError('计时同步失败。' + (e as Error).message)
      } finally {
        if (ticket === seq) awaiting = false
      }
    }

    function hide() {
      if (!visible || leaving) return
      visible = false
      preparing = false
      needsRefresh = true
      generation++
      cancelAnimationFrame(frame)
      running = false
      if (live) setReady(false)
      if (timing === 'daily' && seq) void send('pause')
    }
    async function show() {
      if (leaving || hidden() || (visible && (preparing || running || awaiting))) return
      visible = true
      preparing = true
      const token = ++generation
      const current = () => live && token === generation && !leaving && !hidden()
      // The session received from start/load is ready on first entry. After
      // backgrounding it may have moved to another question on another device.
      if (needsRefresh) {
        try {
          await restorePage(current)
        } catch (e) {
          if (current()) {
            preparing = false
            setError('恢复答卷失败。' + (e as Error).message)
          }
          return
        }
        if (!current()) return
        needsRefresh = false
      }
      frame = requestAnimationFrame(async () => {
        if (!current()) return
        const images = Array.from(document.querySelectorAll<HTMLImageElement>('.question .rich img'))
        await Promise.allSettled(images.map((img) => img.decode()))
        if (!current()) return
        frame = requestAnimationFrame(() => {
          if (!current()) return
          preparing = false
          void send('resume')
        })
      })
    }
    controls.current = {
      retry: show,
      async leave() {
        leaving = true
        preparing = false
        generation++
        cancelAnimationFrame(frame)
        running = false
        try {
          await send('pause', true)
        } catch (e) {
          leaving = false
          void show()
          throw e
        }
      },
    }
    const visibility = () => (hidden() ? hide() : void show())
    const timer = setInterval(() => {
      if (!running || !visible || leaving || hidden()) return
      const now = Date.now()
      setSeconds(inSeconds(deadline - now))
      // Confirm expiry with the server. A delayed pulse after suspension may
      // restore a paused budget instead of finishing a daily attempt.
      if (!awaiting && (now >= deadline || (timing === 'daily' && now >= nextPulse)))
        void send(timing === 'daily' ? 'pulse' : 'resume')
    }, 250)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', show)
    window.addEventListener('online', show)
    void show()
    return () => {
      live = false
      controls.current = null
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', show)
      window.removeEventListener('online', show)
      hide()
    }
  }, [initial, managed, ended, timing, id, started])
  return {
    ready: ended || ready,
    error: ended ? '' : error,
    expired,
    seconds,
    leave: async () => controls.current?.leave(),
    retry: () => controls.current?.retry(),
  }
}
