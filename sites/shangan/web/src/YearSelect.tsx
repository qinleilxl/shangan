import { useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react'
import { yearOptions, toggleYear } from '../../worker/years.mjs'
import { ChevronDown } from './Icons'
import './yearSelect.css'

type Props = {
  papers: { year: number }[]
  value: string
  onChange: (value: string) => void
}

export function YearSelect({ papers, value, onChange }: Props) {
  // Preview every check in the trigger. Apply the whole selection once on
  // dismissal so the content under the menu stays put between taps.
  const [draft, setDraft] = useState<string>()
  const open = draft !== undefined
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const id = useId()
  const current = draft ?? value
  const selected = current.split(',')
  const label = current ? selected.join('、') : '全部年份'
  function dismiss(restoreFocus = true) {
    if (current !== value) onChange(current)
    setDraft(undefined)
    if (restoreFocus) trigger.current?.focus({ preventScroll: true })
  }
  const closeMenu = useEffectEvent(dismiss)
  // Register before Android's screen-level back handler, including on older
  // WebViews that dispatch window events in listener registration order.
  useLayoutEffect(() => {
    function back(event: Event) {
      if (!menu.current) return
      event.preventDefault()
      event.stopImmediatePropagation()
      closeMenu()
    }
    window.addEventListener('padback', back, true)
    return () => window.removeEventListener('padback', back, true)
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    const anchor = root.current!
    const panel = menu.current!
    const dialog = anchor.closest('dialog')
    function place() {
      const rect = anchor.getBoundingClientRect()
      const frame = dialog?.getBoundingClientRect()
      if (rect.bottom <= (frame?.top ?? 0) || rect.top >= (frame?.bottom ?? innerHeight)) {
        closeMenu(false)
        return
      }
      const above = rect.top - 16
      const below = innerHeight - rect.bottom - 16
      const up = below < 300 && above > below
      panel.style.left = Math.max(10, Math.min(rect.left, innerWidth - panel.offsetWidth - 10)) + 'px'
      panel.style.maxHeight = Math.min(358, up ? above : below) + 'px'
      panel.style.top = (up ? rect.top - panel.offsetHeight - 6 : rect.bottom + 6) + 'px'
    }
    function outside(event: Event) {
      if (!anchor.contains(event.target as Node)) closeMenu(false)
    }
    function cancel(event: Event) {
      event.preventDefault()
      event.stopImmediatePropagation()
      closeMenu()
    }
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape') cancel(event)
    }
    const resize = new ResizeObserver(place)
    resize.observe(anchor)
    if (dialog) resize.observe(dialog)
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    document.addEventListener('keydown', key, true)
    // Android sends a cancel event directly to a modal.
    dialog?.addEventListener('cancel', cancel, true)
    return () => {
      resize.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      document.removeEventListener('keydown', key, true)
      dialog?.removeEventListener('cancel', cancel, true)
    }
  }, [open])

  return (
    <div className={'dropdown year-select' + (open ? ' is-open' : '')} ref={root}>
      <button
        type="button"
        className="year-trigger"
        ref={trigger}
        aria-label="年份"
        aria-description={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        title={label}
        onClick={() => open ? dismiss() : setDraft(value)}
      >
        {label}
      </button>
      <ChevronDown size={15} />
      {open && (
        <div className="year-menu" id={id} ref={menu} role="group" aria-label="选择年份">
          <div className="year-menu-head">
            <span>年份可多选</span>
            <button type="button" onClick={() => dismiss()}>
              完成
            </button>
          </div>
          <div className="year-options">
            {['', ...yearOptions(papers)].map((year) => {
              const checked = selected.includes(year)
              return (
                <label className={checked ? 'selected' : ''} key={year}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => setDraft(toggleYear(current, year))}
                  />
                  {year || '全部年份'}
                </label>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
