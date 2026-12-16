import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'

const origin = process.env.TEST_ORIGIN
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.goto(origin + '/#methods')
  await page.getByRole('button', { name: '图形推理', exact: true }).click()
  await page.getByText('图形推理 · 30 种方法', { exact: true }).waitFor()
  const catalogue = await (await page.request.get(origin + '/api/methods')).json()
  const figures = catalogue.filter(m => m.chapter === '图形推理')
  for (const lesson of figures) {
    const input = page.getByRole('searchbox', { name: '搜索方法' })
    await input.fill(lesson.title)
    await page.locator('.method-card').filter({ has: page.getByText(lesson.title, { exact: true }) }).click()
    const stages = page.locator('.stage-figure')
    await stages.nth(2).waitFor()
    const count = await stages.evaluateAll(async frames => {
      for (const frame of frames) {
        await frame.querySelector('img').decode()
        const [original, overlay] = ['img', 'svg'].map(tag => frame.querySelector(tag).getBoundingClientRect())
        if (!original.width || original.width !== overlay.width || original.height !== overlay.height ||
            original.left !== overlay.left || original.top !== overlay.top) throw Error('标注图层错位')
      }
      return frames.length
    })
    assert.equal(count, 3, lesson.id)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (process.env.SCREENSHOT_DIR && lesson.id === 's150') {
      await stages.nth(2).locator('..').screenshot({ path: process.env.SCREENSHOT_DIR + '/one-stroke.png' })
    }
    await page.getByRole('button', { name: '返回方法列表' }).click()
    assert.match(page.url(), /collection=figures/)
  }
  console.log('图形推理分类、30 道方法示例的 90 步真题原图和标注图层、返回分类与窄屏布局通过')
} finally { await browser.close() }
