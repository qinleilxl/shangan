import { useLayoutEffect, useState } from 'react'
import { methodHash, methodNavigate } from './MethodStudy'
import {
  ArrowRight,
  CalendarDays,
  ChevronRight,
  PencilLine,
  Clock3,
  Flame,
  Crosshair,
  ListChecks,
  Timer,
  CircleCheckBig,
} from './Icons'
import { StationeryState, TopicArt,
  format,
  pct,
  short,
  Modal,
  ErrorText,
  TimeStatus,
  type Recent,
  type Context,
  type Paper,
  type Home,
  IndexTabs,
} from './shared'

export function TopicGrid({ ctx, detail = false }: { ctx: Context; detail?: boolean }) {
  return (
    <div className={'tiles ' + (detail ? 'detailed' : '')}>
      {ctx.home.topics.map((t) => (
        <button className="tile panel" key={t.topic} onClick={() => ctx.openTopic(t)}>
          <TopicArt topic={t.topic} />
          <div>
            <strong>{t.topic.replace('与表达', '')}</strong>
            <span>{format(t.count)} 题</span>
          </div>
          {detail && (
            <>
              <progress value={t.done} max={t.count} aria-label={t.topic + '进度'} />
              <small>已练 {format(t.done)} 题</small>
              <span className="link">
                选择考点 <ChevronRight size={15} />
              </span>
            </>
          )}
        </button>
      ))}
    </div>
  )
}
export function PaperList({ ctx, rows, timed = false }: { ctx: Context; rows: Paper[]; timed?: boolean }) {
  return (
    <div className="paper-list">
      {rows.length ? (
        rows.map((p) => {
          const active =
            ctx.home.recent.find((r) => !r.ended && r.paper === p.id && r.minutes > 0) ??
            (!timed ? ctx.home.recent.find((r) => !r.ended && r.paper === p.id) : undefined)
          const essay = p.subject === '申论' || p.subject === '综应'
          return (
            <article className="paper" key={p.id}>
              <div className={'paper-icon ' + (essay ? 'purple' : '')}>
                <img src={essay ? "/icons/lesson.png" : "/icons/answercard.png"} alt="" width="38" height="38" />
              </div>
              <div className="paper-body">
                <h3>{short(p.title)}</h3>
                <div className="paper-meta">
                  <span className={'tag ' + (essay ? 'lilac' : '')}>{p.subject}</span>
                  {p.count < p.originalCount && <span className="tag orange">节选</span>}
                  <span>{p.count} 题</span>
                  <i />
                  <span>
                    {p.timingEstimated ? '建议 ' : ''}
                    {p.minutes} 分钟
                  </span>
                  {p.title.includes('回忆') && (
                    <>
                      <i />
                      <span>网友回忆版</span>
                    </>
                  )}
                </div>
              </div>
              <button
                className="outline small"
                onClick={() => (active && !active.minutes ? ctx.load(active.id) : ctx.openPaper(p))}
              >
                {active ? '继续答题' : timed ? '开始模考' : '开始答题'}
              </button>
            </article>
          )
        })
      ) : (
        <StationeryState>暂无符合条件的试卷，请调整筛选条件。</StationeryState>
      )}
    </div>
  )
}
function Daily({ ctx }: { ctx: Context }) {
  const { home, load, start } = ctx
  const active = home.recent.find((r) => !r.ended)
  const date = new Date(home.today + 'T12:00:00+08:00')
  const dateStr = date.toLocaleDateString('zh-CN', {
    month: 'long',
    day: 'numeric',
    timeZone: 'Asia/Shanghai',
  })
  const weekday = date.toLocaleDateString('zh-CN', { weekday: 'long', timeZone: 'Asia/Shanghai' })
  return (
    <section className="daily">
      <img className="hero-img" fetchPriority="high" src="/chongqing.webp" width="2172" height="724" alt="" />
      <div className="daily-info">
        <div className="date">
          <CalendarDays size={16} />
          {dateStr}
          <b />
          {weekday}
        </div>
        <h1>{active ? (active.minutes ? '继续考试' : '继续练习') : '每日一练'}</h1>
        <p>
          {active ? (
            <>
              {short(active.title)}{' '}
              <b className="resume-count">
                已答 {active.answered}/{active.count} 题
              </b>
            </>
          ) : (
            <>
              {home.offline?.kind==="cache" ? "离线行测" : home.region+"行测精选"}<span>·</span>{home.offline?.kind==="cache"?"10 道练习题":"10 道真题"}<span>·</span>约 10 分钟
            </>
          )}
        </p>
        <button
          className="primary hero-btn"
          onClick={() => (active ? load(active.id) : start({ mode: 'daily' }))}
        >
          {active ? '继续答题' : '开始练习'}
          <ArrowRight size={18} />
        </button>
      </div>
    </section>
  )
}
function Today({ home, edit }: { home: Home; edit: () => void }) {
  const now = home.days[home.today] || { n: 0, graded: 0, right: 0 }
  const portion = Math.min(now.n / home.goal, 1)
  return (
    <section className="panel today">
      <div className="between">
        <h2>今日学习</h2>
        <button className="plain" onClick={edit}>
          <PencilLine size={15} />
          设置目标
        </button>
      </div>
      <div className="today-body">
        <button
          className="ring"
          aria-label={'今日完成 ' + now.n + ' 题，目标 ' + home.goal + ' 题，修改目标'}
          onClick={edit}
        >
          <svg aria-hidden="true" viewBox="0 0 128 128">
            <circle cx="64" cy="64" r="57" fill="none" stroke="#eaf0fd" strokeWidth="10" />
            <circle
              cx="64"
              cy="64"
              r="57"
              fill="none"
              stroke="var(--blue)"
              strokeWidth="10"
              pathLength="100"
              strokeDasharray={portion * 100 + ' 100'}
              strokeLinecap="round"
              transform="rotate(-90 64 64)"
            />
          </svg>
          <span>
            <strong>{now.n}</strong> / {home.goal}
          </span>
          <small>{portion === 1 ? '目标达成' : '今日刷题'}</small>
        </button>
        <dl className="stats">
          <div>
            <dt>
              <Crosshair size={17} />
              正确率
            </dt>
            <dd>{pct(now.right, now.graded)}</dd>
          </div>
          <div>
            <dt>
              <ListChecks size={17} />
              累计刷题
            </dt>
            <dd>
              {format(home.total)} <small>题</small>
            </dd>
          </div>
          <div>
            <dt>
              <Flame size={17} />
              连续学习
            </dt>
            <dd>
              {home.streak} <small>天</small>
            </dd>
          </div>
        </dl>
      </div>
    </section>
  )
}
export function Dashboard({ ctx, goal }: { ctx: Context; goal: () => void }) {
  const { home, papers, go } = ctx
  const [area, setArea] = useState('local')
  const region = area === 'local' ? home.region : area === 'national' ? '国考' : ''
  const rows = papers.filter(
    (p) => p.subject === '行测' && (!region || p.region === region) && p.count === p.originalCount,
  )
  const main = rows.filter((p) => !p.title.includes('选调') && !p.title.includes('法检'))
  const chosen = [...main, ...rows.filter((p) => !main.includes(p))].slice(0, 5)
  return (
    <>
      <div className="banner">
        <Daily ctx={ctx} />
        <Today home={home} edit={goal} />
      </div>
      <section className="block">
        <div className="section-head">
          <h2>专项练习</h2>
          <button className="more" onClick={() => go('topics')}>
            全部专项
            <ChevronRight size={16} />
          </button>
        </div>
        <TopicGrid ctx={ctx} />
      </section>
      <section className="block">
        <div className="section-head">
          <h2>真题套卷</h2>
          <div className="paper-area-tabs">
            <IndexTabs label="试卷范围" value={area} set={setArea} items={[
              { value: 'local', label: home.region + '真题' },
              ...(home.region === '国考' ? [] : [{ value: 'national', label: '国考真题' }]),
              { value: 'all', label: '全国真题' },
            ]} />
          </div>
          <button
            className="more"
            onClick={() => go('papers?region=' + encodeURIComponent(region) + '&subject=行测')}
          >
            全部试卷
            <ChevronRight size={16} />
          </button>
        </div>
        <div className="panel">
          <PaperList rows={chosen} ctx={ctx} />
        </div>
      </section>
    </>
  )
}
export function History({ ctx }: { ctx: Context }) {
  const { home, load, go } = ctx
  useLayoutEffect(() => {
    const top = history.state?.readerScroll
    if (typeof top === 'number') window.scrollTo({ top, behavior: 'instant' })
  }, [])
  const groups = [
    { label: '未交卷', submitted: false, rows: home.recent.filter((r) => r.ended == null) },
    { label: '已交卷', submitted: true, rows: home.recent.filter((r) => r.ended != null) },
  ]
  function resume(record: Recent) {
    if (record.mode === 'method' && record.method && !record.minutes) {
      methodNavigate(methodHash(record.method, record.id))
    } else {
      load(record.id)
    }
  }
  const [discard, setDiscard] = useState<Recent | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function abandon(run: Recent) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await ctx.abandon(run.id)
      setDiscard(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <h1 className="section-title"><img src="/icons/history.png" alt="" />学习记录</h1>
      <div className="summary-numbers panel">
        {[
          ['累计刷题', format(home.total) + ' 题'],
          ['客观题正确率', pct(home.correct, home.graded)],
          ['累计学习', Object.keys(home.days).length + ' 天'],
          ['连续学习', home.streak + ' 天'],
        ].map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <section className="panel history">
        {home.recent.length ? (
          groups.map(({ label, submitted, rows }) => rows.length > 0 && (
            <section key={label} className={'history-group ' + (submitted ? 'submitted' : 'pending')}>
              <h2>{label}<span>{format(rows.length)} 份</span></h2>
              {rows.map((r) => (
                <div className="history-entry" key={r.id}>
                  <button className="row" onClick={() => resume(r)}>
                    <span className="history-status">
                      {submitted ? <CircleCheckBig size={16} /> : r.minutes ? <Timer size={16} /> : <Clock3 size={16} />}
                      {label}
                    </span>
                    <span className="history-details">
                      <strong>{short(r.title)}</strong>
                      <small>
                        <span>{new Date(r.started).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })} 开始</span>
                        <span>
                          已答 {r.answered}/{r.count} 题
                          {submitted && !r.essay && ' · ' + r.correct + '/' + r.objective + ' 正确'}
                        </span>
                        {!submitted && r.minutes > 0 && <TimeStatus run={r} serverNow={home.serverNow} />}
                      </small>
                    </span>
                    <span className="link">
                      {submitted ? (r.essay ? '查看作答' : '查看复盘') : '继续答题'}
                      <ChevronRight size={16} />
                    </span>
                  </button>
                  {!submitted && r.minutes > 0 && (
                    <button
                      className="plain abandon"
                      onClick={() => {
                        setError('')
                        setDiscard(r)
                      }}
                    >
                      放弃本次
                    </button>
                  )}
                </div>
              ))}
            </section>
          ))
        ) : (
          <div className="empty">
            <StationeryState>开始练习后，可以在这里继续答题或查看报告。</StationeryState>
            <button className="primary" onClick={() => go('topics')}>
              去练习
            </button>
          </div>
        )}
        {discard && (
          <Modal title="放弃本次模考？" close={() => setDiscard(null)}>
            <p className="headline">{short(discard.title)}</p>
            <p className="hint">
              已答 {discard.answered}/{discard.count} 题。放弃后将无法继续本次作答或查看草稿，不计入成绩。
            </p>
            <ErrorText value={error} />
            <div className="buttons">
              <button className="outline" disabled={busy} onClick={() => setDiscard(null)}>
                取消
              </button>
              <button className="primary danger" disabled={busy} onClick={() => abandon(discard)}>
                {busy ? '正在移除这次模考…' : '确认放弃'}
              </button>
            </div>
          </Modal>
        )}
      </section>
    </>
  )
}
