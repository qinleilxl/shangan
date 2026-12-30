import './compat'
import { BankImport, online, switchMode } from './BankImport'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../sites/shangan/web/src/style.css'
import '../../sites/shangan/web/src/tablet.css'
import { PaperLibrary, PaperRows } from './Papers'
import { History } from '../../sites/shangan/web/src/Dashboard'
import { Lookup, PaperDialog, TopicDialog } from '../../sites/shangan/web/src/Library'
import { createMethodCache, MethodLibrary } from '../../sites/shangan/web/src/MethodLibrary'
import { methodHash, methodNavigate, methodBack } from '../../sites/shangan/web/src/MethodStudy'
import {
  api,
  localGuest,
  deviceStore,
  nav,
  regions,
  Modal,
  ModalErrors,
  ActivityStatus,
  ErrorText,
  StationeryState,
  TopicArt,
  type Context,
  type Home,
  type User,
  type Paper,
  type Topic,
  type Session,
  type View,
} from '../../sites/shangan/web/src/shared'
import { Icon, useBack } from './bridge'
import { AppearanceMenu, AppearanceProvider } from './Appearance'
import { sample } from './sample'
import { Workspace } from './Workspace'
import '../../sites/shangan/web/src/notebook.css'
import './pad.css'
import './night.css'

const views = ['home', 'topics', 'methods', 'papers', 'mock', 'wrong', 'stars', 'history'] as const

function Modules({ ctx }: { ctx: Context }) {
  return (
    <div className="modules">
      {ctx.home.topics.map((item) => (
        <button className="panel" key={item.topic} onClick={() => ctx.openTopic(item)}>
          <TopicArt topic={item.topic} size={38} />
          <strong>{item.topic}</strong>
          <small>
            已练 {item.done.toLocaleString('zh-CN')} / {item.count.toLocaleString('zh-CN')}
          </small>
          <span>
            <Icon name="ChevronRight" size={13} />
            选择考点
          </span>
        </button>
      ))}
    </div>
  )
}

function HomePage({ ctx, goal }: { ctx: Context; goal: () => void }) {
  const { home: h, papers, go } = ctx
  const active = h.recent.find((s) => !s.ended),
    done = h.days[h.today]?.n ?? 0
  const date = new Date(h.today + 'T12:00:00+08:00').toLocaleDateString('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'long',
    timeZone: 'Asia/Shanghai',
  })
  return (
    <div className="pad-home">
      <section className="landscape">
        <div>
          <Icon name="CalendarDays" size={19} /> {date.replace('星期', ' 星期')}
        </div>
        <h1>{active ? '继续学习' : '每日一练'}</h1>
        <p>
          {active
            ? '已答 ' + active.answered + '/' + active.count + ' 题'
            : h.offline?.kind === 'cache'
              ? '离线行测 · 10 道练习题'
              : h.region + '行测精选 · 10 道真题'}
        </p>
        <button
          className="primary"
          onClick={() => (active ? ctx.load(active.id) : ctx.start({ mode: 'daily' }))}
        >
          {active ? '继续答题' : '开始练习'}
          <Icon name="ArrowRight" size={19} />
        </button>
      </section>
      <section className="pad-progress panel">
        <button
          aria-label="设置每日目标"
          className="daily-goal"
          onClick={goal}
          style={{
            background:
              'conic-gradient(var(--blue) ' + Math.min(100, (100 * done) / h.goal) + '%,var(--wash) 0)',
          }}
        >
          <strong>
            {done}/{h.goal}
          </strong>
        </button>
        <div>
          总题次<b>{h.total}</b>
        </div>
        <div>
          正确率<b>{h.graded ? Math.round((h.correct * 100) / h.graded) + '%' : '—'}</b>
        </div>
        <div>
          连续学习<b>{h.streak} 天</b>
        </div>
        <button aria-label="修改目标" onClick={goal}>
          <Icon name="SlidersHorizontal" size={18} />
        </button>
      </section>
      <div className="between">
        <h2>专项练习</h2>
        <button className="plain" onClick={() => go('topics')}>
          查看全部
        </button>
      </div>
      <Modules ctx={ctx} />
      <div className="between">
        <h2>{h.region}真题</h2>
        <button className="plain" onClick={() => go('papers')}>
          查看全部
        </button>
      </div>
      <PaperRows
        ctx={ctx}
        rows={papers.filter((p) => p.region === h.region && p.subject === '行测').slice(0, 4)}
      />
    </div>
  )
}

function SidebarIcon() {
  return (
    <svg
      width="25"
      height="24"
      viewBox="0 0 26 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      <rect x="1.5" y="3" width="23" height="18" rx="3" />
      <path d="M10 3v18M4 7h3M4 10h3M4 13h3" />
    </svg>
  )
}

// The lesson stays mounted behind the full-screen workspace so returning restores
// the same example, scroll position and catalogue filters.
function MethodWorkspace({
  id,
  lesson,
  user,
  collection,
}: {
  id: string
  lesson: string
  user: User
  collection: string
}) {
  const [session, setSession] = useState<Session>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const parent = history.state?.methodParent?.split('?')[0]
  const fromHistory = parent === '#history'
  const backLabel = fromHistory ? '返回学习记录' : '返回解题方法'
  const leave = () => {
    const target = methodHash(lesson, undefined, collection)
    if (fromHistory || parent === '#methods') methodBack(fromHistory ? '#history' : target)
    else methodNavigate(target, true)
  }
  useBack(() => {
    if (session) return false // Workspace saves answers and ink before navigating.
    leave()
    return true
  })
  useEffect(() => {
    let current = true
    setError('')
    api<Session>('/api/session?id=' + encodeURIComponent(id))
      .then((next) => {
        if (next.mode !== 'method' || next.method !== lesson || next.minutes)
          throw Error('这条记录不属于当前方法的逐题练习。')
        if (current) setSession(next)
      })
      .catch((e) => {
        if (current) setError(e.message)
      })
    return () => {
      current = false
    }
  }, [id, lesson, attempt])
  if (session) return <Workspace initial={session} user={user} leave={leave} backLabel={backLabel} />
  return (
    <main className="connect">
      <header>
        <button className="outline" onClick={leave}>
          <Icon name="ChevronLeft" size={18} />
          {backLabel}
        </button>
      </header>
      {error ? (
        <div>
          <ErrorText value={error} />
          <button className="primary" onClick={() => setAttempt(attempt + 1)}>
            重新加载
          </button>
        </div>
      ) : (
        <StationeryState loading>正在载入真题…</StationeryState>
      )}
    </main>
  )
}

function App() {
  const [welcome, setWelcome] = useState(false)
  const [user, setUser] = useState<User | null>(null)
  const [home, setHome] = useState<Home>()
  const [papers, setPapers] = useState<Paper[]>([])
  const [entry, setEntry] = useState<Session>()
  const [route, setRoute] = useState(location.hash.slice(1))
  const [modal, setModal] = useState('')
  const [topic, setTopic] = useState<Topic>()
  const [paper, setPaper] = useState<Paper>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [collapsed, setCollapsed] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [local, setLocal] = useState(false)
  const [methods] = useState(createMethodCache)
  const filters = useRef({ wrong: '', stars: '', search: '' })
  const serial = useRef(0)
  const [path, raw] = route.split('?'),
    params = new URLSearchParams(raw)
  const view = Object.hasOwn(nav, path) ? (path as View) : 'home'
  const lesson = view === 'methods' ? params.get('lesson') : null
  const methodRun = lesson && params.get('run')
  const ready = !!(welcome || home || entry || error)
  useEffect(() => {
    if (ready) window.dispatchEvent(new Event('shangan-ready'))
  }, [ready])
  function go(to: string) {
    setDrawer(false)
    setModal('')
    setError('')
    location.hash = to
  }
  async function read(force = false) {
    const stamp = ++serial.current
    try {
      const [next, list] = await Promise.all([
        api<Home>('/api/home'),
        force || !papers.length ? api<Paper[]>('/api/papers') : papers,
      ])
      if (stamp === serial.current) {
        setHome(next)
        setPapers(list)
      }
    } catch (e) {
      if (stamp === serial.current) throw e
    }
  }
  function fail(e: unknown) {
    setError(
      e instanceof Error && e.message !== 'Failed to fetch'
        ? e.message
        : '暂时无法连接学习空间，请检查网络后重试。',
    )
  }
  useEffect(() => {
    const move = () => {
      setRoute(location.hash.slice(1))
      setDrawer(false)
      setError('')
      setModal('')
      if (!location.hash.startsWith('#methods')) window.scrollTo(0, 0)
    }
    const expired = () => setError('账号状态已改变，请重新连接。')
    window.addEventListener('hashchange', move)
    window.addEventListener('expired', expired)
    async function open() {
      if (online()) return api<User>('/auth/me')
      if (await (await deviceStore()).hasPack()) return localGuest()
      setWelcome(true)
    }
    open()
      .then(async (me) => {
        if (!me) return
        if (me.cloud && !me.account) throw Error('当前站点不支持账号同步。')
        setUser(me)
        if (me.cloud && (await (await deviceStore()).pending())) {
          setLocal(true)
          if (sessionStorage.getItem('skipped') !== me.account) setModal('merge')
        }
      })
      .catch(fail)
    return () => {
      window.removeEventListener('hashchange', move)
      window.removeEventListener('expired', expired)
    }
  }, [])
  useEffect(() => {
    if (!user || entry || (params.has('run') && home)) return
    const refresh = () => {
      if (!document.hidden) void read().catch(fail)
    }
    refresh()
    const timer = setInterval(refresh, 30000)
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      serial.current++
      clearInterval(timer)
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [user, entry, params.has('run')])
  useBack(() => {
    if (entry || methodRun) return false
    if (drawer) {
      setDrawer(false)
      return true
    }
    if (view === 'methods' && params.has('lesson')) {
      methodBack('#methods')
      return true
    }
    if (view !== 'home') {
      go('home')
      return true
    }
    return false
  })
  async function work(label: string, run: () => Promise<void>) {
    if (busy) return
    setBusy(label)
    setError('')
    try {
      await run()
    } catch (e) {
      fail(e)
    } finally {
      setBusy('')
    }
  }
  function show(session: Session) {
    setDrawer(false)
    setModal('')
    setError('')
    if (session.mode === 'method' && session.method && !session.minutes)
      methodNavigate(methodHash(session.method, session.id))
    else {
      setEntry(session)
      window.scrollTo(0, 0)
    }
  }
  if (entry)
    return (
      <Workspace
        key={entry.id}
        initial={entry}
        user={entry.mode === 'sample' ? null : user}
        leave={(toHome) => {
          setEntry(undefined)
          if (toHome) go('home')
          window.scrollTo(0, 0)
        }}
      />
    )
  if (welcome || (home?.offline?.kind === 'cache' && !home.offline.count))
    return <BankImport first info={home?.offline} testPen={() => show(sample())} />
  if (!user || !home)
    return (
      <main className="connect">
        <header>
          <img src="/icons/brand.png" alt="" width={46} height={46} />
          <h1>上岸手记</h1>
          <button className="outline" onClick={() => show(sample())}>
            体验手写
          </button>
          <button aria-label="重新连接" onClick={() => location.reload()}>
            <Icon name="Sync" />
          </button>
        </header>
        {error ? (
          <div className="connect-error">
            <ErrorText value={error} />
            <button
              className="outline"
              onClick={() => {
                switchMode('local')
              }}
            >
              本机练习
            </button>
            <button className="primary" onClick={() => location.reload()}>
              重新连接
            </button>
          </div>
        ) : (
          <StationeryState loading>{user ? '正在读取学习记录…' : '正在连接学习空间…'}</StationeryState>
        )}
      </main>
    )

  const ctx: Context = {
    home,
    papers,
    go,
    startMessage: busy,
    start: (config) => work('正在准备练习题…', async () => show(await api<Session>('/api/start', config))),
    load: (id) =>
      work('正在打开答卷…', async () =>
        show(await api<Session>('/api/session?id=' + encodeURIComponent(id))),
      ),
    abandon: async (id) => {
      await api('/api/abandon', { id })
      await read()
    },
    openTopic: (t) => {
      setTopic(t)
      setModal('topic')
    },
    openPaper: (p) => {
      setPaper(p)
      setModal('paper')
    },
  }
  const close = () => {
    if (busy) return
    if (modal === 'merge' && user.account) sessionStorage.setItem('skipped', user.account)
    setModal('')
    setError('')
  }
  const prefs = (settings: object) =>
    work('正在保存…', async () => {
      serial.current++
      setHome(await api<Home>('/api/prefs', settings))
      setModal('')
    })
  if (!params.has('region')) params.set('region', home.region)
  return (
    <>
      <div
        className={'library-shell' + (drawer ? ' drawer' : '') + (collapsed ? ' collapsed' : '')}
        inert={!!busy}
        hidden={!!methodRun}
      >
        {drawer && <button className="side-mask" aria-label="收起侧栏" onClick={() => setDrawer(false)} />}
        <aside className="side">
          <h1>上岸手记</h1>
          <button
            className="side-close"
            aria-label="隐藏侧栏"
            onClick={() => {
              setCollapsed(true)
              setDrawer(false)
            }}
          >
            <SidebarIcon />
          </button>
          <nav aria-label="学习导航">
            {views.map((id) => (
              <div key={id}>
                {id === 'wrong' && <small>复习</small>}
                <button aria-current={view === id ? 'page' : undefined} onClick={() => go(id)}>
                  <img
                    src={
                      '/icons/' + (id === 'mock' ? 'strategy' : id === 'papers' ? 'answercard' : id) + '.png'
                    }
                    width={27}
                    height={27}
                    alt=""
                  />
                  {nav[id]}
                </button>
              </div>
            ))}
          </nav>
          <hr />
          <button onClick={() => show(sample())}>
            <Icon name="FountainPen" />
            手写体验
          </button>
          {user.cloud ? (
            <>
              {local && (
                <button onClick={() => setModal('merge')}>
                  <Icon name="CloudUpload" />
                  合并本机记录
                </button>
              )}
              <button onClick={() => setModal('logout')}>
                <Icon name="LogOut" />
                退出登录
              </button>
            </>
          ) : (
            <>
              <a
                href="/signin-with-chatgpt?return_to=%2Fipad-connect"
                onClick={() => localStorage.setItem('shangan-mode', 'online')}
              >
                <Icon name="CloudUpload" />
                使用 ChatGPT 登录
              </a>
              <BankImport info={home.offline} localBank={home.localBank} />
              <small>未登录，记录仅保存在本机</small>
            </>
          )}
        </aside>
        <main className={'library-main ' + view}>
          <header className="pad-head">
            <button
              className="side-open"
              aria-label="打开侧栏"
              onClick={() => {
                setCollapsed(false)
                setDrawer(window.innerWidth < 800)
              }}
            >
              <SidebarIcon />
            </button>
            <button
              className="region-pick"
              aria-label={'备考地区，' + home.region}
              onClick={() => setModal('region')}
            >
              <Icon name="MapPin" size={17} />
              {home.region}
              <Icon name="ChevronDown" size={13} />
            </button>
            {user.cloud && (
              <button className="outline" onClick={() => switchMode('local')}>
                本机练习
              </button>
            )}
            <button aria-label="同步" onClick={() => work('正在同步…', () => read(true))}>
              <Icon name="Sync" size={18} />
            </button>
            <AppearanceMenu />
          </header>
          <h1 className="pad-title">{nav[view]}</h1>
          {!modal && error && (
            <div>
              <ErrorText value={error} />
              <button className="outline" onClick={() => location.reload()}>
                重新连接
              </button>
            </div>
          )}
          {view === 'home' ? (
            <HomePage ctx={ctx} goal={() => setModal('goal')} />
          ) : view === 'topics' ? (
            <>
              <button className="outline method-link" onClick={() => go('methods')}>
                <img src="/icons/methods.png" width={26} alt="" />
                按解题方法练习
              </button>
              <Modules ctx={ctx} />
            </>
          ) : view === 'methods' ? (
            <MethodLibrary params={params} cache={methods} inlinePractice={false} />
          ) : view === 'papers' || view === 'mock' ? (
            <PaperLibrary key={route} ctx={ctx} params={params} mock={view === 'mock'} />
          ) : view === 'history' ? (
            home.recent.length ? (
              <History ctx={ctx} />
            ) : (
              <StationeryState>完成第一组练习后，这里就会有学习记录。</StationeryState>
            )
          ) : view === 'wrong' && !home.wrong.length ? (
            <StationeryState>目前没有待复习的错题。</StationeryState>
          ) : view === 'stars' && !home.stars.length ? (
            <StationeryState>收藏的题目会保存在这里。</StationeryState>
          ) : (
            <Lookup
              key={view}
              ctx={ctx}
              list={view}
              initial={filters.current[view]}
              remember={(s) => {
                filters.current[view] = s
              }}
            />
          )}
        </main>
      </div>
      {lesson && methodRun && (
        <MethodWorkspace
          key={route}
          id={methodRun}
          lesson={lesson}
          user={user}
          collection={params.get('collection') || 'all'}
        />
      )}
      <ModalErrors.Provider value={error}>
        {modal === 'paper' && paper && (
          <PaperDialog ctx={ctx} p={paper} mock={view === 'mock'} close={close} />
        )}
        {modal === 'topic' && topic && <TopicDialog ctx={ctx} t={topic} close={close} />}
        {modal === 'goal' && (
          <Modal title="每日学习目标" close={close}>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void prefs({ goal: Number(new FormData(e.currentTarget).get('goal')) })
              }}
            >
              <label className="field">
                每日刷题量（题）
                <input type="number" name="goal" required min={1} max={1000} defaultValue={home.goal} />
              </label>
              <button className="primary wide" disabled={!!busy}>
                保存目标
              </button>
            </form>
          </Modal>
        )}
        {modal === 'region' && (
          <Modal title="选择备考地区" close={close}>
            <div className="regions">
              {regions(papers.filter((p) => p.subject === '行测')).map((region) => (
                <button
                  key={region}
                  aria-pressed={region === home.region}
                  disabled={!!busy}
                  onClick={() => prefs({ region })}
                >
                  {region === home.region && <Icon name="RegionBookmark" />}
                  {region}
                </button>
              ))}
            </div>
          </Modal>
        )}
        {modal === 'merge' && (
          <Modal title="合并本机学习记录？" close={close}>
            <p>
              本机答卷、笔迹和收藏将加入当前账号，已有云端记录和设置会保留。全部成功后，已合并的数据将从本机游客区移出。
            </p>
            <div className="buttons">
              <button className="outline" disabled={!!busy} onClick={close}>
                暂不合并
              </button>
              <button
                className="primary"
                disabled={!!busy}
                onClick={() =>
                  work('正在合并…', async () => {
                    await (await deviceStore()).merge(user.account!)
                    location.reload()
                  })
                }
              >
                {busy || '合并到当前账号'}
              </button>
            </div>
          </Modal>
        )}
        {modal === 'logout' && (
          <Modal title="退出当前账号？" close={close}>
            <div className="buttons">
              <button className="outline" onClick={close}>
                取消
              </button>
              <a className="primary" href="/signout-with-chatgpt?return_to=%2Fipad-connect">
                退出登录
              </a>
            </div>
          </Modal>
        )}
      </ModalErrors.Provider>
      {!modal && <ActivityStatus message={busy} />}
    </>
  )
}
createRoot(document.getElementById('root')!).render(
  <AppearanceProvider>
    <App />
  </AppearanceProvider>,
)
