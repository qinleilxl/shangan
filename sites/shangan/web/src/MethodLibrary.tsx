import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Search, ChevronDown, ArrowLeft, ArrowUpRight, BookmarkTop } from './Icons'
import { StationeryState, api, Choices, IndexTabs, ErrorText, TopicArt, type Session } from './shared'
import { methodHash, methodNavigate, methodBack, WorkedExample, MethodPractice } from './MethodStudy'
import './methods.css'

type Lesson = {
  id: string
  topic: string
  title: string
  refs: { series: string; number: number; name: string }[]
  aliases: string[]
  essential?: { order: number; tip: string }
  priority?: string
  chapter: string
  cue: string
  steps: string[]
  questions: { id: string; title: string; originalNum: number }[]
}

export function createMethodCache() {
  let catalogue: Lesson[] | null = null
  let updatedAt = 0
  let pending: Promise<Lesson[]> | undefined
  return {
    get current() { return catalogue },
    load() {
      if (catalogue && Date.now() - updatedAt < 30 * 60_000) return Promise.resolve(catalogue)
      pending ??= api<Lesson[]>('/api/methods')
        .then(data => {
          catalogue = data
          updatedAt = Date.now()
          return data
        })
        .finally(() => { pending = undefined })
      return pending
    },
  }
}

export function MethodLibrary({ params, cache, inlinePractice = true }: {
  params: URLSearchParams
  cache: ReturnType<typeof createMethodCache>
  inlinePractice?: boolean
}) {
  const [catalogue, setLessons] = useState(cache.current)
  const lessons = catalogue ?? []
  const active = lessons.find(item => item.id === params.get('lesson'))
  const runId = params.get('run')
  const section = params.get('collection') === 'figures' ? 'figures' : params.get('collection') === 'essentials' ? 'essentials' : 'all'
  const essentials = section === 'essentials'
  const collectionBar = useRef<HTMLDivElement>(null)
  const [showTop, setShowTop] = useState(false)
  const [selected, setSelected] = useState('全部')
  const [scope, setScope] = useState('全部方法')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(20)
  const pageEnd = useRef<HTMLDivElement>(null)
  const lastCard = useRef<HTMLButtonElement | null>(null)
  const pageKey = active ? runId || active.id : 'gallery'
  const previousPage = useRef(pageKey)
  useLayoutEffect(() => {
    if (previousPage.current === pageKey) return
    previousPage.current = pageKey
    const position = history.state?.readerScroll || 0
    window.scrollTo({ top: position, behavior: 'instant' })
    const target = active
      ? document.querySelector<HTMLElement>(runId ? '.practice-page h1' : '.lesson-intro h1')
      : lastCard.current
    target?.focus({ preventScroll: true })
  }, [pageKey, active, runId])
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    setError('')
    cache.load()
      .then((data) => {
        if (active) {
          setLessons(data)
        }
      })
      .catch((e) => {
        if (active && !cache.current) setError(e.message || '方法暂时无法加载。')
      })
    return () => {
      active = false
    }
  }, [attempt, cache])

  useEffect(() => {
    const bar = collectionBar.current
    if (!bar) return
    const observer = new IntersectionObserver(([entry]) => {
      setShowTop(!entry.isIntersecting && entry.boundingClientRect.bottom < 0)
    }, { rootMargin: '160px 0px 0px' })
    observer.observe(bar)
    return () => observer.disconnect()
  }, [lessons])

  useEffect(() => {
    setQuery('')
    setScope('全部方法')
    setSelected('全部')
    setLimit(20)
  }, [section])

  function changeCollection(next: string) {
    if (section === next) return
    methodNavigate(methodHash(undefined, undefined, next))
  }
  function scrollToTop() {
    collectionBar.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true })
    window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }

  const collection = essentials
    ? lessons.filter(m => m.essential).sort((a, b) => a.essential!.order - b.essential!.order)
    : section === 'figures' ? lessons.filter(m => m.chapter === '图形推理') : lessons

  const normalize = (value: string) => value.toLowerCase().replace(/\s+/g, '')
  const needle = normalize(query)
  const matches = collection.filter((m) => {
    if (selected !== '全部' && selected !== m.topic) return false
    if (scope === '优先清单' && !m.priority) return false
    if (!['全部方法', '优先清单'].includes(scope) && !m.refs.some((r) => r.series === scope)) return false
    if (!needle) return true
    if (/^(?:总表|专项篇|补充篇)?\d+$/.test(needle)) {
      return m.refs.some((r) => needle === String(r.number) || needle === r.series + r.number) ||
        m.title.includes(needle)
    }
    return [m.title, m.topic, m.chapter, m.priority || '', ...m.aliases,
      ...m.refs.flatMap((r) => [r.series + r.number, r.name])].some((v) => normalize(v).includes(needle))
  })
  if (!['全部方法', '优先清单'].includes(scope)) {
    const number = (m: Lesson) => m.refs.find((r) => r.series === scope)!.number
    matches.sort((a, b) => number(a) - number(b))
  }
  const hasMore = matches.length > limit
  useEffect(() => {
    const end = pageEnd.current
    if (active || !hasMore || !end) return
    let watching = true
    const observer = new IntersectionObserver(([entry]) => {
      if (!watching || !entry.isIntersecting) return
      watching = false
      observer.disconnect()
      setLimit(limit + 20)
    }, { rootMargin: '0px 0px 500px 0px' })
    observer.observe(end)
    return () => {
      watching = false
      observer.disconnect()
    }
  }, [hasMore, limit, query, scope, selected, section, active])

  if (error)
    return (
      <div>
        <ErrorText value={error} />
        <button onClick={() => retry(attempt + 1)}>重新加载</button>
      </div>
    )
  if (!catalogue) return <StationeryState loading>正在加载解题方法…</StationeryState>
  if (!lessons.length) return <StationeryState>当前题库暂无配套真题。</StationeryState>
  return (
    <>
    <section hidden={!!active} className="method-library" aria-label="解题方法">
      <h1 className="section-title"><img src="/icons/methods.png" alt="" />快速解题方法</h1>
      <div className="method-index">
        <div ref={collectionBar}>
          <IndexTabs label="方法分类" value={section} set={changeCollection}
            items={[{ value: 'all', label: '全部方法', sticker: 'papers' }, { value: 'essentials', label: '精华方法', sticker: 'stars' }, { value: 'figures', label: '图形推理', sticker: 'logic' }]} />
        </div>
        <search className="method-filters" aria-label="筛选快速方法">
          <label className="searchbox"><Search size={18} /><input type="search" aria-label="搜索方法" placeholder="搜方法、别名或编号，如「专项篇 66」"
            value={query} onChange={(e) => { setQuery(e.target.value); setSelected('全部'); setLimit(20) }} /></label>
          {section === 'all' && <label className="dropdown"><span className="sr">筛选范围</span><select name="scope" aria-label="筛选范围" value={scope} onChange={(e) => { setScope(e.target.value); setLimit(20) }}>
            {['全部方法', '总表', '补充篇', '专项篇', '优先清单'].map((v) =>
              <option key={v} value={v}>{v === '全部方法' ? '全部范围' : v}</option>)}
          </select><ChevronDown size={15} /></label>}
        </search>
        {section !== 'figures' && <Choices value={selected} set={(v) => { setSelected(v); setLimit(20) }} values={['全部', ...new Set(collection.map((m) => m.topic))]} />}
      </div>
      <p className="method-count" role="status">{section === 'figures' ? '图形推理 · ' : essentials ? '精华方法 · ' : scope === '优先清单' ? '优先掌握的 30 组技巧 · ' : ''}{matches.length} 种方法</p>
      <div className="method-grid">
        {matches.slice(0, limit).map((lesson) => (
          <button className="method-card" key={lesson.id} onClick={event => { lastCard.current = event.currentTarget; methodNavigate(methodHash(lesson.id, undefined, section)) }}>
            <span className="method-topic"><TopicArt topic={lesson.topic} size={28} />{lesson.topic}</span>
            <strong>{lesson.title}</strong>
            <span className="method-cue">{essentials ? lesson.essential!.tip : lesson.cue}</span>
            <span className="method-foot">
              <img src="/icons/answercard.png" width="23" height="23" alt="" />{lesson.questions.length} 道配套真题
              <ArrowUpRight size={16} aria-hidden="true" />
            </span>
          </button>
        ))}
      </div>
      {showTop && !active && <button type="button" className="method-back-top" aria-label="回到顶部" title="回到顶部" onClick={scrollToTop}>
        <BookmarkTop size={25} /><span>回到顶部</span>
      </button>}
      {matches.length === 0 && <StationeryState>没有找到匹配的方法。可以换个关键词或调整筛选条件。</StationeryState>}
      {hasMore && <div className="method-page-end" ref={pageEnd} aria-hidden="true" />}
    </section>
      {active && (
        <MethodDetail key={active.id} lesson={active} runId={inlinePractice ? runId : null} section={section} />
      )}
    </>
  )
}

function MethodDetail({ lesson, runId, section }: { lesson: Lesson; runId: string | null; section: string }) {
  const [opening, setOpening] = useState('')
  const [error, setError] = useState('')
  const starting = useRef(false)
  async function openQuestion(question: string) {
    if (starting.current) return
    const from = location.hash
    starting.current = true; setOpening(question); setError('')
    try {
      const session = await api<Session>('/api/start', { mode: 'method', method: lesson.id, quick: true, question })
      if (location.hash === from) methodNavigate(methodHash(lesson.id, session.id, section))
    } catch (e) { setError(e instanceof Error ? e.message : '真题暂时无法打开。') }
    finally { starting.current = false; setOpening('') }
  }
  const fromHistory = history.state?.methodParent?.split('?')[0] === '#history'
  const backLabel = fromHistory ? '返回学习记录' : '返回解题方法'
  const back = () => methodBack(fromHistory ? '#history' : methodHash(lesson.id, undefined, section))
  return <>
    <article className="method-detail reader-page" aria-label={lesson.title} hidden={!!runId}>
      <div className="reader-actions">
        <button className="reader-back" onClick={() => methodBack(methodHash(undefined, undefined, section))}><ArrowLeft size={18} />返回方法列表</button>
        <button className="reader-jump" onClick={() => document.getElementById('related-questions')?.focus()}>配套真题（{lesson.questions.length}）</button>
      </div>
      <header className="lesson-intro">
        <div><p className="method-topic">{lesson.topic} · {lesson.chapter}</p>
        <h1 tabIndex={-1}>{lesson.title}</h1><p>{lesson.essential?.tip || lesson.cue}</p></div>
        <img src="/icons/lesson.png" width="82" height="82" alt="" />
      </header>
        {lesson.questions.length ? <WorkedExample method={lesson.id} /> : <p className="hint">本机可查看方法步骤。导入题库或联网后可练配套真题。</p>}
      <details className="lesson-recap"><summary>方法步骤速查</summary>
        <ol>{lesson.steps.map((step,i) => <li key={i}>{step}</li>)}</ol></details>
      <h2 id="related-questions" tabIndex={-1}>配套真题（{lesson.questions.length} 题）</h2>
      <ul className="method-question-list">{lesson.questions.map(q => <li key={q.id}>
        <button aria-disabled={!!opening} onClick={() => openQuestion(q.id)}><img src="/icons/answercard.png" width="26" height="26" alt="" /><span>{opening === q.id ? '正在打开这道真题…' : q.title + ' · 第 ' + q.originalNum + ' 题'}</span><ArrowUpRight size={17}/></button>
      </li>)}</ul>
      <ErrorText value={error} />
      <div className="method-notes">
        {lesson.refs.length > 0 && <p>{lesson.refs.map(r => r.series + ' ' + r.number + '「' + r.name + '」').join('、')}</p>}
        {lesson.aliases.length > 0 && <p>别名 · {lesson.aliases.join('、')}</p>}
        {lesson.priority && <p>优先清单 · {lesson.priority}</p>}
      </div>
    </article>
    {runId && <article key={runId} className="practice-page reader-page">
      <button className="reader-back" onClick={back}><ArrowLeft size={18} />{backLabel}</button>
      <h1 tabIndex={-1}>{lesson.title} · 逐题练习</h1>
      <MethodPractice id={runId} method={lesson.id} back={back} backLabel={backLabel} />
    </article>}
  </>
}
