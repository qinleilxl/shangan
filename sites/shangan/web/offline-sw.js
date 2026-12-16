// Only the public shell is cached. Never intercept auth, progress, ink or login.
const shell = __SHELL__
const name = 'shangan-shell-' + __VERSION__
self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(name)
      await Promise.all(
        shell.map(async (path) => {
          const response = await fetch(path, { cache: 'reload', redirect: 'error', credentials: 'omit' })
          const mime = response.headers.get('content-type') || ''
          if (
            !response.ok ||
            !(path === '/' || path === '/index.html'
              ? mime.includes('text/html')
              : path.endsWith('.js')
                ? mime.includes('javascript')
                : path.endsWith('.css')
                  ? mime.includes('text/css')
                  : mime.startsWith('image/'))
          )
            throw Error(path)
          await cache.put(path, response)
        }),
      )
      await self.skipWaiting()
    })(),
  ),
)
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('shangan-shell-') && key !== name) await caches.delete(key)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (
    request.method !== 'GET' ||
    url.origin !== location.origin ||
    url.search ||
    !shell.includes(url.pathname)
  )
    return
  event.respondWith(
    caches.open(name).then(async (cache) => (await cache.match(url.pathname)) || fetch(request)),
  )
})
