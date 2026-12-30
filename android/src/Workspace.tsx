import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import {
  ActivityStatus,
  duration,
  ErrorText,
  Modal,
  MarkedText,
  Rich,
  short,
  type Question,
  type Session,
  type User,
} from '../../sites/shangan/web/src/shared'
import { useExamClock } from '../../sites/shangan/web/src/useExamClock'
import { useReading } from '../../sites/shangan/web/src/useReading'
import { Icon, questionFeedback, useBack } from './bridge'
import { Answers } from './answers'
import { Notebook, storage } from './ink/notebook'
import { preferences, type Prefs } from './ink/model'
import { Sheet } from './ink/Sheet'
import { Toolbar } from './ink/Toolbar'

function Explanation({ guide, choice }: { guide: NonNullable<Question['guide']>; choice: string }) {
  return (
    <details className="pad-guide" open>
      <summary>白话解析</summary>
      <div>
        {guide.steps?.map((step, i) => (
          <p key={i}>
            {i + 1}. <MarkedText text={step} focus={guide.focus?.steps[i]} />
          </p>
        ))}
        {guide.evidence && <Rich text={guide.evidence} focus={guide.focus?.evidence} />}
        {guide.mistake && (
          <p className="incorrect">
            你选的 {choice} 项　
            <MarkedText text={guide.mistake} focus={guide.focus?.mistake} />
          </p>
        )}
        {guide.conditional && (
          <>
            <b>如果是猫，就一定是动物。把它写成“猫 → 动物”。</b>
            <p className="logic-cases-pad">
              肯前　是猫，所以是动物。
              <br />
              否后　如果不是动物，那也不可能是猫。
              <br />
              肯后　是动物，不一定是猫，也可能是狗。
              <br />
              否前　不是猫，可能是狗，也可能是石头。
            </p>
          </>
        )}
        {guide.terms.map(([term, definition]) => (
          <p key={term}>
            {term}　{definition}
          </p>
        ))}
      </div>
    </details>
  )
}

function result(q: Question, s: Session) {
  const value = s.answers[q.id]?.trim()
  if (!value) return '未作答'
  if (!q.answer || q.kind === 'essay') return '已作答'
  return value === q.answer ? '答对' : '答错'
}
type GridProps = { s: Session; jump: (i: number) => void; report?: boolean }
function Grid({ s, jump, report }: GridProps) {
  return (
    <div className={'answer-grid' + (report ? ' report-grid' : '')}>
      {s.questions.map((q, i) => {
        const grade = result(q, s),
          mark = s.marks[q.id]
        return (
          <button
            key={q.id}
            aria-label={'第 ' + (i + 1) + ' 题，' + grade + (mark ? '，已标记' : '')}
            className={
              { 答对: 'right', 答错: 'incorrect', 已作答: 'filled', 未作答: '' }[grade] +
              (i === s.pos && !report ? ' current' : '')
            }
            onClick={() => jump(i)}
          >
            {i + 1}
            {report && <small>{grade}</small>}
            {mark && !report && <Icon name="FlagFilled" size={12} />}
          </button>
        )
      })}
    </div>
  )
}
function Report({
  s,
  jump,
  exit,
  backLabel,
}: {
  s: Session
  jump: GridProps['jump']
  exit: () => void
  backLabel?: string
}) {
  const objective = s.questions.filter((q) => q.kind !== 'essay')
  const right = (qs: Question[]) => qs.filter((q) => result(q, s) === '答对').length
  const answered = s.questions.filter((q) => s.answers[q.id]?.trim()).length
  const groups = new Map<string, Question[]>()
  for (const q of objective) {
    const key = (['topic', 'method'].includes(s.mode) && (q.skill || q.subtopic)) || q.topic
    groups.set(key, [...(groups.get(key) || []), q])
  }
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])
  return (
    <main className="pad-report panel">
      <h1>
        <img src="/icons/report.png" width={58} alt="" />
        答题报告
      </h1>
      <h3>{short(s.title)}</h3>
      {objective.length ? (
        <div>
          <strong>{((100 * right(objective)) / objective.length).toFixed(1)}</strong> 分 / 100
          <p>客观题等权计分，未作答计零分。</p>
        </div>
      ) : (
        <p>主观题自行复盘，可对照参考作答查看自己的答案。</p>
      )}
      <div className="report-totals">
        <b>
          已答 {answered} / {s.questions.length} 题
        </b>
        {!!objective.length && (
          <>
            <b className="right">答对 {right(objective)} 题</b>
            <b className="incorrect">答错 {objective.filter((q) => result(q, s) === '答错').length} 题</b>
          </>
        )}
        <b>未作答 {s.questions.length - answered} 题</b>
      </div>
      <p>用时 {duration(Math.round((s.elapsedMs ?? s.ended! - s.started) / 1000))}</p>
      {s.mode === 'sample' && (
        <p>
          <Icon name="Tablet" /> 手写体验只在本机保存笔迹，不计入云端成绩。
        </p>
      )}
      {!!groups.size && (
        <>
          <h2>考点表现</h2>
          {[...groups].map(([name, qs]) => (
            <div className="between" key={name}>
              {name}
              <span>
                答对 {right(qs)} / {qs.length} 题
              </span>
            </div>
          ))}
        </>
      )}
      <h2>逐题结果</h2>
      <Grid s={s} jump={jump} report />
      <div className="report-actions">
        <button className="outline" onClick={exit}>
          {backLabel || '返回首页'}
        </button>
        <button className="primary" onClick={() => jump(0)}>
          查看解析与笔迹
        </button>
      </div>
    </main>
  )
}

// iPad's confirmation popover dismisses on an outside tap. Keep the initial
// focus on cancellation so Enter never submits an exam by accident.
function SubmitDialog({
  answered,
  total,
  close,
  submit,
}: {
  answered: number
  total: number
  close: () => void
  submit: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="submit-dialog"
      aria-labelledby="submit-title"
      aria-describedby="submit-message"
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
    >
      <button className="dismiss-submit" onClick={close}>
        <span>继续答题</span>
      </button>
      <section>
        <h1 id="submit-title">确认交卷？</h1>
        <p id="submit-message">
          已答 {answered} 题，还有 {total - answered} 题未作答。
          <br />
          交卷后仍可查看和批注。
        </p>
        <button className="submit-now" onClick={submit}>
          确认交卷
        </button>
      </section>
    </dialog>
  )
}

type Props = { initial: Session; user: User | null; leave: (home?: boolean) => void; backLabel?: string }
export function Workspace({ initial, user, leave, backLabel }: Props) {
  const [answers] = useState(() => new Answers(initial))
  useSyncExternalStore(answers.subscribe, answers.getVersion)
  const s = answers.session,
    q = s.questions[s.pos],
    choice = s.answers[q.id] || ''
  const reading = useReading(s.questions, s.pos)
  const [books] = useState(() => new Map<string, Notebook>())
  if (!books.has(q.id)) books.set(q.id, new Notebook(storage(user, s.id, q.id)))
  const book = books.get(q.id)!
  useSyncExternalStore(book.subscribe, book.getVersion)
  const [p, setPrefs] = useState(preferences)
  const splitMaterial = reading.split && p.questionFormat !== '原版'
  const update = useCallback((patch: Partial<Prefs>) => setPrefs((prev) => ({ ...prev, ...patch })), [])
  useEffect(() => {
    try {
      localStorage.setItem('pad-pens-1', JSON.stringify(p))
    } catch {}
  }, [p])
  const afterErase = useCallback(() => setPrefs((prev) => ({ ...prev, tool: prev.previous })), [])
  const [menu, setMenu] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [report, setReport] = useState(!!s.ended)
  const methodPractice = s.mode === 'method' && !s.minutes
  const clock = useExamClock(initial, !!s.ended, async (current) => {
    await answers.refresh(current)
    // Let the newly restored question render before decoding its figures.
    if (current()) flushSync(() => setError(''))
  })
  const locked = !!s.ended || q.answer !== undefined
  const marked = s.marks[q.id],
    starred = s.stars.includes(q.id)
  const blocked = !!busy || !clock.ready || (s.minutes > 0 && !s.ended && clock.seconds === 0)
  useEffect(() => {
    if (report) return
    void book.open()
    return () => {
      void book.sync()
    }
  }, [book, report])
  useEffect(() => {
    const persist = () => {
      void answers.flush().catch(() => {})
      for (const notes of books.values()) void notes.sync()
    }
    const visible = () => {
      if (document.hidden) {
        persist()
        return
      }
      if (!s.timing && !s.ended)
        void answers.refresh(() => !document.hidden).catch((e) => setError(e.message))
      void book.open()
    }
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('pagehide', persist)
    window.addEventListener('online', visible)
    return () => {
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('pagehide', persist)
      window.removeEventListener('online', visible)
    }
  }, [book, books, answers, s.timing, s.ended])
  useEffect(() => {
    if (s.ended) {
      setMenu('')
      // The last method answer is auto-graded. Keep its explanation visible.
      if (!methodPractice) setReport(true)
    }
  }, [s.ended, methodPractice])
  const jump = (index: number) => {
    if (answers.conflict) {
      setMenu('sync')
      return
    }
    setMenu('')
    setError('')
    setReport(false)
    answers.move(index)
  }
  async function saveAll() {
    await answers.flush()
    await Promise.all([...books.values()].map((b) => b.sync()))
    for (const [id, notes] of books) {
      if (notes.needsSaving) {
        jump(s.questions.findIndex((item) => item.id === id))
        setMenu('sync')
        throw Error('请先核对本题笔迹。')
      }
    }
  }
  async function done(submit = false, home = false) {
    if (busy) return
    setBusy(submit ? '正在批阅答卷…' : '正在保存学习进度…')
    setMenu('')
    setError('')
    try {
      await saveAll()
      if (submit) {
        await answers.finish()
        setReport(true)
      } else {
        await clock.leave()
        leave(home)
      }
    } catch (e) {
      setError((e as Error).message)
      if (answers.issue || answers.conflict) setMenu('sync')
      if (report) setReport(false)
    } finally {
      setBusy('')
    }
  }
  useEffect(() => {
    if (clock.expired && !s.ended) void done(true)
  }, [clock.expired])
  useEffect(() => {
    if (answers.conflict) setMenu('sync')
  }, [answers.conflict])
  useBack(() => {
    if (methodPractice || report || !s.ended) void done()
    else setReport(true)
    return true
  })
  if (report)
    return (
      <>
        <Report s={s} jump={jump} exit={() => void done(false, true)} backLabel={backLabel} />
        <ActivityStatus message={busy} />
      </>
    )
  const kind = q.kind === 'single' ? '单选题' : q.kind === 'multi' ? '多选题' : '主观题'
  const fault = !!answers.issue || book.failed
  const sync = fault
    ? 'CloudOff'
    : !user?.cloud
      ? 'Tablet'
      : answers.pending || book.dirty || book.saving
        ? 'CloudUpload'
        : 'CloudCheck'
  const close = () => setMenu('')
  const conflict = answers.conflict
  const remote = conflict?.remote
  const answered = s.questions.filter((item) => s.answers[item.id]?.trim()).length
  const answerStatus =
    answers.issue || (answers.pending ? '正在保存作答…' : user?.cloud ? '作答已同步到云端' : '作答保存在本机')
  return (
    <main className="workspace">
      <header className="runbar">
        <button
          className={backLabel ? 'method-back' : undefined}
          aria-label={backLabel || '保存并退出'}
          disabled={!!busy}
          onClick={() => done()}
        >
          <Icon name="ChevronLeft" size={18} />
          {backLabel && <span>{backLabel}</span>}
        </button>
        <div className="run-title">
          <div>
            <b>{short(s.title)}</b>
            <small>{kind}</small>
          </div>
          <p>
            <span>{kind} · </span>
            {[q.topic, q.skill || q.subtopic, '原题第 ' + q.originalNum + ' 题'].filter(Boolean).join(' · ')}
          </p>
        </div>
        {!s.ended && s.minutes > 0 && (
          <time className={clock.seconds < 300 ? 'incorrect' : ''}>{duration(clock.seconds)}</time>
        )}
        <div className="status-tools">
          <button aria-label="同步状态" className={fault ? 'incorrect' : ''} onClick={() => setMenu('sync')}>
            <Icon name={sync} size={19} />
          </button>
          {!s.ended && (
            <button
              disabled={blocked}
              aria-label={marked ? '取消标记' : '标记'}
              aria-pressed={!!marked}
              onClick={() => answers.move(s.pos, { mark: !marked })}
            >
              <Icon name={marked ? 'FlagFilled' : 'Flag'} size={18} />
            </button>
          )}
          {user && (
            <button
              disabled={answers.savingStar}
              aria-label={starred ? '取消收藏' : '收藏'}
              aria-pressed={starred}
              onClick={() => answers.star().catch((e) => setError(e.message))}
            >
              <Icon name={starred ? 'StarFilled' : 'Star'} size={18} />
            </button>
          )}
        </div>
        <div className="flip">
          <button aria-label="上一题" disabled={s.pos === 0 || blocked} onClick={() => jump(s.pos - 1)}>
            <Icon name="ChevronLeft" size={18} />
          </button>
          <button
            aria-label={'答题卡，第 ' + (s.pos + 1) + ' 题，共 ' + s.questions.length + ' 题'}
            disabled={blocked}
            onClick={() => setMenu('grid')}
          >
            <span>
              <Icon name="LayoutGrid" size={15} /> 答题卡
            </span>
            <b>{s.pos + 1}</b>
            <small>/ {s.questions.length}</small>
          </button>
          <button
            aria-label="下一题"
            disabled={s.pos === s.questions.length - 1 || blocked}
            onClick={() => jump(s.pos + 1)}
          >
            <Icon name="ChevronRight" size={18} />
          </button>
        </div>
        {!s.minutes && !locked && (
          <button
            className="primary check-answer"
            aria-label="确认答案"
            disabled={!choice.trim() || blocked || answers.confirming}
            onClick={() => answers.move(s.pos, { lock: true })}
          >
            {answers.confirming ? (
              '核对中'
            ) : (
              <>
                <span>确认</span>
                <span>答案</span>
                <Icon name="Check" size={18} />
              </>
            )}
          </button>
        )}
        <button
          className={s.pos === s.questions.length - 1 && (locked || s.minutes) ? 'primary' : 'outline'}
          disabled={!!busy || (!clock.ready && !clock.expired)}
          onClick={() => (s.ended ? setReport(true) : setMenu('finish'))}
        >
          {s.ended ? '报告' : '交卷'}
        </button>
      </header>
      <Toolbar p={p} update={update} book={book} menu={menu} setMenu={setMenu} />
      {(error || clock.error) && (
        <div className="pad-alert">
          <ErrorText value={clock.error || error} />
          {clock.error ? (
            <button className="outline" onClick={clock.retry}>
              重试计时
            </button>
          ) : (
            <button aria-label="关闭提示" onClick={() => setError('')}>
              <Icon name="X" />
            </button>
          )}
        </div>
      )}
      <ActivityStatus
        message={busy || (!clock.ready && !clock.error && !clock.expired ? '正在加载试题并同步计时…' : '')}
      />
      <Sheet
        book={book}
        reading={splitMaterial ? reading : undefined}
        settings={p}
        afterErase={afterErase}
        blocked={blocked || !!menu}
        position={s.pos}
        count={s.questions.length}
        onSwipe={(index) => {
          jump(index)
          if (answers.session.pos === index) questionFeedback()
        }}
      >
        <section key={q.id} className="question">
          {q.material && !splitMaterial && (
            <details className="reading" open>
              <summary>阅读材料</summary>
              <div data-area="material">
                <Rich text={q.material} />
              </div>
            </details>
          )}
          <div data-area="stem">
            <Rich text={q.stem} />
          </div>
          {q.kind === 'essay' ? (
            <>
              <h3>我的作答</h3>
              {locked ? (
                <p className="verbatim">{choice || '未作答'}</p>
              ) : (
                <>
                  <textarea
                    aria-label="我的作答"
                    disabled={blocked || answers.confirming}
                    maxLength={10000}
                    value={choice}
                    onChange={(e) => answers.move(s.pos, { choice: e.target.value })}
                  />
                  <small>
                    {choice.length} 字　{answerStatus}
                  </small>
                </>
              )}
            </>
          ) : (
            <div data-area="options">
              {q.options.map((option, i) => {
                const v = String.fromCharCode(65 + i),
                  selected = choice.includes(v),
                  right = q.answer?.includes(v),
                  wrong = locked && selected && !right
                return (
                  <button
                    data-area={'option-' + v}
                    key={v}
                    aria-pressed={selected}
                    aria-disabled={locked || blocked}
                    className={right ? 'correct' : wrong ? 'wrong' : selected ? 'picked' : ''}
                    onClick={(event) => {
                      const penTap = (event.nativeEvent as PointerEvent).pointerType === 'pen'
                      if (!locked && !blocked && !answers.confirming && !((p.finger || penTap) && p.enabled))
                        answers.move(s.pos, {
                          choice:
                            q.kind === 'multi'
                              ? selected
                                ? choice.replace(v, '')
                                : [...choice, v].sort().join('')
                              : v,
                        })
                    }}
                  >
                    <b>{v}</b>
                    <Rich text={option} />
                    {(right || wrong) && <Icon name={right ? 'Check' : 'X'} size={18} />}
                  </button>
                )
              })}
            </div>
          )}
          {locked && (
            <div data-area="analysis">
              {q.kind !== 'essay' && (
                <h3 className="answer-summary">
                  <span className="right">参考答案　{q.answer || '—'}</span>　你的答案　{choice || '未答'}
                </h3>
              )}
              {q.guide && <Explanation guide={q.guide} choice={choice} />}
              {q.kind === 'essay' && q.answer && (
                <>
                  <Rich text={q.answer} focus={q.focus?.reference} />
                </>
              )}
              {q.analysis ? (
                <Rich text={q.analysis} focus={q.focus?.analysis} />
              ) : (
                <small>该题暂无参考解析。</small>
              )}
            </div>
          )}
        </section>
      </Sheet>
      {menu === 'grid' && (
        <Modal
          title={`答题卡 · 已答 ${answered}/${s.questions.length}`}
          cls="answer-sheet"
          close={close}
          closeLabel="完成"
        >
          <Grid s={s} jump={jump} />
        </Modal>
      )}
      {menu === 'finish' && (
        <SubmitDialog
          answered={answered}
          total={s.questions.length}
          close={close}
          submit={() => done(true)}
        />
      )}
      {menu === 'sync' && (
        <Modal title="同步状态" close={close}>
          <p>{answerStatus}</p>
          <p>{book.status}</p>
          {conflict && remote && (
            <>
              <p className="verbatim">本机作答　{choice || '未答'}</p>
              <p className="verbatim">另一份作答　{remote.answers[q.id] || '未答'}</p>
              <div className="buttons">
                <button className="outline" onClick={() => answers.resolve(false)}>
                  采用另一份
                </button>
                {!remote.ended && remote.questions[s.pos].answer === undefined && (
                  <button className="primary" onClick={() => answers.resolve(true)}>
                    保留本机作答
                  </button>
                )}
              </div>
            </>
          )}
          {book.conflict ? (
            <div className="buttons">
              <button className="primary" onClick={() => book.resolve(true)}>
                保留两边的笔迹
              </button>
              <button className="outline" onClick={() => book.resolve(false)}>
                使用最新笔迹
              </button>
            </div>
          ) : (
            !conflict && (
              <button
                className="outline"
                onClick={async () => {
                  try {
                    await answers.flush()
                    await book.open()
                    setError('')
                  } catch (e) {
                    setError((e as Error).message)
                  }
                }}
              >
                重新同步
              </button>
            )
          )}
        </Modal>
      )}
    </main>
  )
}
