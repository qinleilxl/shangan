import { createServer } from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { resolve, extname, dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openAccess } from './lib/access.mjs'
import { openStudy, openBank } from './lib/study.mjs'
import { MAX_INK_BYTES } from './lib/ink.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const dev = process.argv.includes('--dev')
const port = Number(process.env.PORT || 4321)
const bank = join(root, 'data/bank.db')
if (!existsSync(bank)) throw new Error('未找到本地题库，请先运行 npm run setup')
const access = openAccess()
if (dev && access.private) throw new Error('私有部署只允许生产构建')
const source = openBank(bank)
const users = new Map()
function studyFor(recordPath) {
  if (!recordPath) throw Object.assign(new Error('请登录'), { status: 401 })
  if (!users.has(recordPath) && users.size >= 24) {
    const oldest = users.keys().next().value
    users.get(oldest).close()
    users.delete(oldest)
  }
  const study = users.get(recordPath) || openStudy(source, recordPath)
  users.delete(recordPath)
  users.set(recordPath, study)
  return study
}
const vite = dev
  ? await (await import('vite')).createServer({ server: { middlewareMode: true }, appType: 'spa' })
  : null
const mime = {
  '.bmp': 'image/bmp',
  '.jfif': 'image/jpeg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.woff2': 'font/woff2',
}
function file(res, base, rel) {
  const path = resolve(root, base, rel)
  if (!path.startsWith(resolve(root, base) + sep) || !existsSync(path) || !statSync(path).isFile()) {
    res.writeHead(404)
    res.end()
    return
  }
  res.setHeader('Content-Type', mime[extname(path)] || 'application/octet-stream')
  if (!res.hasHeader('Cache-Control'))
    res.setHeader('Cache-Control', path.endsWith('.html') ? 'no-cache' : 'private,max-age=86400')
  createReadStream(path)
    .on('error', () => res.destroy())
    .pipe(res)
}
function json(res, body, code = 200) {
  res.writeHead(code, { 'Content-Type': 'application/json;charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}
const server = createServer(async (req, res) => {
  try {
    const identity = await access.authorize(req, res)
    if (!identity) return
    const host = req.headers.host
    const url = new URL(req.url, 'http://' + host)
    const path = decodeURIComponent(url.pathname)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    if (path.startsWith('/api/')) {
      const p = Object.fromEntries(url.searchParams)
      if (req.method === 'GET') {
        const study = studyFor(identity.recordPath)
        if (path === '/api/home') return json(res, study.home())
        if (path === '/api/method-example') return json(res, await study.methodExample(p.method))
        if (path === '/api/methods') return json(res, study.methods())
        if (path === '/api/papers') return json(res, study.papers)
        if (path === '/api/session') return json(res, study.session(p.id))
        if (path === '/api/ink') return json(res, study.getInk(p))
        if (path === '/api/search') return json(res, study.search(p))
        if (path === '/api/subsets') return json(res, study.subsets(p))
      }
      if (req.method === 'POST' && req.headers['content-type'] === 'application/json') {
        const chunks = []
        const limit = path === '/api/ink' ? MAX_INK_BYTES : 256 * 1024
        let size = 0
        for await (const b of req) {
          size += b.length
          if (size > limit) return json(res, { error: '请求过大' }, 413)
          chunks.push(b)
        }
        let body
        try {
          body = JSON.parse(Buffer.concat(chunks))
        } catch {
          return json(res, { error: '请求格式无效' }, 400)
        }
        if (!body || typeof body !== 'object' || Array.isArray(body))
          return json(res, { error: '请提供有效参数' }, 400)
        const study = studyFor(identity.recordPath)
        if (path === '/api/clock') return json(res, study.clock(body))
        if (path === '/api/abandon') return json(res, study.abandon(body))
        if (path === '/api/start') return json(res, study.start(body))
        if (path === '/api/ink') return json(res, study.saveInk(body))
        if (path === '/api/update') return json(res, study.update(body))
        if (path === '/api/finish') return json(res, study.finish(body.id))
        if (path === '/api/star') return json(res, study.star(body))
        if (path === '/api/prefs') return json(res, study.prefs(body))
      }
      return json(res, { error: '接口不存在' }, 404)
    }
    const img = path.match(/^\/(tarzan-img|formula)\/([\w.-]+\.(?:png|jpg|jpeg|webp|bmp|jfif|gif))$/i)
    if (img && access.private) res.setHeader('Cache-Control', 'private,no-store')
    if (img && img[1] === 'tarzan-img' && !existsSync(join(root, 'data/tarzan-img', img[2])))
      return file(res, 'data/xingce/90-图片/题目图', img[2])
    if (img) return file(res, img[1] === 'formula' ? 'data/xingce/90-图片/公式图' : 'data/tarzan-img', img[2])
    if (vite) return vite.middlewares(req, res)
    file(res, 'dist', path === '/' ? 'index.html' : path.slice(1))
  } catch (e) {
    if (!e.status) console.error(e)
    json(res, { error: e.status ? e.message : '请求失败，请重试' }, e.status || 500)
  }
})
server.listen(port, access.host, () =>
  console.log('上岸手记 · ' + (access.private ? process.env.PUBLIC_ORIGIN : 'http://127.0.0.1:' + port)),
)
function shutdown() {
  server.close(() => {
    for (const s of users.values()) s.close()
    source.bank.close()
    access.close()
  })
  vite?.close()
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
