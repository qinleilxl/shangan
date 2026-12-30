// Run after node scripts/offline-web.mjs --ipad-only. Exercise the shipped iPad
// bundle with the Web APIs available in each release, sharing one isolated store.
import assert from 'node:assert/strict'
import { open, readFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'

const script = await readFile('iPad/Shangan/Resources/Offline.txt', 'utf8')
assert.doesNotMatch(script, /\(\?<[!=]/, 'WebKit 16.0 cannot parse lookbehind')
const bank = await open('data/offline/Shangan.bank')
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome', headless: true })
try {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  const url = 'https://practice.invalid/ipad-connect'
  const unexpected = []
  await page.route('**/*', (route) => {
    if (route.request().url() === url)
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
    unexpected.push(route.request().url())
    return route.abort()
  })
  await page.exposeFunction('readRange', async (start, length) => {
    assert(start >= 0 && length > 0 && length <= 8388608)
    const { buffer, bytesRead } = await bank.read(Buffer.alloc(length), 0, length, start)
    assert.equal(bytesRead, length)
    return buffer.toString('base64')
  })

  let saved, baseline
  for (const version of ['16.0', '16.4', '17+']) {
    await page.goto(url)
    await page.evaluate((version) => {
      window.shanganNative = true
      window.shanganReadPack = async (start, length) =>
        Uint8Array.from(atob(await window.readRange(start, length)), (c) => c.charCodeAt(0)).buffer
      window.used = { gzip: false, json: false }
      if (version === '16.0') delete window.DecompressionStream
      else {
        window.DecompressionStream = class extends DecompressionStream {
          constructor(format) {
            super(format)
            window.used.gzip = true
          }
        }
      }
      if (version !== '17+') delete Response.json
      else {
        const json = Response.json.bind(Response)
        Response.json = (...args) => {
          window.used.json = true
          return json(...args)
        }
      }
    }, version)
    await page.addScriptTag({ content: script })
    const result = await page.evaluate(async (saved) => {
      const guest = window.shanganGuest
      guest.preferLocal()
      async function request(route, body, status = 200) {
        const response = await guest.localRequest(route, body)
        if (response.status !== status || !response.headers.get('Content-Type')?.includes('application/json'))
          throw Error(route + ' ' + response.status + ' ' + (await response.text()).slice(0, 100))
        return response.json()
      }
      const { offline } = await request('/api/home')
      const topic = '数量关系'
      const region = '重庆'
      const subsets = await request('/api/subsets?' + new URLSearchParams({ topic, region }))
      if (subsets.some(row => row.name === '数学运算') || !subsets.find(row => row.name === '行程问题'))
        throw Error('Missing concrete maths skills')
      const groups = await request('/api/subsets?' + new URLSearchParams({ topic: '资料分析', region }))
      if (!groups.find(row => row.name === '增长')?.skills?.find(item => item.name === '增长量计算'))
        throw Error('Missing nested growth skills')
      const scope = { topic: '资料分析', region: '广西', year: '2026' }
      const [summary] = await request('/api/subsets?' + new URLSearchParams(scope))
      const data = await request('/api/start', { mode: 'topic', ...scope, materialCount: 2 })
      if (summary.totalMaterials !== 3 || summary.total !== 18 || data.questions.length !== 12 ||
          data.questions[0].materialId === data.questions[6].materialId ||
          data.questions.some((q, i) => q.materialId !== data.questions[i < 6 ? 0 : 6].materialId))
        throw Error('Incomplete six-question passage in offline practice')
      const years = { topic: '资料分析', region, year: '2026,2024' }
      const [group] = await request('/api/subsets?' + new URLSearchParams(years))
      const targeted = await request('/api/start', { mode: 'topic', ...years, subtopic: '增长量计算', count: 5 })
      if (group.totalMaterials !== 10 || group.total !== 50 || targeted.questions.length !== 3 ||
          targeted.questions.some(q => !q.material || q.skill !== '增长量计算'))
        throw Error('Incorrect year or subtopic in targeted offline practice')
      const run = await request('/api/start', { mode: 'topic', topic, region, subtopic: '行程问题', count: 5 })
      if (run.questions.length !== 5 || run.questions.some(q => q.skill !== '行程问题'))
        throw Error('Unexpected question in specialist practice')
      const { stages } = await request('/api/method-example?method=growth-threshold')
      const question = '47-515'
      if (!saved) {
        const { id } = await request('/api/start', { mode: 'review', ids: [question] })
        await request('/api/update', { id, pos: 0, choice: 'A', mark: true, lock: true })
        const empty = await request('/api/ink', { id, question, revision: '', strokes: [] })
        if (empty.revision) throw Error('Created an empty ink version')
        const stroke = {
          id: 'p1',
          tool: 'fountainPen',
          area: 'stem',
          width: 3,
          color: '#002244',
          points: [
            [0.1, 0.2, 0.4],
            [0.4, 0.5, 0.6],
          ],
          sensitivity: 0.25,
          tip: 0.75,
        }
        saved = { id, ink: await request('/api/ink', { id, question, revision: '', strokes: [stroke] }) }
      }
      const { id } = saved
      await request('/api/ink', { id, question, revision: '', strokes: [] }, 409)
      const ink = await request('/api/ink?id=' + id + '&question=' + question)
      const exam = await request('/api/session?id=' + id)
      const retry = await request('/api/start', { mode: 'review', ids: [question] })
      await request('/api/update', { id: retry.id, pos: 0, choice: 'B', lock: true })
      const preview = await request('/api/ink-history?' + new URLSearchParams({ question, attempt: retry.id }))
      if (preview.id !== id || preview.reviewAttempts.length !== 1 || preview.reviewAttempts[0].id !== id)
        throw Error('Blank retry appeared in the saved ink list')
      return {
        saved,
        ink,
        offline,
        stages,
        used: window.used,
        answer: exam.answers[question],
        mark: exam.marks[question],
      }
    }, saved)
    saved ??= result.saved
    baseline ??= result.stages
    assert.equal(result.offline?.kind, 'pack')
    assert.ok(result.stages.length)
    assert.deepEqual(result.stages, baseline)
    assert.deepEqual(result.ink, saved.ink)
    assert.equal(result.answer, 'A')
    assert.equal(result.mark, true)
    assert.deepEqual(result.used, { gzip: version !== '16.0', json: version === '17+' })
    assert.deepEqual(unexpected, [])
    console.log('PASS iPad Web API profile', version, result.offline)
  }
} finally {
  await browser.close()
  await bank.close()
}
