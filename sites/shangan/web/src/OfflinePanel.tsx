import { useRef, useState } from 'react'
import { deviceStore, standalone, type Home } from './shared'

// A full page transition also discards cached identity, sessions and in-flight reads.
const preference = 'shangan-web-local'
export const webLocal = () => !standalone && localStorage.getItem(preference) === '1'
export const clearWebLocal = () => localStorage.removeItem(preference)
export function switchWebMode(local: boolean) {
  if (!standalone) {
    if (local) localStorage.setItem(preference, '1')
    else clearWebLocal()
    history.replaceState(null, '', location.pathname)
  }
  location.reload()
}

export function OfflinePanel({ info, localBank }: Pick<Home, 'localBank'> & { info?: Home['offline'] }) {
  const input = useRef<HTMLInputElement>(null)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const embedded = !!document.querySelector('meta[name=shangan-pack]')
  async function choose(bank?: File) {
    if (!bank || working) return
    setWorking(true)
    setError('')
    try {
      await (await deviceStore()).installPack(bank)
      switchWebMode(true)
    } catch {
      setError('未能导入。请检查 Shangan.bank 文件是否完整，并确认本机剩余空间充足。')
      setWorking(false)
    }
  }
  if (localBank && !info && !standalone)
    return (
      <aside className="offline-panel" aria-label="在线题库">
        <span>在线题库 · 本机题库已保留</span>
        <button className="plain" onClick={() => switchWebMode(true)}>本机练习</button>
      </aside>
    )
  return (
    <aside className="offline-panel" aria-label="本机题库">
      <span>
        {info?.kind === 'pack'
          ? '本机题库 · ' + info.count.toLocaleString('zh-CN') + ' 题次'
          : info
            ? '本机练习 · 30 道原创题' + (info.count ? ' · 已缓存 ' + info.count + ' 道真题' : '')
            : '可导入本机题库，断网也能练习'}
      </span>
      {!embedded && (
        <>
          <input
            type="file"
            hidden
            ref={input}
            aria-label="选择 Shangan.bank"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              void choose(file)
            }}
          />
          <button className="plain" disabled={working} onClick={() => input.current?.click()}>
            {working ? '正在校验并保存…' : '导入离线题库'}
          </button>
        </>
      )}
      {info && !standalone && (
        <button
          className="plain"
          disabled={working}
          onClick={() => switchWebMode(false)}
        >
          重新联网
        </button>
      )}
      {error && <span role="alert">{error}</span>}
    </aside>
  )
}
