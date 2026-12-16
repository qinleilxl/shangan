import { chromium } from '@playwright/test'
import { strict as assert } from 'node:assert'
import { AxeBuilder } from '@axe-core/playwright'
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome', headless: true })
const origin = 'http://127.0.0.1:4399'
const errors = []
try {
  const context = await browser.newContext({ viewport: { width: 1350, height: 960 }, locale: 'zh-CN' })
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => page.getByRole('button', { name, exact: true }).first()
  const guide = page.locator('.plain-guide')
  async function question(term, choice) {
    await page.goto(origin + '/#search?q=' + encodeURIComponent(term))
    await page.locator('.hit').filter({ hasText: term }).first().click()
    await page.locator('.options button').nth(choice).click()
    assert.equal(await guide.count(), 0)
    await btn('确认答案').click()
    await page.locator('.analysis').waitFor()
    await guide.waitFor()
  }
  await question('只有在主题教育中推动树立', 1)
  await page.getByText('你选的 B 项', { exact: true }).waitFor()
  assert.equal(await guide.locator('.logic-cases dt').count(), 4)
  assert.match(await guide.innerText(), /不能确定它是猫/)
  assert.match(await page.locator('.analysis .rich').innerText(), /肯后/)
  await guide.screenshot({ path: '/private/tmp/shangan-logic.png' })
  const summary = guide.locator(':scope > summary')
  await summary.focus()
  await page.keyboard.press('Enter')
  assert.equal(await guide.locator('ol').isVisible(), false)
  assert.equal(await page.locator('.analysis .rich').isVisible(), true)
  await page.keyboard.press('Space')
  await guide.locator('ol').waitFor()
  await page.reload()
  await guide.locator('.choice-hint').waitFor()
  const axe = await new AxeBuilder({ page })
    .include('.plain-guide')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze()
  assert.deepEqual(
    axe.violations.map((v) => v.id),
    [],
  )
  console.log('重庆 2025 第 86 题，错误选项提示、键盘折叠、原文保留、重新打开、无障碍检查通过')
  await page.setViewportSize({ width: 375, height: 824 })
  await question('四个不同的值班点', 2)
  await guide.locator('.choice-hint').filter({ hasText: '己和庚' }).waitFor()
  await guide.screenshot({ path: '/private/tmp/shangan-logic-phone.png' })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.locator('.mobile-submit').click()
  await page.getByRole('dialog').getByRole('button', { name: '确认交卷', exact: true }).click()
  await btn('查看解析').click()
  await guide.locator('ol').waitFor()
  await question('推动特殊教育优质融合发展', 1)
  assert.equal(await guide.locator('.choice-hint').count(), 0)
  assert.match(await guide.innerText(), /有了就够/)
  assert.deepEqual(errors, [])
  console.log('重庆 2026 第 100 题手机端显示、交卷复盘、做对时不误报错项通过')
} finally {
  await browser.close()
}
