import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const WEEK = 7 * 24 * 3600
const COOKIE = '__Host-shangan'
const KDF = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }
const derive = promisify(scrypt)
const hashToken = (token) => createHash('sha256').update(token).digest('hex')
const normalize = (name) => (typeof name === 'string' ? name.normalize('NFKC').trim().toLowerCase() : '')
const validName = (name) => /^[a-z0-9_\-.\p{Script=Han}]{2,40}$/u.test(name)
const validPassword = (pass) =>
  typeof pass === 'string' && [...pass].length >= 12 && pass.length <= 256 && !/[\0\r\n]/.test(pass)
const cookie = (token, seconds) =>
  `${COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${seconds}`
const readToken = (req) =>
  req.headers.cookie?.match(/(?:^|;\s*)__Host-shangan=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1]
const publicPath = (path) =>
  /^\/(?:index\.html|logo\.svg|favicon\.ico|avatar\.svg|chongqing\.webp|icons\/(?:[a-z]+\.png|controls\.svg)|assets\/[\w.-]+)?$/.test(path)
export const statePath = (env = process.env) => resolve(env.STATE_DIR || join(ROOT, 'state'))

function openAccounts(dir) {
  mkdirSync(join(dir, 'users'), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(dir, 'accounts.db'))
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS accounts(
      id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, salt BLOB NOT NULL,
      key BLOB NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, version INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS tokens(
      digest TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id),
      expires INTEGER NOT NULL, version INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS token_owner ON tokens(owner);
    CREATE INDEX IF NOT EXISTS token_expiry ON tokens(expires);
  `)
  return db
}

// Administrative commands are deliberately unavailable over HTTP.
export async function manageAccount(action, username, password, env = process.env) {
  const name = normalize(username)
  if (!validName(name)) throw new Error('账号需使用 2 至 40 个汉字、英文字母、数字、点、横线或下划线')
  if (!['create', 'passwd', 'revoke', 'disable', 'enable'].includes(action)) throw new Error('未知的账号操作')
  const needsPassword = action === 'create' || action === 'passwd'
  if (needsPassword && !validPassword(password))
    throw new Error('请使用 12 至 256 位密码，不能包含换行或空字符')
  const salt = randomBytes(16)
  const key = needsPassword ? await derive(password, salt, 32, KDF) : null
  const db = openAccounts(statePath(env))
  try {
    db.exec('BEGIN IMMEDIATE')
    const account = db.prepare('SELECT id FROM accounts WHERE name=?').get(name)
    if (action === 'create') {
      if (account) throw new Error('该账号已存在')
      db.prepare('INSERT INTO accounts(id,name,salt,key) VALUES(?,?,?,?)').run(randomUUID(), name, salt, key)
    } else {
      if (!account) throw new Error('账号不存在')
      if (action === 'passwd')
        db.prepare('UPDATE accounts SET salt=?,key=? WHERE id=?').run(salt, key, account.id)
      if (['enable', 'disable'].includes(action))
        db.prepare('UPDATE accounts SET enabled=? WHERE id=?').run(Number(action === 'enable'), account.id)
      db.prepare('UPDATE accounts SET version=version+1 WHERE id=?').run(account.id)
      db.prepare('DELETE FROM tokens WHERE owner=?').run(account.id)
    }
    db.exec('COMMIT')
  } finally {
    db.close()
  }
}

function reply(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
  return null
}

async function loginBody(req) {
  const parts = []
  let size = 0
  for await (const part of req) {
    size += part.length
    if (size > 4096) return null
    parts.push(part)
  }
  try {
    return JSON.parse(Buffer.concat(parts))
  } catch {
    return null
  }
}

function privateOrigin(value) {
  try {
    const u = new URL(value)
    if (u.protocol === 'https:' && u.origin === value.replace(/\/$/, '')) return u
  } catch {
    /* fail closed */
  }
  throw new Error('私有模式必须配置 HTTPS PUBLIC_ORIGIN，仅填写协议、域名和可选端口')
}

export function openAccess(env = process.env, now = Date.now) {
  const mode = env.APP_MODE || 'local'
  if (!['local', 'private'].includes(mode)) throw new Error('APP_MODE 仅支持 local 或 private')
  const online = mode === 'private'
  if (!online && (env.PUBLIC_ORIGIN || (env.APP_BIND && env.APP_BIND !== '127.0.0.1'))) {
    throw new Error('本机模式只允许环回地址，线上入口需要 APP_MODE=private')
  }
  const origin = online ? privateOrigin(env.PUBLIC_ORIGIN) : null
  const dir = statePath(env)
  const db = online ? openAccounts(dir) : null
  const localPath = env.STUDY_DB || join(ROOT, 'data/study.db')
  const dummySalt = randomBytes(16)
  const attempts = new Map()
  let inflight = 0

  // Per-process limits bound both scrypt memory and retained throttle keys.
  function exceeded(name, peer) {
    const t = now()
    for (const [k, bucket] of attempts) if (bucket.until <= t) attempts.delete(k)
    for (const [k, max] of [
      ['all', 40],
      ['ip:' + peer, 15],
      ['user:' + name, 5],
    ]) {
      let bucket = attempts.get(k)
      if (!bucket) attempts.set(k, (bucket = { count: 0, until: t + 60000 }))
      if (++bucket.count > max) return true
    }
    return inflight >= 2
  }

  async function login(req, res) {
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''))
      return reply(res, 415, { error: '请使用 JSON 登录' })
    const body = await loginBody(req)
    if (body === null) return reply(res, 400, { error: '登录数据无效或过长' })
    const name = normalize(body.username)
    const denied = () => reply(res, 401, { error: '账号或密码不正确' })
    const peer = req.headers['x-real-ip'] || req.socket.remoteAddress
    if (exceeded(name, peer)) {
      res.setHeader('Retry-After', '60')
      return reply(res, 429, { error: '尝试过于频繁，请一分钟后重试' })
    }
    if (!validName(name) || !validPassword(body.password)) return denied()
    const row = db.prepare('SELECT * FROM accounts WHERE name=?').get(name)
    inflight++
    try {
      const key = await derive(body.password, row?.salt || dummySalt, 32, KDF)
      if (!row?.enabled || !timingSafeEqual(key, row.key)) return denied()
      const token = randomBytes(32).toString('base64url')
      db.prepare('DELETE FROM tokens WHERE expires<=?').run(now())
      // A concurrent password change or revocation also invalidates a login in progress.
      const { changes } = db
        .prepare(
          `INSERT INTO tokens(digest,owner,expires,version)
        SELECT ?,id,?,version FROM accounts WHERE id=? AND version=? AND enabled=1`,
        )
        .run(hashToken(token), now() + WEEK * 1000, row.id, row.version)
      if (!changes) return denied()
      const previous = readToken(req)
      if (previous) db.prepare('DELETE FROM tokens WHERE digest=?').run(hashToken(previous))
      res.setHeader('Set-Cookie', cookie(token, WEEK))
      return reply(res, 200, { private: true, user: row.name })
    } finally {
      inflight--
    }
  }

  async function authorize(req, res) {
    const host = req.headers.host
    const reject = () => reply(res, 403, { error: '请通过配置的同源入口访问' })
    if (online) {
      if (host !== origin.host || req.headers['x-forwarded-proto'] !== 'https') return reject()
      res.setHeader('Strict-Transport-Security', 'max-age=31536000')
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; img-src 'self' data: https://fb.fenbike.cn https://fb.fbstatic.cn; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
      )
    } else if (
      !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ||
      req.headers['x-forwarded-host'] ||
      req.headers['x-forwarded-proto']
    )
      return reject()
    const expected = online ? origin.origin : 'http://' + host
    if (
      (req.headers.origin !== undefined || (online && !['GET', 'HEAD'].includes(req.method))) &&
      req.headers.origin !== expected
    )
      return reject()
    if (req.headers['sec-fetch-site'] === 'cross-site' && req.headers['sec-fetch-mode'] !== 'navigate')
      return reject()
    if (!req.url.startsWith('/') || req.url.startsWith('//')) return reject()
    let path
    try {
      path = decodeURIComponent(new URL(req.url, expected).pathname)
    } catch {
      return reject()
    }
    const token = online && readToken(req)
    const account = token
      ? db
          .prepare(
            `SELECT a.id,a.name FROM tokens t JOIN accounts a ON a.id=t.owner
      WHERE t.digest=? AND t.expires>? AND a.enabled=1 AND a.version=t.version`,
          )
          .get(hashToken(token), now())
      : null
    const user = account?.name || null
    if (path === '/auth/me' && req.method === 'GET') return reply(res, 200, { private: online, user })
    if (online && path === '/auth/login' && req.method === 'POST') return login(req, res)
    if (online && path === '/auth/logout' && req.method === 'POST') {
      if (token) db.prepare('DELETE FROM tokens WHERE digest=?').run(hashToken(token))
      res.setHeader('Set-Cookie', cookie('', 0))
      return reply(res, 200, { private: true, user: null })
    }
    if (path.startsWith('/auth/')) return reply(res, 404, { error: '登录接口不可用' })
    if (!online) return { user: null, recordPath: localPath }
    if (account) return { user, recordPath: join(dir, 'users', account.id + '.db') }
    if (['GET', 'HEAD'].includes(req.method) && publicPath(path)) return { user: null, recordPath: null }
    return reply(res, 401, { error: '请先登录' })
  }

  return {
    private: online,
    host: online && env.APP_BIND === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1',
    authorize,
    close: () => db?.close(),
  }
}
