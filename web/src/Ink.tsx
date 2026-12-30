import {
  createContext,
  memo,
  useContext,
  useEffect,
  useImperativeHandle,
  type Ref,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent as Pointer,
} from 'react'
import {
  Eraser,
  Highlighter,
  PencilLine,
  Undo2,
  Redo2,
  Trash2,
  Hand,
  NotebookPen,
  Fingerprint,
  Check,
  ChevronUp,
} from './Icons'
import { InkDocument, type Point, type Stroke } from './InkDocument'
import './ink.css'

type Prefs = {
  open: boolean
  tool: 'pen' | 'marker' | 'erase' | 'hand'
  color: string
  finger: boolean
  paper?: boolean
}
type Context = { doc: InkDocument; prefs: Prefs; set: (v: Partial<Prefs>) => void }
const Ink = createContext<Context>(null!)
const colors = [
  ['#215CE8', '蓝色'],
  ['#17253E', '黑色'],
  ['#DC3C4A', '红色'],
]
const defaults: Prefs = { open: false, tool: 'pen', color: colors[0][0], finger: false }

export function InkBook({
  ref,
  session,
  question,
  children,
}: {
  ref: Ref<InkDocument>
  session: string
  question: string
  children: ReactNode
}) {
  const [prefs, change] = useState(defaults)
  const set = (v: Partial<Prefs>) => change((p) => ({ ...p, ...v }))
  return (
    <InkPage ref={ref} key={session + ':' + question} {...{ prefs, set, session, question }}>
      {children}
    </InkPage>
  )
}

function InkPage({
  ref,
  session,
  question,
  prefs,
  set,
  children,
}: Omit<Context, 'doc'> & { ref: Ref<InkDocument>; session: string; question: string; children: ReactNode }) {
  const [doc] = useState(() => new InkDocument(session, question))
  useImperativeHandle(ref, () => doc, [doc])
  const [, render] = useState(0)
  useEffect(() => {
    doc.change = () => render((n) => n + 1)
    const save = () => doc.flush()
    const resume = () => {
      if (document.hidden) save()
      else void doc.load()
    }
    void doc.load()
    window.addEventListener('online', resume)
    window.addEventListener('pagehide', save)
    document.addEventListener('visibilitychange', resume)
    return () => {
      doc.change = () => {}
      window.removeEventListener('online', resume)
      window.removeEventListener('pagehide', save)
      document.removeEventListener('visibilitychange', resume)
      save()
    }
  }, [doc])
  const blocked = !doc.ready || doc.conflict
  const paper = prefs.paper ?? doc.strokes.some((s) => s.area === 'paper')
  const controls = [
    ['hand', '手指浏览与选择', Hand],
    ['pen', '书写笔', PencilLine],
    ['marker', '荧光笔', Highlighter],
    ['erase', '整笔擦除', Eraser],
  ] as const
  const actions = [
    ['撤销笔迹', Undo2, !doc.canUndo, () => doc.undo()],
    ['重做笔迹', Redo2, !doc.canRedo, () => doc.redo()],
    ['清空本题笔迹', Trash2, !doc.strokes.length, () => doc.commit([])],
  ] as const
  return (
    <Ink.Provider value={{ doc, prefs, set }}>
      <div className={'ink-toolbar' + (prefs.open ? ' expanded' : '')} aria-busy={!doc.ready}>
        <button
          className="ink-launch"
          aria-label={prefs.open ? '收起手写工具' : '手写批注'}
          aria-expanded={prefs.open}
          onClick={() => set({ open: !prefs.open, tool: 'pen', finger: false })}
        >
          {prefs.open ? <ChevronUp size={19} /> : <PencilLine size={17} />}
          {!prefs.open && '手写批注'}
        </button>
        {prefs.open && (
          <>
            <div className="ink-pens" role="group" aria-label="书写工具">
              {controls.map(([tool, label, Icon]) => (
                <button
                  key={tool}
                  aria-label={label}
                  title={label}
                  aria-pressed={prefs.tool === tool}
                  onClick={() => set({ tool })}
                >
                  <Icon size={20} />
                </button>
              ))}
              <span className="ink-divider" />
              {colors.map(([color, name]) => (
                <button
                  key={color}
                  title={name}
                  aria-label={name + '书写笔'}
                  aria-pressed={prefs.tool === 'pen' && color === prefs.color}
                  onClick={() => set({ color, tool: 'pen' })}
                >
                  <i style={{ backgroundColor: color }}>
                    {prefs.tool === 'pen' && color === prefs.color && <Check size={14} />}
                  </i>
                </button>
              ))}
              <span className="ink-divider" />
              <button
                aria-label="手指书写"
                title="手指书写"
                aria-pressed={prefs.finger}
                onClick={() =>
                  set({ finger: !prefs.finger, tool: prefs.tool === 'hand' ? 'pen' : prefs.tool })
                }
              >
                <Fingerprint size={19} />
              </button>
            </div>
            <div className="ink-actions" role="group" aria-label="编辑笔迹">
              {actions.map(([label, Icon, disabled, run]) => (
                <button
                  key={label}
                  aria-label={label}
                  title={Icon === Trash2 ? label + "，可撤销" : label}
                  disabled={disabled || blocked}
                  onClick={run}
                >
                  <Icon size={19} />
                </button>
              ))}
            </div>
          </>
        )}
        <button
          className="ink-page-toggle"
          aria-pressed={paper}
          onClick={() => set({ open: true, paper: !paper })}
        >
          <NotebookPen size={17} />
          草稿纸
        </button>
        {!prefs.open && !doc.ready && !doc.error && <small>正在读取笔迹…</small>}
        {!prefs.open && !doc.error && !doc.conflict && !!doc.strokes.length && (
          <small>{doc.pending ? '正在保存…' : doc.strokes.length + ' 笔'}</small>
        )}
      </div>
      {doc.conflict ? (
        <div className="ink-alert" role="alert">
          {doc.error === '笔迹读取失败'
            ? '未能读取最新笔迹，请重试。'
            : '其他设备已修改草稿。合并将保留两边的全部笔画。'}
          <button onClick={() => void doc.resolve(true)}>合并笔迹</button>
          <button
            onClick={() => {
              if (confirm('放弃本页未同步的笔迹，载入最新草稿？')) void doc.resolve(false)
            }}
          >
            使用最新草稿
          </button>
        </div>
      ) : doc.error ? (
        <div className="ink-alert" role="alert">
          {doc.error}
          <button onClick={() => void doc.load()}>重试</button>
        </div>
      ) : (
        prefs.open && (
          <div className="ink-caption">
            <span>
              {prefs.tool === 'hand'
                ? '轻点选项或滑动页面'
                : prefs.finger
                  ? '手指书写中，点手掌恢复浏览'
                  : '用笔批注，手指轻点作答'}
            </span>
            <span role="status">
              {!doc.ready ? '正在读取…' : doc.pending ? '草稿保存中…' : doc.revision ? '草稿已保存' : ''}
            </span>
          </div>
        )
      )}
      {children}
    </Ink.Provider>
  )
}

export function InkPaper() {
  const { prefs, doc } = useContext(Ink)
  if (!(prefs.paper ?? doc.strokes.some((s) => s.area === 'paper'))) return null
  return (
    <div className="ink-notes">
      <div>本题草稿纸</div>
      <InkArea area="paper">
        <div className="ink-dots" />
      </InkArea>
    </div>
  )
}

const clamp = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 10000) / 10000
const path = (points: Point[]) => {
  const [first, ...rest] = points
  let d = 'M' + first[0] * 1000 + ' ' + first[1] * 1000
  if (!rest.length) return d + 'l0.01 0'
  for (const p of rest) d += 'L' + p[0] * 1000 + ' ' + p[1] * 1000
  return d
}
const Line = memo(({ stroke: s }: { stroke: Stroke }) => (
  <path
    d={path(s.points)}
    stroke={s.color}
    opacity={s.tool === 'marker' ? 0.34 : 1}
    strokeWidth={s.width}
    vectorEffect="non-scaling-stroke"
  />
))
type Active = { pointer: number; rect: DOMRect; s: Stroke; erase: boolean; removed: Set<string> }
function near(stroke: Stroke, c: Point, rect: DOMRect) {
  const r = 10 + stroke.width / 2
  for (let i = 0; i < stroke.points.length; i++) {
    const p = stroke.points[i],
      q = stroke.points[i + 1] || p
    const x = (p[0] - c[0]) * rect.width,
      y = (p[1] - c[1]) * rect.height
    const dx = (q[0] - p[0]) * rect.width,
      dy = (q[1] - p[1]) * rect.height
    const t = Math.max(0, Math.min(1, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)))
    if ((x + dx * t) ** 2 + (y + dy * t) ** 2 <= r * r) return true
  }
  return false
}
// Older clients may anchor a stroke to the whole group instead of an option.
export function InkOptions({ children }: { children: ReactNode }) {
  const { doc } = useContext(Ink)
  const lines = doc.strokes.filter((s) => s.area === 'options')
  return (
    <div className="options ink-option-group">
      {children}
      {lines.length > 0 && (
        <svg
          aria-hidden="true"
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {lines.map((s) => (
            <Line key={s.id} stroke={s} />
          ))}
        </svg>
      )}
    </div>
  )
}
export function InkArea({ area, children }: { area: string; children: ReactNode }) {
  const { doc, prefs, set } = useContext(Ink)
  const pen = prefs.tool !== 'hand'
  const active = useRef<Active | null>(null)
  const suppress = useRef(false)
  const zone = useRef<HTMLDivElement>(null)
  const preview = useRef<SVGPathElement>(null)
  const [removed, hide] = useState<Set<string>>(new Set())
  useEffect(() => {
    const el = zone.current
    if (!el || !pen) return
    // Safari exposes a stylus through Touch.touchType. Suppress scrolling only
    // for a Pencil stroke; ordinary finger gestures still pan the page.
    function stylus(e: TouchEvent) {
      if (
        e.cancelable &&
        [...e.changedTouches].some((t) => (t as Touch & { touchType?: string }).touchType === 'stylus')
      )
        e.preventDefault()
    }
    el.addEventListener('touchstart', stylus, { passive: false })
    return () => el.removeEventListener('touchstart', stylus)
  }, [pen])
  function sample(event: PointerEvent, a: Active) {
    const { rect, s } = a
    const x = clamp((event.clientX - rect.left) / rect.width),
      y = clamp((event.clientY - rect.top) / rect.height)
    const p: Point = [x, y, clamp(event.pressure || 0.5)]
    if (a.erase) {
      const n = a.removed.size
      for (const line of doc.strokes) if (line.area === area && near(line, p, rect)) a.removed.add(line.id)
      if (n !== a.removed.size) hide(new Set(a.removed))
    } else {
      const prev = s.points.at(-1)
      if (!prev || Math.hypot((prev[0] - x) * rect.width, (prev[1] - y) * rect.height) > 0.75)
        s.points.push(p)
    }
  }
  function move(e: Pointer<HTMLDivElement>) {
    const a = active.current
    if (!a || a.pointer !== e.pointerId) return
    e.preventDefault()
    const points = e.nativeEvent.getCoalescedEvents?.() || []
    for (const point of points) sample(point, a)
    sample(e.nativeEvent, a)
    if (!a.erase) preview.current?.setAttribute('d', path(a.s.points))
  }
  function down(e: Pointer<HTMLDivElement>) {
    if (active.current) return
    suppress.current = false
    if (!pen || (e.pointerType !== 'pen' && !(prefs.open && (e.pointerType === 'mouse' || prefs.finger))))
      return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    suppress.current = true
    if (!doc.ready || doc.conflict) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const marker = prefs.tool === 'marker'
    const s: Stroke = {
      id: crypto.randomUUID(),
      area,
      tool: marker ? 'marker' : 'pen',
      color: marker ? '#FFBF24' : prefs.color,
      width: marker ? 16 : 2.5,
      points: [],
    }
    active.current = {
      pointer: e.pointerId,
      s,
      rect: e.currentTarget.getBoundingClientRect(),
      erase: prefs.tool === 'erase' || e.button === 5,
      removed: new Set(),
    }
    if (preview.current) {
      preview.current.setAttribute('stroke', s.color)
      preview.current.setAttribute('stroke-width', String(s.width))
      preview.current.setAttribute('opacity', marker ? '.34' : '1')
    }
    move(e)
  }
  function up(e: Pointer<HTMLDivElement>) {
    const a = active.current
    if (!a || a.pointer !== e.pointerId) return
    if (e.type === 'pointerup') move(e)
    active.current = null
    if (a.erase) {
      if (a.removed.size) doc.commit(doc.strokes.filter((s) => !a.removed.has(s.id)))
      hide(new Set())
    } else if (a.s.points.length) doc.commit([...doc.strokes, a.s])
    preview.current?.removeAttribute('d')
    if (!prefs.open) set({ open: true })
  }
  return (
    <div
      className={
        'ink-zone' + (prefs.open && pen ? ' ink-writing' : '') + (prefs.finger && pen ? ' ink-finger' : '')
      }
      data-ink-area={area}
      ref={zone}
      onPointerDownCapture={down}
      onPointerMoveCapture={move}
      onPointerUpCapture={up}
      onLostPointerCapture={up}
      onPointerCancelCapture={up}
      onClickCapture={(e) => {
        if ((e.detail > 0 || (e.nativeEvent as PointerEvent).pointerType === 'pen') && suppress.current) {
          e.preventDefault()
          e.stopPropagation()
          suppress.current = false
        }
      }}
    >
      {children}
      <svg
        aria-hidden="true"
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {doc.strokes
          .filter((s) => s.area === area && !removed.has(s.id))
          .map((s) => (
            <Line key={s.id} stroke={s} />
          ))}
        <path ref={preview} vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  )
}
