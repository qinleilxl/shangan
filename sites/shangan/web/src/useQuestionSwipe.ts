import './questionSwipe.css'
import { useEffectEvent, useLayoutEffect, useRef } from 'react'

function canStart(page: HTMLElement, event: PointerEvent) {
  const target = event.target
  if (!(target instanceof Element) || !page.contains(target)) return false
  if (
    target.closest(
      'input,textarea,select,[contenteditable],a,summary,.tools,.exam-foot,.ink-toolbar,[role="slider"]',
    )
  )
    return false
  if (page.querySelector('.ink-finger') || !window.getSelection()?.isCollapsed) return false
  if (event.clientX < 24 || event.clientX > innerWidth - 24 || (window.visualViewport?.scale ?? 1) > 1.01)
    return false
  // Wide tables, figures and formulae keep their own horizontal scrolling.
  for (let el: Element | null = target; el && el !== page; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX))
      return false
  }
  return true
}

// Keep the transient overlay outside the scroll view. Only the small tab and
// its contents change during a pull. No React renders or paper remeasurement.
function showPull(page: HTMLElement, start: PointerEvent, step: number, boundary: boolean) {
  const next = step > 0
  const sign = next ? -1 : 1
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const rect = page.getBoundingClientRect()
  const top = Math.max(0, rect.top)
  const bottom = Math.min(innerHeight, rect.bottom)
  const y = start.clientY + (start.clientY > top + 162 ? -84 : 84)
  const layer = document.createElement('div')
  layer.className = 'question-pull' + (next ? ' next' : '') + (boundary ? ' boundary' : '')
  layer.setAttribute('aria-hidden', 'true')
  layer.style.left = (next ? Math.min(innerWidth, rect.right) : Math.max(0, rect.left)) + 'px'
  layer.style.top = Math.max(78, Math.min(bottom - 78, Math.max(top + 78, y))) + 'px'
  layer.innerHTML = `
    <svg viewBox="0 0 76 156"><path d="M0 0C0 46 76 36 76 78S0 110 0 156Z"/></svg>
    <div class="pull-arrow">
      <svg viewBox="0 0 32 32" width="32" height="32">
        <circle cx="16" cy="16" r="15" opacity=".32"/>
        <circle cx="16" cy="16" r="15" transform="rotate(-90 16 16)" stroke-dasharray="94.25"/>
        <path d="M9 16H23M17 10L23 16L17 22"/>
      </svg>
    </div>
    <span class="pull-label"></span>`
  const tab = layer.querySelector('svg')!
  const arrow = layer.querySelector<HTMLElement>('.pull-arrow')!
  const ring = arrow.querySelectorAll('circle')[1]
  const label = layer.querySelector('span')!
  label.textContent = boundary
    ? next
      ? '已是最后一题'
      : '已是第一题'
    : next
      ? '继续左滑，切换到下一题'
      : '继续右滑，切换到上一题'
  if (boundary) ring.remove()
  document.body.append(layer)

  return {
    update(progress: number) {
      const p = Math.min(1, Math.max(0, progress))
      // Increasing resistance, with a shorter, firmer stop at either end.
      const width = (boundary ? 54 : 76) * (reduced ? 1 : (2 * p) / (1 + p))
      tab.style.transform = 'scaleX(' + (sign * width) / 76 + ')'
      tab.style.opacity = String(Math.min(1, p * 4))
      arrow.style.transform = 'translateX(' + sign * Math.max(0, width - 25) + 'px) scaleX(' + sign + ')'
      arrow.style.opacity = String(Math.min(1, Math.max(0, (width - 30) / 16)))
      label.style.transform = 'translateX(' + sign * (width + 9) + 'px)'
      label.style.opacity = String(Math.min(1, Math.max(0, (p - 0.18) * 6)))
      if (!boundary) ring.style.strokeDashoffset = String(94.25 * (1 - p))
    },
    retract() {
      if (!layer.animate) return layer.remove()
      if (!reduced) {
        const timing = { duration: 225, easing: 'cubic-bezier(.18,.85,.28,1.12)' }
        tab.animate([{ transform: tab.style.transform }, { transform: 'scaleX(0)' }], timing)
        arrow.animate([{ transform: arrow.style.transform }, { transform: 'scaleX(' + sign + ')' }], timing)
        const offset = label.style.transform
        label.animate(
          [{ transform: offset }, { transform: offset + ' translateX(' + -sign * 18 + 'px)' }],
          timing,
        )
      }
      const fade = layer.animate([{ opacity: 1 }, { opacity: 0 }], reduced ? 100 : 190)
      fade.onfinish = fade.oncancel = () => layer.remove()
    },
  }
}

export function useQuestionSwipe<T extends HTMLElement>(
  position: number,
  count: number,
  enabled: boolean,
  move: (index: number) => void,
) {
  const ref = useRef<T>(null)
  const navigate = useEffectEvent(move)
  useLayoutEffect(() => {
    const page = ref.current
    if (!page || !enabled) return
    let start: PointerEvent | undefined
    let pull: ReturnType<typeof showPull> | undefined
    let penDown = false
    let step = 0
    let threshold = 0
    const cancel = () => {
      start = undefined
      step = 0
      pull?.retract()
      pull = undefined
    }
    // Android delivers hardware pen strokes through the native WebView bridge.
    const stylus = (e: Event) => {
      const phase = (e as CustomEvent<string>).detail.split(' ', 2)[1]
      penDown = phase === 'down' || phase === 'move'
      cancel()
    }
    const pointer = (e: PointerEvent) => {
      if (e.pointerType === 'pen') {
        if (e.type === 'pointermove' && !e.buttons && !penDown) return
        penDown = e.type === 'pointerdown' || (e.type === 'pointermove' && !!e.buttons)
        return cancel()
      }
      if (e.type === 'pointerdown') {
        // A native pen takeover may consume the preceding finger's pointerup.
        cancel()
        if (!penDown && e.isPrimary && e.pointerType === 'touch' && canStart(page, e)) start = e
        return
      }
      if (!start || e.pointerId !== start.pointerId) return
      if (e.type !== 'pointermove') return cancel()
      const dx = e.clientX - start.clientX
      const dy = Math.abs(e.clientY - start.clientY)
      const distance = Math.abs(dx)
      if (!pull && Math.max(distance, dy) < 12) return
      if ((dy > 10 && distance < 1.8 * dy) || dx * step > 0) return cancel()
      if (!pull) {
        if (e.timeStamp - start.timeStamp >= 550 || !window.getSelection()?.isCollapsed) return cancel()
        step = dx < 0 ? 1 : -1
        threshold = Math.max(88, Math.min(112, page.clientWidth * 0.25))
        const destination = position + step
        pull = showPull(page, start, step, destination < 0 || destination >= count)
      }
      pull.update((distance - 12) / (threshold - 12))
      const next = position + step
      if (distance >= threshold && next >= 0 && next < count) {
        // Commit on crossing, never on release. Drop this contact before navigation
        // so a long swipe cannot also move the newly mounted question.
        cancel()
        navigate(next)
      }
    }
    const types = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const
    types.forEach((type) => window.addEventListener(type, pointer, true))
    window.addEventListener('stylus', stylus)
    window.addEventListener('blur', cancel)
    window.addEventListener('resize', cancel)
    return () => {
      cancel()
      types.forEach((type) => window.removeEventListener(type, pointer, true))
      window.removeEventListener('stylus', stylus)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('resize', cancel)
    }
  }, [position, count, enabled])
  return ref
}
