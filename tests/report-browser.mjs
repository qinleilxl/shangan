import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from '@playwright/test'

const origin = process.env.TEST_ORIGIN
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
const bank = new DatabaseSync('data/bank.db', { readOnly: true })
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1180, height: 860 }, locale: 'zh-CN' })
  await page.goto(origin)
  const response = await page.request.post(origin + '/api/start', {
    headers: { origin },
    data: { mode: 'topic', topic: '数量关系', count: 5, region: '重庆', timing: 'daily', minutes: 5 },
  })
  assert.equal(response.status(), 200)
  const exam = await response.json()
  const key = bank.prepare('SELECT answer FROM questions WHERE id=?')
  const choices = (q) => key.get(q.id).answer
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  await page.goto(origin + '/#exam?id=' + exam.id)
  await page.locator('.options button').nth(choices(exam.questions[0]).charCodeAt(0) - 65).click()
  await button('下一题').click()
  await page.locator('.options button').nth(choices(exam.questions[1]) === 'A' ? 1 : 0).click()
  await page.locator('.answer-card').getByRole('button', { name: '交卷', exact: true }).click()
  await button('确认交卷').click()
  async function verify() {
    await page.getByRole('heading', { name: '答题报告' }).waitFor()
    for (const [name, value] of [['练习得分','20.0'], ['答对','1 题'], ['答错','1 题'], ['未作答','3 题']]) {
      const metric = page.locator('.report .summary-numbers > div').filter({ has: page.getByText(name, { exact: true }) })
      assert.equal(await metric.locator('strong').innerText(), value)
    }
    await page.getByRole('heading', { name: '考点表现' }).waitFor()
    await page.getByRole('button', { name: '第 3 题，未答' }).waitFor()
  }
  await verify()
  await button('第 2 题，答错').click()
  await page.locator('.analysis').waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '返回报告' }).last().click()
  await verify()
  assert(await page.getByRole('heading', { name: '答题报告' }).evaluate((h) =>
    h === document.activeElement && h.getBoundingClientRect().top >= 0 && h.getBoundingClientRect().top < innerHeight))
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.reload()
  await verify()
  const blank = await page.request.post(origin + '/api/start', {
    headers: { origin },
    data: { mode: 'topic', topic: '数量关系', count: 5, region: '重庆' },
  })
  const emptyExam = await blank.json()
  const finished = await page.request.post(origin + '/api/finish', {
    headers: { origin }, data: { id: emptyExam.id },
  })
  assert.equal(finished.status(), 200)
  await page.goto(origin + '/#exam?id=' + emptyExam.id)
  await page.getByRole('heading', { name: '答题报告' }).waitFor()
  assert.equal(await page.locator('.report-grid button', { hasText: '未答' }).count(), 5)
  assert.equal(await page.locator('.summary-numbers strong').first().innerText(), '0.0')
  console.log('专项报告通过：一对、一错、三题未答，以及全卷未答、逐题解析、返回和重开。')
} finally {
  bank.close()
  await browser.close()
}
