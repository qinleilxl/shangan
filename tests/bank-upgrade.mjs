// Run with node tests/bank-upgrade.mjs path/to/previous.bank [--tablet|--web].
// Only temporary Chrome profiles and local, prebuilt clients. No account or network.
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdtemp, open, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { drag } from './touch-drag.mjs'

async function edition(path) {
  const file = await open(path)
  try {
    const bytes = Buffer.alloc(16384)
    await file.read(bytes)
    const { revision, directory } = JSON.parse(bytes.toString().split('\n')[0])
    const [offset, length] = directory['bank/index.gz']
    const index = Buffer.alloc(length)
    await file.read(index, 0, length, offset)
    return { path, bytes, revision, count: JSON.parse(gunzipSync(index)).size }
  } finally {
    await file.close()
  }
}
const previous = await edition(process.argv[2])
const current = await edition('data/offline/Shangan.bank')
assert.notEqual(previous.revision, current.revision)
assert.ok(previous.count < current.count)

async function test(tablet) {
  const name = tablet ? 'Android assets' : 'Standalone web'
  const profile = await mkdtemp(join(tmpdir(), 'shangan-upgrade-'))
  const errors = []
  let context, page
  async function launch() {
    context = await chromium.launchPersistentContext(profile, {
      channel: 'chrome',
      headless: true,
      serviceWorkers: 'block',
      locale: 'zh-CN',
      hasTouch: true,
      isMobile: true,
      viewport: tablet ? { width: 1194, height: 834 } : { width: 390, height: 844 },
    })
    page = context.pages()[0] ?? (await context.newPage())
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(13000)
    await context.route(/^https?:/, (route) => {
      const { origin, pathname } = new URL(route.request().url())
      if (
        tablet &&
        origin === 'https://pad.invalid' &&
        (/^\/(|pad\.js|pad\.css|chongqing\.webp)$/.test(pathname) || pathname.startsWith('/icons/'))
      )
        return route.fulfill({ path: 'android/build/assets' + (pathname === '/' ? '/index.html' : pathname) })
      errors.push(pathname)
      return route.abort()
    })
    await context.setOffline(true)
    await page.goto(tablet ? 'https://pad.invalid/' : pathToFileURL('data/offline/Shangan.html').href)
  }
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).first()
  const click = (name) => button(name).click()
  const option = (i) =>
    tablet ? page.locator('[data-area=option-' + 'ABCD'[i] + ']') : page.locator('.options button').nth(i)
  const ink = () => page.locator('.ink-layer.above path')
  const question = (n) =>
    tablet
      ? button(new RegExp('答题卡，第 ' + n + ' 题，'))
      : page.locator('.question h2 span').filter({ hasText: new RegExp('^' + n + '$') })
  const picker = () => page.locator('input[type=file]').first()
  const installed = (pack) =>
    page
      .getByText(
        new RegExp(
          '本机题库 .*' + pack.count.toLocaleString('en-US') + ' 题次' + (tablet ? '.*' + pack.revision : ''),
        ),
      )
      .first()
      .waitFor({ timeout: 90000 })
  async function install(pack, replacing = true) {
    await picker().waitFor({ state: 'attached' })
    const loaded = page.waitForEvent('load', { timeout: 90000 })
    await picker().setInputFiles(pack.path)
    if (tablet && replacing) await click('确认导入')
    await loaded
    await installed(pack)
  }
  // All persisted fields, including ink point coordinates, pressure, revision and session IDs.
  async function snapshot() {
    return page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open('shangan-guest')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => resolve(req.result)
      })
      try {
        const store = db.transaction('records').objectStore('records')
        const keys = store.getAllKeys()
        const rows = store.getAll()
        await new Promise((resolve, reject) => {
          store.transaction.oncomplete = resolve
          store.transaction.onabort = () => reject(store.transaction.error)
        })
        return Object.fromEntries(keys.result.map((k, i) => [k, rows.result[i]]))
      } finally {
        db.close()
      }
    })
  }
  async function draw(i, previousPaths = 0) {
    const target = option(i)
    await target.waitFor()
    await target.scrollIntoViewIfNeeded()
    await page.waitForTimeout(200)
    const { x, y } = await target.boundingBox()
    const pen = await context.newCDPSession(page)
    for (let j = 0; j <= 15; j++)
      await pen.send('Input.dispatchMouseEvent', {
        type: j === 0 ? 'mousePressed' : j === 15 ? 'mouseReleased' : 'mouseMoved',
        x: x + 20 + j * 6,
        y: y + 18 + Math.sin(j * 0.6 + i) * 6 + (previousPaths ? 12 : 0),
        button: 'left',
        pointerType: 'pen',
        force: 0.4 + j * 0.02,
        buttons: j === 15 ? 0 : 1,
        clickCount: 1,
      })
    await pen.detach()
    await ink().nth(previousPaths).waitFor()
    if (!previousPaths) await page.waitForTimeout(430)
  }
  const answer = async (i) => {
    if (tablet) {
      await draw(i)
      await option(i).tap()
    } else await option(i).click()
    await page
      .locator('[aria-pressed=true]' + (tablet ? '[data-area=option-' + 'ABCD'[i] + ']' : '.selected'))
      .first()
      .waitFor()
  }
  const leave = async () => {
    if (!tablet) await click('退出答题')
    await click('保存并退出')
    await button(/继续答题/).waitFor()
  }
  try {
    await launch()
    await install(previous, false)
    if (tablet) {
      await click('开始练习')
      await answer(2)
      await click('交卷')
      await click('确认交卷')
      await page.locator('.pad-report').waitFor()
      await click('返回首页')
    }
    await click(/开始练习/)
    await answer(0)
    await click('标记')
    await click('收藏')
    await button(tablet ? '取消收藏' : '已收藏').waitFor()
    await drag(page, option(0), 160)
    await drag(page, option(0), -35)
    await drag(page, option(0), -160, 0, 2)
    await drag(page, option(0), -25, -106)
    await page.waitForTimeout(400)
    await question(1).waitFor()
    assert.equal(await option(0).getAttribute('aria-pressed'), 'true')
    await drag(page, option(0), -160)
    await question(2).waitFor()
    assert.equal(await option(0).getAttribute('aria-pressed'), 'false')
    if (tablet) assert.equal(await ink().count(), 0)
    await answer(1)
    // Switch as soon as a second stroke is committed, before the delayed sync.
    if (tablet) await draw(1, 1)
    await drag(page, option(1), 160)
    await question(1).waitFor()
    assert.equal(await option(0).getAttribute('aria-pressed'), 'true')
    if (tablet) await ink().first().waitFor()
    await drag(page, option(0), -160)
    await question(2).waitFor()
    assert.equal(await option(1).getAttribute('aria-pressed'), 'true')
    if (tablet) await ink().first().waitFor()
    await leave()
    const before = await snapshot()
    const sessions = Object.values(before.progress.sessions)
    const active = sessions.find((s) => !s.ended)
    assert.equal(active.pos, 1)
    assert.equal(active.answers[active.ids[0]], 'A')
    assert.equal(active.answers[active.ids[1]], 'B')
    assert.ok(active.marks[active.ids[0]] && before.progress.stars.includes(active.ids[0]))
    const key = (session, pos) => 'ink/' + session.id + '/' + session.ids[pos]
    if (tablet) {
      const finished = sessions.find((s) => s.ended)
      assert.equal(finished.answers[finished.ids[0]], 'C')
      assert.equal(before.progress.grades.length, 1)
      for (const k of [key(finished, 0), key(active, 0), key(active, 1)]) {
        assert.equal(before[k].strokes.length, k === key(active, 1) ? 2 : 1)
        assert.ok(before[k].strokes.every((line) => line.points.length > 1))
      }
    }
    console.log(name, 'saved old bank', previous.revision, sessions.length, 'sessions')
    await picker().setInputFiles({
      name: 'partial.bank',
      mimeType: 'application/octet-stream',
      buffer: current.bytes,
    })
    if (tablet) await click('确认导入')
    await page
      .getByRole('alert')
      .filter({ hasText: /导入失败|未能导入/ })
      .waitFor()
    await page.reload()
    await installed(previous)
    assert.deepEqual(await snapshot(), before)
    console.log(name, 'truncated bank rejected and previous bank and records retained')
    for (const action of ['upgrade', 'reimport']) {
      await install(current)
      assert.deepEqual(await snapshot(), before)
      console.log(name, action, current.revision, 'all saved fields identical')
    }
    await context.close()
    await launch()
    await installed(current)
    assert.deepEqual(await snapshot(), before)
    await click(/继续答题/)
    await option(1).waitFor()
    assert.equal(await option(1).getAttribute('aria-pressed'), 'true')
    if (tablet) await ink().first().waitFor()
    await drag(page, option(1), 160)
    await question(1).waitFor()
    await button(tablet ? '取消标记' : '已标记').waitFor()
    await button(tablet ? '取消收藏' : '已收藏').waitFor()
    assert.equal(await option(0).getAttribute('aria-pressed'), 'true')
    if (tablet) {
      await ink().first().waitFor()
      await draw(0, await ink().count())
    }
    await leave()
    if (tablet) {
      await page.reload()
      await installed(current)
      const after = await snapshot()
      const changed = key(active, 0)
      assert.equal(after[changed].strokes.length, 2)
      assert.deepEqual(after[changed].strokes[0], before[changed].strokes[0])
      for (const k of Object.keys(before).filter((k) => k.startsWith('ink/') && k !== changed))
        assert.deepEqual(after[k], before[k])
      await click('学习记录')
      await page.locator('.history-entry button.row').last().click()
      await page.locator('.pad-report').waitFor()
      await click('查看解析与笔迹')
      await ink().first().waitFor()
      assert.equal(await option(2).getAttribute('aria-pressed'), 'true')
      console.log(
        name,
        'resumed both inked questions, appended a stroke and reopened graded report with original ink',
      )
    }
    assert.deepEqual(errors, [])
    console.log(
      'PASS',
      name,
      'swipe both ways, scroll, multi-touch, cold restart, position, answers, star and flag',
    )
  } catch (error) {
    if (page && !page.isClosed()) console.error((await page.locator('body').innerText()).slice(0, 550))
    throw error
  } finally {
    await context?.close()
    await rm(profile, { recursive: true, force: true })
  }
}
if (!process.argv.includes('--web')) await test(true)
if (!process.argv.includes('--tablet')) await test(false)
