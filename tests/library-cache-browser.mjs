import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { chromium, expect } from '@playwright/test'

const origin = process.env.TEST_ORIGIN
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome' })
const bank = new DatabaseSync('data/bank.db', { readOnly: true })
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 920 } })
  const request = async (path, data) => {
    const response = await page.request.post(origin + path, { data, headers: { origin } })
    assert.equal(response.status(), 200, path)
    return response.json()
  }
  const startHome = await (await page.request.get(origin + '/api/home')).json()
  const candidates = bank.prepare("SELECT id, answer FROM questions WHERE paper='7525984' ORDER BY originalNum").all()
    .filter(q => !startHome.wrong.includes(q.id) && !startHome.stars.includes(q.id))
  const [old, replacement] = candidates
  async function grade(q, correct) {
    const run = await request('/api/start', { mode: 'review', ids: [q.id] })
    await request('/api/update', { id: run.id, pos: 0, choice: correct ? q.answer : q.answer === 'A' ? 'B' : 'A', lock: true })
  }
  await grade(old, false)
  for (const q of candidates.slice(0, 21)) await request('/api/star', { id: q.id, enabled: true })

  const counts = {}
  page.on('request', req => {
    const url = new URL(req.url())
    const key = url.pathname === '/api/search' ? url.searchParams.get('list') : url.pathname
    counts[key] = (counts[key] || 0) + 1
  })
  const go = async route => {
    if (route === 'stars' || route === 'history') {
      await page.getByRole('button', { name: '我的学习', exact: true }).click()
      await page.getByRole('dialog').getByRole('button', { name: route === 'stars' ? /我的收藏/ : '学习记录' }).click()
    } else {
      await page.locator('a[href="#' + route + '"]:visible').first().click()
    }
    await expect(page).toHaveURL(origin + '/#' + route)
  }
  const hit = q => page.locator('[data-question-id="' + q.id + '"]')
  await page.clock.install()
  const wrongRead = Promise.withResolvers()
  await page.route('**/api/search?*list=wrong*', async route => {
    await wrongRead.promise
    await route.continue()
  }, { times: 1 })
  await page.goto(origin + '/#wrong')
  const status = page.locator('.hits.initial-load [role=status]')
  await expect(status).toHaveText('正在加载题目')
  const dots = status.locator('.loading-dots i')
  await expect(dots).toHaveCount(3)
  await expect(dots.first()).toHaveCSS('animation-name', 'stationery-dot')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(dots.first()).toHaveCSS('animation-name', 'none')
  assert(await status.evaluate(el => {
    const panel = el.closest('.hits').getBoundingClientRect()
    const group = el.getBoundingClientRect()
    return Math.abs(group.left + group.right - panel.left - panel.right) < 4 &&
      Math.abs(group.top + group.bottom - panel.top - panel.bottom) < 4
  }))
  wrongRead.resolve()
  await expect(hit(old)).toBeVisible()
  await expect(status).toHaveCount(0)
  await go('stars')
  await expect(page.locator('.hit')).toHaveCount(20)
  await page.getByRole('button', { name: '加载更多', exact: true }).click()
  await expect.poll(() => page.locator('.hit').count()).toBeGreaterThan(20)
  const visibleCount = await page.locator('.hit').count()
  await go('papers')
  await go('history')
  await go('wrong')
  await expect(hit(old)).toBeVisible()
  await go('stars')
  await expect(page.locator('.hit')).toHaveCount(visibleCount)
  assert.equal(counts.wrong, 1)
  assert.equal(counts.stars, 2)
  assert.equal(counts['/api/papers'], 1)
  assert.equal(counts['/api/home'], 1)

  const topic = page.locator('button.tile').filter({ hasText: '数量关系' }).first()
  for (let i = 0; i < 2; i++) {
    await go('topics')
    await topic.click()
    await expect(page.getByRole('button', { name: '开始练习', exact: true })).toBeEnabled()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await go('home')
  }
  assert.equal(counts['/api/subsets'], 1)
  await go('wrong')
  await grade(old, true)
  await grade(replacement, false)
  await page.clock.fastForward(30_100)
  await expect(hit(replacement)).toBeVisible()
  await expect(hit(old)).toHaveCount(0)
  assert.equal(counts.wrong, 2)
  assert.equal(counts.stars, 2)
  assert.equal(counts['/api/papers'], 1)

  // A failed first read can be retried. Returning while that retry is in flight shares it.
  const look = '**/api/search?*list=search*'
  await page.route(look, route => route.fulfill({ status: 503, json: { error: '临时读取失败' } }), { times: 1 })
  await page.evaluate(() => { location.hash = 'search?q=经济' })
  const retry = page.getByRole('button', { name: '重新加载题目' })
  await expect(retry).toBeVisible()
  let release
  const held = new Promise(resolve => { release = resolve })
  await page.route(look, async route => { await held; await route.continue() }, { times: 1 })
  const started = page.waitForRequest(look)
  await retry.click()
  await started
  await go('home')
  await page.goBack()
  release()
  await expect(page.locator('.hit').first()).toBeVisible()
  assert.equal(counts.search, 2)
  console.log('缓存验证通过：菜单切换、两页收藏、同数量错题替换、专项筛选、失败重试和进行中请求合并。')
} finally {
  bank.close()
  await browser.close()
}
