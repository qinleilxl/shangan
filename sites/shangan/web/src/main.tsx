import { OfflinePanel, clearWebLocal, webLocal, switchWebMode } from './OfflinePanel'
import { libraryEntry, resetLibraryReads } from './libraryCache'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  Tablet,
  CloudCheck,
  BookOpenCheck,
  ChevronDown,
  ChevronRight,
  History as HistoryIcon,
  LogOut,
  MapPin,
  RegionBookmark,
  Search,
  Star,
  Target,
} from './Icons'
import {
  StationeryState,
  api,
  deviceStore,
  localGuest,
  standalone,
  Choices,
  ErrorText,
  Modal,
  ModalErrors,
  ActivityStatus,
  nav,
  regions,
  type User,
  type Config,
  type Home,
  type Paper,
  type Session,
  type Topic,
  type View,
  type Context,
} from './shared'
import { Dashboard, History } from './Dashboard'
import { Library, Lookup, PaperDialog, TopicDialog, Topics } from './Library'
import { methodNavigate, methodHash } from './MethodStudy'
import { createMethodCache, MethodLibrary } from './MethodLibrary'
import { Exam } from './Exam'
import './style.css'
import './tablet.css'
import './notebook.css'


function Brand() {
  return (
    <a className="brand" href="#home">
      <img width="38" height="38" src="/icons/brand.png" alt="" />
      上岸手记
    </a>
  )
}
function SignIn() {
  return <a className="primary wide" onClick={clearWebLocal} href="/signin-with-chatgpt?return_to=%2F" target="_top">
    使用 ChatGPT 登录
  </a>
}
function RegionPicker({ current, options, choose, close }: {
  current: string
  options: string[]
  choose: (region: string) => Promise<void>
  close: () => void
}) {
  const list = useRef<HTMLDivElement>(null)
  const selected = useRef<HTMLButtonElement>(null)
  const [saving, setSaving] = useState('')
  useLayoutEffect(() => {
    const box = list.current
    const button = selected.current
    if (!box || !button) return
    box.scrollTop = button.offsetTop - (box.clientHeight - button.offsetHeight) / 2
    button.focus({ preventScroll: true })
  }, [current])

  async function select(region: string) {
    if (saving) return
    if (region === current) { close(); return }
    setSaving(region)
    try { await choose(region) } finally { setSaving('') }
  }

  return (
    <Modal title="选择备考地区" close={close}>
      <p className="hint">每日一练和首页套卷将优先选用该地区真题。</p>
      <div className="regions" ref={list} role="group" aria-label="备考地区" aria-busy={!!saving}>
        {options.map(region => (
          <button key={region} ref={region === current ? selected : undefined}
            aria-pressed={region === current} disabled={!!saving} onClick={() => select(region)}>
            {region === current && <RegionBookmark size={18} />}
            {region}{saving === region && ' · 正在保存…'}
          </button>
        ))}
      </div>
    </Modal>
  )
}

function App() {
  const [methodCache, setMethodCache] = useState(createMethodCache)
  const [hasLocal, setHasLocal] = useState(false)
  const [merging, setMerging] = useState(false)
  const [user, setUser] = useState<User | null>(null)
  const [home, setHome] = useState<Home | null>(null)
  const [papers, setPapers] = useState<Paper[]>([])
  const [route, setRoute] = useState(location.hash.slice(1) || 'home')
  const [active, setActive] = useState<Session | null>(null)
  const [modal, setModal] = useState('')
  const [selected, setSelected] = useState<Paper | null>(null)
  const [topic, setTopic] = useState<Topic | null>(null)
  const [error, setError] = useState('')
  const [startMessage, setStartMessage] = useState('')
  const [savingPref, setSavingPref] = useState(false)
  const [goal, setGoal] = useState('20')
  const [query, setQuery] = useState('')
  const lookupFilters = useRef({ wrong: '', stars: '', search: '' })
  const starting = useRef(false)
  const visit = useRef(0)
  const [path, rawParams] = route.split('?')
  const params = new URLSearchParams(rawParams)
  const view: View = path === 'topics' && params.get('tab') === 'methods'
    ? 'methods'
    : Object.hasOwn(nav, path) ? (path as View) : 'home'
  const sessionId = path === 'exam' ? params.get('id') : null
  const alert = (e: unknown) => setError(e instanceof Error ? e.message : '连接失败，请重试')
  function go(to: string) {
    setModal('')
    setError('')
    if (location.hash === '#' + to) setRoute(to)
    else location.hash = to
  }
  function show(s: Session) {
    setActive(s)
    go('exam?id=' + s.id)
  }
  const load = (id: string) => go('exam?id=' + id)
  async function start(config: Config) {
    if (starting.current) return
    starting.current = true
    const origin = location.hash
    const stamp = visit.current
    setStartMessage(config.mode === 'mock' || config.minutes ? '正在准备试卷…' : '正在准备练习题…')
    setError('')
    try {
      const session = await api<Session>('/api/start', config)
      if (visit.current === stamp && location.hash === origin) show(session)
    } catch (e) {
      if (visit.current === stamp && location.hash === origin) alert(e)
    } finally {
      starting.current = false
      setStartMessage('')
    }
  }
  function reset() {
    resetLibraryReads()
    lookupFilters.current = { wrong: '', stars: '', search: '' }
    setMethodCache(createMethodCache())
    setHome(null)
    setActive(null)
    setPapers([])
    setUser(null)
    location.replace('/')
    setModal('')
    setError('')
  }
  useEffect(() => {
    const identify = webLocal() ? localGuest() : api<User>('/auth/me')
    identify.then(async current => {
      setUser(current)
      if (!current.cloud || !current.account) {
        sessionStorage.removeItem('merge-dismissed')
        return
      }
      const local = await deviceStore()
      if (await local.pending()) {
        setHasLocal(true)
        if (sessionStorage.getItem('merge-dismissed') !== current.account) setModal('merge')
      }
    }).catch(alert)
    const move = (event: HashChangeEvent) => {
      visit.current++
      setRoute(location.hash.slice(1) || 'home')
      setModal('')
      setError('')
      const inMethods = (url: string) => /#(?:methods(?:[?]|$)|topics[?]tab=methods)/.test(url)
      if (!inMethods(event.oldURL) || !inMethods(event.newURL)) window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', move)
    window.addEventListener('expired', reset)
    return () => {
      window.removeEventListener('hashchange', move)
      window.removeEventListener('expired', reset)
    }
  }, [])
  useEffect(() => {
    if (!user) return
    let alive = true, pending = false, dirty = true, serial = 0, updatedAt = 0
    let scheduled: ReturnType<typeof setTimeout>
    const papers = libraryEntry<Paper[]>('/api/papers')
    async function sync(force = false) {
      const readingExam = /^#exam(?:\?|$)/.test(location.hash) || new URLSearchParams(location.hash.split('?')[1]).has('run')
      if (!alive || pending || (updatedAt && (document.hidden || readingExam))) return
      if (!force && !dirty && Date.now() - updatedAt < 30_000) return
      const stamp = serial
      pending = true
      try {
        const [h, p] = await Promise.all([api<Home>('/api/home'), papers.read(() => api<Paper[]>('/api/papers')).catch(e => {
          const previous = papers.snapshot().value
          if (previous) return previous
          throw e
        })])
        if (alive && stamp === serial) {
          setHome(h)
          setPapers(p)
          updatedAt = Date.now()
          dirty = false
        }
      } catch (error) { if (alive && stamp === serial) alert(error) }
      finally {
        pending = false
        if (alive && stamp !== serial) void sync()
      }
    }
    function changed() {
      serial++
      dirty = true
      clearTimeout(scheduled)
      scheduled = setTimeout(() => void sync(), 0)
    }
    const visit = () => { void sync() }
    const wake = () => { if (!document.hidden) void sync(true) }
    visit()
    const timer = setInterval(() => { if (!document.hidden) void sync(true) }, 30_000)
    window.addEventListener('study-changed', changed)
    window.addEventListener('hashchange', visit)
    window.addEventListener('online', wake)
    document.addEventListener('visibilitychange', wake)
    return () => {
      alive = false
      clearTimeout(scheduled)
      clearInterval(timer)
      window.removeEventListener('study-changed', changed)
      window.removeEventListener('hashchange', visit)
      window.removeEventListener('online', wake)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [user])
  useEffect(() => {
    if (!user) return
    let alive = true
    if (sessionId) {
      if (active?.id !== sessionId)
        api<Session>('/api/session?id=' + encodeURIComponent(sessionId))
          .then((s) => {
            if (!alive) return
            if (s.mode === 'method' && s.method && !s.minutes) methodNavigate(methodHash(s.method, s.id), true)
            else setActive(s)
          })
          .catch((e) => {
            if (alive) alert(e)
          })
    } else {
      setActive(null)
    }
    return () => {
      alive = false
    }
  }, [route, user])
  useEffect(() => {
    document.title = (sessionId ? '答题' : nav[view]) + ' · 上岸手记'
    if (!sessionId)
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('#content')?.focus({ preventScroll: true }),
      )
  }, [view, sessionId])
  useEffect(() => {
    function hotkey(e: KeyboardEvent) {
      if (
        e.key === '/' &&
        !document.querySelector('dialog[open]') &&
        !modal &&
        !sessionId &&
        home &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)
      ) {
        e.preventDefault()
        setQuery('')
        setModal('search')
      }
    }
    window.addEventListener('keydown', hotkey)
    return () => window.removeEventListener('keydown', hotkey)
  }, [modal, sessionId, home])
  async function prefs(body: object) {
    if (savingPref) return
    setSavingPref(true)
    const stamp = visit.current
    try {
      setHome(await api<Home>('/api/prefs', body))
      if (visit.current !== stamp) return
      setModal('')
      setError('')
    } catch (e) {
      if (visit.current === stamp) alert(e)
    } finally { setSavingPref(false) }
  }

  if (!home || !user || (sessionId && active?.id !== sessionId))
    return (
      <main className="loading">
        {error ? (
          <>
            <ErrorText value={error} />
            <button className="outline" onClick={() => location.reload()}>
              重新加载
            </button>
            {!sessionId && <button className="plain" onClick={() => switchWebMode(true)}>本机练习</button>}
            {sessionId && <button className="plain" onClick={() => go('history')}>返回学习记录</button>}
          </>
        ) : (
          <>
            <StationeryState loading>{sessionId ? '正在打开学习记录…' : '正在打开学习空间…'}</StationeryState>
          </>
        )}
      </main>
    )
  if (sessionId && active)
    return (
      <>
        <ErrorText value={error} />
        <ActivityStatus message={startMessage} />
        <Exam
          key={active.id}
          cloud={user.cloud}
          initial={active}
          stars={home.stars}
          onStar={(stars) => setHome(prev => prev && { ...prev, stars })}
          exit={() => go('home')}
          start={start}
        />
      </>
    )
  const ctx: Context = {
    home,
    papers,
    go,
    load,
    start,
    startMessage,
    abandon: async (id) => {
      await api('/api/abandon', { id })
      setHome((prev) => prev && { ...prev, recent: prev.recent.filter((item) => item.id !== id) })
    },
    openTopic: (t) => {
      setTopic(t)
      setModal('topic')
    },
    openPaper: (p) => {
      setSelected(p)
      setModal('paper')
    },
  }
  const close = () => {
    if (merging) return
    if (modal === 'merge' && user.account) sessionStorage.setItem('merge-dismissed', user.account)
    visit.current++
    setModal('')
    setError('')
  }
  async function mergeRecords() {
    if (merging || !user?.account) return
    setMerging(true)
    setError('')
    try {
      await (await deviceStore()).merge(user.account)
      sessionStorage.removeItem('merge-dismissed')
      location.reload()
    } catch (e) {
      setMerging(false)
      alert(e)
    }
  }
  const goalDialog = () => {
    setGoal(String(home.goal))
    setModal('goal')
  }
  let body: ReactNode
  if (view === 'home') body = <Dashboard ctx={ctx} goal={goalDialog} />
  else if (view === 'topics') body = <Topics ctx={ctx} />
  else if (view === 'methods') body = <MethodLibrary params={params} cache={methodCache} />
  else if (view === 'papers' || view === 'mock')
    body = <Library key={route} ctx={ctx} params={params} mock={view === 'mock'} />
  else if (view === 'history') body = <History ctx={ctx} />
  else body = <Lookup key={route} ctx={ctx} list={view} initial={params.get('q') || lookupFilters.current[view]} remember={filter => { lookupFilters.current[view] = filter }} />
  return (
    <>
      <a
        className="skip"
        href="#content"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('content')?.focus()
        }}
      >
        跳到主要内容
      </a>
      <header className="top">
        <div className="wrap top-inner">
          <Brand />
          <nav aria-label="主导航">
            {(['home', 'topics', 'methods', 'papers', 'mock', 'wrong', 'stars', 'history'] as const).map((id) => {
              return (
                <a
                  className={id === 'stars' || id === 'history' ? 'pad-link' : undefined}
                  key={id}
                  href={'#' + id}
                  aria-current={view === id ? 'page' : undefined}
                >
                  <img className="nav-sticker" src={'/icons/' + (id === 'mock' ? 'strategy' : id === 'papers' ? 'answercard' : id) + '.png'} alt="" width="22" height="22" />
                  {nav[id]}
                </a>
              )
            })}
          </nav>
          <div className="account">
            <button
              className="icon-btn search-open"
              aria-label="搜索真题"
              onClick={() => {
                setQuery('')
                setModal('search')
              }}
            >
              <Search size={20} />
            </button>
            <span className="divider" />
            <button className="region" aria-haspopup="dialog" aria-expanded={modal === 'region'}
              aria-label={'备考地区，' + home.region} onClick={() => setModal('region')}>
              <MapPin size={17} />
              {home.region}
              <ChevronDown size={14} />
            </button>
            {!user.cloud && !standalone && <button className="guest-login" onClick={() => setModal('me')}>登录</button>}
            <button className="avatar" aria-label="我的学习" onClick={() => setModal('me')}>
              <img src="/icons/avatar.png" alt="" width="36" height="36" />
            </button>
          </div>
        </div>
      </header>
      <main id="content" tabIndex={-1} className={'wrap page ' + view}>
        {!modal && <ErrorText value={error} />}
        {view==='home' && (home.offline || home.localBank) && (
          <OfflinePanel info={home.offline} localBank={home.localBank} />
        )}
        {body}
      </main>
      <footer className="wrap legal">
        <span className="sync-note">
          {user.cloud ? <><CloudCheck size={16} /> 已开启云端同步</> : <><Tablet size={16} /> 记录仅保存在此浏览器</>}
        </span>
        <button className="plain" onClick={() => setModal('about')}>
          题库来源与收录说明
        </button>
      </footer>
      <ModalErrors.Provider value={error}>
        {modal === 'topic' && topic && <TopicDialog t={topic} ctx={ctx} close={close} />}
        {modal === 'paper' && selected && (
          <PaperDialog mock={view === 'mock'} p={selected} ctx={ctx} close={close} />
        )}
        {modal === 'region' && (
          <RegionPicker current={home.region} options={regions(papers.filter(p => p.subject === '行测'))}
            choose={region => prefs({ region })} close={close} />
        )}
        {modal === 'goal' && (
          <Modal title="设置每日目标" close={close}>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                prefs({ goal: +goal })
              }}
            >
              <label className="field">
                每日刷题量（题）
                <input
                  autoFocus
                  type="number"
                  min="1"
                  max="1000"
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  required
                />
              </label>
              <Choices value={goal} set={setGoal} values={['10', '20', '30', '50', '100']} />
              <p className="hint">确认答案或交卷后，已作答的题目计入当日目标。</p>
              <button className="primary wide" disabled={savingPref}>{savingPref ? '正在保存目标…' : '保存目标'}</button>
            </form>
          </Modal>
        )}
        {modal === 'search' && (
          <Modal title="搜索真题" close={close}>
            <form
              className="searchbar"
              onSubmit={(e) => {
                e.preventDefault()
                if (query.trim()) go('search?q=' + encodeURIComponent(query.trim()))
              }}
            >
              <label className="searchbox">
                <Search size={18} />
                <input
                  type="search"
                  aria-label="题干关键词"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="输入题干关键词"
                  required
                />
              </label>
              <button className="primary" disabled={!query.trim()}>
                搜索
              </button>
            </form>
          </Modal>
        )}
        {modal === 'merge' && (
          <Modal title="合并本机学习记录？" close={close} cls="profile">
            <p className="sync-help">确认后，本机答卷、笔迹和收藏会合并到当前账号，已有云端记录和设置会保留。全部成功后，已合并的数据将从本机游客区移出。</p>
            <button disabled={merging} className="primary wide" onClick={mergeRecords}>{merging ? '正在合并…' : '合并到当前账号'}</button>
            <button disabled={merging} className="row" onClick={close}>暂不合并</button>
          </Modal>
        )}
        {modal === 'me' && (
          <Modal title={user.user || '我的学习'} close={close} cls="profile">
            <p className="profile-sync">
              {user.cloud ? <><CloudCheck size={19} /> 已开启云端同步</> : <><Tablet size={19} /> 仅保存在本机</>}
            </p>
            {user.cloud ? (
              <>
                <p className="sync-help">登录同一账号即可跨设备继续练习。</p>
                <button className="row" onClick={() => switchWebMode(true)}>本机练习</button>
                {hasLocal && <button className="row" onClick={() => setModal('merge')}>合并本机记录</button>}
              </>
            ) : (
              <>
                <p className="sync-help">清除浏览器数据会丢失本机记录。{!standalone && '登录后可选择合并记录，跨设备继续练习。'}</p>
                <OfflinePanel info={home.offline} localBank={home.localBank} />
                {!standalone && <SignIn />}
              </>
            )}
            <button className="row" onClick={() => go('history')}>
              <HistoryIcon size={19} />
              学习记录
              <ChevronRight size={17} />
            </button>
            <button className="row" onClick={() => go('stars')}>
              <Star size={19} />
              我的收藏（{home.stars.length}）<ChevronRight size={17} />
            </button>
            <button className="row" onClick={goalDialog}>
              <Target size={19} />
              每日目标（{home.goal} 题）
              <ChevronRight size={17} />
            </button>
            <button className="row" onClick={() => setModal('about')}>
              <BookOpenCheck size={19} />
              题库说明
              <ChevronRight size={17} />
            </button>
            {user.cloud && <a className="row" href="/signout-with-chatgpt?return_to=%2F" target="_top">
              <LogOut size={19} />
              退出登录
            </a>}
          </Modal>
        )}
        {modal === 'about' && (
          <Modal title="题库来源与收录说明" close={close}>
            <div className="prose">
              <p>
                当前收录 {papers.length.toLocaleString()} 套试卷，共{' '}
                {papers.reduce((n, p) => n + p.count, 0).toLocaleString()} 个题次。联考卷之间可能含相同试题。
              </p>
              <p>
                试题、材料和解析来自{' '}
                <a href="https://github.com/ERRRC/kaogong-shuati" target="_blank" rel="noreferrer">
                  kaogong-shuati
                </a>
                ，近期行测卷与配图参考{' '}
                <a href="https://github.com/ERRRC/xingcezhenti" target="_blank" rel="noreferrer">
                  xingcezhenti
                </a>
                。历史配图补充自{' '}
                <a href="https://github.com/czywork/xingceshuati" target="_blank" rel="noreferrer">
                  行测历史图库
                </a>
                ，部分行测、申论试卷与参考作答来自{' '}
                <a href="https://github.com/ProfessorZhi/gwy-zhenti" target="_blank" rel="noreferrer">
                  gwy-zhenti
                </a>
                。仅供个人学习使用。
              </p>
              <p>
                部分试卷为考生回忆版，题目和答案可能存在出入。2022–2026
                年暂缺西藏单独归档的试卷，其他地区也可能有缺卷。部分历史公式依赖网络。缺题卷标为节选。主观题自行复盘，模拟分不代表官方成绩。
              </p>
              <p>
                学习记录按北京时间统计。{standalone ? '离线版记录只保存在当前浏览器。' : '未登录时记录只保存在当前浏览器，登录后按账号同步。'}
              </p>
            </div>
          </Modal>
        )}
      </ModalErrors.Provider>
      {!modal && <ActivityStatus message={startMessage} />}
    </>
  )
}
if (location.protocol!=='file:' && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/offline-sw.js',{updateViaCache:'none'}).catch(()=>{})
}
createRoot(document.getElementById('root')!).render(<App />)
