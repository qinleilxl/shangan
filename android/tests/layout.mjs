import assert from 'node:assert/strict'

// iPad Pro 11" content area, Android tablets, split view, and either side of the two header breakpoints.
const sizes = [
  [1194, 834],
  [834, 1194],
  [1280, 800],
  [1024, 768],
  [800, 1080],
  [600, 900],
  [980, 640],
  [960, 600],
  [768, 1024],
  [710, 960],
  [709, 960],
  [640, 952],
  [520, 700],
]

export async function checkLayouts(page, legacy) {
  const dir = 'android/build/parity/' + (legacy ? 'legacy' : 'android')
  const tap = (name) => page.getByRole('button', { name, exact: true }).first().tap()
  const screen = async (name) => {
    await page.waitForTimeout(180)
    await page.screenshot({ path: dir + '/' + name + '.png' })
  }
  const resize = async ([width, height]) => {
    await page.setViewportSize({ width, height })
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
  }
  const errors = []
  async function inspect(name) {
    for (const size of sizes) {
      await resize(size)
      const issues = await page.evaluate(() => {
        const failures = []
        if (document.documentElement.scrollWidth > innerWidth) failures.push('page overflow')
        for (const selector of [
          '.runbar',
          '.pad-head',
          '.penbar',
          '.pad-progress',
          '.modules',
          '.pad-report',
          'dialog[open]',
          '.sheet .question',
          '.method-index',
          '.side',
          '.pad-title',
          '.pad-mock',
          '.paper-search',
          '.paper-menus',
          '.bank-welcome section',
        ]) {
          const el = document.querySelector(selector)
          if (
            el &&
            el.clientWidth &&
            el.scrollWidth > el.clientWidth + 1 &&
            !(selector === '.penbar' && innerWidth < 560)
          )
            failures.push(selector + ' overflow ' + (el.scrollWidth - el.clientWidth))
        }
        const controls = document.querySelectorAll(
          '.runbar button,.pad-head button,.modules button,.pad-paper,.method-card,.pad-mock button,.penbar button,dialog[open] button,.side nav button, .pad-report button, .sheet [data-area=options] button',
        )
        for (const el of controls) {
          if (!el.clientWidth || !el.clientHeight) continue
          if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
            failures.push('clipped ' + (el.getAttribute('aria-label') || el.textContent).slice(0, 22))
        }
        for (const group of document.querySelectorAll(
          '.runbar,.status-tools,.pad-head,.paper-menus,.mock-options,dialog .buttons,.segments,.nibs,.bank-actions',
        )) {
          const boxes = [...group.children]
            .filter((el) => el.offsetWidth)
            .map((el) => el.getBoundingClientRect())
          boxes.forEach((a, i) => {
            for (const b of boxes.slice(i + 1)) {
              if (
                Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
                Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
              )
                failures.push('overlap ' + group.className)
            }
          })
        }
        // Workspace metrics from the iPad layout, allowing for subpixel rounding.
        const height = (selector, expected) => {
          const box = document.querySelector(selector)?.getBoundingClientRect()
          if (box && Math.abs(box.height - expected) > 1) failures.push(selector + ' height ' + box.height)
        }
        height('.runbar', innerWidth >= 710 ? 58.5 : 93.5)
        height('.penbar', 50.5)
        const box = (selector) => document.querySelector(selector)?.getBoundingClientRect()
        const check = box('.check-answer')
        if (check && box('.runbar > button:last-child').left - check.right < 6)
          failures.push('crowded submit button')
        const submit = box('.submit-now')
        if (
          submit &&
          (submit.top < 0 || submit.bottom > innerHeight || submit.left < 0 || submit.right > innerWidth)
        )
          failures.push('submit button outside viewport')
        const link = box('.method-link')
        if (link && box('.modules').top - link.bottom < 24) failures.push('missing method button spacing')
        const search = box('.paper-search .searchbox')
        if (search && innerWidth >= 834 && Math.abs(search.top - box('.paper-menus').top) > 2)
          failures.push('paper filters wrap too early')
        const [a, b] = [...document.querySelectorAll('.sheet [data-area=options] button')].map((el) =>
          el.getBoundingClientRect(),
        )
        if (a && b) {
          const column = innerWidth >= 960 ? Math.min(856, innerWidth * 0.665) : innerWidth
          if (Math.abs(a.width - (column - (innerWidth > 720 ? 64 : 36))) > 1)
            failures.push('option width ' + a.width)
          if (a.height < 56 || Math.abs(b.top - a.bottom - 11) > 1) failures.push('option height or spacing')
        }
        return [...new Set(failures)]
      })
      if (issues.length) errors.push([name, size[0], issues])
      if (
        size[0] === 1194 ||
        size[0] === 834 ||
        (size[0] === 640 && ['sheet', 'confirm', 'home', 'papers'].includes(name))
      )
        await screen(name + (size[0] === 1194 ? '' : '-' + size[0]))
    }
    await resize(sizes[0])
  }
  await inspect('welcome')
  await tap('在线练习')
  await page.locator('.landscape').waitFor()
  const views = ['home', 'topics', 'methods', 'papers', 'mock', 'wrong', 'stars', 'history']
  for (const [index, name] of views.entries()) {
    await page.locator('.side nav button').nth(index).tap()
    await page.locator('.library-main.' + name).waitFor()
    if (name === 'methods') await page.locator('.method-card').first().waitFor()
    await inspect(name)
    if (name === 'mock') {
      await page.locator('.pad-mock summary').tap()
      await inspect('mock-custom')
      await page.locator('.pad-mock summary').tap()
    }
  }
  await tap('手写体验')
  await page.locator('[data-area=option-C]').waitFor()
  await inspect('sheet')
  await page.locator('[data-area=option-C]').tap()
  await inspect('selected')
  await tap('交卷')
  await inspect('confirm')
  await tap('继续答题')
  await page.locator('.flip button').nth(1).tap()
  await inspect('grid')
  await tap('完成')
  await tap('书写笔')
  await inspect('nib')
  await tap('关闭')
  await tap('纸张与手势')
  await inspect('paper')
  await tap('关闭')
  await tap('确认答案')
  await page.locator('[data-area=analysis]').waitFor()
  await inspect('analysis')
  await tap('交卷')
  await tap('确认交卷')
  await page.locator('.pad-report').waitFor()
  await inspect('report')
  assert.deepEqual(errors, [])
  console.log('Layout checks passed for ' + sizes.length + ' tablet sizes')
}
