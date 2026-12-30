import { useEffect, useState } from 'react'
import { Coverage, TimingPicker } from '../../sites/shangan/web/src/Library'
import { Search } from '../../sites/shangan/web/src/Icons'
import { YearSelect } from '../../sites/shangan/web/src/YearSelect'
import {
  Choices,
  yearMatcher,
  regions,
  Select,
  short,
  StationeryState,
  type Context,
  type Paper,
  type Timing,
} from '../../sites/shangan/web/src/shared'
import { Icon } from './bridge'

export function PaperRows({ ctx, rows, mock = false }: { ctx: Context; rows: Paper[]; mock?: boolean }) {
  if (!rows.length) return <StationeryState>换个年份或地区再试试。</StationeryState>
  return (
    <div className="pad-papers">
      {rows.map((p) => {
        const active =
          ctx.home.recent.find((r) => !r.ended && r.paper === p.id && r.minutes > 0) ??
          (!mock ? ctx.home.recent.find((r) => !r.ended && r.paper === p.id) : undefined)
        const essay = p.subject === '申论' || p.subject === '综应'
        return (
          <button
            key={p.id}
            className="panel pad-paper"
            onClick={() => (active && !active.minutes ? ctx.load(active.id) : ctx.openPaper(p))}
          >
            <img width={44} height={48} alt="" src={essay ? '/icons/lesson.png' : '/icons/answercard.png'} />
            <span>
              <strong>{p.title.replace('（网友回忆版）', '')}</strong>
              <small>
                {p.subject}　·　{p.count} 题　·　{p.timingEstimated ? '建议 ' : ''}
                {p.minutes} 分钟{p.count < p.originalCount ? '　·　节选' : ''}
                {active ? '　·　继续答题' : ''}
              </small>
            </span>
            <Icon name="ChevronRight" size={18} />
          </button>
        )
      })}
    </div>
  )
}

function MockSetup({ ctx }: { ctx: Context }) {
  const [count, setCount] = useState(120)
  const [timing, setTiming] = useState<Timing>('daily')
  const [minutes, setMinutes] = useState(120)
  const [region, setRegion] = useState('')
  return (
    <form
      className="panel pad-mock"
      onSubmit={(e) => {
        e.preventDefault()
        ctx.start({ mode: 'mock', count, minutes, region, timing })
      }}
    >
      <header>
        <h2>
          <img src="/icons/strategy.png" width={35} height={35} alt="" />
          {region || '全国'}行测随机组卷
        </h2>
        <button className="primary">开始模考 · {minutes} 分钟</button>
      </header>
      <div className="mock-options">
        <div>
          <h3>试卷题量</h3>
          <Choices
            segmentLabel="试卷题量"
            value={count + ' 题'}
            values={['30 题', '60 题', '120 题', '135 题']}
            set={(s) => {
              const n = parseInt(s)
              setCount(n)
              setMinutes(Math.min(n, 120))
            }}
          />
        </div>
        <div>
          <h3>计时方式</h3>
          <TimingPicker timing={timing} set={setTiming} />
        </div>
      </div>
      <details>
        <summary>自定义地区、题量与时长</summary>
        <div className="mock-extra">
          <Select
            label="组卷地区"
            value={region}
            options={regions(ctx.papers.filter((p) => p.subject === '行测'))}
            all="全国真题"
            onChange={setRegion}
          />
          <label className="field">
            题量
            <select
              value={count}
              onChange={(e) => {
                const n = +e.target.value
                setCount(n)
                setMinutes(Math.min(n, 120))
              }}
            >
              {[30, 60, 100, 120, 135].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label className="field">
            时长（分钟）
            <input
              type="number"
              min="1"
              max="300"
              required
              value={minutes || ''}
              onChange={(e) => setMinutes(+e.target.value)}
            />
          </label>
        </div>
      </details>
    </form>
  )
}

export function PaperLibrary({
  ctx,
  params,
  mock,
}: {
  ctx: Context
  params: URLSearchParams
  mock: boolean
}) {
  const { papers } = ctx
  const [region, setRegion] = useState(params.get('region') ?? ctx.home.region)
  const [subject, setSubject] = useState(params.get('subject') ?? '')
  const [year, setYear] = useState('')
  const [query, setQuery] = useState('')
  const [coverage, setCoverage] = useState(false)
  const [limit, setLimit] = useState(16)
  useEffect(() => setLimit(16), [region, year, query, subject])
  const scope = papers.filter(
    (p) =>
      (!region || p.region === region) &&
      (!subject || p.subject === subject) &&
      (!mock || p.count === p.originalCount),
  )
  const inYear = yearMatcher(
    year,
    scope.reduce((max, p) => Math.max(max, p.year), 0),
  )
  const matches = scope.filter(
    (p) =>
      inYear(p.year) &&
      (!query || [p.title, short(p.title), p.region + p.subject].some((s) => s.includes(query.trim()))),
  )
  return (
    <div className="paper-library">
      {mock && (
        <>
          <MockSetup ctx={ctx} />
          <div className="between">
            <h2>真题模考</h2>
            <span>共 {matches.length} 套</span>
          </div>
        </>
      )}
      <search className="panel paper-search">
        <label className="searchbox">
          <Search size={18} />
          <input
            type="search"
            aria-label="搜索试卷"
            placeholder="搜索试卷标题"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className={region.length > 2 ? 'paper-menus long-region' : 'paper-menus'}>
          <Select label="地区" options={regions(papers)} all="全国" value={region} onChange={setRegion} />
          <YearSelect papers={papers} value={year} onChange={setYear} />
          <Select
            label="科目"
            options={['行测', '申论', '职测', '综应']}
            all="全部"
            value={subject}
            onChange={setSubject}
          />
        </div>
      </search>
      <PaperRows ctx={ctx} rows={matches.slice(0, limit)} mock={mock} />
      {limit < matches.length && (
        <button className="load-more" onClick={() => setLimit((n) => n + 24)}>
          加载更多
        </button>
      )}
      <div className="buttons">
        <button
          className="plain"
          onClick={() => {
            setYear('')
            setSubject('')
            setRegion('')
            setQuery('')
          }}
        >
          重置筛选
        </button>
        {!mock && (
          <button className="plain" onClick={() => setCoverage(true)}>
            近五年收录概览
          </button>
        )}
      </div>
      {coverage && (
        <Coverage
          papers={papers}
          subject={subject}
          close={() => setCoverage(false)}
          choose={(r, y, s) => {
            setYear(y)
            setRegion(r)
            setSubject(s)
            setQuery('')
            setCoverage(false)
            window.scrollTo(0, 0)
          }}
        />
      )}
    </div>
  )
}
