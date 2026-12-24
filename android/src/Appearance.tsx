import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { observeSystemTheme, setDarkBars, systemDark } from './bridge'

const options = { system: '跟随系统', light: '浅色', dark: '深色' }
type Mode = keyof typeof options
const AppearanceContext = createContext<{ mode: Mode; select: (mode: Mode) => void } | null>(null)

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const html = document.documentElement
  const [mode, setMode] = useState<Mode>(() => (html.dataset.appearance as Mode) || 'system')
  const autoDark = useSyncExternalStore(observeSystemTheme, systemDark)
  const dark = mode === 'system' ? autoDark : mode === 'dark'

  useLayoutEffect(() => {
    html.dataset.theme = dark ? 'dark' : 'light'
    setDarkBars(dark)
  }, [dark])
  function select(next: Mode) {
    setMode(next)
    html.dataset.appearance = next
    try {
      localStorage.setItem('pad-appearance', next)
    } catch {}
  }
  return <AppearanceContext.Provider value={{ mode, select }}>{children}</AppearanceContext.Provider>
}

export function AppearancePicker() {
  const { mode, select } = useContext(AppearanceContext)!
  return (
    <div className="appearance" role="group" aria-label="应用外观">
      <div>应用外观</div>
      <div className="appearance-modes">
        {(Object.keys(options) as Mode[]).map((key) => (
          <button key={key} aria-pressed={mode === key} onClick={() => select(key)}>
            {options[key]}
          </button>
        ))}
      </div>
    </div>
  )
}
