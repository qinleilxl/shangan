import { useLayoutEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { setPaper } from '../bridge'
import { useQuestionSwipe } from '../../../sites/shangan/web/src/useQuestionSwipe'
import { adjust, fit, type Shape } from './shapes'
import { Line, Trace } from './Line'
import { erase } from './erase'
import {
  brush,
  distance,
  mix,
  paperColors,
  questionLayout,
  record,
  type Layout,
  type Brush,
  type Point,
  type Stroke,
  type Prefs,
} from './model'
import type { Notebook } from './notebook'

type Draft = { points: Point[]; eraser: boolean; brush: Brush; pivot?: Point; remaining?: Stroke[] }
type Props = {
  book: Notebook
  settings: Prefs
  blocked: boolean
  children: ReactNode
  afterErase: () => void
  position: number
  count: number
  onSwipe: (index: number) => void
}

function geometry(page: HTMLElement) {
  const box = page.getBoundingClientRect()
  const layout: Layout = { page: { x: 0, y: 0, w: box.width, h: box.height } }
  page.querySelectorAll<HTMLElement>('[data-area]').forEach((node) => {
    const rect = node.getBoundingClientRect()
    if (rect.height && rect.width)
      layout[node.dataset.area!] = {
        x: rect.left - box.left,
        y: rect.top - box.top,
        w: rect.width,
        h: rect.height,
      }
  })
  return layout
}

function ruler(ps: Point[]) {
  const out: Point[] = []
  for (let i = 1; i < ps.length; i++) {
    const a = ps[i - 1],
      b = ps[i],
      n = Math.ceil(distance(a, b) / 4)
    for (let j = 0; j < n; j++) out.push(mix(a, b, j / n))
  }
  out.push(ps.at(-1)!)
  return out
}

function capture(
  page: HTMLElement,
  book: Notebook,
  p: Prefs,
  draw: (d?: Draft) => void,
  afterErase: () => void,
) {
  const viewport = page.parentElement!,
    token = crypto.randomUUID()
  let current: Point[] = [],
    shape: Shape | undefined,
    active = '',
    eraser = false,
    layout: Layout,
    firstTime = 0
  let hold = 0,
    frame = 0,
    skipClick = 0,
    originX = 0,
    originY = 0
  let lastTap = 0,
    lastCount = 0,
    chord = 0,
    touchTime = 0,
    moved = false
  const fingers = new Map<number, Point>()
  const straight = p.previous === 'marker' && p.straight
  function bounds() {
    const rect = viewport.getBoundingClientRect()
    setPaper(
      p.enabled ? token + ' ' + rect.top * devicePixelRatio + ' ' + rect.bottom * devicePixelRatio : 'off',
    )
  }
  const resize = new ResizeObserver(bounds)
  resize.observe(viewport)
  bounds()
  function stop() {
    clearTimeout(hold)
    cancelAnimationFrame(frame)
    frame = 0
    active = ''
    shape = undefined
    current = []
    viewport.classList.remove('writing')
    draw()
  }
  function preview(): Draft {
    const tip = current.at(-1)!
    let points = current
    const b = brush(p)
    if (!eraser && (shape || straight)) {
      points = shape ? ruler(adjust(shape, tip, layout.page)) : [current[0], tip]
      if (p.previous === 'pen') {
        b.tip = 0
        b.sensitivity = 0
      }
    }
    return {
      points,
      eraser,
      brush: b,
      pivot: shape?.pivot,
      remaining: eraser ? erase(book.strokes, layout, current, p) : undefined,
    }
  }
  function refresh() {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0
        if (active && current.length) draw(preview())
      })
  }
  function start(id: string, rubber: boolean, time: number) {
    stop()
    layout = geometry(page)
    const box = page.getBoundingClientRect()
    originX = box.left
    originY = box.top
    active = id
    eraser = rubber || p.tool === 'eraser'
    firstTime = time
    viewport.classList.add('writing')
  }
  function append(x: number, y: number, pressure: number, time: number) {
    if (!active || ![x, y, pressure].every(Number.isFinite)) return
    const point: Point = [
      Math.max(0, Math.min(layout.page.w, x - originX)),
      Math.max(0, Math.min(layout.page.h, y - originY)),
      pressure,
    ]
    const prev = current.at(-1)
    if (prev) {
      if (distance(prev, point) < 0.35) return
      if (!shape && distance(prev, point) > Math.max(160, (time - firstTime) * 12 + 48)) return
    }
    if (shape) current[current.length - 1] = point
    else current.push(point)
    firstTime = time
    if (!shape && !eraser && !straight && p.snap && current.length > 1) {
      clearTimeout(hold)
      hold = window.setTimeout(() => {
        shape = fit(current)
        refresh()
      }, p.delay * 1000)
    }
    refresh()
  }
  function end() {
    if (active && current.length) {
      const d = preview()
      book.change(d.remaining ?? [...book.strokes, record(d.points, layout, d.brush)])
      if (eraser && p.tool === 'eraser' && p.autoReturn) afterErase()
    }
    stop()
  }
  function native(event: Event) {
    const [id, phase, tool, ...samples] = (event as CustomEvent<string>).detail.split(' ')
    if (id !== token) return
    if (phase === 'cancel') {
      stop()
      return
    }
    if (phase === 'down') {
      fingers.clear()
      chord = 0
      start('native', tool === 'rubber' || (tool === 'side' && p.sideButton), Number(samples[3]))
    }
    if (active !== 'native') return
    for (let j = 0; j < samples.length; j += 4) {
      append(
        +samples[j] / devicePixelRatio,
        +samples[j + 1] / devicePixelRatio,
        +samples[j + 2],
        +samples[j + 3],
      )
    }
    if (phase === 'up') end()
  }
  function pointer(e: PointerEvent) {
    const id = String(e.pointerId),
      pen = e.pointerType === 'pen'
    if (active === 'native') {
      e.preventDefault()
      return
    }
    if (e.type === 'pointerdown') {
      if ((e.target as HTMLElement).closest('textarea,input')) return
      if (!pen) {
        if (active.startsWith('pen')) {
          e.preventDefault()
          return
        }
        if (!fingers.size) {
          touchTime = e.timeStamp
          moved = false
          chord = 0
        }
        fingers.set(e.pointerId, [e.clientX, e.clientY, 0.5])
        chord = Math.max(chord, fingers.size)
        if (chord > 1) {
          if (active) stop()
          skipClick = performance.now() + 450
          e.preventDefault()
          return
        }
      }
      if (!p.enabled || (!pen && !p.finger)) return
      if (pen) {
        fingers.clear()
        chord = 0
      }
      page.setPointerCapture(e.pointerId)
      start(
        pen ? 'pen' + id : id,
        pen && (e.button === 5 || !!(e.buttons & 32) || (p.sideButton && !!(e.buttons & 2))),
        e.timeStamp,
      )
    }
    const finger = fingers.get(e.pointerId)
    if (finger) {
      if (distance(finger, [e.clientX, e.clientY, 0]) > 15 || e.type === 'pointercancel') moved = true
      if (e.type === 'pointerup' || e.type === 'pointercancel') {
        fingers.delete(e.pointerId)
        if (!fingers.size && chord >= 2 && !moved && e.timeStamp - touchTime < 350) {
          if (chord === lastCount && e.timeStamp - lastTap < 450) {
            if (chord === 2) book.undo()
            if (chord === 3) book.redo()
            lastCount = 0
          } else {
            lastTap = e.timeStamp
            lastCount = chord
          }
        }
      }
    }
    if (active !== (pen ? 'pen' + id : id)) return
    e.preventDefault()
    skipClick = performance.now() + 350
    if (e.type === 'pointercancel') {
      stop()
      return
    }
    const batch = e.getCoalescedEvents?.()
    for (const pt of batch?.length ? batch : [e])
      append(pt.clientX, pt.clientY, pen ? pt.pressure || 0.5 : 0.5, pt.timeStamp)
    if (e.type === 'pointerup') end()
  }
  const prevent = (e: Event) => {
    e.preventDefault()
    e.stopPropagation()
  }
  const click = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('textarea,input')) return
    if (
      e.detail &&
      (performance.now() < skipClick ||
        (p.enabled && (p.finger || (e as PointerEvent).pointerType === 'pen')))
    )
      prevent(e)
  }
  const types = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const
  types.forEach((type) => page.addEventListener(type, pointer, true))
  page.addEventListener('click', click, true)
  page.addEventListener('contextmenu', prevent)
  window.addEventListener('stylus', native)
  window.addEventListener('pagehide', stop)
  window.addEventListener('resize', stop)
  return () => {
    stop()
    setPaper('off')
    resize.disconnect()
    types.forEach((type) => page.removeEventListener(type, pointer, true))
    page.removeEventListener('click', click, true)
    page.removeEventListener('contextmenu', prevent)
    window.removeEventListener('stylus', native)
    window.removeEventListener('pagehide', stop)
    window.removeEventListener('resize', stop)
  }
}

export function Sheet({ book, settings: p, blocked, afterErase, position, count, onSwipe, children }: Props) {
  const ref = useQuestionSwipe<HTMLDivElement>(
    position,
    count,
    !blocked && book.ready && !book.conflict && !(p.enabled && p.finger),
    onSwipe,
  )
  const [layout, setLayout] = useState<Layout>({})
  const [draft, draw] = useState<Draft>()
  const lines = draft?.remaining ?? book.strokes
  useLayoutEffect(() => {
    const page = ref.current!
    page.parentElement!.scrollTop = 0
    const measure = () => setLayout(geometry(page))
    const observer = new ResizeObserver(measure)
    observer.observe(page.parentElement!)
    observer.observe(page)
    page.querySelectorAll('[data-area],.question').forEach((node) => observer.observe(node))
    measure()
    return () => observer.disconnect()
  }, [book])
  useLayoutEffect(() => {
    if (!blocked && book.ready && !book.conflict) return capture(ref.current!, book, p, draw, afterErase)
  }, [book, p, blocked, book.ready, book.conflict, afterErase])
  const layers = useMemo(() => {
    const layer = (below: boolean) =>
      lines
        .filter((line) => (line.tool === 'marker') === below)
        .map((line) => <Line key={line.id} line={line} layout={layout} />)
    return { under: layer(true), over: layer(false) }
  }, [lines, layout])
  const ink = (below: boolean) => (
    <svg className={'ink-layer ' + (below ? 'below' : 'above')} aria-hidden="true">
      {below ? layers.under : layers.over}
      {draft && !draft.eraser && (draft.brush.tool === 'marker') === below && (
        <Trace points={draft.points} brush={draft.brush} />
      )}
      {!below && draft?.pivot && <circle cx={draft.pivot[0]} cy={draft.pivot[1]} r="4" fill="#305abd" />}
      {!below && draft?.eraser && (
        <circle
          cx={draft.points.at(-1)![0]}
          cy={draft.points.at(-1)![1]}
          r={p.diameters[p.diameterSlot] / 2}
          stroke="#73849b"
          fill="#73849b33"
        />
      )}
    </svg>
  )
  const extent = useMemo(() => {
    let max = 0
    for (const line of book.strokes)
      if (line.aspect) for (const point of line.points) max = Math.max(max, point[1] * line.aspect)
    return max
  }, [book.strokes])
  const { column, wide, stem, body } = questionLayout(window.innerWidth, window.innerHeight, p.questionFormat)
  const metrics = {
    '--column': column,
    '--stem-size': stem + 'px',
    '--body-size': body + 'px',
    '--section-gap': Math.max(15, body - 2) + 'px',
    '--option-gap': Math.round(body * 0.66) + 'px',
    '--tail': wide ? '100px' : '320px',
    minHeight: 'max(calc(100% + var(--tail)), calc(' + 100 * extent + 'vw + 80px))',
  } as CSSProperties
  return (
    <div
      className="scroll-sheet"
      style={{ touchAction: 'pan-y pinch-zoom', backgroundColor: paperColors[p.paperColor] }}
    >
      <div
        ref={ref}
        className={'sheet' + (p.enabled && p.finger ? ' finger' : '')}
        data-paper={p.paper}
        style={metrics}
      >
        {ink(true)}
        {children}
        <div className={wide ? 'scratch' : 'scratch below'} data-area="paper" />
        {ink(false)}
      </div>
    </div>
  )
}
