import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, Contrast, Moon, Sun } from 'lucide-react'
import { observeSystemTheme, setDarkBars, systemDark } from './bridge'

const options = { system: '跟随系统', light: '浅色', dark: '深色' }
type Mode = keyof typeof options
const modes = Object.keys(options) as Mode[]
const symbols = { system: Contrast, light: Sun, dark: Moon }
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

export function AppearanceMenu() {
  const { mode, select } = useContext(AppearanceContext)!
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDialogElement>(null)
  const Current = symbols[mode]
  useLayoutEffect(() => {
    if (!open) return
    const dialog = menu.current!
    const position = () => {
      const rect = anchor.current!.getBoundingClientRect()
      dialog.style.right = Math.max(10, window.innerWidth - rect.right) + 'px'
      dialog.style.top = rect.bottom + 6 + 'px'
    }
    position()
    dialog.showModal()
    window.addEventListener('resize', position)
    return () => {
      window.removeEventListener('resize', position)
      dialog.close()
    }
  }, [open])
  return (
    <>
      <button
        ref={anchor}
        aria-label="应用外观"
        title={'应用外观 · ' + options[mode]}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Current size={21} aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <dialog
            ref={menu}
            className="appearance-menu"
            aria-label="应用外观"
            onCancel={() => setOpen(false)}
            onClick={(event) => {
              if (event.target === event.currentTarget) setOpen(false)
            }}
          >
            <div>
              <h2>应用外观</h2>
              {modes.map((key) => {
                const Symbol = symbols[key]
                return (
                  <button
                    key={key}
                    aria-pressed={mode === key}
                    onClick={() => {
                      select(key)
                      setOpen(false)
                    }}
                  >
                    <Symbol size={20} aria-hidden="true" />
                    {options[key]}
                    {mode === key && <Check size={19} aria-hidden="true" />}
                  </button>
                )
              })}
            </div>
          </dialog>,
          document.body,
        )}
    </>
  )
}

export function AppearancePicker() {
  const { mode, select } = useContext(AppearanceContext)!
  return (
    <div className="appearance" role="group" aria-label="应用外观">
      <div>应用外观</div>
      <div className="appearance-modes">
        {modes.map((key) => (
          <button key={key} aria-pressed={mode === key} onClick={() => select(key)}>
            {options[key]}
          </button>
        ))}
      </div>
    </div>
  )
}
