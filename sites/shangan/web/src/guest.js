// Used by the web UI and the native app's persistent WKWebView. Guest answers
// and ink stay in IndexedDB. Only the explicit merge action uploads them.
import { sourceForDevice, bankInfo, localImages, localOnly, preferLocal, installPack, hasPack } from './offline.js'
import { isPractice } from './practice.js'
export { preferLocal, installPack, hasPack }
import { createStudy } from '../../worker/study.js'
import { studyAction } from '../../worker/actions.js'
import { methodCatalogue, methodExample } from '../../worker/methods.mjs'
import { checkInkTarget, requireInkQuestion, requireInkWrite, validateInk } from '../../worker/ink.mjs'

const empty = () => ({ version: 1, sessions: {}, grades: [], stars: [], prefs: {} })
const locked = (fn) => navigator.locks.request('shangan-guest', fn)
let opening
function database() {
  if (!opening)
    opening = new Promise((resolve, reject) => {
      const req = indexedDB.open('shangan-guest', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('records')
      req.onerror = () => {
        opening = null
        reject(req.error)
      }
      req.onsuccess = () => resolve(req.result)
    })
  return opening
}

async function run(write, operation) {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('records', write ? 'readwrite' : 'readonly')
    const req = operation(tx.objectStore('records'))
    tx.oncomplete = () => resolve(req.result)
    tx.onabort = () => reject(new Error('本机存储失败，请检查剩余空间。'))
  })
}
const read = (key) => run(false, (s) => s.get(key))
const write = (key, value) => run(true, (s) => s.put(value, key))
const inkKeys = (id) =>
  run(false, (s) => s.getAllKeys(IDBKeyRange.bound('ink/' + id + '/', 'ink/' + id + '/\uffff')))
const hasInk = async (id, question) => {
  if (question) return !!(await read('ink/' + id + '/' + question))?.strokes.length
  for (const key of await inkKeys(id)) if ((await read(key))?.strokes.length) return true
  return false
}

async function ink(state, params, body) {
  const input = body ?? params
  checkInkTarget(input)
  const { id, question } = input
  requireInkQuestion(state.sessions[id], question)
  const key = 'ink/' + id + '/' + question
  const previous = (await read(key)) ?? { revision: '', strokes: [] }
  if (!body) return previous
  validateInk(body)
  requireInkWrite(previous.revision === body.revision)
  if (!body.revision && !body.strokes.length) return previous
  const next = { revision: crypto.randomUUID(), strokes: body.strokes }
  await write(key, next)
  return next
}

let bank
async function dispatch(route, body) {
  const url = new URL(route, 'https://local.invalid')
  const q = Object.fromEntries(url.searchParams)
  const path = url.pathname
  if (path === '/api/ink') return ink((await read('progress')) ?? empty(), q, body)
  if (bank?.kind === 'online' && localOnly()) bank = undefined
  bank ??= await sourceForDevice()
  if (path === '/api/papers') return bank.papers
  if (path === '/api/methods') return methodCatalogue(bank)
  if (path === '/api/method-example') return localImages(bank, await methodExample(bank, q.method))
  const state = (await read('progress')) ?? empty()
  let changed = false
  const study = createStudy(
    bank,
    state,
    () => {
      changed = true
    },
    Date.now,
    hasInk,
  )
  const result = await studyAction(study, body ? 'POST' : 'GET', path, q, body)
  if (changed) {
    const removed = body?.replaceId ?? body?.id
    const keys = removed && !state.sessions[removed] ? await inkKeys(removed) : []
    await run(true, (store) => {
      for (const key of keys) store.delete(key)
      return store.put(state, 'progress')
    })
  }
  if (path === '/api/home' || path === '/api/prefs') {
    result.offline = bankInfo(bank)
    if (bank.kind === 'online') result.localBank = await hasPack().catch(() => false)
  }
  if (['/api/start', '/api/session', '/api/wrong-review', '/api/ink-history', '/api/finish', '/api/update', '/api/search'].includes(path)) {
    return localImages(bank, result)
  }
  return result
}

export async function localRequest(route, body) {
  try {
    return Response.json(
      await locked(async () => {
        try {
          return await dispatch(route, body)
        } catch (error) {
          if (!error?.libraryUnavailable || bank?.kind !== 'online') throw error
          // No changes have been persisted when reading a question fails. Retry locally
          // without changing the identity or redirecting a signed-in write.
          preferLocal()
          bank = undefined
          return dispatch(route, body)
        }
      }),
    )
  } catch (err) {
    return Response.json({ error: err.message || '请检查本机存储和网络。' }, { status: err.status || 500 })
  }
}

const localOnlySession = (session) => session.ids.some(isPractice)
export async function pending() {
  const state = await read('progress')
  return (
    !!state &&
    !!(
      Object.values(state.sessions).some((s) => !localOnlySession(s)) ||
      state.stars.some((id) => !isPractice(id)) ||
      Object.keys(state.prefs).length
    )
  )
}

async function upload(account, route, body) {
  const response = await fetch(route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Study-Account': account },
    body: JSON.stringify(body),
    redirect: 'error',
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || '合并失败，请稍后重试。')
  return data
}

// Hold the same lock as edits through the last acknowledgement. On any
// failure keep the entire guest copy. The server deduplicates retries.
export function merge(account) {
  if (!account) throw new Error('请重新登录。')
  return locked(async () => {
    const state = await read('progress')
    if (!state) return
    const retained = empty()
    retained.stars = state.stars.filter(isPractice)
    const uploadedKeys = []
    for (const session of Object.values(state.sessions)) {
      if (localOnlySession(session)) {
        retained.sessions[session.id] = session
        retained.grades.push(...state.grades.filter((g) => g.session === session.id))
        continue
      }
      const grades = state.grades.filter((g) => g.session === session.id)
      const { id } = await upload(account, '/api/import', { session, grades })
      for (const key of await inkKeys(session.id)) {
        uploadedKeys.push(key)
        const { strokes } = await read(key)
        if (strokes.length)
          await upload(account, '/api/ink', {
            id,
            question: key.split('/')[2],
            strokes,
            revision: '',
            importing: true,
          })
      }
    }
    await upload(account, '/api/import', {
      prefs: state.prefs,
      stars: state.stars.filter((id) => !isPractice(id)),
    })
    await run(true, (store) => {
      for (const key of uploadedKeys) store.delete(key)
      return store.put(retained, 'progress')
    })
  })
}

// The native bridge calls functions in this page without exporting cookies.
if (location.pathname === '/ipad-connect' || window.shanganNative)
  window.shanganGuest = { localRequest, pending, merge, preferLocal }
