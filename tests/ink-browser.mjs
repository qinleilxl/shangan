// All browser requests terminate in the built Worker with an in-memory test bucket.
// Never connect to the owner's site or the production study database.
import { chromium } from '@playwright/test'
import { drag } from './touch-drag.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import worker from '../sites/shangan/dist/server/index.js'
const origin = 'https://ink.localhost'
const files = new Map()
const bucket = {
  async list({ prefix }) {
    const objects = [...files]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, item]) => ({ key, customMetadata: item.customMetadata }))
    return { objects, truncated: false }
  },
  async get(key, { range } = {}) {
    let item = files.get(key)
    if (!item && /^(bank|media)\/[a-z0-9.-]+$/.test(key))
      item = { data: await readFile(new URL('../data/site-seed/' + key, import.meta.url)), etag: key }
    if (!item) return null
    const raw = range ? item.data.subarray(range.offset, range.offset + range.length) : item.data
    return Object.assign(new Response(raw), { etag: item.etag, range })
  },
  async put(key, data, { onlyIf, customMetadata } = {}) {
    assert.match(key, /^private\//)
    const old = files.get(key)
    if (
      (onlyIf?.etagMatches && old?.etag !== onlyIf.etagMatches) ||
      (onlyIf?.etagDoesNotMatch === '*' && old)
    )
      return null
    const etag = crypto.randomUUID()
    files.set(key, { data: Buffer.from(data), etag, customMetadata })
    return { etag }
  },
}
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome', headless: true })
try {
  const context = await browser.newContext({
    hasTouch: true,
    viewport: { width: 1180, height: 820 },
    locale: 'zh-CN',
  })
  const inkRequests = []
  const route = async (r) => {
    const req = r.request()
    if (new URL(req.url()).origin !== origin) return r.abort()
    if (new URL(req.url()).pathname === '/api/ink') inkRequests.push(req.method())
    const headers = { ...req.headers(), 'oai-authenticated-user-id': 'ink-test' }
    const response = await worker.fetch(
      new Request(req.url(), { method: req.method(), headers, body: req.postDataBuffer() || undefined }),
      { BUCKET: bucket },
    )
    await r.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  }
  await context.route('**/*', route)
  const p = await context.newPage()
  p.setDefaultTimeout(4500)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const button = (name) => p.getByRole('button', { name, exact: true }).first()
  async function cleanExam() {
    await p.locator('.question .options > button').first().waitFor()
    assert.equal(await p.locator('.ink-toolbar, [data-ink-area], .ink-notes, .ink-zone, canvas').count(), 0)
    assert.equal(await p.getByText(/手写批注|草稿纸|书写笔|随手演算|清空本题笔迹/).count(), 0)
    assert.deepEqual(inkRequests, [])
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert(
      await p
        .locator('.options > button')
        .evaluateAll((rows) =>
          rows.every(
            (row) => row.getBoundingClientRect().height >= 44 && getComputedStyle(row).touchAction !== 'none',
          ),
        ),
    )
  }
  await p.goto(origin + '/#home')
  for (const [width, height] of [
    [1180, 820],
    [820, 1180],
    [768, 1024],
    [1366, 1024],
  ]) {
    await p.setViewportSize({ width, height })
    await p.locator('.daily').waitFor()
    await p.locator('.hero-img').evaluate((i) => i.decode())
    assert(await p.locator('nav a[href="#stars"]').isVisible())
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await p.screenshot({ path: '/private/tmp/sg-tablet-' + width + '.png' })
  }
  await p.setViewportSize({ width: 1180, height: 820 })
  await p.goto(origin + '/#mock')
  await p.locator('.paper').first().getByRole('button').click()
  const started = p.waitForResponse((res) => new URL(res.url()).pathname === '/api/start')
  await p.getByRole('dialog').getByRole('button', { name: '开始模考', exact: true }).click()
  const session = await (await started).json()
  await cleanExam()
  assert(await p.locator('.answer-card').isVisible())
  // Create the same draft that a native client would save, without making a browser request.
  const target = { id: session.id, question: session.questions[0].id }
  async function nativeInk(body) {
    const headers = { 'oai-authenticated-user-id': 'ink-test', 'Content-Type': 'application/json' }
    const url = origin + '/api/ink' + (body ? '' : '?' + new URLSearchParams(target))
    const result = await worker.fetch(
      new Request(url, {
        headers,
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
      }),
      { BUCKET: bucket },
    )
    assert.equal(result.status, 200)
    return result.json()
  }
  const saved = await nativeInk({
    ...target,
    revision: '',
    strokes: [
      {
        id: 'native-only',
        area: 'stem',
        color: '#215CE8',
        tool: 'pen',
        width: 3,
        points: [
          [0.1, 0.2, 0.6],
          [0.2, 0.3, 0.7],
        ],
      },
    ],
  })
  assert(saved.revision)
  await p.reload()
  await cleanExam()
  const option = p.locator('.options > button').nth(1)
  await option.tap()
  await p.locator('.options > button[aria-pressed=true]').waitFor()
  await p.locator('.session-sync').filter({ hasText: '已同步到云端' }).waitFor()
  await p.screenshot({ path: '/private/tmp/shangan-web-landscape.png' })
  const pageNumber = (n) => p.locator('.question h2 span').filter({ hasText: new RegExp('^' + n + '$') })
  const hint = p.locator('.question-pull .pull-label')
  const retracted = () => hint.waitFor({ state: 'detached' })
  await p.setViewportSize({ width: 390, height: 844 })
  await drag(p, option, 170, 0, 1, async () => {
    assert.equal(await hint.textContent(), '已是第一题')
    await pageNumber(1).waitFor()
    if (process.env.PULL_SHOTS) await p.screenshot({ path: process.env.PULL_SHOTS + '/boundary.png' })
  })
  await retracted()
  await drag(p, option, -72, 0, 1, async () => {
    assert.equal(await hint.textContent(), '继续左滑，切换到下一题')
    await p.waitForTimeout(900)
    await pageNumber(1).waitFor()
    if (process.env.PULL_SHOTS) await p.screenshot({ path: process.env.PULL_SHOTS + '/next.png' })
  })
  await retracted()
  await pageNumber(1).waitFor()
  assert.equal(await option.getAttribute('aria-pressed'), 'true')
  await drag(p, option, -250, 0, 1, () => pageNumber(2).waitFor())
  await retracted()
  await p.locator('.question h2 span').filter({ hasText: /^2$/ }).waitFor()
  await cleanExam()
  await p.setViewportSize({ width: 820, height: 1180 })
  await drag(p, option, 76, 0, 1, async () => {
    assert.equal(await hint.textContent(), '继续右滑，切换到上一题')
    if (process.env.PULL_SHOTS) await p.screenshot({ path: process.env.PULL_SHOTS + '/previous.png' })
  })
  await retracted()
  await pageNumber(2).waitFor()
  await drag(p, option, 180, 0, 1, () => pageNumber(1).waitFor())
  console.log('Boundary, release below threshold, single turn before lift and reverse pull passed')
  await p.locator('.question h2 span').filter({ hasText: /^1$/ }).waitFor()
  await cleanExam()
  assert.equal(await option.getAttribute('aria-pressed'), 'true')
  assert(await button('答题卡').isVisible())
  await p.screenshot({ path: '/private/tmp/shangan-web-portrait.png' })
  await button('交卷').tap()
  await button('确认交卷').tap()
  await button('查看解析').tap()
  await p.locator('.analysis').waitFor()
  await cleanExam()
  assert.deepEqual(await nativeInk(), saved)
  await p.setViewportSize({ width: 390, height: 844 })
  await p.goto(origin + '/#papers?subject=申论')
  await p.locator('.paper').filter({ hasText: '申论' }).first().getByRole('button').click()
  await p.getByRole('dialog').getByRole('button', { name: '开始练习', exact: true }).click()
  const input = p.locator('textarea')
  const stem = p.locator('.question .stem').first()
  const essay = '申论第一题的作答，切换时应立即保存。'
  await input.fill(essay)
  await drag(p, input, -145)
  assert.equal(await input.inputValue(), essay)
  await input.fill(essay + '补充')
  await drag(p, stem, -145)
  await p.locator('.question h2 span').filter({ hasText: /^2$/ }).waitFor()
  assert.equal(await input.inputValue(), '')
  await input.fill('第二题')
  await drag(p, stem, 145)
  await p.locator('.question h2 span').filter({ hasText: /^1$/ }).waitFor()
  assert.equal(await input.inputValue(), essay + '补充')
  await p.reload()
  assert.equal(await input.inputValue(), essay + '补充')
  await drag(p, stem, -145)
  await p.locator('.question h2 span').filter({ hasText: /^2$/ }).waitFor()
  assert.equal(await input.inputValue(), '第二题')
  console.log('Mobile essays: input gestures ignored, both answers restored after immediate swipe and reload')
  await p.goto(origin + '/#topics')
  await p.locator('button.tile').filter({ hasText: '资料分析' }).first().tap()
  const setup = p.getByRole('dialog')
  await setup.getByLabel('地区', { exact: true }).selectOption('广西')
  await setup.getByRole('button', { name: '年份', exact: true }).tap()
  await setup.getByRole('checkbox', { name: '2026', exact: true }).tap()
  await setup.getByRole('button', { name: '完成', exact: true }).tap()
  await setup.getByRole('button', { name: '1 篇', exact: true }).waitFor()
  await setup.getByRole('button', { name: '开始练习', exact: true }).tap()
  await cleanExam()
  const material = p.locator('.reading-split .material')
  await material.getByText('本篇第 1 / 6 题').waitFor()
  await p.setViewportSize({ width: 1180, height: 820 })
  const reader = material.locator('.reading-scroll')
  assert((await reader.boundingBox()).x < (await stem.boundingBox()).x)
  await pageNumber(1).waitFor()
  await drag(p, option, -185, 0, 1, () => pageNumber(2).waitFor())
  await material.getByText('本篇第 2 / 6 题').waitFor()
  await cleanExam()
  console.log('Sites reading panes and touch navigation preserve the six-question passage')
  assert.deepEqual(errors, [])
  console.log(
    'No web ink UI or requests. Native draft unchanged through touch answers, rotation, reload, grading and review.',
  )
} finally {
  await browser.close()
}
