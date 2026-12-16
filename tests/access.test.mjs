import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'
import { Readable } from 'node:stream'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes } from 'node:crypto'
import { manageAccount, openAccess } from '../lib/access.mjs'
import { snapshot, copyProgress, importProgress } from '../scripts/backup.mjs'

const origin = 'https://study.example.com'
const password = randomBytes(22).toString('base64url')
const headers = {
  host: 'study.example.com',
  origin,
  'x-forwarded-proto': 'https',
  'content-type': 'application/json',
}
const login = (a, name, pass = password) => request(a, '/auth/login', { username: name, password: pass })

async function request(access, path, body, overrides) {
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : [])
  req.url = path
  req.method = body ? 'POST' : 'GET'
  req.headers = { ...headers, ...overrides }
  req.socket = { remoteAddress: '127.0.0.1' }
  const res = {
    headers: {},
    setHeader(k, v) {
      this.headers[k] = v
    },
    writeHead(s, h) {
      this.status = s
      Object.assign(this.headers, h)
    },
    end(data) {
      this.body = JSON.parse(data)
    },
  }
  const identity = await access.authorize(req, res)
  if (res.headers['Set-Cookie']) res.cookie = res.headers['Set-Cookie'].split(';')[0]
  return { ...res, identity }
}

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'shangan-access-'))
  const env = { APP_MODE: 'private', PUBLIC_ORIGIN: origin, STATE_DIR: dir }
  let now = Date.now()
  const access = openAccess(env, () => now)
  t.after(() => {
    access.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return {
    env,
    dir,
    access,
    advance: (ms) => {
      now += ms
    },
  }
}

test('本机模式限制环回 Host，线上配置不完整时拒绝启动', async () => {
  assert.throws(() => openAccess({ APP_MODE: 'public' }))
  assert.throws(() => openAccess({ APP_MODE: 'private' }))
  assert.throws(() => openAccess({ APP_MODE: 'private', PUBLIC_ORIGIN: 'http://public.test' }))
  assert.throws(() => openAccess({ APP_MODE: 'private', PUBLIC_ORIGIN: origin + '/bad' }))
  assert.throws(() => openAccess({ APP_BIND: '0.0.0.0' }))
  const local = openAccess({ STUDY_DB: ':memory:' })
  assert.equal(local.host, '127.0.0.1')
  assert.equal((await request(local, '/api/home')).status, 403)
  const h = { host: '127.0.0.1:4321', origin: undefined, 'x-forwarded-proto': undefined }
  assert.deepEqual((await request(local, '/auth/me', null, h)).body, { private: false, user: null })
  assert.equal((await request(local, '/api/home', null, h)).identity.recordPath, ':memory:')
  assert.equal(
    (await request(local, '/api/home', null, { ...h, origin: 'https://attacker.test' })).status,
    403,
  )
  local.close()
})

test('私有模式只放行登录页，阻止匿名读取题目、图片及伪造跨站请求', async (t) => {
  const { access } = fixture(t)
  for (const url of ['/', '/assets/index-abc.js', '/assets/index-abc.css', '/logo.svg', '/icons/brand.png', '/icons/controls.svg']) {
    assert.equal((await request(access, url)).identity.recordPath, null)
  }
  for (const url of [
    '/api/papers',
    '/api/home',
    '/api/search?q=test',
    '/tarzan-img/1.png',
    '/formula/1.png',
    '/%61pi/home',
    '/data/bank.db',
  ]) {
    assert.equal((await request(access, url)).status, 401)
  }
  assert.equal((await request(access, '/auth/login', {}, { origin: undefined })).status, 403)
  assert.equal((await request(access, '/auth/login', {}, { origin: 'https://attacker.test' })).status, 403)
  assert.equal((await request(access, '/auth/login', {}, { host: 'localhost:4321' })).status, 403)
  assert.equal((await request(access, '/auth/login', {}, { 'x-forwarded-proto': 'http' })).status, 403)
  assert.equal((await request(access, '/auth/login', {}, { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await request(access, '/auth/login', { password: 'x'.repeat(4096) })).status, 400)
  assert.equal((await request(access, '/auth/register', {})).status, 404)
  assert.deepEqual((await request(access, '/auth/me')).body, { private: true, user: null })
})

test('不同账号使用不同学习库，密码与令牌只保存派生值，退出、重置、禁用、撤销和到期均终止会话', async (t) => {
  const { access, env, dir, advance } = fixture(t)
  await assert.rejects(manageAccount('create', 'alice', 'short', env))
  await manageAccount('create', 'Alice', password, env)
  await manageAccount('create', '乙同学', password, env)
  await assert.rejects(manageAccount('create', 'alice', password, env))
  const first = await login(access, 'alice')
  const second = await login(access, '乙同学')
  assert.deepEqual(first.body, { private: true, user: 'alice' })
  assert.match(
    first.headers['Set-Cookie'],
    /^__Host-shangan=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=604800$/,
  )
  const home = (c) => request(access, '/api/home', null, { cookie: c.cookie })
  const a = (await home(first)).identity
  const b = (await home(second)).identity
  assert.notEqual(a.recordPath, b.recordPath)
  assert.equal(a.user, 'alice')
  assert.equal(b.user, '乙同学')
  const auth = new DatabaseSync(join(dir, 'accounts.db'), { readOnly: true })
  const [aHash, bHash] = auth.prepare('SELECT salt,key FROM accounts').all()
  assert.notDeepEqual(aHash.salt, bHash.salt)
  assert.notDeepEqual(aHash.key, bHash.key)
  assert.equal(
    auth.prepare('SELECT count(*) n FROM tokens WHERE digest=?').get(first.cookie.split('=')[1]).n,
    0,
  )
  auth.close()
  const loggedOut = await request(access, '/auth/logout', {}, { cookie: first.cookie })
  assert.match(loggedOut.headers['Set-Cookie'], /Max-Age=0$/)
  assert.equal((await home(first)).status, 401)
  assert.equal((await home(second)).identity.user, '乙同学')
  await manageAccount('revoke', '乙同学', undefined, env)
  assert.equal((await home(second)).status, 401)
  const old = await login(access, 'alice')
  const replacement = randomBytes(24).toString('hex')
  await manageAccount('passwd', 'alice', replacement, env)
  assert.equal((await home(old)).status, 401)
  assert.equal((await login(access, 'alice')).status, 401)
  const changed = await login(access, 'alice', replacement)
  assert.deepEqual((await home(changed)).identity, a)
  await manageAccount('disable', 'alice', undefined, env)
  assert.equal((await home(changed)).status, 401)
  assert.equal((await login(access, 'alice', replacement)).status, 401)
  await manageAccount('enable', 'alice', undefined, env)
  advance(61000)
  const fresh = await login(access, 'alice', replacement)
  assert.equal(fresh.status, 200)
  advance(7 * 86400000)
  assert.equal((await home(fresh)).status, 401)
})

test('登录失败限流并自动解除', async (t) => {
  const { access, advance } = fixture(t)
  for (let i = 0; i < 5; i++) assert.equal((await login(access, 'missing')).status, 401)
  assert.equal((await login(access, 'missing')).status, 429)
  advance(61000)
  assert.equal((await login(access, 'missing')).status, 401)
})

test('备份包含 WAL 中的已提交学习记录，恢复后旧会话失效', async (t) => {
  const { access, env, dir } = fixture(t)
  await manageAccount('create', 'learner', password, env)
  const { cookie } = await login(access, 'learner')
  const { recordPath } = (await request(access, '/api/home', null, { cookie })).identity
  const db = new DatabaseSync(recordPath)
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE progress(n); INSERT INTO progress VALUES(42)')
  const saved = snapshot(dir, join(dir, 'backups'))
  db.exec('UPDATE progress SET n=43')
  db.close()
  const restoredPath = join(saved, 'users', basename(recordPath))
  assert.equal(JSON.parse(readFileSync(join(saved, 'manifest.json'))).files.length, 2)
  const clone = new DatabaseSync(restoredPath, { readOnly: true })
  assert.equal(clone.prepare('SELECT n FROM progress').get().n, 42)
  clone.close()
  const restored = openAccess({ ...env, STATE_DIR: saved })
  assert.equal((await request(restored, '/api/home', null, { cookie })).status, 401)
  const after = await login(restored, 'learner')
  assert.equal(
    (await request(restored, '/api/home', null, { cookie: after.cookie })).identity.recordPath,
    restoredPath,
  )
  restored.close()
})

test('迁移本机进度只接受有效学习库，且拒绝覆盖已有账号记录', async (t) => {
  const { access, env, dir } = fixture(t)
  await manageAccount('create', 'mover', password, env)
  const source = join(dir, 'local.db')
  const saved = join(dir, 'export.db')
  const db = new DatabaseSync(source)
  db.exec(
    'PRAGMA journal_mode=WAL; CREATE TABLE sessions(n); CREATE TABLE stars(n); CREATE TABLE grades(n); CREATE TABLE prefs(n); INSERT INTO prefs VALUES(27)',
  )
  copyProgress(source, saved)
  db.exec('UPDATE prefs SET n=40')
  db.close()
  assert.throws(() => importProgress(dir, 'mover', join(dir, 'accounts.db')))
  const path = importProgress(dir, 'mover', saved)
  assert.throws(() => importProgress(dir, 'mover', saved))
  const { cookie } = await login(access, 'mover')
  assert.equal((await request(access, '/api/home', null, { cookie })).identity.recordPath, path)
  const restored = new DatabaseSync(path, { readOnly: true })
  assert.equal(restored.prepare('SELECT n FROM prefs').get().n, 27)
  restored.close()
})
