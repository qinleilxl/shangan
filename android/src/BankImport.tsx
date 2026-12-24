import { useLayoutEffect, useRef, useState } from 'react'
import { deviceStore, Modal, type Home } from '../../sites/shangan/web/src/shared'
import { Icon } from './bridge'
import { AppearancePicker } from './Appearance'

const preference = 'shangan-mode'
export const online = () => localStorage.getItem(preference) === 'online'
export function switchMode(mode: 'online' | 'local') {
  localStorage.setItem(preference, mode)
  if (location.hash) history.replaceState(null, '', location.pathname)
  location.reload()
}

// Keep practice and navigation inactive until the replacement transaction commits.
function ImportProgress({ value }: { value: number }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const item = dialog.current!
    item.showModal()
    return () => item.close()
  }, [])
  return (
    <dialog ref={dialog} aria-label="导入离线题库" onCancel={(event) => event.preventDefault()}>
      <h2>{value === 100 ? '正在保存题库…' : '正在校验题库 ' + value + '%'}</h2>
      <progress max={100} value={value} style={{ width: '100%', marginBlock: 16 }} />
      <p>请保持应用打开，完成后会自动回到首页。</p>
    </dialog>
  )
}

type Props = { localBank?: boolean; info?: Home['offline']; first?: boolean; testPen?: () => void }
export function BankImport({ info, localBank, first, testPen }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [candidate, setCandidate] = useState<File>()
  const [progress, setProgress] = useState<number>()
  const [error, setError] = useState('')
  const installed = info?.kind === 'pack'
  const busy = progress !== undefined
  async function install(file: File) {
    if (busy) return
    setCandidate(undefined)
    setError('')
    setProgress(0)
    try {
      const store = await deviceStore()
      await store.installPack(file, (value) => setProgress(Math.floor(100 * value)))
      switchMode('local')
    } catch {
      setError('导入失败。请检查文件是否完整、存储空间是否充足。原有题库和学习记录已保留。')
      setProgress(undefined)
    }
  }
  const controls = (
    <>
      <input
        type="file"
        hidden
        aria-label="选择题库文件"
        ref={input}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          if (!file.name.toLowerCase().endsWith('.bank')) {
            setError('请选择 .bank 格式的题库文件。')
            return
          }
          if (installed) setCandidate(file)
          else void install(file)
        }}
      />
      <button className={first ? 'primary' : 'plain'} disabled={busy} onClick={() => input.current?.click()}>
        {!busy && <Icon name="ListChecks" size={19} />}
        {busy
          ? progress === 100
            ? '正在保存题库…'
            : '正在校验 ' + progress + '%'
          : installed
            ? '更新题库'
            : '导入离线题库'}
      </button>
      {busy && <ImportProgress value={progress} />}
      {candidate && (
        <Modal title="更新本机题库？" close={() => setCandidate(undefined)}>
          <p>
            将使用「{candidate.name}
            」替换本机题库。已有答卷、收藏和笔迹会保留，缺少原题的答卷需导回对应题库才能继续。
          </p>
          <div className="bank-actions">
            <button className="outline" onClick={() => setCandidate(undefined)}>
              取消
            </button>
            <button className="primary" onClick={() => void install(candidate)}>
              确认导入
            </button>
          </div>
        </Modal>
      )}
      {error && <span role="alert">{error}</span>}
    </>
  )
  if (!info && localBank)
    return (
      <aside className="offline-panel" aria-label="在线题库">
        <span>在线题库 · 本机题库已保留</span>
        <button className="plain" onClick={() => switchMode('local')}>
          本机练习
        </button>
      </aside>
    )
  if (first)
    return (
      <main className="bank-welcome">
        <section>
          <img src="/icons/brand.png" width={72} height={72} alt="" />
          <h1>上岸手记</h1>
          <h2>导入题库，开始离线练习</h2>
          <p>
            {info ? '暂时无法读取在线题库。' : ''}在「文件」中选择
            Shangan.bank。导入一次即可断网练习，之后在侧栏更新题库。
          </p>
          {controls}
          <div className="bank-actions">
            <button className="plain" disabled={busy} onClick={testPen}>
              体验手写
            </button>
            <button className="plain" disabled={busy} onClick={() => switchMode('online')}>
              在线练习
            </button>
          </div>
          <AppearancePicker />
        </section>
      </main>
    )
  return (
    <aside className="offline-panel" aria-label="本机题库">
      {info && (
        <span>
          {installed
            ? '本机题库 · ' +
              info.count.toLocaleString('zh-CN') +
              ' 题次' +
              (info.revision ? ' · 版本 ' + info.revision : '')
            : '已缓存 ' + info.count + ' 道真题'}
        </span>
      )}
      {info && (
        <button className="plain" disabled={busy} onClick={() => switchMode('online')}>
          重新联网
        </button>
      )}
      {controls}
    </aside>
  )
}
