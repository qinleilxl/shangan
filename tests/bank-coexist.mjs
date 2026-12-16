// Exercise real client bundles and Worker routes without production accounts or external requests.
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import { open } from 'node:fs/promises'
import worker from '../sites/shangan/dist/server/index.js'
import { testBucket } from './device-bucket.mjs'

const bank = 'data/offline/Shangan.bank'
const handle = await open(bank)
const bytes = Buffer.alloc(16384)
await handle.read(bytes)
await handle.close()
const { revision } = JSON.parse(bytes.toString().split('\n')[0])
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const root = 'https://practice.invalid'
async function test(android) {
  const platform = android ? 'Android' : 'Web'
  const page = await browser.newPage({
    hasTouch: true, locale: 'zh-CN', viewport: { width: 1194, height: 834 }, serviceWorkers: 'block',
  })
  page.setDefaultTimeout(12000)
  const { bucket, files } = testBucket()
  let signedIn = false
  let blocked = ''
  const calls = []
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', async (route) => {
    const req = route.request()
    const { origin, pathname } = new URL(req.url())
    if (origin !== root) return route.abort()
    if (android && (/^\/(|pad\.js|pad\.css|chongqing\.webp)$/.test(pathname) || pathname.startsWith('/icons/')))
      return route.fulfill({ path: 'android/build/assets' + (pathname === '/' ? '/index.html' : pathname) })
    if (/^\/(auth|api|library)\//.test(pathname)) calls.push(pathname)
    if (blocked && pathname.startsWith(blocked)) return route.fulfill({ status: 403, body: 'blocked' })
    const headers = { ...req.headers() }
    if (signedIn) headers['oai-authenticated-user-id'] = 'isolated-coexist-user'
    const response = await worker.fetch(
      new Request(req.url(), { method: req.method(), headers, body: req.postDataBuffer() }), { BUCKET: bucket },
    )
    let body = Buffer.from(await response.arrayBuffer())
    if (response.headers.get('content-encoding') === 'gzip') body = gunzipSync(body)
    return route.fulfill({ status: response.status, body, contentType: response.headers.get('content-type') || 'application/octet-stream' })
  })
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).first()
  const local = () => page.getByText(/本机题库 · [0-9,]+ 题次/).first().waitFor({ timeout: 90000 })
  const profile = async () => {
    if (!android) await button('我的学习').click()
  }
  const press = async (name) => {
    const loaded = page.waitForEvent('load')
    await button(name).click()
    await loaded
  }
  const resume = () => button(/继续答题/).click()
  const option = (i) => android ? page.locator('[data-area=option-' + 'ABCD'[i] + ']') : page.locator('.options button').nth(i)
  const exit = async () => {
    if (!android) await button('退出答题').click()
    await button('保存并退出').click()
    await option(0).waitFor({ state: 'hidden' })
    await button(/继续答题/).waitFor()
  }
  const check = async () => {
    await option(0).waitFor()
    assert.equal(await option(0).getAttribute('aria-pressed'), 'true')
    await button(android ? '取消收藏' : '已收藏').waitFor()
    if (android) {
      await button('取消标记').waitFor()
      await page.locator('.ink-layer.above path').first().waitFor()
    }
  }
  try {
    await page.goto(root)
    if (!android) await profile()
    const picker = page.locator('input[type=file]').last()
    await picker.setInputFiles({ name: 'broken.bank', mimeType: 'application/octet-stream', buffer: bytes })
    await page.getByRole('alert').filter({ hasText: /导入失败|未能导入/ }).waitFor()
    calls.length = 0
    await picker.setInputFiles(bank)
    await local()
    if (android) assert.ok((await page.locator('.offline-panel').innerText()).includes(revision))
    await button(/开始练习/).click()
    await option(0).waitFor()
    if (android) {
      await page.waitForTimeout(150)
      await option(0).scrollIntoViewIfNeeded()
      const { x, y } = await option(0).boundingBox()
      const pen = await page.context().newCDPSession(page)
      for (let i = 0; i <= 12; i++)
        await pen.send('Input.dispatchMouseEvent', {
          type: i === 0 ? 'mousePressed' : i === 12 ? 'mouseReleased' : 'mouseMoved',
          x: x + 30 + i * 8, y: y + 16 + Math.sin(i) * 4, button: 'left', pointerType: 'pen',
          force: 0.5, buttons: i === 12 ? 0 : 1, clickCount: 1,
        })
      await pen.detach()
      await page.locator('.ink-layer.above path').first().waitFor()
      await page.waitForTimeout(420)
      await button('标记').click()
    }
    await option(0).tap()
    await button('收藏').click()
    await check()
    await exit()
    await page.reload()
    await local()
    assert.deepEqual(calls, [], 'local mode must not contact auth, cloud or library')
    console.log(platform, 'invalid first file, valid import, restart and local practice OK')
    await press('重新联网')
    await button(/继续答题/).waitFor()
    assert(calls.includes('/library/catalogue'), 'reconnect did not load online catalogue')
    await resume()
    await check()
    assert(calls.includes('/library/questions'), 'online guest did not request actual questions')
    await exit()
    assert.equal(files.size, 0)
    calls.length = 0
    await press('本机练习')
    await local()
    assert.deepEqual(calls, [])
    console.log(platform, 'online guest fetch, resume and return to retained pack OK')
    for (const path of ['/auth/me', '/library/catalogue', '/library/questions']) {
      blocked = path
      calls.length = 0
      await press('重新联网')
      await button(/继续答题/).waitFor()
      if (path === '/library/questions') {
        // Empty only the online question cache so a network read is necessary.
        await page.reload()
        await page.evaluate(async () => {
          const db = await new Promise((resolve) => {
            const r = indexedDB.open('shangan-questions')
            r.onsuccess = () => resolve(r.result)
          })
          const tx = db.transaction('files', 'readwrite')
          tx.objectStore('files').delete(IDBKeyRange.bound('q/', 'q/\uffff'))
          await new Promise((resolve) => { tx.oncomplete = resolve })
          db.close()
        })
      } else await local()
      await resume()
      await check()
      await exit()
      await local()
      assert(calls.includes(path), 'fixture did not exercise ' + path)
    }
    console.log(platform, 'blocked authentication, catalogue and question requests all fall back to pack')
    signedIn = true
    blocked = ''
    calls.length = 0
    await press('重新联网')
    await button('暂不合并').click()
    await button(/开始练习/).click()
    await option(1).tap()
    await exit()
    assert(calls.includes('/api/update') && !calls.includes('/api/import'))
    assert(files.size > 0)
    const previous = [...files.entries()].map(([k,v]) => [k,v.etag])
    await profile()
    // A cloud home refresh can finish while the profile is open. Measure from the next document.
    page.once('framenavigated', () => { calls.length = 0 })
    await press('本机练习')
    await local()
    await resume()
    await check()
    assert.deepEqual(calls, [])
    await exit()
    await local()
    assert.deepEqual(calls, [])
    assert.deepEqual([...files.entries()].map(([k,v]) => [k,v.etag]), previous)
    await press('重新联网')
    await button(/继续答题/).waitFor()
    if (await button('暂不合并').isVisible()) await button('暂不合并').click()
    await resume()
    await option(1).waitFor()
    assert.equal(await option(1).getAttribute('aria-pressed'), 'true')
    assert(!calls.includes('/api/import'))
    assert.deepEqual(errors, [])
    console.log(platform, 'separate local A and authenticated B answers, no implicit merge or cloud overwrite OK')
  } catch (error) {
    console.error(platform, calls.slice(-14), errors, (await page.locator('body').innerText()).slice(0,310))
    throw error
  } finally {
    await page.context().close()
  }
}
try {
  for (const android of [true,false]) {
    if (process.argv[2] && process.argv[2] !== (android ? 'android' : 'web')) continue
    await test(android)
  }
} finally {
  await browser.close()
}
