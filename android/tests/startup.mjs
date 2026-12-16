import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'

// Logical assignment stopped the entire 1.2.0 script from parsing on older WebViews.
const script = await readFile('android/build/assets/pad.js', 'utf8')
assert.doesNotMatch(script, /\?\?=|\|\|=|&&=/)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.clock.install()
  let failure
  await page.route('**/*', (route) => {
    const { pathname, origin } = new URL(route.request().url())
    if (origin !== 'https://pad.invalid') return route.abort()
    if (pathname === '/pad.js' && failure) {
      if (failure === 'missing') return route.abort()
      return route.fulfill({
        contentType: 'application/javascript',
        body: failure === 'syntax' ? 'var =' : '',
      })
    }
    return route.fulfill({ path: 'android/build/assets' + (pathname === '/' ? '/index.html' : pathname) })
  })
  const warning = page.locator('#startup-error')
  for (const [mode, reason] of [
    ['missing', '启动脚本加载失败'],
    ['syntax', '页面初始化失败'],
    ['stalled', '启动超时'],
  ]) {
    failure = mode
    await page.goto('https://pad.invalid/')
    if (mode === 'stalled') await page.clock.fastForward(16000)
    await warning.waitFor()
    assert.match(await warning.innerText(), new RegExp(reason + ' · WebView [0-9]+'))
    failure = null
    await page.getByRole('link', { name: '重新打开' }).click()
    await page.getByText('导入题库，开始离线练习').waitFor()
    await page.clock.fastForward(16000)
    assert.equal(await warning.isVisible(), false)
  }
  console.log('Offline startup failure, parse error, timeout, retry and ready signal passed')
} finally {
  await browser.close()
}
