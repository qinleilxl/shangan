// Uses the packaged tablet app in a fresh browser, with no server or network.
import { chromium } from '@playwright/test'
import { open } from 'node:fs/promises'
import assert from 'node:assert/strict'
const bank = 'data/offline/Shangan.bank'
const file = await open(bank)
const bytes = Buffer.alloc(16384)
await file.read(bytes)
await file.close()
const { revision } = JSON.parse(bytes.toString().split('\n')[0])
assert.match(revision, /^[a-f0-9]{10}$/)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({
  locale: 'zh-CN',
  hasTouch: true,
  viewport: { width: 1194, height: 834 },
})
page.setDefaultTimeout(20000)
const legacy = process.argv.includes('--legacy')
if (legacy) {
  await page.addInitScript(() => {
    delete Object.hasOwn
    delete Response.json
    delete Crypto.prototype.randomUUID
    delete Array.prototype.at
    delete Navigator.prototype.locks
    delete window.DecompressionStream
  })
}
const unexpected = []
await page.route('**/*', (route) => {
  const { origin, pathname } = new URL(route.request().url())
  if (
    origin === 'https://pad.invalid' &&
    (/^\/(|pad\.js|pad\.css|chongqing\.webp)$/.test(pathname) || pathname.startsWith('/icons/'))
  )
    return route.fulfill({ path: 'android/build/assets' + (pathname === '/' ? '/index.html' : pathname) })
  unexpected.push(pathname)
  return route.abort()
})
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const picker = page.locator('input[type=file]')
const installed = () => page.getByText(new RegExp('本机题库 .*' + revision)).waitFor({ timeout: 90000 })
const choice = page.locator('[data-area=option-C]')
try {
  await page.goto('https://pad.invalid')
  await page.getByText('导入题库，开始离线练习').waitFor()
  assert.equal(await page.getByText('开始练习').count(), 0)
  await picker.setInputFiles(bank)
  await installed()
  await click('开始练习')
  await choice.waitFor()
  if (legacy) {
    await choice.scrollIntoViewIfNeeded()
    const { x, y } = await choice.boundingBox()
    const pen = await page.context().newCDPSession(page)
    for (let i = 0; i <= 10; i++)
      await pen.send('Input.dispatchMouseEvent', {
        type: i === 0 ? 'mousePressed' : i === 10 ? 'mouseReleased' : 'mouseMoved',
        x: x + 16 + i * 6,
        y: y + 15,
        button: 'left',
        pointerType: 'pen',
        force: 0.5,
        buttons: i === 10 ? 0 : 1,
        clickCount: 1,
      })
    await pen.detach()
    await page.locator('.ink-layer.above path').first().waitFor()
    // Sheet ignores clicks immediately after lifting the pen to reject palm taps.
    await page.waitForTimeout(420)
  }
  await choice.tap()
  assert.equal(await choice.getAttribute('aria-pressed'), 'true')
  await click('标记')
  await click('保存并退出')
  await page.getByText('继续学习', { exact: true }).waitFor()
  await picker.setInputFiles({ name: 'partial.bank', mimeType: 'application/octet-stream', buffer: bytes })
  await click('确认导入')
  await page.getByRole('alert').filter({ hasText: '导入失败' }).waitFor()
  await page.reload()
  await installed()
  await picker.setInputFiles(bank)
  const committed = page.waitForEvent('load', { timeout: 90000 })
  await click('确认导入')
  await page.locator('dialog[open] progress').waitFor()
  // The home page remains visible under the native dialog but cannot receive clicks.
  await assert.rejects(
    page.getByRole('button', { name: '继续答题' }).click({ trial: true, timeout: 400 }),
    /intercepts pointer events/,
  )
  await committed
  await installed()
  await page.reload()
  await click('继续答题')
  await choice.waitFor()
  assert.equal(await choice.getAttribute('aria-pressed'), 'true')
  if (legacy) await page.locator('.ink-layer.above path').first().waitFor()
  await page.getByRole('button', { name: '取消标记' }).waitFor()
  assert.deepEqual(unexpected, [])
  console.log('Import, truncated update rollback, replacement, offline restart, answer and flag passed')
} catch (e) {
  console.error((await page.locator('body').innerText()).slice(0, 240))
  throw e
} finally {
  await browser.close()
}
