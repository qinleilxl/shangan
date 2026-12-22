// Injected only into Offline.txt. Keep WebKit's globals intact, including during login.
import { Gunzip } from 'fflate'

// The guest bridge returns JSON for both successful reads and failed writes.
const json =
  globalThis.Response.json?.bind(globalThis.Response) ??
  ((data, init) => {
    const headers = new Headers(init?.headers)
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
    return new Response(JSON.stringify(data), { ...init, headers })
  })
export { json as 'Response.json' }

// iPadOS 16.0–16.3 has TransformStream but no native gzip decoder.
export const DecompressionStream =
  globalThis.DecompressionStream ??
  class extends TransformStream {
    constructor(format) {
      if (format !== 'gzip') throw new TypeError('Expected gzip')
      let decoder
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
