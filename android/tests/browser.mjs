// Run from the project root. All network traffic is intercepted. No user database is opened.
import { chromium } from '@playwright/test'
import { testBucket } from '../../tests/device-bucket.mjs'
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import worker from '../../sites/shangan/dist/server/index.js'

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome', headless: true })
const page = await browser.newPage({
  locale: 'zh-CN',
  hasTouch: true,
  viewport: { width: 1194, height: 834 },
})
page.setDefaultTimeout(9000)
const root = 'https://pad.invalid'
const legacy = process.argv.includes('--legacy')
if (legacy)
  await page.addInitScript(() => {
    delete URLSearchParams.prototype.size
  })
// Disable flex spacing on the layout probe and tested groups, leaving Grid intact.
const legacyCSS = `
  body > div, .bank-actions, .buttons, .filters, .choices, .index-tabs, .method-filters,
  .side button, .side a, .pad-progress, .landscape .primary, .method-card, .index-tabs button,
  .method-foot, .method-topic, .modal-head, .searchbox, .choices button, .pad-head button,
  .bank-welcome .primary, .flip button:nth-child(2), .method-link,
  .status-tools, .runbar, .pad-head, .nibs, .segments, .sheet [data-area=options] button {
    gap: 0 !important;
  }
  button:focus, a:focus, input:focus, select:focus, summary:focus, textarea:focus {
    outline: 1px solid orange;
  }`
const { bucket, files } = testBucket()
const errors = []
const clocks = []
let signedIn = false
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.error(e)
})
await page.route('**/*', async (route) => {
  const r = route.request(),
    url = new URL(r.url())
  if (url.origin !== root) return route.abort()
  const path = url.pathname
  if (legacy && path === '/pad.css') {
    const css = await readFile('android/build/assets/pad.css', 'utf8')
    return route.fulfill({ contentType: 'text/css', body: css + legacyCSS })
  }
  if (path.startsWith('/signin-with-chatgpt')) {
    signedIn = true
    return route.fulfill({ status: 302, headers: { location: '/' } })
  }
  if (
    path === '/' ||
    path.startsWith('/icons/') ||
    ['/chongqing.webp', '/pad.js', '/pad.css'].includes(path)
  ) {
    return route.fulfill({ path: 'android/build/assets' + (path === '/' ? '/index.html' : path) })
  }
  const headers = { ...r.headers(), ...(signedIn ? { 'oai-authenticated-user-id': 'pad-test' } : {}) }
  if (path === '/api/clock') clocks.push(r.postDataJSON().action)
  const response = await worker.fetch(
    new Request(r.url(), { headers, method: r.method(), body: r.postDataBuffer() }),
    { BUCKET: bucket },
  )
  let body = Buffer.from(await response.arrayBuffer())
  if (response.headers.get('content-encoding') === 'gzip') body = gunzipSync(body)
  if (response.status >= 400 && !url.pathname.includes('tarzan-img'))
    console.warn(path, response.status, body.toString().slice(0, 180))
  await route.fulfill({
    status: response.status,
    body,
    contentType: response.headers.get('Content-Type') || 'application/octet-stream',
  })
})
const button = (name) => page.getByRole('button', { name, exact: true }).first()
const click = (name) => button(name).click()
const yearOption = (name) => page.getByRole('checkbox', { name, exact: true })
const wait = (selector) => page.locator(selector).first().waitFor()
const screenshot = (name) => page.screenshot({ path: 'android/build/' + name + '.png' })
const above = page.locator('.ink-layer.above path')
const a = page.locator('[data-area=option-A]')
async function checkFocus(control, keyboard = false) {
  const style = await control.evaluate((el) => {
    const css = getComputedStyle(el)
    return [el === document.activeElement, css.outlineStyle, css.outlineColor]
  })
  assert.equal(style[0], true, String(control))
  assert.equal(style[1], keyboard ? 'solid' : 'none', String(control))
  if (keyboard) assert.notEqual(style[2], 'rgb(255, 165, 0)')
}
async function checkSpacing(selector, minimum) {
  const gaps = await page
    .locator(selector)
    .first()
    .evaluate((group) => {
      const boxes = [...group.children].filter((el) => el.offsetWidth).map((el) => el.getBoundingClientRect())
      return boxes
        .slice(1)
        .map((box, i) => (box.top >= boxes[i].bottom ? box.top - boxes[i].bottom : box.left - boxes[i].right))
    })
  assert.ok(gaps.length && gaps.every((gap) => gap >= minimum), selector + ' gaps: ' + gaps)
}
const touch = await page.context().newCDPSession(page)
async function doubleTap(count, staggered = false, x = 840, y = 360) {
  const points = Array.from({ length: count }, (_, id) => ({ x: x + id * 50, y, id }))
  for (let i = 0; i < 2; i++) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points })
    if (staggered && i === 1) {
      // The second tap starts promptly but the three fingers lift in sequence.
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: points.map((p) => ({ ...p, y: p.y + 16 })),
      })
      await page.waitForTimeout(125)
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: points.slice(0, 2) })
      await page.waitForTimeout(110)
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(staggered && i === 0 ? 280 : 65)
  }
}
const pen = async (locator, tool = 'pen', offset = 0) => {
  await locator.evaluate(
    (node, { tool, offset }) => {
      const rect = node.getBoundingClientRect()
      for (let i = 0; i <= 12; i++)
        node.dispatchEvent(
          new PointerEvent(i === 0 ? 'pointerdown' : i === 12 ? 'pointerup' : 'pointermove', {
            pointerId: 1,
            pointerType: tool,
            clientX: rect.x + 45 + i * 9,
            clientY: rect.y + 18 + offset + 5 * Math.sin(i * 0.5),
            pressure: 0.2 + i * 0.05,
            buttons: i === 12 ? 0 : 1,
            cancelable: true,
            bubbles: true,
          }),
        )
    },
    { tool, offset },
  )
}
async function methodPractice() {
  await click('专项练习')
  await click('按解题方法练习')
  const search = page.getByRole('searchbox', { name: '搜索方法' })
  const questions = page.locator('.method-question-list button')
  await search.fill('总表 20')
  await page.locator('.method-card').filter({ hasText: '415份数法' }).click()
  await wait('.reasoning-steps')
  await questions.nth(1).scrollIntoViewIfNeeded()
  const scroll = await page.evaluate(() => scrollY)
  await questions.nth(1).click()
  await button('答题卡，第 2 题，共 2 题').waitFor()
  await page.getByRole('toolbar', { name: '手写工具' }).waitFor()
  assert.equal(await page.locator('.method-practice').count(), 0)
  assert.equal(await page.locator('.library-shell').isVisible(), false)
  assert.equal(await page.locator('.runbar .method-back').innerText(), '返回解题方法')
  for (const width of [520, 709, 710, 834, 980, 1194]) {
    await page.setViewportSize({ width, height: 834 })
    assert.ok(
      await page
        .locator('.runbar')
        .evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.scrollHeight <= el.clientHeight + 1 &&
            el.querySelector('.run-title').clientWidth > 80,
        ),
      'method toolbar at ' + width,
    )
  }
  await a.scrollIntoViewIfNeeded()
  await pen(a)
  await wait('.ink-layer.above path')
  assert.equal(await a.getAttribute('aria-pressed'), 'false')
  await click('撤销')
  assert.equal(await above.count(), 0)
  await click('重做')
  await wait('.ink-layer.above path')
  await screenshot('method-ink')
  if (await button('浏览与点选').count()) await click('浏览与点选')
  await page.waitForTimeout(390) // Let the post-stylus click suppression expire.
  await a.tap()
  assert.equal(await a.getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('[data-area=analysis]').count(), 0)
  await click('确认答案')
  await wait('[data-area=analysis]')
  await click('上一题')
  assert.equal(await above.count(), 0)
  await click('下一题')
  await wait('.above path')
  await click('返回解题方法')
  await questions.nth(1).waitFor()
  assert.ok(Math.abs(scroll - (await page.evaluate(() => scrollY))) < 3)
  await questions.nth(1).click()
  await wait('.above path')
  await wait('[data-area=analysis]')
  await page.reload()
  await wait('.above path')
  await page.evaluate(() => window.dispatchEvent(new Event('padback', { cancelable: true })))
  await questions.nth(1).waitFor()
  await click('学习首页')
  await click('继续答题')
  await wait('.above path')
  await click('返回解题方法')
  await questions.nth(1).waitFor()
  await click('学习记录')
  const entry = page.locator('.history-entry button.row').filter({ hasText: '415份数法' }).first()
  await entry.waitFor()
  assert.equal(await entry.locator('.history-status').innerText(), '未交卷')
  if (process.argv.includes('--methods'))
    assert.equal(await page.locator('.history-group.submitted').count(), 0)
  await entry.click()
  await wait('.above path')
  await click('返回学习记录')
  await entry.waitFor()
  await entry.click()
  await wait('.above path')
  await click('上一题')
  await click('荧光笔')
  await page.locator('[data-area=stem]').scrollIntoViewIfNeeded()
  await pen(page.locator('[data-area=stem]'))
  await wait('.ink-layer.below path')
  if (await button('浏览与点选').count()) await click('浏览与点选')
  await page.waitForTimeout(390)
  await a.tap()
  await click('确认答案')
  await wait('[data-area=analysis]')
  await button('报告').waitFor()
  await click('报告')
  await wait('.pad-report')
  await click('返回学习记录')
  await wait('.history-group.submitted')
  assert.equal(await entry.locator('.history-status').innerText(), '已交卷')
  assert.equal(await entry.locator('.link').innerText(), '查看复盘')
  await entry.click()
  await click('查看解析与笔迹')
  await wait('.ink-layer.below path')
  await click('下一题')
  await wait('.above path')
  await click('返回学习记录')
  await entry.waitFor()
  await click('快速解题方法')
  await search.fill('总表 20')
  await page.locator('.method-card').filter({ hasText: '415份数法' }).click()
  await questions.first().click()
  await button('答题卡，第 1 题，共 2 题').waitFor()
  assert.equal(await page.locator('.ink-layer path').count(), 0)
  await click('交卷')
  await click('确认交卷')
  await wait('.pad-report')
  await click('返回解题方法')
  await click('返回方法列表')
  assert.equal(await search.inputValue(), '总表 20')
  assert.deepEqual(errors, [])
  console.log('Method workspace, per-question ink, confirmation, reports and all return paths passed', {
    legacy,
    signedIn,
  })
}
async function regression() {
  assert.equal(await page.locator('html.no-flex-gap').count(), Number(legacy))
  await checkSpacing('.bank-actions', 12)
  await page.getByRole('button', { name: '在线练习', exact: true }).click()
  await wait('.landscape')
  await checkSpacing('.pad-head', 6)
  await click('隐藏侧栏')
  await page.locator('.side').waitFor({ state: 'hidden' })
  await click('打开侧栏')
  await wait('.side')
  await page.setViewportSize({ width: 640, height: 952 })
  await button('打开侧栏').tap()
  await wait('.side .offline-panel')
  await button('收起侧栏').tap({ position: { x: 500, y: 100 } })
  await page.locator('.side').waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 1194, height: 834 })
  await button('设置每日目标').tap()
  await checkFocus(button('关闭'))
  const goal = page.locator('dialog input[name=goal]')
  await goal.tap()
  await checkFocus(goal)
  assert.notEqual(await goal.evaluate((el) => getComputedStyle(el).boxShadow), 'none')
  await button('关闭').tap()
  await screenshot('home')
  assert.equal(await page.locator('.side nav button').count(), 8)
  assert.ok(await page.locator('.side nav').evaluate((nav) => nav.scrollWidth <= nav.clientWidth))
  for (const route of [
    '专项练习',
    '快速解题方法',
    '真题套卷',
    '模拟考试',
    '错题本',
    '我的收藏',
    '学习记录',
  ]) {
    await page.locator('.side').getByRole('button', { name: route, exact: true }).click()
    await page.locator('.pad-title').getByText(route).waitFor()
    if (route === '快速解题方法') {
      await wait('.method-card')
      await checkSpacing('.method-filters', 8)
      await checkSpacing('.index-tabs', 2)
    }
    if (route === '真题套卷') {
      await checkSpacing('.paper-menus', 8)
      const region = page.locator('.paper-menus select').first()
      await region.selectOption('黑龙江')
      assert.ok(await region.evaluate((el) => el.clientWidth >= 98))
      await region.selectOption('')
      await page.getByRole('combobox', { name: '科目' }).selectOption('申论')
      await click('年份')
      await yearOption('近三年').check()
      await yearOption('近五年').check()
      assert.ok(!(await yearOption('近三年').isChecked()))
      await yearOption('2024').check()
      await yearOption('2026').check()
      assert.ok(!(await yearOption('近五年').isChecked()))
      await yearOption('2025').check()
      assert.ok(await button('年份').evaluate((el) => el.clientWidth >= el.scrollWidth))
      assert.ok(await page.locator('.paper-search').evaluate((el) => el.scrollWidth <= el.clientWidth))
      await yearOption('2025').uncheck()
      await click('完成')
      assert.equal(await button('年份').innerText(), '2026、2024')
      const titles = await page.locator('.pad-paper strong').allInnerTexts()
      assert.ok(titles.length && titles.every((title) => /202[46]年/.test(title)))
      await page.locator('.pad-paper').first().click()
      await wait('dialog[open]')
      await click('关闭')
    }
    if (route === '模拟考试') {
      await click('年份')
      await yearOption('2025').check()
      await yearOption('2025').uncheck()
      assert.ok(await yearOption('全部年份').isChecked())
      await page.evaluate(() => window.dispatchEvent(new Event('padback', { cancelable: true })))
      await page.locator('.year-menu').waitFor({ state: 'detached' })
      await page.locator('.mock-options').getByRole('button', { name: '30 题' }).click()
      await button('开始模考 · 30 分钟').waitFor()
      await checkSpacing('.mock-options .index-tabs', 2)
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), route)
  }
  await click('手写体验')
  await wait('[aria-label=撤销]')
  await page.waitForTimeout(150)
  await screenshot('landscape')
  await pen(a)
  await wait('.ink-layer.above path')
  assert.equal(await a.getAttribute('aria-pressed'), 'false')
  await click('荧光笔')
  await checkFocus(button('荧光笔'))
  await pen(page.locator('[data-area=stem]'))
  await wait('.below path')
  await click('撤销')
  assert.equal(await page.locator('.below path').count(), 0)
  await click('重做')
  await wait('.below path')
  await doubleTap(2)
  assert.equal(await page.locator('.below path').count(), 0)
  await doubleTap(3, true)
  await wait('.below path')
  await click('清空本题笔迹')
  assert.equal(await page.locator('.ink-layer path').count(), 0)
  assert.ok(await button('清空本题笔迹').isDisabled())
  await click('撤销')
  await wait('.above path')
  await wait('.below path')
  await click('书写笔')
  await click('书写笔')
  await checkFocus(button('关闭'))
  await checkSpacing('.nibs', 4)
  await click('画笔')
  await screenshot('nib-menu')
  await click('关闭')
  await click('橡皮擦')
  await click('橡皮擦')
  await click('笔画橡皮擦')
  await click('关闭')
  await pen(a)
  assert.equal(await above.count(), 0)
  await click('撤销')
  await wait('.above path')
  await click('书写笔')
  await click('纸张与手势')
  await checkSpacing('.segments', 4)
  await screenshot('paper-menu')
  const probe = page.locator('.probe')
  await pen(probe)
  await probe.tap()
  await page.getByText('已分别识别手写笔和手指。').waitFor()
  await page.getByRole('switch', { name: '允许手指书写' }).click()
  await click('关闭')
  await doubleTap(2)
  assert.equal(await page.locator('.below path').count(), 0)
  await doubleTap(3)
  await wait('.below path')
  await a.tap()
  assert.equal(await a.getAttribute('aria-pressed'), 'false')
  await click('浏览与点选')
  await page.waitForTimeout(390)
  const c = page.locator('[data-area=option-C]')
  await c.tap()
  assert.equal(await c.getAttribute('aria-pressed'), 'true')
  await checkFocus(c)
  await checkSpacing('[data-area=option-C]', 13)
  await page.keyboard.press('Tab')
  await checkFocus(page.locator('[data-area=option-D]'), true)
  await button('交卷').tap()
  await checkFocus(button('继续答题'))
  const textBottom = await page.locator('#submit-message').evaluate((p) => p.getBoundingClientRect().bottom)
  const buttonsTop = await button('确认交卷').evaluate((row) => row.getBoundingClientRect().top)
  assert.ok(buttonsTop - textBottom >= 18)
  await page.keyboard.press('Tab')
  await checkFocus(button('确认交卷'), true)
  await page.touchscreen.tap(50, 50)
  await checkFocus(button('交卷'))
  await button('交卷').tap()
  await page.keyboard.press('Escape')
  await page.locator('.submit-dialog').waitFor({ state: 'detached' })
  await checkFocus(button('交卷'), true)
  await click('确认答案')
  await wait('[data-area=analysis]')
  await click('下一题')
  assert.equal(await above.count(), 0)
  await click('上一题')
  await wait('.above path')
  await page.setViewportSize({ width: 834, height: 1194 })
  await screenshot('portrait')
  await page.setViewportSize({ width: 650, height: 960 })
  await button('交卷').tap()
  await checkFocus(button('继续答题'))
  await screenshot(legacy ? 'submit-legacy' : 'submit')
  await click('确认交卷')
  await wait('.pad-report')
  assert.equal(await page.locator('.pad-report strong').innerText(), '50.0')
  await click('查看解析与笔迹')
  await wait('.above path')
  await click('报告')
  await click('返回首页')
  await page.setViewportSize({ width: 1194, height: 834 })
  await wait('.landscape')
  assert.equal(files.size, 0)
  console.log('Sample, gesture modes, toolbar, layout, report and question isolation passed')
  await click('开始练习')
  await wait('[data-area=option-A]')
  await page.waitForTimeout(120)
  await pen(a)
  await wait('.above path')
  await click('浏览与点选')
  await page.waitForTimeout(390)
  await a.tap()
  await click('标记')
  await checkFocus(button('取消标记'))
  await checkSpacing('.status-tools', 8)
  await click('收藏')
  await click('保存并退出')
  await page.getByText('继续学习', { exact: true }).waitFor()
  await page.reload()
  await click('继续答题')
  await wait('.above path')
  assert.equal(await a.getAttribute('aria-pressed'), 'true')
  await click('保存并退出')
  await page.getByRole('link', { name: '使用 ChatGPT 登录' }).click()
  await wait('dialog .buttons')
  await checkSpacing('dialog .buttons', 12)
  await click('合并到当前账号')
  await wait('.landscape')
  await click('继续答题')
  await wait('.above path')
  assert.equal(await a.getAttribute('aria-pressed'), 'true')
  await click('下一题')
  await page.waitForTimeout(120)
  await pen(a)
  await wait('.above path')
  await click('保存并退出')
  await wait('.landscape')
  assert.equal([...files.keys()].filter((k) => k.includes('/ink/')).length, 2)
  console.log('Guest restore, simulated login, merge and cloud ink passed')
  await click('专项练习')
  await page.locator('.modules button').first().click()
  await checkSpacing('dialog .filters', 9)
  await checkSpacing('dialog .index-tabs', 2)
  await click('限时测试')
  await click('开始测试')
  await wait('time')
  await page.waitForFunction(() => !document.querySelector('[aria-label=下一题]').disabled)
  await pen(a)
  await wait('.above path')
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await page.waitForTimeout(200)
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  await page.waitForFunction(() => !document.querySelector('[aria-label=下一题]').disabled)
  await click('保存并退出')
  await click('学习记录')
  await page.getByText(/日常模考.*已暂停/).waitFor()
  assert.deepEqual(
    clocks.filter((s) => s !== 'pulse'),
    ['resume', 'pause', 'resume', 'pause'],
  )
  assert.deepEqual(errors, [])
  console.log('Daily clock, pause and ink-only history passed')
  await click('专项练习')
  await page.locator('.modules button').last().click()
  await click('限时测试')
  await click('严格模考')
  await click('开始测试')
  await page.waitForFunction(() => document.querySelector('[aria-label=下一题]')?.disabled === false)
  await click('标记')
  const tick = clocks.length
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await page.waitForTimeout(350)
  assert.ok(!clocks.slice(tick).includes('pause'))
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  await page.waitForFunction(() => !document.querySelector('[aria-label=下一题]').disabled)
  await click('保存并退出')
  await click('学习记录')
  await page.getByText(/严格模考.*计时中/).waitFor()
  assert.deepEqual(errors, [])
  console.log('Strict timer stays active in the background and after leaving')
  await methodPractice()
}

try {
  await page.goto(root)
  await wait('.bank-actions')
  if (process.argv.includes('--methods')) {
    await click('在线练习')
    await wait('.landscape')
    await methodPractice()
  } else if (process.argv.includes('--topics')) {
    await click('在线练习')
    await wait('.landscape')
    await click('专项练习')
    const tile = (name) => page.locator('.modules button').filter({ hasText: name }).first()
    await tile('数量关系').click()
    await page.getByLabel('地区', { exact: true }).selectOption('重庆')
    await click('行程问题')
    assert.equal(await button('数学运算').count(), 0)
    await page.screenshot({ path: 'android/build/quantity-skills.png', animations: 'disabled' })
    await click('关闭')
    await tile('资料分析').click()
    await page.getByLabel('地区', { exact: true }).selectOption('广西')
    await page.locator('.topic-scroll[aria-busy=false] button').first().waitFor()
    const sheet = page.locator('.topic-dialog')
    const layout = () => sheet.evaluate((el) =>
      ['.year-trigger', '.topic-scroll h2', '.topic-footer button.primary'].map((selector) => {
        const { x, y, width, height } = el.querySelector(selector).getBoundingClientRect()
        return [x, y, width, height]
      }),
    )
    const initialLayout = await layout()
    const initialSummary = await sheet.locator('.topic-footer').innerText()
    await click('年份')
    await yearOption('近三年').check()
    await yearOption('2024').check()
    await yearOption('2026').check()
    assert.ok(!(await yearOption('近三年').isChecked()))
    assert.equal(await button('年份').innerText(), '2026、2024')
    await yearOption('2025').check()
    assert.equal(await sheet.locator('.topic-footer').innerText(), initialSummary)
    assert.deepEqual(await layout(), initialLayout)
    assert.ok(await button('年份').evaluate((el) => el.clientWidth >= el.scrollWidth))
    assert.ok(await page.locator('dialog .filters').evaluate((el) => el.clientHeight < 60))
    await button('1 篇').waitFor()
    await screenshot('topic-years')
    await yearOption('2025').uncheck()
    await page.setViewportSize({ width: 360, height: 610 })
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    const popup = await page.locator('.year-menu').boundingBox()
    assert.ok(popup.x >= 0 && popup.y >= 0 && popup.x + popup.width <= 360 && popup.y + popup.height <= 610)
    assert.ok(await page.locator('.year-menu').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await screenshot('topic-years-compact')
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('.year-menu').count(), 0)
    await sheet.locator('.topic-scroll[aria-busy=false] button').first().waitFor()
    const scrollPanel = sheet.locator('.topic-scroll')
    const footer = sheet.locator('.topic-footer button.primary')
    const anchored = await footer.boundingBox()
    assert.ok(anchored.y + anchored.height <= 610)
    assert.ok(await scrollPanel.evaluate((el) => {
      el.scrollTop = el.scrollHeight
      return el.scrollTop > 0
    }))
    assert.deepEqual(await footer.boundingBox(), anchored)
    assert.equal(await sheet.evaluate((el) => el.scrollTop), 0)
    await page.setViewportSize({ width: 1194, height: 834 })
    await scrollPanel.evaluate((el) => (el.scrollTop = 0))
    assert.deepEqual(await layout(), initialLayout)
    await button('1 篇').waitFor()
    await click('增长')
    await button('5 题').waitFor()
    assert.equal(await button('1 篇').count(), 0)
    await click('增长量计算')
    await page.screenshot({ path: 'android/build/growth-skills.png', animations: 'disabled' })
    await click('5 题')
    await click('开始练习')
    // Two questions from 2026 and one from 2024 match this skill.
    for (let i = 1; i <= 3; i++) {
      await button('答题卡，第 ' + i + ' 题，共 3 题').waitFor()
      assert.match(await page.locator('.run-title p').innerText(), /增长量计算/)
      await wait('.sheet[data-area=material] .rich')
      if (i < 3) await click('下一题')
    }
    await click('保存并退出')
    await tile('资料分析').click()
    await page.getByLabel('地区', { exact: true }).selectOption('广西')
    await click('年份')
    await yearOption('2026').check()
    await page
      .locator('dialog[open]')
      .evaluate((el) => el.dispatchEvent(new Event('cancel', { cancelable: true })))
    assert.equal(await page.locator('.year-menu').count(), 0)
    await click('比重')
    await click('混合比重')
    await button('5 题').waitFor()
    await click('全部考点')
    // All three 2026 Guangxi materials span six questions each.
    await click('1 篇')
    await click('开始练习')
    const card = page.getByRole('button', { name: /^答题卡，第 1 题，共 \d+ 题$/ })
    await card.waitFor()
    const size = Number((await card.getAttribute('aria-label')).match(/共 (\d+) 题/)[1])
    assert.equal(size, 6)
    const material = page.getByRole('region', { name: '阅读材料' })
    const answer = page.getByRole('region', { name: '题目与作答' })
    await material.waitFor()
    const text = await material.locator('.rich').innerHTML()
    assert.ok((await material.boundingBox()).x < (await answer.boundingBox()).x)
    await screenshot('material-landscape')
    // A shorter window makes this bank's full-sized chart scroll.
    await page.setViewportSize({ width: 1194, height: 510 })
    await material.locator('img').evaluateAll((images) => Promise.all(images.map((img) => img.decode())))
    await material.evaluate((node) => (node.scrollTop = 60))
    await answer.evaluate((node) => (node.scrollTop = 30))
    assert.equal(await material.evaluate((el) => el.scrollTop), 60)
    assert.equal(await answer.evaluate((el) => el.scrollTop), 30)
    // Exercise Android's native pen message port in the scrolled material pane.
    await material.evaluate(
      (el) =>
        new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(Error('No native pen bounds')), 5000)
          const { port1, port2 } = new MessageChannel()
          const rect = el.getBoundingClientRect()
          port1.onmessage = ({ data }) => {
            if (data.split(' ').length !== 3) return
            const token = data.split(' ')[0]
            const point = (x) => (rect.left + x) * devicePixelRatio + ' ' + (rect.top + 65) * devicePixelRatio
            port1.postMessage(token + ' down pen ' + point(45) + ' 0.6 1')
            port1.postMessage(token + ' up pen ' + point(130) + ' 0.7 18')
            port1.onmessage = null
            clearTimeout(timeout)
            resolve()
          }
          window.postMessage('shangan-pad', location.origin, [port2])
        }),
    )
    await material.locator('.above path').first().waitFor()
    await pen(a)
    await answer.locator('.above path').first().waitFor()
    assert.equal(await above.count(), 2)
    await page.waitForTimeout(390)
    await a.tap()
    await click('清空本题笔迹')
    assert.equal(await above.count(), 0)
    assert.equal(await a.getAttribute('aria-pressed'), 'true')
    await click('撤销')
    assert.equal(await above.count(), 2)
    // One finger on the material header and two on the answer pane still mean redo.
    await doubleTap(3, false, 585, 133)
    assert.equal(await above.count(), 0)
    await click('撤销')
    assert.equal(await above.count(), 2)
    const titles = [await page.locator('.run-title p').innerText()]
    for (let i = 2; i <= size; i++) {
      await click('下一题')
      await button('答题卡，第 ' + i + ' 题，共 ' + size + ' 题').waitFor()
      titles.push(await page.locator('.run-title p').innerText())
      assert.equal(await material.locator('h3 small').innerText(), '本篇第 ' + i + ' / ' + size + ' 题')
      assert.equal(await material.locator('.rich').innerHTML(), text)
      assert.equal(await material.evaluate((el) => el.scrollTop), 60)
      assert.equal(await answer.evaluate((el) => el.scrollTop), 0)
      assert.equal(await above.count(), 0)
    }
    const numbers = titles.map((title) => +title.match(/原题第 (\d+) 题/)[1])
    assert.deepEqual(
      numbers,
      Array.from({ length: size }, (_, i) => numbers[0] + i),
    )
    await page.setViewportSize({ width: 768, height: 1024 })
    assert.ok((await material.boundingBox()).y < (await answer.boundingBox()).y)
    await screenshot('material-portrait')
    await pen(a)
    await wait('.above path')
    await click('清空本题笔迹')
    assert.equal(await above.count(), 0)
    for (let i = 1; i < size; i++) await click('上一题')
    await material.locator('.above path').first().waitFor()
    await answer.locator('.above path').first().waitFor()
    await click('纸张与手势')
    await click('原版')
    await click('关闭')
    await wait('.sheet .reading')
    assert.equal(await page.locator('.scroll-sheet').count(), 1)
    assert.equal(await above.count(), 2)
    await click('下一题')
    assert.equal(await above.count(), 0)
    assert.deepEqual(errors, [])
    console.log('PASS Android maths, material grouping, split layout, scroll and ink isolation', { legacy })
  } else if (process.argv.includes('--layout')) {
    const { checkLayouts } = await import('./layout.mjs')
    await checkLayouts(page, legacy)
    assert.deepEqual(errors, [])
  } else {
    await regression()
  }
} catch (e) {
  console.error((await page.locator('body').innerText()).slice(0, 600))
  await screenshot('failure')
  throw e
} finally {
  await browser.close()
}
