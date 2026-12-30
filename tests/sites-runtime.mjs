import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { checkMethods } from './methods.mjs'
import { checkInk } from './ink-worker.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import worker from '../sites/shangan/dist/server/index.js'
const base = 'http://127.0.0.1:4399'
const files = new Map()
// Match the owner marker persisted by the original, private deployment.
const ownerKey = createHash('sha256').update('study-v1/local-test').digest('hex')
const pinOwner = () => files.set('private/owner', { data: Buffer.from(ownerKey), etag: 'pinned' })
const bucket = {
  async list({ prefix }) {
    const objects = [...files]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, item]) => ({ key, customMetadata: item.customMetadata }))
    return { objects, truncated: false }
  },
  async get(key, { range } = {}) {
    let item = files.get(key)
    if (!item && /^(bank|media)\/[a-z0-9.-]+$/.test(key)) {
      item = { data: await readFile(new URL('../data/site-seed/' + key, import.meta.url)), etag: key }
    }
    if (!item) return null
    const bytes = range ? item.data.subarray(range.offset, range.offset + range.length) : item.data
    return Object.assign(new Response(bytes), { etag: item.etag, range })
  },
  async put(key, value, { onlyIf, customMetadata } = {}) {
    assert.match(key, /^(private|check)\//)
    const prev = files.get(key)
    if (
      (onlyIf?.etagMatches && onlyIf.etagMatches !== prev?.etag) ||
      (onlyIf?.etagDoesNotMatch === '*' && prev)
    )
      return null
    const result = { data: Buffer.from(value), etag: crypto.randomUUID(), customMetadata }
    files.set(key, result)
    return { etag: result.etag }
  },
  async head(key) {
    return files.get(key)
  },
  async delete(key) {
    files.delete(key)
  },
}
const fetchWorker = (path, init) => worker.fetch(new Request(base + path, init), { BUCKET: bucket })
async function api(path, body, status = 200, id = 'local-test', origin = base) {
  const response = await fetchWorker(path, {
    headers: {
      'content-type': 'application/json',
      origin,
      ...(id ? { 'oai-authenticated-user-id': id } : {}),
    },
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await response.json()
  assert.equal(response.status, status, path + ' ' + data.error)
  return data
}
if (process.argv.includes('--serve')) {
  pinOwner()
  let methodRequests = 0
  const gates = new Map()
  const reads = { wrong: 0, stars: 0, papers: 0 }
  createServer(async (req, res) => {
    try {
      const control = /^\/__test\/(hold|release)-(wrong|start)$/.exec(req.url)
      if (req.method === 'POST' && control) {
        const [, command, key] = control
        if (command === 'hold' && !gates.has(key)) gates.set(key, Promise.withResolvers())
        if (command === 'release') {
          gates.get(key)?.resolve()
          gates.delete(key)
        }
        res.writeHead(200)
        return res.end()
      }
      if (req.url === '/__test/library-requests') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        return res.end(JSON.stringify(reads))
      }
      const path = new URL(req.url, base)
      const list = path.searchParams.get('list')
      if (path.pathname === '/api/search' && list === 'wrong') await gates.get('wrong')?.promise
      if (path.pathname === '/api/start') await gates.get('start')?.promise
      if (path.pathname === '/api/search' && ['wrong', 'stars'].includes(list)) reads[list]++
      if (path.pathname === '/api/papers') reads.papers++
      if (req.url === '/__test/method-requests') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        return res.end(JSON.stringify(methodRequests))
      }
      if (req.url === '/api/methods') methodRequests++
      const buf = []
      for await (const chunk of req) buf.push(chunk)
      const reply = await fetchWorker(req.url, {
        headers: { ...req.headers, 'oai-authenticated-user-id': req.headers['x-test-user'] ?? 'local-test' },
        method: req.method,
        body: buf.length ? Buffer.concat(buf) : undefined,
      })
      res.writeHead(reply.status, Object.fromEntries(reply.headers))
      res.end(Buffer.from(await reply.arrayBuffer()))
    } catch (err) {
      console.error(err)
      res.writeHead(500)
      res.end()
    }
  }).listen(4399, '127.0.0.1', () => console.log('Worker preview with disposable progress', base))
} else {
  const coverage = JSON.parse(await readFile(new URL('../data/coverage.json', import.meta.url), 'utf8'))
  assert.equal((await fetchWorker('/')).status, 200)
  assert.deepEqual(await api('/auth/me', null, 200, ''), { private: false, user: null, cloud: false })
  await api('/api/home', null, 401, '')
  await api('/api/papers', null, 401, '')
  await api('/api/start', { mode: 'daily' }, 401, '')
  assert.equal((await fetchWorker('/tarzan-img/example.jpg')).status, 404)
  assert.equal((await fetchWorker('/library/catalogue')).status, 200)
  const guestQuestion = await api('/library/questions?id=8085346-13192164', null, 200, '')
  assert.equal(guestQuestion[0].id, '8085346-13192164')
  const connection = await fetchWorker('/ipad-connect')
  assert.equal(connection.status, 200)
  assert.match(await connection.text(), /guest.js/)
  await api('/api/import', { stars: [], prefs: {} }, 401, '')
  await api('/api/import', { stars: [], prefs: {} }, 401, 'unrelated')
  assert.equal((await api('/api/home', null, 200, 'first-visitor')).total, 0)
  assert.equal(files.size, 0, 'A missing owner marker must never be claimed by a visitor')
  pinOwner()
  for (const uid of ['local-test', 'unrelated']) {
    const auth = await api('/auth/me', null, 200, uid)
    assert.deepEqual(Object.keys(auth).sort(), ['account', 'cloud', 'private', 'user'])
    const connect = await fetchWorker('/ipad-connect', { headers: { 'oai-authenticated-user-id': uid } })
    assert.equal(connect.status, 200)
    assert.match(await connect.text(), /正在打开学习空间/)
    await api('/source.zip', null, 404, uid)
  }
  console.log('Public entry, sign-in, missing owner marker and iPad connection verified')
  await api('/_verify', {}, 401, '')
  await api('/_import/ready', null, 401, '')
  await api('/api/prefs', { goal: 80 }, 403, 'local-test', 'https://other.invalid')
  await api('/api/start', { mode: 'review', ids: ['8085346-13192164'] })
  const home = await api('/api/home')
  assert.equal(home.total, 0)
  assert.equal(home.recent.length, 1)
  assert.equal((await api('/api/papers')).length, coverage.papers)
  const student = (path, body = null, status = 200) => api(path, body, status, 'unrelated')
  const fresh = await student('/api/home')
  assert.equal(fresh.total, 0)
  assert.deepEqual([fresh.recent, fresh.stars, fresh.wrong], [[], [], []])
  assert.equal((await student('/api/papers')).length, coverage.papers)
  await student('/api/session?id=' + home.recent[0].id, null, 400)
  await student('/api/update', { id: home.recent[0].id, pos: 0, choice: 'A' }, 400)
  const question = '8085346-13192164'
  const practice = await student('/api/start', { mode: 'review', ids: [question] })
  await student('/api/update', { id: practice.id, pos: 0, choice: 'B', lock: true })
  await student('/api/star', { id: question, enabled: true })
  await student('/api/prefs', { goal: 97 })
  const resumed = await student('/api/session?id=' + practice.id)
  assert.equal(resumed.answers[question], 'B')
  assert.deepEqual(resumed.stars, [question])
  assert.equal((await student('/api/home')).goal, 97)
  await api('/api/session?id=' + practice.id, null, 400)
  await api('/api/finish', { id: practice.id }, 400)
  const ownerHome = await api('/api/home')
  assert.equal(ownerHome.total, home.total)
  assert.equal(ownerHome.goal, home.goal)
  assert.deepEqual(ownerHome.stars, home.stars)
  assert.equal((await api('/api/home', null, 200, 'third-user')).total, 0)
  assert.equal(files.get('private/owner').data.toString(), ownerKey)
  console.log('Separate account histories, resume, bookmarks, settings and cross-account denials verified')
  for (const s of home.recent) assert.equal((await api('/api/session?id=' + s.id)).questions.length, s.count)
  console.log(
    `Synthetic owner session, ${coverage.papers} papers, unauthorized access and cross-origin writes checked`,
  )
  const scope = { topic: '判断推理', region: '浙江', year: 2017 }
  const counts = await api('/api/subsets?' + new URLSearchParams(scope))
  const topicRun = await api('/api/start', { mode: 'topic', count: 50, ...scope })
  assert.equal(counts[0].total, 41)
  assert.equal(topicRun.questions.length, 41)
  const content = (q) => JSON.stringify([q.stem, q.options, q.material])
  assert.equal(new Set(topicRun.questions.map(content)).size, 41)
  const originals = (await api('/api/papers')).filter(
    (p) => p.region === scope.region && p.year === scope.year && p.subject === '行测' && /[AB]卷/.test(p.title),
  )
  assert.equal(originals.length, 2)
  for (const p of originals) {
    const run = await api('/api/start', { mode: 'paper', paper: p.id })
    assert.equal(run.questions.length, p.count)
    assert.deepEqual(run.questions.map((q) => q.num), Array.from({ length: p.count }, (_, i) => i + 1))
  }
  console.log('Topic catalogue and draws use unique questions, both original Zhejiang papers keep their questions')
  const materialScope = { topic: '资料分析', region: '广西', year: '2026' }
  const [summary] = await api('/api/subsets?' + new URLSearchParams(materialScope))
  assert.deepEqual([summary.totalMaterials, summary.total], [3, 18])
  const materials = await api('/api/start', { mode: 'topic', ...materialScope, materialCount: 2 })
  assert.equal(materials.questions.length, 12)
  for (const start of [0, 6]) {
    const first = materials.questions[start]
    assert(materials.questions.slice(start, start + 6).every((q, i) =>
      q.paper === first.paper && q.material === first.material && q.num === first.num + i))
  }
  const multiScope = { topic: '资料分析', region: '重庆', year: '2026,2024' }
  const multi = await api('/api/subsets?' + new URLSearchParams(multiScope))
  assert.deepEqual([multi[0].totalMaterials, multi[0].total], [10, 50])
  assert.equal(multi.find(g => g.name === '增长').skills.find(s => s.name === '增长量计算').count, 3)
  const targeted = await api('/api/start', { mode: 'topic', ...multiScope, subtopic: '增长量计算', count: 5 })
  assert.equal(targeted.questions.length, 3)
  assert(targeted.questions.every(q => q.material && q.skill === '增长量计算'))
  const recentScope = { topic: '资料分析', region: '重庆', year: '近五年' }
  const recent = await api('/api/subsets?' + new URLSearchParams(recentScope))
  assert.equal(recent[0].totalMaterials, 28)
  const { id, ids, questions, deadline } = await api('/api/start', {
    mode: 'paper',
    paper: '7525984',
    minutes: 120,
  })
  assert.equal(questions.length, 120)
  assert(questions.every((q) => !('answer' in q) && !('analysis' in q) && !('guide' in q)))
  const update = (pos, choice, base = '', status = 200) =>
    api('/api/update', { id, pos, choice, base, mark: true }, status)
  await Promise.all([
    update(0, 'A'),
    update(1, 'B'),
    api('/api/star', { id: ids[0], enabled: true }),
    api('/api/prefs', { goal: 35 }),
  ])
  await update(0, 'D', '', 409)
  const restored = await api('/api/session?id=' + id)
  assert.equal(restored.answers[ids[0]], 'A')
  assert.equal(restored.answers[ids[1]], 'B')
  assert(restored.marks[ids[0]] && restored.marks[ids[1]])
  assert.equal(restored.deadline, deadline)
  assert.equal((await api('/api/home')).goal, 35)
  assert.deepEqual((await api('/api/home')).stars, [ids[0]])
  await Promise.all([api('/api/finish', { id }), api('/api/finish', { id })])
  assert.equal((await api('/api/home')).total, 2)
  console.log('CAS replays, 409 conflict, timer, stars, preferences and idempotent finish checked')
  const daily = await api('/api/start', { mode: 'daily' })
  assert.equal((await api('/api/start', { mode: 'daily' })).id, daily.id)
  const essay = (await api('/api/papers')).find(
    (p) => p.region === '重庆' && p.year === 2026 && p.subject === '申论',
  )
  const session = await api('/api/start', { mode: 'paper', paper: essay.id })
  await api('/api/update', { id: session.id, pos: 0, choice: '申论跨设备测试', base: '' })
  assert.equal((await api('/api/session?id=' + session.id)).answers[session.ids[0]], '申论跨设备测试')
  const search = await api('/api/search?q=' + encodeURIComponent('成渝'))
  assert(search.count > 0)
  console.log('Daily resumption, essay text and nationwide search checked')
  const timed = await api('/api/start', { mode: 'review', ids: ['8085346-13192164'], minutes: 10 })
  assert(!('guide' in timed.questions[0]))
  const submitted = await api('/api/update', { id: timed.id, pos: 0, choice: 'B', lock: true })
  assert.equal(submitted.question, null)
  const before = await api('/api/session?id=' + timed.id)
  assert(!('guide' in before.questions[0]))
  const graded = await api('/api/finish', { id: timed.id })
  assert.match(graded.questions[0].guide.mistake, /缺了不行/)
  assert.equal(graded.questions[0].guide.conditional, true)
  const replayed = await api('/api/session?id=' + timed.id)
  assert.deepEqual(replayed.questions[0].guide, graded.questions[0].guide)
  console.log('Timed exam holds all notes until grading, review preserves contextual feedback')
  await checkInk(api, fetchWorker, files)
  await student('/api/methods')
  await student('/api/method-example?method=g20')
  await api('/api/method-example?method=unknown', null, 404)
  await checkMethods(
    await api('/api/methods'),
    (method, extra) => api('/api/start', { mode: 'method', method, ...extra }),
    (body) => api('/api/update', body),
    (id) => api('/api/session?id=' + id),
    (method) => api('/api/method-example?method=' + method),
  )
  console.log('All three numbered method lists, every question, gated explanations and resume verified')
}
