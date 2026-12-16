// Run only against a disposable local server. Hold the actual HTTP response
// after the server prepares a paper, reproducing a slow start/continue click.
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
const base = process.env.TEST_ORIGIN
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1260, height: 900 }, locale: 'zh-CN' })
page.setDefaultTimeout(8000)
const issues = []
page.on('pageerror', (e) => issues.push(e.message))
const btn = (name) => page.getByRole('button', { name, exact: true }).first()
const modal = (name) => page.getByRole('dialog').getByRole('button', { name, exact: true }).click()
const go = async (to) => {
  await page.goto(base + '/#' + to)
  await page.locator('main.' + to).waitFor()
}
const session = async (id) => (await page.request.get(base + '/api/session?id=' + id)).json()
async function record(id) {
  const home = await (await page.request.get(base + '/api/home')).json()
  return home.recent.find((r) => r.id === id)
}
const waitClock = (action) =>
  page.waitForResponse(
    (r) => r.url().endsWith('/api/clock') && r.request().postDataJSON().action === action && r.ok(),
  )
async function leave() {
  await btn('退出答题').click()
  await modal('保存并退出')
  await page.locator('.daily').waitFor()
}
async function delay(pattern, click, expectedMs) {
  const loaded = Promise.withResolvers(),
    release = Promise.withResolvers()
  await page.route(
    pattern,
    async (route) => {
      const response = await route.fetch()
      loaded.resolve(await response.json())
      await release.promise
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  await click()
  const run = await loaded.promise
  let resumed
  try {
    const feedback = pattern.endsWith('/start')
      ? page.getByRole('dialog').getByRole('button', { name: '正在准备试卷…' })
      : page.getByRole('status').filter({ hasText: '正在打开学习记录' })
    await feedback.waitFor()
    if (pattern.endsWith('/start')) assert(await feedback.isDisabled())
    for (const width of [390, 1260]) {
      await page.setViewportSize({ width, height: 850 })
      await feedback.scrollIntoViewIfNeeded()
      assert(await feedback.evaluate(el => {
        const r = el.getBoundingClientRect()
        return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight &&
          el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
      }), 'Action feedback should be visible above the dialog and inside the viewport.')
    }
    assert.equal(run.timing, 'daily')
    assert.equal(run.deadline, null)
    assert.equal(await page.locator('.question').count(), 0)
    await page.waitForTimeout(1150)
    const s = await session(run.id)
    assert.equal(s.deadline, null)
    assert.equal(s.remainingMs, expectedMs ?? run.minutes * 60000)
    resumed = waitClock('resume')
  } finally {
    release.resolve()
  }
  const clock = await (await resumed).json()
  assert.equal(clock.remainingMs, run.remainingMs)
  await page.locator('.desk:not([inert])').waitFor()
  return run
}
try {
  await go('mock')
  const i = await page
    .locator('.paper')
    .evaluateAll((rows) =>
      rows.findIndex((row) => row.querySelector('button').textContent.includes('开始模考')),
    )
  assert(i >= 0)
  const paper = page.locator('.paper').nth(i)
  await paper.getByRole('button').click()
  await page.getByRole('dialog').screenshot({ path: '/private/tmp/sg-clock-setup.png' })
  const run = await delay('**/api/start', () => modal('开始模考'))
  assert.equal(await record(run.id), undefined)
  await btn('标记').click()
  await btn('下一题').click()
  await page.locator('.question h2 span').filter({ hasText: /^2$/ }).waitFor()
  await page.waitForTimeout(1100)
  await leave()
  const paused = await record(run.id)
  assert.equal(paused.deadline, null)
  assert.equal(paused.answered, 0)
  assert(paused.elapsedMs >= 1000)
  await go('history')
  const row = page.locator('.history-entry').filter({ hasText: '已暂停' }).first()
  await row.getByText(/剩余/).last().waitFor()
  await page.setViewportSize({ width: 375, height: 812 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: '/private/tmp/sg-clock-history.png' })
  await page.setViewportSize({ width: 1260, height: 900 })
  const restored = await delay(
    '**/api/session?*',
    () => row.locator('button.row').click(),
    paused.remainingMs,
  )
  assert.equal(restored.id, run.id)
  assert.equal(restored.pos, 1)
  assert(restored.marks[run.ids[0]])
  console.log(
    'Delayed start/continue, mark-only history, remaining milliseconds and question position verified.',
  )
  // Page visibility fixtures simulate background/lock in headless Chrome.
  const visible = (flag) =>
    page.evaluate((v) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => !v })
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => (v ? 'visible' : 'hidden'),
      })
      document.dispatchEvent(new Event('visibilitychange'))
    }, flag)
  await Promise.all([waitClock('pause'), visible(false)])
  const frozen = await record(run.id)
  assert.equal(frozen.deadline, null)
  await page.waitForTimeout(1150)
  assert.equal((await record(run.id)).remainingMs, frozen.remainingMs)
  await Promise.all([waitClock('resume'), visible(true)])
  await page.locator('.desk:not([inert])').waitFor()
  await page.locator('.options button').first().click()
  await leave()
  assert.equal((await record(run.id)).answered, 1)
  await go('mock')
  await paper.getByRole('button', { name: '继续答题' }).click()
  await page.getByRole('dialog').getByText('继续上次').waitFor()
  await modal('重新开始')
  await modal('严格模考')
  const activated = waitClock('resume')
  await modal('确认重新开始')
  const strict = await (await activated).json()
  const newId = new URLSearchParams(page.url().split('?')[1]).get('id')
  assert.notEqual(newId, run.id)
  assert.equal(await record(run.id), undefined)
  assert.equal(strict.timing, 'strict')
  await page.locator('.options button').first().click()
  await leave()
  const before = await record(newId)
  assert.equal(before.deadline, strict.deadline)
  await go('history')
  const strictRow = page.locator('.history-entry').filter({ hasText: '严格模考' }).first()
  await strictRow
    .getByText(/计时中/)
    .last()
    .waitFor()
  await page.waitForTimeout(1150)
  assert((await record(newId)).remainingMs < before.remainingMs - 1000)
  await strictRow.getByText('放弃本次').click()
  await modal('取消')
  assert(await record(newId))
  await strictRow.getByText('放弃本次').click()
  await modal('确认放弃')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(await record(newId), undefined)
  assert.deepEqual(issues, [])
  console.log('Visibility hide/show, daily pause, strict restart, countdown and confirmed abandon verified.')
} finally {
  await browser.close()
}
