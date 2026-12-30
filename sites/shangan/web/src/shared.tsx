import { createContext, useContext, useId, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import DOMPurify from 'dompurify'
import { ChevronDown, X, CircleAlert } from './Icons'

export type User = { private: boolean; user: string | null; cloud: boolean; account?: string }
export type Paper = {
  id: string
  title: string
  region: string
  year: number
  subject: string
  count: number
  minutes: number
  originalCount: number
  shared: number
  timingEstimated: number
}
export type Topic = { topic: string; count: number; done: number }
export type Timing = 'daily' | 'strict'
export type Recent = {
  method?: string
  timing?: Timing
  remainingMs?: number
  elapsedMs?: number
  hasInk?: boolean
  id: string
  title: string
  started: number
  ended: number | null
  minutes: number
  deadline: number | null
  answered: number
  count: number
  correct: number
  essay: boolean
  objective: number
  mode: string
  paper?: string
}
export type Home = {
  localBank?: boolean
  offline?: {kind: 'pack' | 'cache'; count: number; revision?: string; papers?: number}
  serverNow: number
  today: string
  days: Record<string, { n: number; right: number; graded: number }>
  total: number
  graded: number
  correct: number
  streak: number
  goal: number
  region: string
  recent: Recent[]
  stars: string[]
  wrong: string[]
  topics: Topic[]
}
export type FocusRanges = [number, number][]
export type Question = {
  focus?: { analysis: FocusRanges; reference: FocusRanges }
  id: string
  title: string
  stem: string
  options: string[]
  answer?: string
  analysis?: string
  guide?: import('./Guide').GuideData
  kind: 'single' | 'multi' | 'essay'
  material: string
  materialId?: string
  topic: string
  subtopic: string
  skill?: string
  originalNum: number
}
export type Session = Recent & {
  stars: string[]
  questions: Question[]
  pos: number
  answers: Record<string, string>
  marks: Record<string, boolean>
  locked: Record<string, boolean>
  serverNow: number
}
export type Config = {
  method?: string
  timing?: Timing
  replaceId?: string
  mode: string
  paper?: string
  topic?: string
  subtopic?: string
  minutes?: number
  materialCount?: number
  year?: string
  region?: string
  count?: number
  ids?: string[]
}
export type Start = (cfg: Config) => Promise<void>
export type Context = {
  home: Home
  papers: Paper[]
  start: Start
  startMessage: string
  openPaper: (p: Paper) => void
  openTopic: (t: Topic) => void
  load: (id: string) => void
  abandon: (id: string) => Promise<void>
  go: (view: string) => void
}
export const nav = {
  home: '学习首页',
  topics: '专项练习',
  methods: '快速解题方法',
  papers: '真题套卷',
  mock: '模拟考试',
  wrong: '错题本',
  stars: '我的收藏',
  history: '学习记录',
  search: '搜索真题',
}
export type View = keyof typeof nav
export const deviceStore = () => import('/guest.js')
export const standalone =
  typeof document !== 'undefined' &&
  (location.protocol === 'file:' || !!document.querySelector('meta[name=shangan-standalone]'))
let identity: User | undefined
export async function localGuest(): Promise<User> {
  ;(await deviceStore()).preferLocal()
  return identity = {private:false,user:null,cloud:false}
}
export async function api<T>(url: string, body?: object): Promise<T> {
  // Never fall through to a cloud write if guest storage is unavailable.
  const me = url === '/auth/me'
  if (!me && !identity) throw new Error('请重新打开学习空间。')
  const headers = new Headers()
  if (body) headers.set('Content-Type', 'application/json')
  if (identity?.account) headers.set('X-Study-Account', identity.account)
  if(me) {
    const controller=new AbortController()
    const timer=setTimeout(()=>controller.abort(),2500)
    try {
      if(standalone || navigator.onLine===false || location.hash==='#offline') throw Error()
      const auth=await fetch(url,{cache:'no-store',redirect:'error',signal:controller.signal})
      if(!auth.ok || !auth.headers.get('content-type')?.includes('application/json')) throw Error()
      const data=await auth.json()
      if(typeof data?.cloud!=='boolean' || (data.cloud && (!data.user || !data.account))) throw Error()
      identity=data
    } catch {
      return await localGuest() as T
    } finally {clearTimeout(timer)}
    return identity as T
  }
  const res = !identity?.cloud
    ? await (await deviceStore()).localRequest(url, body)
    : await fetch(url, {
        method: body ? 'POST' : 'GET', headers, cache: 'no-store',
        body: body ? JSON.stringify(body) : undefined, keepalive: !!body,
      })
  if (res.status === 401 || res.redirected) {
    identity = undefined
    window.dispatchEvent(new Event('expired'))
    throw new Error('登录已过期，请重新打开学习空间。')
  }
  if (!res.headers.get('content-type')?.includes('application/json'))
    throw new Error('网络暂不可用，请重新打开学习空间。')
  const result = await res.json()
  if (!res.ok) throw new Error(result.error || '请求失败，请稍后重试')
  if (body && url.startsWith('/api/') && !(url === '/api/clock' && 'action' in body && body.action === 'pulse'))
    window.dispatchEvent(new Event('study-changed'))
  return result
}
export function format(n: number) {
  return n.toLocaleString('zh-CN')
}
export function pct(r: number, n: number) {
  return n ? Math.round((100 * r) / n) + '%' : '—'
}
export function dateText(t: number) {
  return new Date(t).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
export function duration(seconds: number) {
  const n = Math.floor(Math.max(seconds, 0))
  return [Math.floor(n / 3600), Math.floor((n % 3600) / 60), n % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}
export function TimeStatus({ run, serverNow }: { run: Recent; serverNow: number }) {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    setElapsed(0)
    if (!run.deadline) return
    const start = performance.now()
    const timer = setInterval(() => setElapsed(performance.now() - start), 1000)
    return () => clearInterval(timer)
  }, [run.deadline, serverNow])
  const left = run.deadline ? run.deadline - serverNow - elapsed : (run.remainingMs ?? run.minutes * 60000)
  return (
    <span className="time-status">
      {run.timing === 'daily' ? '日常模考' : '严格模考'} ·{' '}
      {left <= 0
        ? '已到时'
        : (run.deadline ? '计时中' : '已暂停') + ' · 剩余 ' + duration(Math.ceil(left / 1000))}
    </span>
  )
}
export const short = (title: string) =>
  title
    .replace('（网友回忆版）', '')
    .replace('网友回忆版', '')
    .replace(/(《.*?》)(试题|题)/, '$1真题')
export { byYear, yearMatcher, matchesYear } from '../../worker/years.mjs'
export const regions = (papers: Paper[]) =>
  [...new Set(papers.map((p) => p.region))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'zh-CN'))
function rank(s: string) {
  return s === '重庆' ? -2 : s === '国考' ? -1 : 0
}
export const ModalErrors = createContext('')
export function Modal({
  title,
  close,
  children,
  cls = '',
  closeLabel,
}: {
  closeLabel?: string
  title: string
  close: () => void
  children: ReactNode
  cls?: string
}) {
  const titleId = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const error = useContext(ModalErrors)
  useLayoutEffect(() => {
    const dlg = ref.current!
    dlg.showModal()
    return () => dlg.close()
  }, [])
  return (
    <dialog className={cls} ref={ref} aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); close() }}>
      <header className="modal-head">
        <h1 id={titleId}>{title}</h1>
        <button className="icon-btn" aria-label={closeLabel || '关闭'} onClick={close}>
          {closeLabel || <X size={20} />}
        </button>
      </header>
      {children}
      <ErrorText value={error} />
    </dialog>
  )
}
export function LoadingLabel({ children }: { children: string }) {
  return <span>{children.replace(/…$/, '')}<span className="loading-dots" aria-hidden="true"><i /><i /><i /></span></span>
}

export function StationeryState({ loading = false, compact = false, children }: {
  loading?: boolean; compact?: boolean; children: string
}) {
  return <div className={'stationery-state' + (compact ? ' compact-state' : '')} role="status">
    <img src={'/icons/' + (loading ? 'loading' : 'empty') + '.png'} width={compact ? 32 : 88} height={compact ? 32 : 88} alt="" />
    {loading ? <LoadingLabel>{children}</LoadingLabel> : <span>{children}</span>}
  </div>
}

export function ActivityStatus({ message }: { message: string }) {
  return message ? <div className="activity-status"><StationeryState loading compact>{message}</StationeryState></div> : null
}

export function Select({
  label,
  value,
  options,
  onChange,
  all,
}: {
  label: string
  value: string
  options: string[]
  onChange: (v: string) => void
  all?: string
}) {
  return (
    <label className="dropdown">
      <span className="sr">{label}</span>
      <select name={label} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {all && <option value="">{all}</option>}
        {options.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
      <ChevronDown size={15} />
    </label>
  )
}
type IndexItem = { value: string; label: string; sticker?: string }

export function IndexTabs({ label, value, items, set }: {
  label: string; value: string; items: IndexItem[]; set: (value: string) => void
}) {
  const group = useRef<HTMLDivElement>(null)
  function move(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const last = items.length - 1
    let next: number
    switch (event.key) {
      case 'ArrowRight': next = index === last ? 0 : index + 1; break
      case 'ArrowLeft': next = index === 0 ? last : index - 1; break
      case 'Home': next = 0; break
      case 'End': next = last; break
      default: return
    }
    event.preventDefault()
    group.current?.querySelectorAll('button')[next]?.focus()
    set(items[next].value)
  }
  const activeIndex = items.findIndex(item => item.value === value)
  return <div className="index-tabs" role="group" aria-label={label} ref={group}>
    {items.map((item, i) => (
      <button type="button" key={item.value} aria-pressed={value === item.value}
        tabIndex={i === Math.max(0, activeIndex) ? 0 : -1}
        onKeyDown={event => move(event, i)} onClick={() => set(item.value)}>
        {item.sticker && <img src={'/icons/' + item.sticker + '.png'} width="24" height="24" alt="" />}
        {item.label}
      </button>
    ))}
  </div>
}

export function Choices({
  segmentLabel,
  value,
  values,
  set,
}: {
  value: string
  values: string[]
  segmentLabel?: string
  set: (s: string) => void
}) {
  if (segmentLabel) return <IndexTabs label={segmentLabel} value={value} set={set}
    items={values.map(label => ({ label, value: label }))} />
  return (
    <div className="choices">
      {values.map((v) => (
        <button type="button" key={v} aria-pressed={v === value} onClick={() => set(v)}>
          {v}
        </button>
      ))}
    </div>
  )
}
export function ErrorText({ value }: { value: string }) {
  return value ? (
    <p className="error" role="alert">
      <CircleAlert size={16} />
      {value}
    </p>
  ) : null
}
export function MarkedText({ text, focus = [] }: {text: string; focus?: FocusRanges}) {
  const spans: ReactNode[] = []
  let offset = 0
  for (const [start, end] of focus) {
    if (start < offset || start >= end || end > text.length) continue
    spans.push(text.slice(offset, start), <mark key={start}>{text.slice(start, end)}</mark>)
    offset = end
  }
  return <>{spans}{text.slice(offset)}</>
}

export function Rich({ text, cls = '', focus }: { text: string; cls?: string; focus?: FocusRanges }) {
  const html = useMemo(() => {
    // Ranges refer to the original HTML, so apply them before the usual allowlist.
    let marked = ''
    let offset = 0
    for (const [start, end] of focus || []) {
      if (start < offset || start >= end || end > text.length) continue
      marked += text.slice(offset, start) + '<mark>' + text.slice(start, end) + '</mark>'
      offset = end
    }
    const safe = DOMPurify.sanitize(marked + text.slice(offset), {
      ALLOWED_TAGS: [
        'img',
        'p',
        'br',
        'b',
        'u',
        'em',
        'i',
        'strong',
        'mark',
        'sub',
        'sup',
        'table',
        'thead',
        'tbody',
        'tr',
        'th',
        'td',
      ],
      ALLOWED_ATTR: ['src', 'alt'],
      ALLOWED_URI_REGEXP:
        /^(?:\/(?:tarzan-img|formula)\/[\w.-]+$|https:\/\/(?:fb\.fenbike\.cn|fb\.fbstatic\.cn)\/)/i,
    })
    return { __html: safe }
  }, [text, focus])
  return (
    <div
      className={'rich ' + cls}
      onErrorCapture={(e) => {
        const img = e.target
        if (img instanceof HTMLImageElement) {
          if (img.classList.contains('broken')) return
          img.classList.add('broken')
          // Keep the original source and decode result for the exam readiness check.
          const note = document.createElement('span')
          note.className = 'missing-media'
          note.textContent = img.alt === '公式' ? '公式未加载' : '原题图片未加载'
          img.after(note)
        }
      }}
      dangerouslySetInnerHTML={html}
    />
  )
}
const topicStickers: Record<string, string> = {
  '资料分析': 'data',
  '数量关系': 'quantity',
  '判断推理': 'logic',
  '言语理解与表达': 'language',
  '言语理解': 'language',
  '常识判断': 'knowledge',
  '政治理论': 'theory',
  '考场策略': 'strategy',
}
export function TopicArt({ topic, size = 56 }: { topic: string; size?: number }) {
  return <img className="art" src={'/icons/' + (topicStickers[topic] ?? 'topics') + '.png'}
    alt="" width={size} height={size} />
}
