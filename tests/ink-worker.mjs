import { strict as assert } from 'node:assert'

// Uses the runtime fixture's isolated in-memory R2 binding, never the live bucket.
export async function checkInk(api, fetchWorker, files) {
  const question = '8085346-13192164'
  const session = await api('/api/start', { mode: 'review', ids: [question] })
  const id = session.id
  const url = '/api/ink?' + new URLSearchParams({ id, question })
  const wrong = '/api/ink?' + new URLSearchParams({ id, question: '7525984-16070296' })
  const ink = {
    id,
    question,
    revision: '',
    strokes: [
      {
        id: 'pen-01',
        color: '#1d59f0',
        tool: 'pen',
        area: 'stem',
        width: 2,
        points: [
          [0, 1, 0.5],
          [0.55, 0.36, 0.8],
        ],
      },
    ],
  }
  const progressPath = [...files.keys()].find((k) => k.endsWith('.json.gz'))
  const progressETag = files.get(progressPath).etag
  await api(url, null, 401, '')
  await api(url, null, 404, 'unrelated')
  await api(wrong, null, 404)
  await api('/api/ink', { ...ink, question: '7525984-16070296' }, 404)
  await api('/api/ink', { ...ink, revision: '*' }, 400)
  await api('/api/ink', { ...ink, question: '../../evil' }, 400)
  await api('/api/ink', { ...ink, strokes: [{ ...ink.strokes[0], width: 0 }] }, 400)
  assert.deepEqual(await api(url), { revision: '', strokes: [] })
  assert.deepEqual(await api('/api/ink', { ...ink, strokes: [] }), { revision: '', strokes: [] })
  assert(![...files.keys()].some(key => key.endsWith('/ink/' + id + '/' + question + '.json')))
  const first = await api('/api/ink', ink)
  assert(first.revision)
  await api('/api/ink', { ...ink, strokes: [] }, 409)
  await api(url, null, 404, 'unrelated')
  await api('/api/ink', { ...ink, revision: first.revision, strokes: [] }, 404, 'unrelated')
  const other = await api('/api/start', { mode: 'review', ids: [question] }, 200, 'unrelated')
  const otherUrl = '/api/ink?' + new URLSearchParams({ id: other.id, question })
  const draft = await api('/api/ink', { ...ink, id: other.id }, 200, 'unrelated')
  assert.deepEqual(await api(otherUrl, null, 200, 'unrelated'), draft)
  await api(otherUrl, null, 404)
  assert.deepEqual(await api(url), first)
  await api('/api/ink', ink, 409)
  const write = (body) =>
    fetchWorker('/api/ink', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'oai-authenticated-user-id': 'local-test' },
      body: JSON.stringify(body),
    })
  const changes = await Promise.all(
    ['marker', 'pen'].map((tool) =>
      write({ ...ink, revision: first.revision, strokes: [{ ...ink.strokes[0], tool }] }),
    ),
  )
  assert.deepEqual(changes.map((r) => r.status).sort(), [200, 409])
  const winner = await changes.find((r) => r.ok).json()
  assert.deepEqual(await api(url), winner)
  assert.equal(files.get(progressPath).etag, progressETag)
  const grading = await api('/api/finish', { id })
  assert(!JSON.stringify(grading).includes('pen-01'))
  const large = {
    ...ink,
    revision: winner.revision,
    strokes: [{ ...ink.strokes[0], area: 'paper', points: new Array(55000).fill([0.23456, 0.54879, 0.3]) }],
  }
  assert(JSON.stringify(large).length > 1024 * 1024)
  const after = await api('/api/ink', large)
  assert.equal((await api(url)).strokes[0].points.length, 55000)
  const over = await write({
    ...ink,
    revision: after.revision,
    strokes: [{ ...ink.strokes[0], points: new Array(110000).fill([0.23456, 0.54879, 0.3]) }],
  })
  assert.equal(over.status, 413)
  const cleared = await api('/api/ink', { ...ink, revision: after.revision, strokes: [] })
  assert(cleared.revision && after.revision !== cleared.revision)
  assert.deepEqual(await api(url), cleared)
  const pageStroke = {
    ...ink.strokes[0],
    id: 'sheet-1',
    tool: 'brush',
    tip: 0.75,
    sensitivity: 0.25,
    area: 'page',
    aspect: 0.75,
    pattern: 'dashed',
  }
  const mixed = await api('/api/ink', {
    ...ink,
    revision: cleared.revision,
    strokes: [...ink.strokes, pageStroke],
  })
  assert.deepEqual((await api(url)).strokes, [...ink.strokes, pageStroke])
  await api(
    '/api/ink',
    { ...ink, revision: mixed.revision, strokes: [{ ...pageStroke, pattern: 'other' }] },
    400,
  )
  await api('/api/ink', ink, 409)
  const second = await api('/api/start', { mode: 'review', ids: [question] })
  assert.deepEqual(await api('/api/ink?' + new URLSearchParams({ id: second.id, question })), {
    revision: '',
    strokes: [],
  })
  // A drawing alone is meaningful progress. The web should never need to
  // download those strokes to keep an otherwise blank, paused timed exam.
  const timed = await api('/api/start', { mode: 'review', ids: [question], timing: 'daily', minutes: 10 })
  const clock = (action, seq, leaving = false) =>
    api('/api/clock', { id: timed.id, clockId: 'ipad', action, seq, leaving })
  await clock('resume', 1)
  const drawing = await api('/api/ink', { ...ink, id: timed.id })
  await clock('pause', 2, true)
  const summary = (await api('/api/home')).recent.find((r) => r.id === timed.id)
  assert(summary.hasInk && !summary.deadline && !summary.answered)
  assert.equal((await api('/api/session?id=' + timed.id)).hasInk, true)
  // Existing pre-upgrade drawings have no custom metadata.
  const key = [...files.keys()].find((k) => k.endsWith('/ink/' + timed.id + '/' + question + '.json'))
  delete files.get(key).customMetadata
  assert((await api('/api/home')).recent.some((r) => r.id === timed.id))
  await api('/api/ink', { ...ink, id: timed.id, revision: drawing.revision, strokes: [] })
  await clock('pause', 3, true)
  assert(!(await api('/api/home')).recent.some((r) => r.id === timed.id))
  await api('/api/session?id=' + timed.id, null, 400)
  const signedIn = (path, body, status = 200) => api(path, body, status, 'history-test')
  const originalWrong = await signedIn('/api/start', { mode: 'review', ids: [question] })
  await signedIn('/api/update', { id: originalWrong.id, pos: 0, choice: 'B', lock: true })
  const inspect = '/api/wrong-review?question=' + question
  const history = '/api/ink-history?question=' + question + '&attempt='
  const noInk = await signedIn(inspect)
  assert.equal(noInk.reviewAttempt.id, originalWrong.id)
  assert.equal(noInk.answers[question], 'B')
  assert.deepEqual(noInk.reviewAttempts, [])
  assert.match((await signedIn(history + originalWrong.id, null, 400)).error, /还没有保存的笔迹/)
  await signedIn('/api/ink', { ...ink, id: originalWrong.id })
  const retry = await signedIn('/api/start', { mode: 'wrong' })
  const readInk = (id) => signedIn('/api/ink?' + new URLSearchParams({ id, question }))
  assert.deepEqual((await readInk(retry.id)).strokes, [])
  await signedIn(history + retry.id, null, 400)
  await signedIn('/api/update', { id: retry.id, pos: 0, choice: 'C' })
  await signedIn('/api/finish', { id: retry.id })
  assert.equal((await signedIn(inspect)).id, originalWrong.id)
  const fallback = await signedIn(history + retry.id)
  assert.equal(fallback.id, originalWrong.id)
  assert.deepEqual(fallback.reviewAttempts.map(item => item.id), [originalWrong.id])
  const drawn = await signedIn('/api/ink', { ...ink, id: retry.id, strokes: [pageStroke] })
  const beforeReview = await signedIn('/api/home')
  const selected = await signedIn(inspect)
  assert.equal(selected.id, retry.id)
  assert.equal(selected.reviewAttempts.length, 2)
  assert.equal((await signedIn(history + originalWrong.id)).answers[question], 'B')
  assert.equal((await signedIn(history + retry.id)).answers[question], 'C')
  assert.deepEqual((await readInk(originalWrong.id)).strokes, ink.strokes)
  assert.deepEqual((await readInk(retry.id)).strokes, [pageStroke])
  const records = (home) => home.recent.map(({serverNow, ...session}) => session)
  assert.deepEqual(records(await signedIn('/api/home')), records(beforeReview))
  await api(history + originalWrong.id, null, 400, 'unrelated')
  await api(history + originalWrong.id, null, 401, '')
  const final = await signedIn('/api/start', { mode: 'wrong' })
  await signedIn('/api/update', { id: final.id, pos: 0, lock: true, choice: 'A' })
  await signedIn(inspect, null, 400)
  assert.equal((await signedIn(history + originalWrong.id)).reviewAttempts.length, 2)
  await signedIn('/api/ink', { ...ink, id: retry.id, revision: drawn.revision, strokes: [] })
  const afterClear = await signedIn(history + final.id)
  assert.equal(afterClear.id, originalWrong.id)
  assert.deepEqual(afterClear.reviewAttempts.map(item => item.id), [originalWrong.id])
  assert.equal((await signedIn('/api/home')).recent.length, 3)
  console.log('Wrong-book inspection and retries preserve historical ink and isolate accounts')
  console.log(
    'Ink scoped per session/question, independent snapshot, concurrent writes, size limits and review checked',
  )
}
