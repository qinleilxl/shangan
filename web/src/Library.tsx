import '../../sites/shangan/web/src/topicDialog.css'
import { YearSelect } from '../../sites/shangan/web/src/YearSelect'
import { useLibraryRead } from './libraryCache'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronRight,
  ChartNoAxesColumn,
  NotebookPen,
  Search,
  SlidersHorizontal,
  Timer,
} from './Icons'
import {
  StationeryState,
  LoadingLabel,
  api,
  byYear,
  yearMatcher,
  Choices,
  ErrorText,
  format,
  Modal,
  regions,
  Rich,
  Select,
  short,
  TimeStatus,
  type Timing,
  type Context,
  type Paper,
  type Question,
  type Topic,
} from './shared'
import { PaperList, TopicGrid } from './Dashboard'

function TimingPicker({ timing, set }: { timing: Timing; set: (v: Timing) => void }) {
  return (
    <div className="timing-picker">
      <Choices segmentLabel="计时方式"
        value={timing === 'daily' ? '日常模考' : '严格模考'}
        values={['日常模考', '严格模考']}
        set={(v) => set(v === '日常模考' ? 'daily' : 'strict')}
      />
      <p className="hint">
        {timing === 'daily'
          ? '题目显示后开始计时，退出、切到后台或锁屏时暂停。'
          : '题目显示后持续计时，退出、切到后台或锁屏也不会暂停。'}
        到时自动交卷。
      </p>
    </div>
  )
}
function StartButton({ message, disabled, children }: { message: string; disabled?: boolean; children: string }) {
  return <button className="primary wide" disabled={disabled || !!message} aria-busy={!!message} aria-label={message || undefined}>
    {message ? <LoadingLabel>{message}</LoadingLabel> : <>{children}<ArrowRight size={17} /></>}
  </button>
}

type Options = { ctx: Context; close: () => void }
export function PaperDialog({ p, ctx, close, mock }: { p: Paper; mock: boolean } & Options) {
  const previous = ctx.home.recent.find((r) => r.paper === p.id && !r.ended && r.minutes > 0)
  const [timed, setTimed] = useState(mock || !!previous)
  const [replaceId, setReplaceId] = useState<string>()
  const [timing, setTiming] = useState<Timing>('daily')
  const [minutes, setMinutes] = useState(String(p.minutes))
  const objective = p.subject === '行测' || p.subject === '职测'
  if (timed && previous && previous.id !== replaceId) {
    return (
      <Modal title="上次模考还未完成" close={close}>
        <p className="headline">{short(p.title)}</p>
        <p className="hint">
          已答 {previous.answered}/{previous.count} 题
          <TimeStatus run={previous} serverNow={ctx.home.serverNow} />
        </p>
        <div className="buttons">
          <button className="primary" onClick={() => ctx.load(previous.id)}>
            继续上次
          </button>
          <button className="outline" onClick={() => setReplaceId(previous.id)}>
            重新开始
          </button>
        </div>
      </Modal>
    )
  }
  return (
    <Modal title={mock ? '真题模考' : '开始答题'} close={close}>
      <p className="headline">{p.title}</p>
      <p className="muted">
        {p.region} · {p.subject} · {p.count} 题 · {p.timingEstimated ? '建议 ' : ''}
        {p.minutes} 分钟
      </p>
      {p.count < p.originalCount && (
        <p className="warning">
          本卷为节选，原卷 {p.originalCount} 题，收录 {p.count} 题。
        </p>
      )}
      {!mock && (
        <>
          <h2>答题模式</h2>
          <Choices segmentLabel="答题模式"
            value={timed ? '限时模考' : '自由练习'}
            values={['自由练习', '限时模考']}
            set={(s) => setTimed(s === '限时模考')}
          />
        </>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          ctx.start({
            mode: 'paper',
            paper: p.id,
            minutes: timed ? +minutes : 0,
            timing: timed ? timing : undefined,
            replaceId: timed && previous ? replaceId : undefined,
          })
        }}
      >
        {timed && (
          <label className="field">
            考试时长（分钟）
            <input
              type="number"
              required
              min={1}
              max={300}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
          </label>
        )}
        {timed && <TimingPicker timing={timing} set={setTiming} />}
        {timed && previous && replaceId && (
          <p className="warning">确认重新开始后，将放弃上次模考的作答、标记和草稿。此操作无法撤销。</p>
        )}
        <p className="hint">
          {timed ? '交卷后可查看答案和解析。' : '不限时，可随时退出并继续作答。'}
          {!objective && '主观题保存原文，交卷后自行复盘。'}
        </p>
        <StartButton message={ctx.startMessage}>
          {timed ? (previous && replaceId ? '确认重新开始' : '开始模考') : '开始练习'}
        </StartButton>
      </form>
    </Modal>
  )
}
type TopicChoice = { name: string; count: number; materials?: number }
type TopicSubset = TopicChoice & { total?: number; totalMaterials?: number; skills?: TopicChoice[] }

function TopicChoices({ rows, selected, set, label, analysis }: {
  analysis: boolean
  rows: TopicChoice[]
  selected: string
  set: (name: string) => void
  label: string
}) {
  return (
    <div className="choices topic-options" role="group" aria-label={label}>
      {rows.map(({ name, count, materials: passages }) => (
        <button key={name} type="button" aria-pressed={selected === name} aria-label={name}
          aria-description={passages != null ? format(passages) + ' 篇材料' : format(count) + ' 道题'} onClick={() => set(name)}>
          <span>{name}</span><small>{passages != null ? format(passages) + ' 篇' : format(count) + (analysis ? ' 题' : '')}</small>
        </button>
      ))}
    </div>
  )
}

export function TopicDialog({ t, ctx, close }: { t: Topic } & Options) {
  const papers = ctx.papers.filter((p) => p.subject === '行测')
  const [region, setRegion] = useState('')
  const [year, setYear] = useState('')
  const scope = papers.filter((p) => !region || p.region === region)
  const [count, setCount] = useState(10)
  const [materialCount, setMaterialCount] = useState(1)
  const [group, setGroup] = useState('')
  const analysis = t.topic === '资料分析'
  const materials = analysis && !group
  const amount = (n: number) => materials ? n + ' 篇' : n + ' 题'
  const [skill, setSkill] = useState('')
  const [customMinutes, setMinutes] = useState<string>()
  const selectGroup = (name: string) => {
    if (analysis && !!group !== !!name) setMinutes(undefined)
    setGroup(name)
    setSkill('')
  }
  const [mode, setMode] = useState('逐题练习')
  const [timing, setTiming] = useState<Timing>('daily')
  const subsetPath = '/api/subsets?' + new URLSearchParams({ topic: t.topic, region, year })
  const { value: result, error, retry } = useLibraryRead<TopicSubset[]>(subsetPath)
  const scroll = useRef<HTMLDivElement>(null)
  const [previous, setPrevious] = useState<TopicSubset[]>()
  // Keep the last layout while loading, but never submit stale counts.
  useLayoutEffect(() => { if (result) setPrevious(result) }, [result])
  useLayoutEffect(() => {
    selectGroup('')
    scroll.current!.scrollTop = 0
  }, [subsetPath])
  const subsets = result ?? (error ? undefined : previous)
  const selected = subsets?.find((s) => s.name === group)
  const total = subsets?.[0]?.total ?? (subsets ?? []).reduce((n, s) => n + s.count, 0)
  const totalMaterials = subsets?.[0]?.totalMaterials
  const choice = skill ? selected?.skills?.find((s) => s.name === skill) : selected
  const available = group ? choice?.count ?? 0 : total
  const passages = totalMaterials ?? 0
  const oldServer = analysis && !!total && (materials ? totalMaterials == null : choice?.materials != null)
  const selectedCount = materials ? Math.min(materialCount, passages) : count
  const minutes = customMinutes ?? String(materials ? selectedCount * 5 : count)
  const hasGroups = subsets?.some((row) => row.skills?.length)
  const timed = mode === '限时测试'
  const disabled = !result || oldServer || !available || (materials && !passages)
  return (
    <Modal title={t.topic} close={close} cls="topic-dialog">
      <div className="filters">
        <Select
          label="地区"
          value={region}
          options={regions(papers)}
          all="全国地区"
          onChange={(r) => {
            setRegion(r)
            setYear('')
          }}
        />
        <YearSelect papers={scope} value={year} onChange={setYear} />
      </div>
      <form
        className="topic-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (disabled || ctx.startMessage) return
          ctx.start({
            mode: 'topic',
            timing: timed ? timing : undefined,
            topic: t.topic,
            subtopic: skill || group,
            region,
            year,
            ...(materials ? { materialCount: selectedCount } : { count }),
            minutes: timed ? +minutes : 0,
          })
        }}
      >
        <div className="topic-scroll" ref={scroll} aria-busy={!result && !error}>
          <fieldset disabled={!result} aria-label="练习设置">
            <h2>{hasGroups ? '选择题型' : '选择考点'}{hasGroups && <small>选中题型后可细分考点</small>}</h2>
            {!!total && <TopicChoices analysis={analysis} label={hasGroups ? '选择题型' : '选择考点'}
              rows={[{ name: '全部考点', count: total, materials: totalMaterials }, ...(subsets ?? []).filter((s) => s.name)]}
              selected={group || '全部考点'} set={(s) => selectGroup(s === '全部考点' ? '' : s)} />}
            {selected?.skills?.length ? (
              <>
                <h2>细分考点</h2>
                <TopicChoices analysis={analysis} label="细分考点"
                  rows={[{ name: '本类全部', count: selected.count, materials: selected.materials }, ...selected.skills]}
                  selected={skill || '本类全部'} set={(s) => setSkill(s === '本类全部' ? '' : s)} />
              </>
            ) : null}
            {(!materials || passages > 0) && <>
              <h2>{materials ? '练习篇数' : '练习题量'}{analysis && <small>{materials ? '同篇所有题按原卷顺序作答' : '保留完整材料，只练所选考点'}</small>}</h2>
              <Choices segmentLabel={materials ? '练习篇数' : '练习题量'}
                values={(materials ? [1, 2, 3, 4, 5, 6].slice(0, passages) : [5, 10, 15, 20, 30]).map(amount)}
                value={amount(selectedCount)}
                set={(s) => {
                  if (materials) setMaterialCount(parseInt(s))
                  else setCount(parseInt(s))
                  setMinutes(undefined)
                }}
              />
            </>}
            <h2>答题模式</h2>
            <Choices segmentLabel="答题模式" values={['逐题练习', '限时测试']} value={mode} set={setMode} />
            {timed && (
              <label className="field">
                答题时长（分钟）
                <input
                  type="number"
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                  required
                  min={1}
                  max={300}
                />
              </label>
            )}
            {timed && <TimingPicker timing={timing} set={setTiming} />}
          </fieldset>
        </div>
        <div className="topic-footer">
          {!result ? !error && <StationeryState loading compact>正在读取题目范围…</StationeryState>
            : oldServer ? <StationeryState compact>当前服务暂不支持该练习方式，请切换到本机练习或更新服务。</StationeryState>
            : !available ? <StationeryState compact>当前范围暂无题目，请调整筛选条件。</StationeryState>
            : materials ? <p className="hint">共 {format(passages)} 篇材料（{format(available)} 题），本次抽取 {selectedCount} 篇。</p>
            : <p className="hint">共 {format(available)} 道题，随机抽取，题量不足时取全部。</p>}
          <ErrorText value={error} />{error && <button type="button" onClick={retry}>重试筛选</button>}
          <StartButton message={ctx.startMessage} disabled={disabled}>
            {timed ? '开始测试' : '开始练习'}
          </StartButton>
        </div>
      </form>
    </Modal>
  )
}
export function Topics({ ctx }: { ctx: Context }) {
  return (
    <>
      <h1 className="section-title"><img src="/icons/topics.png" alt="" />专项练习</h1>
      <div className="choices block">
        <button onClick={() => ctx.go('methods')}>按解题方法练习 <ChevronRight size={16} /></button>
      </div>
      <p className="intro">选择行测模块，按地区、年份和考点进行逐题练习或限时测试。</p>
      <TopicGrid detail ctx={ctx} />
      <div className="block panel compact">
        <h2>更多科目</h2>
        <div className="choices">
          {['申论', '职测', '综应'].map((v) => (
            <button key={v} onClick={() => ctx.go('papers?subject=' + v)}>
              {v}真题 <ChevronRight size={16} />
            </button>
          ))}
        </div>
      </div>
    </>
  )
}
export function Library({
  ctx,
  params,
  mock = false,
}: {
  ctx: Context
  params: URLSearchParams
  mock?: boolean
}) {
  const { papers, home } = ctx
  const [region, setRegion] = useState(params.get('region') ?? (mock ? home.region : ''))
  const [subject, setSubject] = useState(params.get('subject') ?? (mock ? '行测' : ''))
  const [year, setYear] = useState('')
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(16)
  const [custom, setCustom] = useState(false)
  const [timing, setTiming] = useState<Timing>('daily')
  const [coverage, setCoverage] = useState(false)
  const [count, setCount] = useState('120')
  const [minutes, setMinutes] = useState('120')
  const scope = papers.filter((p) =>
    (!region || p.region === region) && (!subject || p.subject === subject) &&
    (!mock || p.count === p.originalCount))
  const inYear = yearMatcher(year, Math.max(0, ...scope.map(p => p.year)))
  const filtered = scope.filter(
    (p) =>
      inYear(p.year) &&
      (!q || [p.title, short(p.title), p.region + p.subject].some((s) => s.includes(q.trim()))),
  )
  useEffect(() => setLimit(16), [region, subject, year, q])
  return (
    <>
      <div className="between title-row">
        <h1 className="section-title"><img src={mock ? "/icons/strategy.png" : "/icons/answercard.png"} alt="" />{mock ? '模拟考试' : '真题套卷'}</h1>
        {!mock && (
          <button className="plain link" onClick={() => setCoverage(true)}>
            <ChartNoAxesColumn size={18} />
            近五年收录概览
          </button>
        )}
        {mock && (
          <Choices segmentLabel="组卷方式"
            value={custom ? '随机组卷' : '真题模考'}
            values={['真题模考', '随机组卷']}
            set={(s) => {
              setCustom(s === '随机组卷')
              if (!papers.some((p) => p.region === region && p.subject === '行测')) setRegion('')
            }}
          />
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
            setQ('')
            setCoverage(false)
          }}
        />
      )}
      {mock && (
        <p className="intro">
          {custom
            ? '从行测六大模块按比例抽题，题量不足时取全部。'
            : '按套卷计时，交卷后查看客观题得分和逐题解析。'}
        </p>
      )}
      {custom ? (
        <form
          className="panel compact custom"
          onSubmit={(e) => {
            e.preventDefault()
            ctx.start({ mode: 'mock', region, count: +count, minutes: +minutes, timing })
          }}
        >
          <h2>
            <img src="/icons/papers.png" alt="" width="26" height="26" /> 行测随机组卷
          </h2>
          <div className="mock-settings">
            <div>
              <h3>题目来源</h3>
              <Select
                label="地区"
                value={region}
                options={regions(papers.filter((p) => p.subject === '行测'))}
                all="全国真题"
                onChange={setRegion}
              />
              <h3>试卷题量</h3>
              <Choices segmentLabel="试卷题量"
                value={count + ' 题'}
                values={['30 题', '60 题', '100 题', '120 题', '135 题']}
                set={(s) => {
                  setCount(s.split(' ')[0])
                  setMinutes(s.split(' ')[0])
                }}
              />
            </div>
            <div>
              <label className="field">
                考试时长（分钟）
                <input
                  required
                  type="number"
                  value={minutes}
                  min="1"
                  max="300"
                  onChange={(e) => setMinutes(e.target.value)}
                />
              </label>
              <TimingPicker timing={timing} set={setTiming} />
            </div>
          </div>
          <p className="hint">客观题按题数等权折算百分制练习分。</p>
          <button className="primary">
            <Timer size={18} />
            开始模考
          </button>
        </form>
      ) : (
        <>
          <search className="panel filter-box">
            <div className="filter-line">
              <strong>考试科目</strong>
              <Choices
                value={subject || '全部'}
                values={['全部', '行测', '申论', '职测', '综应']}
                set={(s) => setSubject(s === '全部' ? '' : s)}
              />
            </div>
            <div className="filter-line">
              <strong>地区年份</strong>
              <div className="filters">
                <Select
                  label="地区"
                  value={region}
                  options={regions(papers)}
                  all="全国地区"
                  onChange={setRegion}
                />
                <YearSelect papers={papers} value={year} onChange={setYear} />
                <label className="searchbox">
                  <Search size={17} />
                  <input
                    type="search"
                    aria-label="搜索试卷"
                    placeholder="搜索试卷名称"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                  />
                </label>
                <button
                  className="plain"
                  onClick={() => {
                    setRegion('')
                    setYear('')
                    setQ('')
                    setSubject('')
                  }}
                >
                  重置
                </button>
              </div>
            </div>
          </search>
          <div className="result-info">
            <span>共 {format(filtered.length)} 套试卷</span>
            <span>
              <SlidersHorizontal size={15} />
              年份从新到旧
            </span>
          </div>
          <div className={mock ? 'mock-results' : 'panel'}>
            <PaperList rows={filtered.slice(0, limit)} ctx={ctx} timed={mock} />
            {limit < filtered.length && (
              <button className="load-more" onClick={() => setLimit((n) => n + 24)}>
                加载更多
              </button>
            )}
          </div>
        </>
      )}
    </>
  )
}
function Coverage({
  papers,
  subject,
  close,
  choose,
}: {
  papers: Paper[]
  subject: string
  close: () => void
  choose: (r: string, y: string, s: string) => void
}) {
  const [sub, setSub] = useState(subject)
  const years = byYear(papers).slice(0, 5)
  const recent = papers.filter((p) => years.includes(String(p.year)) && (!sub || p.subject === sub))
  const areas = regions(papers)
  const n = (r: string, y: string) => recent.filter((p) => p.region === r && String(p.year) === y).length
  return (
    <Modal title="近五年收录概览" close={close} cls="coverage">
      <Choices
        values={['全部', '行测', '申论', '职测', '综应']}
        value={sub || '全部'}
        set={(v) => setSub(v === '全部' ? '' : v)}
      />
      <p className="hint">
        共 {recent.length} 套，含 {recent.filter((p) => p.count !== p.originalCount).length}{' '}
        套节选。点击套数查看试卷，横线表示该分类未收录。多地区联考按主归档地区统计一次。
      </p>
      <div className="table-wrap">
        <table>
          <caption className="sr">各地区近五年收录试卷数量</caption>
          <thead>
            <tr>
              <th scope="col">地区</th>
              {years.map((y) => (
                <th scope="col" key={y}>
                  {y}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {areas.map((r) => (
              <tr key={r}>
                <th scope="row">{r}</th>
                {years.map((y) => {
                  const size = n(r, y)
                  return (
                    <td key={y}>
                      {size ? (
                        <button aria-label={r + y + '年' + size + '套'} onClick={() => choose(r, y, sub)}>
                          {size}
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}
type Hit = Pick<Question, 'id' | 'topic' | 'title' | 'stem' | 'originalNum'>
export function Lookup({
  ctx,
  list,
  initial,
  remember,
}: {
  ctx: Context
  list: 'wrong' | 'stars' | 'search'
  initial: string
  remember: (filter: string) => void
}) {
  const search = list === 'search'
  const [keyword, setKeyword] = useState(search ? initial : '')
  const [query, setQuery] = useState(search ? initial : '')
  const [topic, setTopic] = useState(search ? '' : initial)
  type Results = { count: number; rows: Hit[] }
  const ids = search ? undefined : ctx.home[list]
  const enabled = search ? !!query : !!ids?.length
  const url = '/api/search?' + new URLSearchParams({ list, topic, q: query })
  const page = (offset: number) => api<Results>(url + '&offset=' + offset)
  const cached = useLibraryRead<Results>(url, JSON.stringify(ids ?? []), enabled, async old => {
    const first = await page(0)
    const target = Math.min(old?.rows.length ?? 0, first.count, 500)
    while (first.rows.length < target) {
      const next = await page(first.rows.length)
      if (!next.rows.length) break
      first.rows.push(...next.rows)
    }
    return first
  })
  const result = (enabled && cached.value) || { count: 0, rows: [] }
  const error = enabled ? cached.error : ''
  const busy = enabled && (cached.busy || (!cached.value && !error))
  function fetchMore() {
    void cached.read(async old => {
      if (!old) return page(0)
      const next = await page(old.rows.length)
      const seen = new Set(old.rows.map(row => row.id))
      return { count: next.count, rows: [...old.rows, ...next.rows.filter(row => !seen.has(row.id))] }
    }).catch(() => {})
  }
  const title = search ? '搜索真题' : list === 'wrong' ? '错题本' : '我的收藏'
  return (
    <>
      <div className="between title-row">
        <h1 className="section-title"><img src={search ? "/icons/answercard.png" : list === 'wrong' ? "/icons/wrong.png" : "/icons/stars.png"} alt="" />{title}</h1>
        {!search && !!result.count && (
          <button className="primary" onClick={() => ctx.start({ mode: list, topic })}>
            <NotebookPen size={18} />
            {list === 'wrong' ? '错题重练' : '开始练习'}（{Math.min(result.count, 150)}）
          </button>
        )}
      </div>
      {search ? (
        <form
          className="searchbar"
          onSubmit={(e) => {
            e.preventDefault()
            remember(keyword.trim())
            setQuery(keyword.trim())
          }}
        >
          <label className="searchbox">
            <Search size={20} />
            <input
              type="search"
              aria-label="题干关键词"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="输入题干关键词"
              required
            />
          </label>
          <button className="primary">搜索</button>
        </form>
      ) : (
        <div className="filters top-filter">
          <Select
            value={topic}
            all="全部题型"
            options={[
              ...new Set([...ctx.home.topics.map((t) => t.topic), ...result.rows.map((q) => q.topic)]),
            ]}
            label="题型"
            onChange={value => { remember(value); setTopic(value) }}
          />
          {list === 'wrong' && <span className="muted">重新答对后自动移出错题本</span>}
        </div>
      )}
      <ErrorText value={error} />{error && <button onClick={cached.retry}>重新加载题目</button>}
      <div className={'panel hits' + (busy && !result.rows.length ? ' initial-load' : '')}>
        {result.rows.length ? (
          <>
            <div className="hit-count">
              {search && result.count > 500 ? '仅显示前 500 条，请细化关键词' : '共 ' + result.count + ' 题'}
            </div>
            {result.rows.map((r) => (
              <button className="hit" key={r.id} data-question-id={r.id} onClick={() => ctx.start({ mode: 'review', ids: [r.id] })}>
                <span className="muted">
                  {r.title} · 第 {r.originalNum} 题
                </span>
                <Rich text={r.stem} cls="clamp" />
                <ChevronRight size={17} />
              </button>
            ))}
            {result.rows.length < Math.min(500, result.count) && (
              <button className="load-more" disabled={busy} onClick={fetchMore}>
                {busy ? '正在读取更多题目…' : '加载更多'}
              </button>
            )}
          </>
        ) : (
          <div className="empty">
            <StationeryState loading={busy}>
            {busy
              ? (search ? '正在查找…' : '正在加载题目…')
              : search
                ? query
                  ? '未找到匹配题目，试试其他关键词。'
                  : '输入题目中的一段文字，查找原题和解析。'
                : topic
                  ? '该题型暂无记录。'
                  : list === 'wrong'
                    ? '暂无错题。练习中答错的客观题会自动收录到这里。'
                    : '还没有收藏题目，答题时点星标即可收藏。'}
            </StationeryState>
            {!busy && !search && (
              <button className="primary" onClick={() => ctx.go('topics')}>
                去练习
              </button>
            )}
          </div>
        )}
      </div>
    </>
  )
}
