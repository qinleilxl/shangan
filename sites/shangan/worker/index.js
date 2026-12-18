import { importGuest } from './import.js'
import { studyAction } from './actions.js'
import { createStudy, requireThat } from './study.js'
import { methodCatalogue, methodExample } from './methods.mjs'
import { openBank } from './bank.js'
import { serveMedia } from './media.js'
import { userPath, transact } from './progress.js'
import { hasInk, inkRequest } from './ink-store.js'
const assets = __ASSETS__
const json = (value, status = 200) =>
  Response.json(value, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
  })
function asset(item) {
  const [mime, body, binary] = item
  const data = binary ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0)) : body
  return new Response(data, {
    headers: {
      'Content-Type': mime,
      'Cache-Control': mime.startsWith('image/') ? 'private, max-age=86400' : 'private, no-cache',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}
async function dispatch(request, env) {
  const bucket = env.BUCKET
  const url = new URL(request.url)
  const path = url.pathname
  const method = request.method
  const uid = request.headers.get('oai-authenticated-user-id')
  if (method === 'GET' && Object.hasOwn(assets, path))
    return asset(assets[path])
  if (!['GET', 'POST'].includes(method)) return json({ error: '不支持此请求方式' }, 405)
  if (
    method === 'POST' &&
    (!request.headers.get('content-type')?.startsWith('application/json') ||
      (request.headers.get('origin') && request.headers.get('origin') !== url.origin) ||
      request.headers.get('sec-fetch-site') === 'cross-site')
  )
    return json({ error: '需要同源请求' }, 403)
  if (method === 'GET' && path === '/ipad-connect') {
    return new Response(
      '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>上岸手记</title><script type="module" src="/guest.js"></script></head><body style="background:#fff8e9;color:#20334f;font:17px system-ui;text-align:center;padding:20vh 18px"><img src="/icons/loading.png" width="80" height="80" alt=""><p role="status">正在打开学习空间…</p><a href="/signin-with-chatgpt?return_to=%2Fipad-connect">使用 ChatGPT 登录</a></body></html>',
      {
        headers: {
          'Content-Type': 'text/html;charset=utf-8',
          'Cache-Control': 'private, no-store',
          'Referrer-Policy': 'no-referrer',
        },
      },
    )
  }
  if (method === 'GET' && /^\/(tarzan-img|formula)\//.test(path)) return serveMedia(bucket, path)
  // Anonymous reads contain catalogue information, never a visitor's study state.
  if (method === 'GET' && path === '/library/catalogue') {
    const index = await bucket.get('bank/index.gz')
    if (!index) return json({ error: '题库目录暂不可用' }, 503)
    return new Response(index.body, {
      encodeBody: 'manual',
      headers: {
        'Content-Type': 'application/json',
        'Content-Encoding': 'gzip',
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  }
  if (method === 'GET' && path === '/library/questions') {
    const ids = url.searchParams.getAll('id')
    requireThat(ids.length && ids.length <= 150, '题目数量不正确')
    const source = await openBank(bucket)
    requireThat(
      ids.every((id) => source.byId.has(id)),
      '找不到题目',
    )
    await source.prefetch(ids)
    return json(ids.map((id) => source.getQ(id)))
  }
  if (method === 'GET' && path === '/library/search') {
    const term = url.searchParams.get('q')?.trim()
    requireThat(term && term.length <= 80, '请输入查询内容')
    return json(await (await openBank(bucket)).search(term))
  }
  if (!uid) {
    if (method === 'GET' && path === '/auth/me') return json({ private: false, user: null, cloud: false })
    return json({ error: '请登录后访问云端记录。' }, 401)
  }
  const record = await userPath(uid)
  const account = record.slice('private/users/'.length, -'.json.gz'.length)
  const expected = request.headers.get('X-Study-Account')
  if ((expected || path === '/api/import') && expected !== account)
    return json({ error: '账号已切换，请重新打开学习空间。' }, 401)
  if (method === 'GET' && path === '/auth/me')
    return json({
      private: true,
      user: '我的学习',
      cloud: true,
      account,
    })
  if (!path.startsWith('/api/')) return json({ error: '页面不存在' }, 404)
  const q = Object.fromEntries(url.searchParams)
  if (path === '/api/ink') return json(await inkRequest(request, bucket, record, q))
  const source = await openBank(bucket)
  if (path === '/api/method-example' && method === 'GET') return json(await methodExample(source, q.method))
  if (path === '/api/methods' && method === 'GET') return json(methodCatalogue(source))
  if (path === '/api/papers' && method === 'GET') return json(source.papers)
  let body = {}
  if (method === 'POST') {
    const raw = await request.text()
    requireThat(raw.length <= (path === '/api/import' ? 4194304 : 262144), '内容过长')
    try {
      body = JSON.parse(raw)
    } catch {
      throw Object.assign(new Error('提交内容不是有效的 JSON'), { status: 400 })
    }
    requireThat(body && typeof body === 'object' && !Array.isArray(body), '请提供有效的答题参数')
  }
  const result = await transact(bucket, record, async (state, change) => {
    if (method === 'POST' && path === '/api/import') return importGuest(source, state, change, body)
    const s = createStudy(source, state, change, Date.now, (id, question) => hasInk(bucket, record, id, question))
    return studyAction(s, method, path, q, body)
  })
  return json(result)
}
export default {
  async fetch(req, env) {
    try {
      return await dispatch(req, env)
    } catch (e) {
      const status = Number(e.status)
      if ([400, 401, 403, 404, 409, 413, 503].includes(status)) return json({ error: e.message }, status)
      console.error('study-request-failed', e.name, e.stack?.split('\n').slice(1, 3))
      return json({ error: '学习空间暂时无法同步，请重试。' }, 500)
    }
  },
}
