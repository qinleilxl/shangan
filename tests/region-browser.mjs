import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'

const origin = process.env.TEST_ORIGIN
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome' })
try {
  const page = await browser.newPage()
  await page.goto(origin + '/#home')
  const trigger = page.locator('button.region')
  await expect(trigger).toBeVisible()
  const original = (await trigger.innerText()).trim()
  const group = page.getByRole('group', { name: '备考地区' })
  const current = group.locator('button[aria-pressed=true]')

  async function checkSelection(region) {
    await expect(current).toHaveCount(1)
    await expect(current).toHaveText(region)
    await expect(current).toBeFocused()
    await expect(current.locator('use')).toHaveAttribute('href', '/icons/controls.svg#RegionBookmark')
    assert(await current.evaluate(button => {
      const list = button.parentElement.getBoundingClientRect()
      const row = button.getBoundingClientRect()
      return row.top >= list.top && row.bottom <= list.bottom
    }))
  }

  for (const [width, height] of [[1280, 800], [390, 600], [320, 568]]) {
    await page.setViewportSize({ width, height })
    await trigger.click()
    await checkSelection(original)
    const options = group.getByRole('button')
    const last = options.last()
    const target = (await last.innerText()).trim()
    assert.notEqual(target, original)
    await last.click()
    await expect(group).toHaveCount(0)
    await expect(trigger).toHaveText(target)
    await expect(page.locator('.paper-area-tabs')).toContainText(target + '真题')
    await page.reload()
    await expect(trigger).toHaveText(target)
    await trigger.click()
    await checkSelection(target)
    assert(await group.evaluate(el => el.scrollTop > 0))
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
    await trigger.click()
    await group.getByRole('button', { name: original, exact: true }).click()
    await expect(trigger).toHaveText(original)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  await trigger.click()
  await page.route('**/api/prefs', route => route.fulfill({ status: 503, json: { error: '测试保存失败' } }), { times: 1 })
  const target = (await group.getByRole('button').last().innerText()).trim()
  await group.getByRole('button', { name: target, exact: true }).click()
  await expect(page.getByText('测试保存失败')).toBeVisible()
  await expect(current).toHaveText(original)
  await group.getByRole('button', { name: target, exact: true }).click()
  await expect(trigger).toHaveText(target)
  console.log('省份选择通过桌面和两种窄屏测试：省名可见、重新加载后保存、选中书签、焦点与滚动定位、保存失败重试。')
} finally {
  await browser.close()
}
