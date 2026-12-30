import { chromium } from '@playwright/test'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import worker from '../sites/shangan/dist/server/index.js'

const coverage = JSON.parse(await readFile(new URL('../data/coverage.json', import.meta.url), 'utf8'))
const bankSize = coverage.questions.toLocaleString('en-US') + ' 题次'

// Serve only local anonymous requests. No study DB or production endpoints.
let blocked = false
let staticOnly = false
const unexpected = []
const bucket = {
  async get(key, { range } = {}) {
    if (!/^(bank|media)\/[a-z0-9.-]+$/.test(key)) return null
    const bytes = await readFile('data/site-seed/' + key)
    return Object.assign(
      new Response(range ? bytes.subarray(range.offset, range.offset + range.length) : bytes),
      { range },
    )
  },
}
const server = createServer(async (req, res) => {
  if (blocked) {
    res.writeHead(403, { 'content-type': 'text/html' })
    res.end('<html>blocked</html>')
    return
  }
  assert.equal(req.method, 'GET')
  if (staticOnly) {
    const path = req.url === '/' ? '/index.html' : req.url
    if (!['/offline-sw.js', '/index.html'].includes(path)) {
      if (path !== '/favicon.ico') unexpected.push(path)
      res.writeHead(404)
      res.end()
      return
    }
    res.writeHead(200, { 'content-type': path.endsWith('html') ? 'text/html' : 'text/javascript' })
    res.end(await readFile('data/offline/web' + path))
    return
  }
  const response = await worker.fetch(new Request('http://' + req.headers.host + req.url), { BUCKET: bucket })
  res.writeHead(response.status, Object.fromEntries(response.headers))
  res.end(Buffer.from(await response.arrayBuffer()))
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const url = 'http://127.0.0.1:' + server.address().port + '/'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage()
page.on('pageerror', (error) => console.error(error))
page.setDefaultTimeout(14000)
const options = page.locator('.options button')
const start = () =>
  page
    .getByRole('button', { name: /开始练习/ })
    .first()
    .click()
const state = () => page.locator('.offline-panel').first()
async function answer() {
  await options.first().click()
  await page.waitForSelector('.options .selected')
  await page.getByRole('button', { name: '退出答题' }).click()
  await page.getByRole('button', { name: '保存并退出' }).click()
  await page
    .getByRole('button', { name: /继续答题/ })
    .first()
    .waitFor()
}
async function resume() {
  await page
    .getByRole('button', { name: /继续答题/ })
    .first()
    .click()
  await page.waitForSelector('.options .selected')
  assert.equal(await options.first().getAttribute('aria-pressed'), 'true')
}
try {
  await page.context().setOffline(true)
  await page.goto(pathToFileURL('data/offline/Shangan.html').href)
  await state().waitFor()
  assert.match(await state().innerText(), /30 道原创题/)
  assert.equal(
    await page.locator('img').evaluateAll((nodes) => nodes.every((img) => img.naturalWidth > 0)),
    true,
  )
  await start()
  await answer()
  await page.reload()
  await resume()
  console.log('file:// cold offline practice, assets and restart passed')
  await page.goto(pathToFileURL('data/offline/Shangan.html').href + '#home')
  await page.locator('input[type=file]').first().setInputFiles('data/offline/Shangan.bank')
  await page
    .getByText(bankSize)
    .first()
    .waitFor({ timeout: 90000 })
  await page.reload()
  await page
    .getByText(bankSize)
    .first()
    .waitFor()
  await resume()
  console.log('Import and persist full portable bank, retain existing offline records passed')
  await page.goto(pathToFileURL('data/offline/Shangan.html').href + '#topics')
  await page.locator('button.tile').filter({ hasText: '资料分析' }).first().click()
  const setup = page.getByRole('dialog')
  const choose = name => setup.getByRole('button', { name, exact: true }).click()
  await setup.getByLabel('地区', { exact: true }).selectOption('重庆')
  await choose('年份')
  for (const name of ['2026', '2024']) await setup.getByRole('checkbox', { name, exact: true }).click()
  await choose('完成')
  await setup.getByText(/共 10 篇材料（50 题）/).waitFor()
  await choose('增长')
  await choose('增长量计算')
  await setup.getByText(/共 3 道题/).waitFor()
  await choose('开始练习')
  await page.locator('.reading-scroll').waitFor()
  assert.match(await page.locator('.origin').innerText(), /增长量计算/)
  console.log('Offline archive: nonconsecutive years and targeted practice with material passed')
  await page.context().setOffline(false)
  await page.goto(url)
  await page
    .getByRole('button', { name: /开始练习/ })
    .first()
    .waitFor()
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await start()
  await answer()
  blocked = true
  await page.reload()
  await state().waitFor()
  assert.match(await state().innerText(), /已缓存 10 道真题/)
  await page.context().setOffline(true)
  await page.reload()
  await resume()
  const routes = await page.evaluate(async () =>
    (
      await Promise.all(
        (await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)),
      )
    ).flat(),
  )
  assert.ok(routes.length > 5)
  assert.ok(!routes.some((url) => /\/(api|auth|library|signin|signout)\//.test(url)))
  console.log('Web shell, 403, no network, cached daily answers and private route isolation passed')
  const guest = await page.evaluate(async () => {
    const g = await import('/guest.js')
    const r = await g.localRequest('/api/start', { mode: 'topic', topic: '判断推理', count: 5 })
    const s = await r.json()
    return { size: s.questions.length, options: s.questions[0].options.length }
  })
  assert.deepEqual(guest, { size: 5, options: 4 })
  const picker = page.locator('input[type=file]').first()
  await page.goto(url + '#home')
  await picker.setInputFiles('data/offline/Shangan.bank')
  await page
    .getByText(bankSize)
    .first()
    .waitFor({ timeout: 90000 })
  const reviewed = await page.evaluate(async () => {
    const g = await import('/guest.js')
    const post = async (path, body) => (await g.localRequest('/api/' + path, body)).json()
    const s = await post('start', { mode: 'review', ids: ['47-515'] })
    const update = await post('update', { id: s.id, pos: 0, choice: 'C', lock: true })
    const final = await post('finish', { id: s.id })
    return {
      image: s.questions[0].stem.includes('data:image/'),
      grade: !!update.question?.answer,
      ended: !!final.ended,
    }
  })
  assert.deepEqual(reviewed, { image: true, grade: true, ended: true })
  console.log('Offline question with embedded image, grading and submission passed')
  if (coverage.byYear.some((r) => r.year === 2027 && r.subject === '行测')) {
    const result = await page.evaluate(async () => {
      const g = await import('/guest.js')
      const post = async (path, body) => (await g.localRequest('/api/' + path, body)).json()
      const papers = (await post('papers')).filter((p) => p.id.startsWith('xc27-'))
      const pictures = new Set()
      let questions = 0
      for (const paper of papers) {
        const s = await post('start', { mode: 'paper', paper: paper.id })
        questions += s.questions.length
        for (const q of s.questions) {
          for (const part of [q.stem, ...q.options, q.material]) {
            for (const [, url] of part.matchAll(/<img src="([^"]+)"/g)) pictures.add(url)
          }
        }
      }
      for (const url of pictures) {
        if (!url.startsWith('data:image/')) throw Error('新题未离线加载')
        const image = new Image()
        image.src = url
        await image.decode()
      }
      return [papers.length, questions, pictures.size]
    })
    assert.deepEqual(result, [6, 727, 103])
    console.log('2027 行测离线读卷和配图解码通过', result)
  }
  await page.context().close()
  staticOnly = true
  blocked = false
  const standalone = await browser.newPage()
  await standalone.goto(url)
  await standalone
    .getByText(/30 道原创题/)
    .first()
    .waitFor({ timeout: 10000 })
  await standalone.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await standalone.context().setOffline(true)
  await standalone.reload()
  await standalone
    .getByRole('button', { name: /开始练习/ })
    .first()
    .click()
  await standalone.waitForSelector('.options button')
  assert.deepEqual(unexpected, [])
  console.log('Static root installation and offline restart without account or API requests passed')
} catch (e) {
  if (!page.isClosed()) console.error((await page.locator('body').innerText()).slice(0, 360))
  throw e
} finally {
  await browser.close()
  server.close()
}
