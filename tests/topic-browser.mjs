import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const origin = process.env.TEST_ORIGIN
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome' })
try {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1376, height: 1032 } })
  const dialog = page.getByRole('dialog')
  const btn = (name) => dialog.getByRole('button', { name, exact: true })
  const shot = (name) => page.screenshot({ animations: 'disabled', path: join(process.env.SCREENSHOT_DIR || tmpdir(), 'topics-' + name + '.png') })
  const module = (name) => page.locator('button.tile').filter({ hasText: name }).first()
  await page.goto(origin + '/#topics')
  await module('数量关系').click()
  await dialog.getByLabel('地区').selectOption('重庆')
  await btn('行程问题').click()
  await expect(btn('行程问题')).toHaveAttribute('aria-pressed', 'true')
  await expect(btn('数学运算')).toHaveCount(0)
  await shot('quantity')
  for (const width of [320, 390, 768, 1376]) {
    await page.setViewportSize({ width, height: width < 700 ? 650 : 1032 })
    assert(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
    assert(await dialog.locator('.topic-options button').evaluateAll(items => items.every(b => b.scrollWidth <= b.clientWidth)))
  }
  await dialog.getByLabel('年份').selectOption('2026')
  await expect(btn('全部考点')).toHaveAttribute('aria-pressed', 'true')
  await btn('关闭').click()
  await module('言语理解').click()
  await btn('片段阅读').click()
  await btn('标题选择').click()
  await shot('reading')
  await btn('逻辑填空').click()
  await expect(btn('标题选择')).toHaveCount(0)
  await expect(btn('本类全部')).toHaveAttribute('aria-pressed', 'true')
  await btn('片段阅读').click()
  await btn('标题选择').click()
  await btn('5 题').click()
  const response = page.waitForResponse(r => r.url().endsWith('/api/start'))
  await btn('开始练习').click()
  const exam = await (await response).json()
  assert.equal(exam.questions.length, 5)
  assert(exam.questions.every(q => q.skill === '标题选择'))
  await expect(page.locator('.origin')).toContainText('言语理解与表达 · 标题选择')
  await page.locator('.options button').first().click()
  await page.getByRole('button', { name: '确认答案', exact: true }).click()
  await expect(page.locator('.analysis')).toContainText('言语理解与表达 · 标题选择')
  console.log('PASS Web concrete skills, narrow layouts, filter resets and nested draws')
} finally {
  await browser.close()
}
