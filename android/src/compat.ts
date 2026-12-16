// Run before the shared guest store and React. Only fill gaps in the system WebView.
import { Gunzip } from 'fflate'

// CSS.supports('gap', ...) can be true for Grid alone. Measure Flexbox once before rendering.
function hasFlexGap() {
  const probe = document.createElement('div')
  probe.style.cssText = 'position:absolute;visibility:hidden;display:flex;flex-direction:column;row-gap:1px'
  probe.append(document.createElement('div'), document.createElement('div'))
  document.body.append(probe)
  const supported = probe.offsetHeight === 1
  probe.remove()
  return supported
}

if (!hasFlexGap()) document.documentElement.classList.add('no-flex-gap')

function provide(target: object, key: string, value: unknown) {
  if (!(key in target)) Object.defineProperty(target, key, { value, configurable: true, writable: true })
}

provide(Object, 'hasOwn', (object: object, key: PropertyKey) =>
  Object.prototype.hasOwnProperty.call(object, key),
)
provide(Array.prototype, 'at', function (this: unknown[], index: number) {
  const n = Math.trunc(index) || 0
  const i = n < 0 ? this.length + n : n
  return i < 0 || i >= this.length ? undefined : this[i]
})
provide(crypto, 'randomUUID', () => {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
})
provide(Response, 'json', (data: unknown, init?: ResponseInit) => {
  const headers = new Headers(init?.headers)
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  return new Response(JSON.stringify(data), { ...init, headers })
})

// The APK has one WebView. Serialize guest writes if Web Locks is unavailable.
if (!navigator.locks) {
  let pending: Promise<unknown> = Promise.resolve()
  provide(navigator, 'locks', {
    request(_name: string, run: () => unknown) {
      const result = pending.then(() => run())
      pending = result.catch(() => {})
      return result
    },
  })
}

// The bank reader decodes one gzip frame at a time, including during import checks.
if (typeof DecompressionStream === 'undefined' && typeof TransformStream !== 'undefined') {
  class BankDecoder extends TransformStream<Uint8Array, Uint8Array> {
    constructor(format: string) {
      if (format !== 'gzip') throw new TypeError('Expected gzip')
      let decoder: Gunzip
      super({
        start(controller) {
          decoder = new Gunzip((chunk) => controller.enqueue(chunk))
        },
        transform(chunk) {
          decoder.push(chunk)
        },
        flush() {
          decoder.push(new Uint8Array(), true)
        },
      })
    }
  }
  provide(window, 'DecompressionStream', BankDecoder)
}
