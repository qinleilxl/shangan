// A disposable local TLS reverse proxy exercises the production authentication boundary.
import { chromium } from '@playwright/test'
import { createServer } from 'node:https'
import { request } from 'node:http'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { manageAccount } from '../lib/access.mjs'

const tmp = mkdtempSync(join(tmpdir(), 'shangan-auth-'))
const key = join(tmp, 'localhost.key')
const cert = join(tmp, 'localhost.crt')
const port = 32000 + Math.floor(Math.random() * 15000)
const pass = randomBytes(24).toString('hex')
execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    key,
    '-out',
    cert,
    '-days',
    '1',
    '-subj',
    '/CN=127.0.0.1',
  ],
  { stdio: 'ignore' },
)
const proxy = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
  const upstream = request(
    {
      hostname: '127.0.0.1',
      port,
      path: req.url,
      method: req.method,
      headers: { ...req.headers, 'x-forwarded-proto': 'https', 'x-real-ip': '127.0.0.1' },
    },
    (r) => {
      res.writeHead(r.statusCode, r.headers)
      r.pipe(res)
    },
  )
  upstream.on('error', () => {
    res.writeHead(502)
    res.end()
  })
  req.pipe(upstream)
})
proxy.listen(0, '127.0.0.1')
await once(proxy, 'listening')
const base = 'https://127.0.0.1:' + proxy.address().port
const env = {
  ...process.env,
  APP_MODE: 'private',
  APP_BIND: '127.0.0.1',
  PORT: String(port),
  PUBLIC_ORIGIN: base,
  STATE_DIR: tmp,
}
let server, browser
try {
  for (const username of ['demoA', 'demoB']) await manageAccount('create', username, pass, env)
  server = spawn(process.execPath, ['server.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => {
      throw new Error('测试服务启动失败')
    }),
  ])
  browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome' })
  const context = await browser.newContext({ ignoreHTTPSErrors: true, locale: 'zh-CN' })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(7000)
  const login = async (name) => {
    await page.getByLabel('账号').fill(name)
    await page.getByLabel('密码').fill(pass)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.locator('.daily').waitFor()
  }
  const logout = async () => {
    await page.getByRole('button', { name: '我的学习' }).click()
    await page.getByRole('button', { name: '退出登录' }).click()
    await page.locator('.login').waitFor()
  }
  const code = async (path) => (await context.request.get(base + path)).status()
  await page.goto(base)
  await page.locator('.login').waitFor()
  assert.equal(await code('/api/papers'), 401)
  assert.equal(await code('/tarzan-img/13af8a80b9c411b.png'), 401)
  await login('demoA')
  assert.equal(await code('/api/papers'), 200)
  assert.equal(await code('/tarzan-img/13af8a80b9c411b.png'), 200)
  const cookie = (await context.cookies())[0]
  assert(cookie.secure && cookie.httpOnly && cookie.sameSite === 'Strict')
  await page.getByRole('button', { name: '开始练习' }).click()
  await page.locator('.question').waitFor()
  const session = new URLSearchParams(page.url().split('?')[1]).get('id')
  assert(session)
  await page.getByRole('button', { name: '退出答题' }).click()
  await page.getByRole('button', { name: '保存并退出' }).click()
  await logout()
  assert.equal(await code('/api/session?id=' + session), 401)
  assert.equal(await code('/tarzan-img/13af8a80b9c411b.png'), 401)
  await login('demoB')
  assert.equal(await code('/api/session?id=' + session), 400)
  await logout()
  await login('demoA')
  assert.equal(await code('/api/session?id=' + session), 200)
  assert.deepEqual(errors, [])
  console.log('本机 HTTPS 登录、题图保护、双账号隔离和会话撤销验证通过')
} finally {
  await browser?.close()
  if (server?.exitCode === null) {
    server.kill()
    await once(server, 'exit')
  }
  proxy.close()
  rmSync(tmp, { recursive: true, force: true })
}
