import { useEffect } from 'react'

let port: MessagePort | undefined
export const connected = () => !!port
export function questionFeedback() {
  port?.postMessage('question-turn')
}
export function setDarkBars(dark: boolean) {
  port?.postMessage(dark ? 'bars-dark' : 'bars-light')
}
let nativeDark: boolean | undefined
const systemMedia = matchMedia('(prefers-color-scheme: dark)')
export const systemDark = () => nativeDark ?? systemMedia.matches
export function observeSystemTheme(listener: () => void) {
  systemMedia.addListener(listener)
  window.addEventListener('system-theme', listener)
  return () => {
    systemMedia.removeListener(listener)
    window.removeEventListener('system-theme', listener)
  }
}
let bounds = 'off'
export function setPaper(value: string) {
  bounds = value
  port?.postMessage(bounds)
}
window.addEventListener('message', (event) => {
  if (event.data !== 'shangan-pad' || !event.ports[0] || port) return
  port = event.ports[0]
  port.onmessage = ({ data }) => {
    if (data === 'back') {
      const modal = document.querySelector('dialog[open]')
      if (modal) modal.dispatchEvent(new Event('cancel', { cancelable: true }))
      else if (window.dispatchEvent(new Event('padback', { cancelable: true })))
        port?.postMessage('background')
    } else if (data === 'pause' || data === 'resume') {
      window.dispatchEvent(new Event(data === 'pause' ? 'pagehide' : 'pageshow'))
    } else if (data === 'system-dark' || data === 'system-light') {
      nativeDark = data === 'system-dark'
      window.dispatchEvent(new Event('system-theme'))
    } else window.dispatchEvent(new CustomEvent('stylus', { detail: data }))
  }
  port.postMessage(bounds)
  setDarkBars(document.documentElement.dataset.theme === 'dark')
})
export function useBack(back: () => boolean) {
  useEffect(() => {
    const handler = (event: Event) => {
      if (back()) event.preventDefault()
    }
    window.addEventListener('padback', handler)
    return () => window.removeEventListener('padback', handler)
  }, [back])
}
export function Icon({ name, size = 21 }: { name: string; size?: number }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size}>
      <use href={'/icons/pad.svg#' + name} width="24" height="24" />
    </svg>
  )
}
