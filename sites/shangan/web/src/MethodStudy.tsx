import { useLibraryRead } from './libraryCache'
import { useEffect, useRef, useState } from 'react'
import { ActivityStatus, StationeryState, api, ErrorText, Rich, type Question, type Session, type FocusRanges } from './shared'
import { Guide } from './Guide'

export function methodHash(lesson?: string, run?: string, section = 'all') {
  const params = new URLSearchParams()
  if (section === 'essentials' || section === 'figures') params.set('collection', section)
  if (lesson) params.set('lesson', lesson)
  if (run) params.set('run', run)
  // Older Android WebViews support URLSearchParams but lack its size getter.
  const query = params.toString()
  return query ? '#methods?' + query : '#methods'
}

export function methodNavigate(hash: string, replace = false) {
  const oldURL = location.href
  if (replace) history.replaceState(null, '', hash)
  else {
    history.replaceState({ ...history.state, readerScroll: window.scrollY }, '')
    history.pushState({ methodParent: location.hash }, '', hash)
  }
  window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: location.href }))
}
export function methodBack(fallback: string) {
  if (history.state?.methodParent) history.back()
  else methodNavigate(fallback, true)
}

type StepFigure = { src: string; pen: number; regions: number[][]; points: number[][]; lines: number[][]; width: number; height: number; crop: [number, number, number, number] }

function MarkedFigure({ figure, label }: { figure: StepFigure; label: string }) {
  const [failed, setFailed] = useState(false)
  const [x, y, w, h] = figure.crop
  if (failed) return <small>此步原图暂时无法加载。</small>
  const bounds = { left: -100 * x / w + '%', top: -100 * y / h + '%',
    width: 100 * figure.width / w + '%', height: 100 * figure.height / h + '%' }
  const { pen } = figure
  const marks = <>
    {figure.regions.map(([l,t,r,b],i) => <rect key={'r'+i} x={l} y={t} width={r-l} height={b-t} rx={pen*1.6} />)}
    {figure.points.map(([a,b],i) => <circle key={'p'+i} cx={a} cy={b} r={pen*2.6} />)}
    {figure.lines.map(([a,b,c,d],i) => <line key={'l'+i} x1={a} y1={b} x2={c} y2={d} strokeDasharray={pen*3 + ' ' + pen*1.6} />)}
  </>
  return <figure className="stage-figure" aria-label={label}
    style={{ aspectRatio: w / h, maxWidth: Math.min(440, 260 * w / h) }}>
    <img src={figure.src} alt={label + '，橙色标注处为本步观察位置'} style={bounds} onError={() => setFailed(true)} />
    <svg style={bounds} viewBox={`0 0 ${figure.width} ${figure.height}`} fill="none" aria-hidden="true">
      <g stroke="white" strokeWidth={pen*2.1}>{marks}</g><g stroke="#be531e" strokeWidth={pen}>{marks}</g>
    </svg>
  </figure>
}

type Example = { signals: {label: string; text: string; range: [number, number]}[]; stages: {title: string; html: string; focus: FocusRanges; figure?: StepFigure}[]; cue: string; evidenceFocus: FocusRanges; parts: { base: number; gain: number; caption: string } | null; question: Question; application: string; evidence: string; diagram: { label: string; text: string }[] }
const letter = (i: number) => String.fromCharCode(65 + i)

export function WorkedExample({ method }: { method: string }) {
  const { value: example, error, retry } = useLibraryRead<Example>('/api/method-example?method=' + encodeURIComponent(method))
  if (error && !example) return <div><ErrorText value={error} /><button onClick={retry}>重试例题</button></div>
  if (!example) return <StationeryState loading>正在加载真题示例…</StationeryState>
  const q = example.question
  const correct = [...(q.answer || '')].map(key => [key, q.options[key.charCodeAt(0) - 65]] as const).filter(([,text]) => text)
  const signalsIn = (source: string) => example.signals.filter(s => s.label === source).map(s => s.range).sort((a,b) => a[0] - b[0])
  return <div className="lesson-spread">
    <section className="example-sheet" aria-label="例题原题">
      <h2>例题原题</h2>
      <small>{q.title} · 第 {q.originalNum} 题</small>
      <Rich text={q.stem} cls="stem" focus={signalsIn('题干')} />
      {q.material && <details className="source-material"><summary>查看这题的完整材料</summary><Rich text={q.material} focus={signalsIn('材料')} /></details>}
      <div className="worked-options">{q.options.map((o,i) => <div className="method-option" key={i}><b>{letter(i)}</b><Rich text={o} /></div>)}</div>
    </section>
    <section className="worked-example" aria-label="例题拆解">
      <h2>这题怎么解</h2>
      <div className="example-clue"><b>从哪里入手</b><p>{example.cue}</p>
        {example.signals.length > 0 && <ul className="source-signals">{example.signals.map(signal =>
          <li key={signal.label + signal.range[0]}>{signal.label} · <strong>{signal.text}</strong></li>)}</ul>}</div>
      {example.parts && <figure className="method-parts">
        <div aria-hidden="true">{Array.from({length: example.parts.base + example.parts.gain}, (_, i) =>
          <span key={i} className={i >= example.parts!.base ? 'gain' : undefined} />)}</div>
        <figcaption>{example.parts.caption}</figcaption>
      </figure>}
      <ol className="reasoning-steps">{example.stages.map((stage,i) =>
        <li key={i}><h3>{stage.title}</h3>{stage.figure && <MarkedFigure figure={stage.figure} label={stage.title} />}<Rich text={stage.html} focus={stage.focus} /></li>)}</ol>
      <div className="example-answer"><b>核对答案</b>{correct.map(([key,text]) =>
        <div key={key} className="method-option"><b>{key}</b><Rich text={text} /></div>)}</div>
      {q.analysis && <details><summary>查看原卷完整解析</summary><Rich text={q.analysis} focus={q.focus?.analysis} /></details>}
    </section>
  </div>
}

export function MethodPractice({ id, method, back, backLabel }: { id: string; method: string; back: () => void; backLabel: string }) {
  const [run, setRun] = useState<Session>()
  const [choice, setChoice] = useState('')
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  const [activity, setActivity] = useState('')
  const busy = !!activity
  const writing = useRef(false)
  const mounted = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const pendingScroll = useRef(false)
  useEffect(() => {
    let alive = true
    mounted.current = true
    setError('')
    api<Session>('/api/session?id=' + encodeURIComponent(id)).then(value => {
      if (value.method !== method || value.minutes) throw new Error('这条记录不属于当前方法的逐题练习。')
      if (alive) { setRun(value); setChoice(value.answers[value.questions[value.pos].id] || '') }
    }).catch(e => { if (alive) setError(e.message) })
    return () => { alive = false; mounted.current = false }
  }, [id, method, attempt])
  useEffect(() => {
    if (pendingScroll.current) { pendingScroll.current = false; heading.current?.focus(); heading.current?.scrollIntoView({ block: 'nearest' }) }
  }, [run?.pos])

  async function change(pos: number, answer?: string) {
    if (!run || writing.current) return
    writing.current = true
    if (answer !== undefined) setChoice(answer)
    setActivity(answer !== undefined ? '正在核对答案…' : '正在读取第 ' + (pos + 1) + ' 题…')
    setError('')
    try {
      if (!run.ended) {
        await api('/api/update', answer === undefined ? { id, pos } :
          { id, pos, choice: answer, base: run.answers[run.questions[pos].id] || '', lock: true })
      }
      const next = await api<Session>('/api/session?id=' + encodeURIComponent(id))
      if (!mounted.current) return
      // A completed session keeps its last saved position. Review navigation stays local.
      pendingScroll.current = run.pos !== pos
      setRun({ ...next, pos }); setChoice(next.answers[next.questions[pos].id] || '')
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : '暂时无法保存，请重试。')
    } finally {
      writing.current = false
      if (mounted.current) setActivity('')
    }
  }
  if (!run) return error ? <><ErrorText value={error} /><button onClick={() => retry(attempt + 1)}>重新加载</button></> : <StationeryState loading>正在载入真题…</StationeryState>
  const q = run.questions[run.pos]
  const checked = !!q.answer
  const actual = run.answers[q.id] || ''
  const choose = (key: string) => {
    if (checked || busy) return
    if (q.kind === 'multi') setChoice(v => v.includes(key) ? v.replace(key, '') : [...v, key].sort().join(''))
    else void change(run.pos, key)
  }
  return <section className="method-practice">
    <h2 ref={heading} tabIndex={-1}>第 {run.pos + 1} / {run.questions.length} 题</h2>
    <small>{q.title} · 原卷第 {q.originalNum} 题</small>
    {q.material && <details key={q.id} open><summary>题目材料</summary><Rich text={q.material} /></details>}
    <Rich text={q.stem} cls="stem" />
    <div className="options">{q.options.map((o, i) => {
      const key = letter(i)
      return <button key={key} disabled={busy || checked} aria-pressed={(checked ? actual : choice).includes(key)}
        className={checked && q.answer?.includes(key) ? 'correct' : checked && actual.includes(key) ? 'incorrect' : choice.includes(key) ? 'selected' : ''}
        onClick={() => choose(key)}><b>{key}</b><Rich text={o} /></button>
    })}</div>
    {!checked && q.kind === 'multi' && <button className="primary" disabled={busy || !choice} onClick={() => change(run.pos, choice)}>核对本题</button>}
    <ActivityStatus message={activity} />
    {checked && <div className="method-feedback">
      <p role="status"><b>{!actual ? '此题未作答' : actual === q.answer ? '答对了' : '答错了'}</b>　{actual && '你选了 ' + actual + '，'}正确答案 {q.answer}</p>
      {q.guide && <Guide guide={q.guide} choice={actual} />}
      {q.analysis && <Rich text={q.analysis} focus={q.focus?.analysis} />}
    </div>}
    <ErrorText value={error} />
    {error && <button onClick={() => { setRun(undefined); retry(attempt + 1) }}>刷新本题</button>}
    <div className="method-controls">
      <button className="outline" onClick={back}>{backLabel}</button>
      {run.pos > 0 && <button className="outline" disabled={busy} onClick={() => change(run.pos - 1)}>上一题</button>}
      {run.pos < run.questions.length - 1 && <button className="primary" disabled={busy} onClick={() => change(run.pos + 1)}>下一题</button>}
    </div>
  </section>
}
