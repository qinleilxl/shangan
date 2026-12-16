import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome', headless: true })
try {
  for (const [width, height] of [
    [1440, 1000],
    [390, 900],
    [980, 800],
    [768, 1024],
    [320, 680],
  ]) {
    const context = await browser.newContext({ viewport: { width, height }, locale: 'zh-CN' })
    const page = await context.newPage()
    page.on('pageerror', (e) => console.error(e))
    await page.goto(process.env.TEST_ORIGIN)
    await page.locator('.daily').waitFor({ timeout: 6000 })
    await page.locator('.hero-img').evaluate((i) => i.decode())
    await page.screenshot({
      path: (process.env.SCREENSHOT_DIR || process.env.TMPDIR || '/tmp') + '/kaogong-' + width + '.png',
    })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    console.log(width, await page.evaluate(() => [document.documentElement.scrollWidth, document.title]))
    if (width === 1440) {
      const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
      assert.deepEqual(
        result.violations.map((v) => v.id),
        [],
      )
    }
    await context.close()
  }
} finally {
  await browser.close()
}
