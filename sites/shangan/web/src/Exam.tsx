import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  CloudCheck,
  Tablet,
  CloudUpload,
  CloudOff,
  Flag,
  LayoutGrid,
  Star,
  Timer,
  X,
} from './Icons'
import {
  StationeryState,
  ActivityStatus,
  api,
  duration,
  ErrorText,
  Modal,
  pct,
  Rich,
  short,
  type Question,
  type Session,
  type Start,
} from './shared'

import { Guide } from './Guide'
import { useExamClock } from './useExamClock'
import { useReading } from './useReading'
import { QuestionBody } from './QuestionBody'
import { useQuestionSwipe } from './useQuestionSwipe'

type Props = {
  cloud: boolean
  initial: Session
  stars: string[]
  exit: () => void
  start: Start
  onStar: (ids: string[]) => void
}
export function Exam({ cloud, initial, stars, exit, start, onStar }: Props) {
  const [s, setS] = useState(initial)
  const [pos, setPos] = useState(initial.pos)
  const [answers, setAnswers] = useState(initial.answers)
  const [marks, setMarks] = useState(initial.marks)
  const [report, setReport] = useState(!!initial.ended)
  const reportHeading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (report) {
      reportHeading.current?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    }
  }, [report])
  const [dialog, setDialog] = useState<'exit' | 'finish' | 'grid' | ''>('')
  const [error, setError] = useState('')
  const [operation, setOperation] = useState('')
  const working = !!operation
  const [saving, setSaving] = useState(false)
  const clock = useExamClock(initial, !!s.ended, restoreSession)
  const pending = useRef(Promise.resolve())
  const unsaved = useRef(new Map<number, string>())
  const pendingMarks = useRef(new Map<number, boolean>())
  const counter = useRef(0)
  const synced = useRef({ ...initial.answers })
  const timer = useRef<number | undefined>(undefined)
  const submitting = useRef(false)
  const q = s.questions[pos],
    answer = answers[q.id] || ''
  const reading = useReading(s.questions, pos)
  const total = s.questions.length,
    timed = s.minutes > 0
  const locked = q.answer !== undefined || !!s.ended
  const answered = s.questions.filter((q) => answers[q.id]?.trim()).length
  const scored = s.questions.filter((q) => q.kind !== 'essay')
  const wrong = scored.filter((q) => answers[q.id] && answers[q.id] !== q.answer)
  const left = timed ? clock.seconds : null
  const [timeoutFailed, setTimeoutFailed] = useState(false)
  const [destination, setDestination] = useState<number | null>(null)
  const moving = destination !== null
  const sheet = useQuestionSwipe(pos, total, !report && !dialog && !working && !moving && clock.ready, jump)
  const [savingStar, setSavingStar] = useState('')
  function send(p: number, extra: object = {}) {
    const seq = ++counter.current
    setSaving(true)
    const task = pending.current
      .then(async () => {
        const choice = unsaved.current.get(p)
        const mark = pendingMarks.current.get(p)
        const r = await api<{ ended?: number; question?: Question }>('/api/update', {
          id: s.id,
          pos: p,
          choice,
          mark,
          base: synced.current[s.questions[p].id] || '',
          ...extra,
        })
        if (r.ended) {
          unsaved.current.clear()
          pendingMarks.current.clear()
          void finish()
          return
        }
        if (choice !== undefined) synced.current[s.questions[p].id] = choice
        if (unsaved.current.get(p) === choice) unsaved.current.delete(p)
        if (pendingMarks.current.get(p) === mark) pendingMarks.current.delete(p)
        if (r.question)
          setS((prev) => ({
            ...prev,
            questions: prev.questions.map((x) => (x.id === r.question!.id ? r.question! : x)),
          }))
        setError('')
      })
      .finally(() => {
        if (seq === counter.current) setSaving(false)
      })
    pending.current = task.catch((e) => setError('尚未保存。' + e.message))
    return task
  }
  async function flush() {
    clearTimeout(timer.current)
    await pending.current
    for (const p of new Set([...unsaved.current.keys(), ...pendingMarks.current.keys()])) await send(p)
  }
  async function finish() {
    if (submitting.current || s.ended) return
    submitting.current = true
    setOperation('正在批阅答卷…')
    setDialog('')
    try {
      await flush()
      const result = await api<Session>('/api/finish', { id: s.id })
      setS(result)
      setAnswers(result.answers)
      setReport(true)
      setTimeoutFailed(false)
      setError('')
      window.scrollTo(0, 0)
    } catch (e) {
      setError('交卷未完成，请重试。' + (e as Error).message)
      setTimeoutFailed(true)
    } finally {
      submitting.current = false
      setOperation('')
    }
  }
  useEffect(() => {
    if (clock.expired && !s.ended && !timeoutFailed) void finish()
  }, [clock.expired, s.ended, timeoutFailed])
  useEffect(() => {
    function persist() {
      if (unsaved.current.size || pendingMarks.current.size) void flush().catch(() => {})
    }
    const onHide = () => {
      if (document.hidden) persist()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', persist)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', persist)
      persist()
    }
  }, [])
  async function restoreSession(current: () => boolean) {
    await flush()
    if (!current() || submitting.current) return
    const seen = counter.current
    const latest = await api<Session>('/api/session?id=' + encodeURIComponent(s.id))
    if (
      !current() ||
      seen !== counter.current ||
      unsaved.current.size ||
      pendingMarks.current.size ||
      submitting.current
    )
      return
    synced.current = { ...latest.answers }
    // The timer will inspect the newly restored question's figures after this
    // call. Commit the new position before handing control back to the clock.
    flushSync(() => {
      setS(latest)
      onStar(latest.stars)
      setAnswers(latest.answers)
      setMarks(latest.marks)
      setPos(latest.pos)
      if (latest.ended) setReport(true)
      setError('')
    })
    if (latest.ended) onDone()
  }
  const syncVisible = useEffectEvent(async (current: () => boolean) => {
    if (document.hidden || working || moving || submitting.current) return
    try {
      await restoreSession(current)
    } catch (e) {
      if (current()) setError('保存失败。' + (e as Error).message)
    }
  })
  useEffect(() => {
    if (s.ended) return
    let live = true
    const sync = () => void syncVisible(() => live && !document.hidden)
    // Managed exams await this read in the clock's foreground transition.
    if (s.timing) {
      // While running, a network reconnect should also refresh the current
      // answer. A stopped clock handles its own reconnect/retry.
      const online = () => {
        if (clock.ready) sync()
      }
      window.addEventListener('online', online)
      return () => {
        live = false
        window.removeEventListener('online', online)
      }
    }
    window.addEventListener('online', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      live = false
      window.removeEventListener('online', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [s.id, s.ended, s.timing, clock.ready])
  function choose(choice: string) {
    if (locked || working || moving || left === 0) return
    setAnswers((old) => ({ ...old, [q.id]: choice }))
    unsaved.current.set(pos, choice)
    setSaving(true)
    clearTimeout(timer.current)
    if (q.kind === 'essay') timer.current = window.setTimeout(() => send(pos), 400)
    else void send(pos)
  }
  async function jump(i: number) {
    if (working || moving) return
    if (!s.ended) {
      setDestination(i)
      try {
        await flush()
        await send(i)
      } catch {
        return
      } finally {
        setDestination(null)
      }
    }
    setDialog('')
    setReport(false)
    setPos(i)
    window.scrollTo(0, 0)
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.question h2')?.focus())
  }
  async function confirm() {
    if (working || moving) return
    setOperation('正在核对答案…')
    try {
      await flush()
      await send(pos, { lock: true })
    } catch {
      /* send keeps the error visible */
    } finally {
      setOperation('')
    }
  }
  async function leave() {
    if (working || moving) return
    setOperation('正在保存学习进度…')
    try {
      await flush()
      await clock.leave()
      exit()
    } catch (e) {
      setDialog('')
      setError('退出未完成，请重试。' + (e as Error).message)
      setOperation('')
    }
  }
  const toggleStar = async () => {
    if (savingStar) return
    setSavingStar(q.id)
    try {
      onStar(await api<string[]>('/api/star', { id: q.id, enabled: !stars.includes(q.id) }))
    } catch (e) {
      setError((e as Error).message)
    } finally { setSavingStar('') }
  }
  const grid = (
    <div className={report ? "answer-grid report-grid" : "answer-grid"}>
      {s.questions.map((item, i) => {
        const chosen = answers[item.id]?.trim()
        const grade =
          chosen && item.answer !== undefined && item.kind !== 'essay'
            ? chosen === item.answer
              ? 'right'
              : 'incorrect'
            : chosen
              ? 'filled'
              : ''
        const label = grade === 'right' ? '答对' : grade === 'incorrect' ? '答错' : chosen ? '已答' : '未答'
        return (
          <button
            key={item.id}
            className={grade + (i === pos && !report ? ' current' : '')}
            aria-label={
              '第 ' +
              (i + 1) +
              ' 题，' +
              label +
              (marks[item.id] ? '，已标记' : '')
            }
            onClick={() => jump(i)}
          >
            {i + 1}
            {report && <small>{label}</small>}
            {marks[item.id] && <b />}
          </button>
        )
      })}
    </div>
  )
  if (report) {
    const correct = scored.filter((q) => answers[q.id]?.trim() && answers[q.id] === q.answer).length
    const bySkill = s.mode === 'topic' || s.mode === 'method'
    const groups = new Map<string, { count: number; correct: number }>()
    for (const q of scored) {
      const name = (bySkill && (q.skill || q.subtopic)) || q.topic
      const group = groups.get(name) ?? { count: 0, correct: 0 }
      group.count += 1
      if (answers[q.id]?.trim() && answers[q.id] === q.answer) group.correct += 1
      groups.set(name, group)
    }
    const elapsed = Math.max(0, Math.round((s.elapsedMs ?? s.ended! - s.started) / 1000))
    return (
      <main className="report page">
        <button className="plain" onClick={exit}>
          <ArrowLeft size={16} />
          返回学习首页
        </button>
        <article className="panel compact">
          <h1 ref={reportHeading} tabIndex={-1}><img className="report-sticker" src="/icons/report.png" width="54" height="54" alt="" />答题报告</h1>
          <p className="muted">{s.title}</p>
          <div className="summary-numbers">
            <div>
              <span>{!scored.length ? '已作答' : '练习得分'}</span>
              <strong>
                {!scored.length ? answered + ' / ' + total : ((correct * 100) / scored.length).toFixed(1)}
              </strong>
            </div>
            {scored.length > 0 && (
              <>
                <div><span>答对</span><strong>{correct} 题</strong></div>
                <div><span>答错</span><strong>{wrong.length} 题</strong></div>
              </>
            )}
            <div>
              <span>未作答</span>
              <strong>{total - answered} 题</strong>
            </div>
            <div>
              <span>用时</span>
              <strong>{duration(elapsed)}</strong>
            </div>
          </div>
          <p className="hint">
            {s.essay
              ? '主观题由你自行复盘，已保存作答原文。'
              : '客观题等权折算为百分制，未答不计分，主观题自行复盘。练习分仅供参考。'}
          </p>
          {scored.length > 0 && (
            <section className="breakdown" aria-label="考点表现">
              <h2>考点表现</h2>
              {Array.from(groups, ([name, group]) => (
                <div key={name}>
                  <span>{name}</span>
                  <progress value={group.correct} max={group.count} aria-label={name + '得分率'} />
                  <span>答对 {group.correct} / {group.count}</span>
                  <b>{pct(group.correct, group.count)}</b>
                </div>
              ))}
            </section>
          )}
          <div className="buttons">
            <button className="primary" onClick={() => jump(0)}>
              {s.essay ? '查看作答' : '查看解析'}
            </button>
            {!!wrong.length && (
              <button
                className="outline"
                onClick={() => start({ mode: 'review', ids: wrong.map((q) => q.id) })}
              >
                重练错题（{wrong.length}）
              </button>
            )}
            <button className="outline" onClick={exit}>
              返回首页
            </button>
          </div>
          <h2>逐题结果</h2>
          {grid}
        </article>
      </main>
    )
  }
  const isStar = stars.includes(q.id)
  const activity = operation || (destination !== null ? '正在读取第 ' + (destination + 1) + ' 题…' :
    !clock.ready && !clock.error && !clock.expired ? '正在加载试题并同步计时…' : '')
  return (
    <main className={reading.split ? "exam page reading-exam" : "exam page"}>
      <div className="exam-head">
        <button className="plain" onClick={() => (s.ended ? setReport(true) : setDialog('exit'))}>
          <ChevronLeft size={19} />
          {s.ended ? '返回报告' : '退出答题'}
        </button>
        <h1>{short(s.title)}</h1>
        {!s.ended && (
          <div className={'time ' + (timed ? 'timed' : '')}>
            {timed ? <Timer size={18} /> : <Clock3 size={18} />}
            {duration(clock.seconds)}
          </div>
        )}
      </div>
      {!dialog && <ActivityStatus message={activity} />}
      <ErrorText value={error} />
      {clock.error && (
        <div className="buttons">
          <ErrorText value={clock.error} />
          <button className="outline" onClick={clock.retry}>
            重试计时
          </button>
        </div>
      )}
      {timeoutFailed && (
        <button className="primary" onClick={() => finish()}>
          重新交卷
        </button>
      )}
      <div className="desk" inert={!clock.ready}>
        <section ref={sheet} className="question panel" style={{ touchAction: 'pan-y pinch-zoom' }}>
          <div className="between">
            <h2 tabIndex={-1}>
              <span>{pos + 1}</span> / {total}{' '}
              <em>{q.kind === 'single' ? '单选题' : q.kind === 'multi' ? '多选或不定项' : '主观题'}</em>
            </h2>
            <div className="tools">
              {!s.ended && (
                <button
                  aria-pressed={!!marks[q.id]}
                  className="plain"
                  onClick={() => {
                    const mark = !marks[q.id]
                    setMarks({ ...marks, [q.id]: mark })
                    pendingMarks.current.set(pos, mark)
                    void send(pos)
                  }}
                >
                  <Flag size={17} fill={marks[q.id] ? 'currentColor' : 'none'} />
                  {marks[q.id] ? '已标记' : '标记'}
                </button>
              )}
              <button className="plain" aria-pressed={isStar} disabled={!!savingStar} onClick={toggleStar}>
                <Star size={18} fill={isStar ? 'currentColor' : 'none'} />
                {savingStar === q.id ? '正在保存…' : isStar ? '已收藏' : '收藏'}
              </button>
              <button className="plain mobile-grid" onClick={() => setDialog('grid')}>
                <LayoutGrid size={18} />
                答题卡
              </button>
            </div>
          </div>
          {!s.ended && (
            <div className={'sync-note session-sync' + (error ? ' fault' : '')} role="status">
              {error ? <CloudOff size={15} /> : !cloud ? <Tablet size={15} /> : saving ? <CloudUpload size={15} /> : <CloudCheck size={15} />}
              {cloud ? (error ? '同步未完成' : saving ? '正在同步…' : '已同步到云端') : (error ? '本机保存失败' : saving ? '正在保存…' : '已保存到本机')}
            </div>
          )}
          <p className="origin">
            {q.title} · 第 {q.originalNum} 题
            {s.mode === 'topic' && q.skill && ' · ' + q.topic + ' · ' + q.skill}
          </p>
          <QuestionBody reading={reading} passage={<Rich text={q.material} />}>
            <Rich cls="stem" text={q.stem} />
            {q.kind === 'essay' ? (
              <label className="essay">
                我的作答
                <textarea
                  value={answer}
                  maxLength={10000}
                  disabled={locked || left === 0 || moving}
                  onChange={(e) => choose(e.target.value)}
                  placeholder="在这里输入你的答案…"
                />
                <small>已写 {answer.trim().length} 字</small>
              </label>
            ) : (
              <div className="options">
                {q.options.map((o, i) => {
                  const v = String.fromCharCode(65 + i),
                    selected = answer.includes(v)
                  const yes = locked && q.answer?.includes(v)
                  const no = locked && !yes && selected
                  return (
                    <button
                      key={v}
                      disabled={locked || working || left === 0 || moving}
                      aria-pressed={selected}
                      className={yes ? 'right' : no ? 'incorrect' : selected ? 'selected' : ''}
                      onClick={() =>
                        choose(
                          q.kind === 'multi'
                            ? selected
                              ? answer.replace(v, '')
                              : [...answer, v].sort().join('')
                            : v,
                        )
                      }
                    >
                      <b>{v}</b>
                      <Rich text={o} />
                      {yes ? <Check size={20} /> : no ? <X size={20} /> : null}
                    </button>
                  )
                })}
              </div>
            )}
            {locked && (
              <div className="analysis">
                <h3>
                  {q.kind === 'essay'
                    ? '作答复盘'
                    : !answer
                      ? '未作答'
                      : q.answer === answer
                        ? '回答正确'
                        : '回答错误'}
                </h3>
                {q.kind !== 'essay' ? (
                  <p>
                    参考答案 <strong>{q.answer}</strong>　你的答案 <b>{answer || '未答'}</b>
                  </p>
                ) : (
                  q.answer && <Rich text={q.answer} focus={q.focus?.reference} />
                )}
                <div className="muted">{[q.topic, q.skill || q.subtopic].filter(Boolean).join(' · ')}</div>
                {q.guide && <Guide key={q.id} guide={q.guide} choice={answer} />}
                {q.analysis ? <Rich text={q.analysis} focus={q.focus?.analysis} /> : <StationeryState compact>该题暂无参考解析。</StationeryState>}
              </div>
            )}
          </QuestionBody>
          <div className="exam-foot">
            <button className="outline" disabled={pos === 0 || working || moving} onClick={() => jump(pos - 1)}>
              <ChevronLeft size={16} />
              上一题
            </button>
            {!timed && !locked && (
              <button className="outline" disabled={!answer.trim() || working || moving} onClick={confirm}>
                确认答案
              </button>
            )}
            {pos < total - 1 ? (
              <button className="primary" disabled={working || moving} onClick={() => jump(pos + 1)}>
                下一题
                <ChevronRight size={16} />
              </button>
            ) : s.ended ? (
              <button className="primary" onClick={() => setReport(true)}>
                返回报告
              </button>
            ) : (
              <button className="primary" disabled={working} onClick={() => setDialog('finish')}>
                交卷
              </button>
            )}
          </div>
        </section>
        <aside className="panel answer-card">
          <div className="between">
            <h2>答题卡</h2>
            <span>
              {answered} / {total}
            </span>
          </div>
          <progress value={answered} max={total} aria-label="答题进度" />
          {grid}
          <div className="legend">
            <span>未答</span>
            <span>已答</span>
            <span>标记</span>
          </div>
          {s.ended ? (
            <button className="outline wide" onClick={() => setReport(true)}>
              返回报告
            </button>
          ) : (
            <>
              <button className="primary wide" disabled={working} onClick={() => setDialog('finish')}>
                交卷
              </button>
              <small>
                {saving
                  ? '正在保存…'
                  : error
                    ? '有内容未保存'
                    : timed
                      ? '倒计时结束后自动交卷'
                      : '进度已绑定你的 ChatGPT 账号'}
              </small>
            </>
          )}
        </aside>
      </div>
      {!s.ended && (
        <button
          className="outline wide mobile-submit"
          disabled={!clock.ready || working}
          onClick={() => setDialog('finish')}
        >
          交卷
        </button>
      )}
      {dialog && (
        <Modal
          title={dialog === 'grid' ? '答题卡' : dialog === 'finish' ? '确认交卷？' : '暂时退出？'}
          close={() => setDialog('')}
        >
          {activity && <StationeryState loading compact>{activity}</StationeryState>}
          {dialog === 'grid' ? (
            grid
          ) : (
            <>
              <p className="hint">
                {dialog === 'finish'
                  ? '已答 ' + answered + ' 题，未答 ' + (total - answered) + ' 题。交卷后不能再更改答案。'
                  : !timed
                    ? '答题进度会保留，你可以从学习记录继续。'
                    : !answered && !Object.values(marks).some(Boolean) && !s.hasInk
                      ? '没有作答、标记或手写草稿时，退出后不保留本次记录。'
                      : s.timing === 'daily'
                        ? '退出后暂停计时，进度会保留。你可以从学习记录继续答题。'
                        : '严格模考退出后仍会计时，到时自动交卷。你可以从学习记录继续答题。'}
              </p>
              <div className="buttons">
                <button autoFocus className="outline" onClick={() => setDialog('')}>
                  继续答题
                </button>
                <button
                  className="primary"
                  disabled={working || moving}
                  onClick={dialog === 'finish' ? finish : leave}
                >
                  {dialog === 'finish' ? '确认交卷' : '保存并退出'}
                </button>
              </div>
            </>
          )}
        </Modal>
      )}
    </main>
  )
}
