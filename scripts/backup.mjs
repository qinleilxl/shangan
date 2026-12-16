import { existsSync, mkdirSync, renameSync, writeFileSync, linkSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { statePath } from '../lib/access.mjs'

/** Copy the committed SQLite snapshots, including pages still in each WAL.
 * Use when idle: short writer locks freeze all account and study DBs together. */
export function snapshot(dir, output) {
  const tag = 'study-' + new Date().toISOString().replace(/[:.]/g, '-')
  const tmp = join(output, tag + '.incomplete')
  const target = join(output, tag)
  if (!existsSync(join(dir, 'accounts.db'))) throw new Error('私有账号库不存在')
  mkdirSync(output, { recursive: true, mode: 0o700 })
  mkdirSync(tmp, { mode: 0o700 })
  mkdirSync(join(tmp, 'users'), { mode: 0o700 })
  const files = new Map()
  function lock(name) {
    const db = new DatabaseSync(join(dir, name))
    files.set(name, db)
    db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE')
    return db
  }
  try {
    const accounts = lock('accounts.db')
    for (const { id } of accounts.prepare('SELECT id FROM accounts ORDER BY id').all()) {
      if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('账号标识异常')
      const name = join('users', id + '.db')
      if (existsSync(join(dir, name))) lock(name)
    }
    for (const name of files.keys()) {
      const reader = new DatabaseSync(join(dir, name), { readOnly: true })
      try {
        reader.prepare('VACUUM INTO ?').run(join(tmp, name))
      } finally {
        reader.close()
      }
    }
  } finally {
    for (const db of files.values()) db.close()
  }
  for (const name of files.keys()) {
    const copy = new DatabaseSync(join(tmp, name))
    try {
      if (name === 'accounts.db') copy.exec('PRAGMA journal_mode=DELETE; DELETE FROM tokens; VACUUM')
      if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok')
        throw new Error('备份完整性检查失败')
    } finally {
      copy.close()
    }
  }
  writeFileSync(
    join(tmp, 'manifest.json'),
    JSON.stringify({ schema: 1, files: [...files.keys()] }, null, 2),
    { mode: 0o600 },
  )
  renameSync(tmp, target)
  return target
}

// Use a temporary sibling and publish with an exclusive link. Never replace an
// account's live database, even if the first login races this command.
export function copyProgress(source, dest) {
  if (!existsSync(source)) throw new Error('未找到学习记录')
  if (existsSync(dest)) throw new Error('目标已存在，不能覆盖已有学习记录')
  const tmp = dest + '.' + process.pid + '.incomplete'
  const input = new DatabaseSync(source, { readOnly: true })
  try {
    input.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=5000')
    const n = input
      .prepare(
        "SELECT count(*) AS n FROM sqlite_schema WHERE type='table' AND name IN ('sessions','stars','grades','prefs')",
      )
      .get().n
    if (n !== 4) throw new Error('文件格式与学习库不匹配')
    input.prepare('VACUUM INTO ?').run(tmp)
  } finally {
    input.close()
  }
  const check = new DatabaseSync(tmp)
  try {
    check.exec('PRAGMA trusted_schema=OFF; PRAGMA journal_mode=DELETE')
    if (check.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok')
      throw new Error('学习库校验失败')
  } finally {
    check.close()
  }
  linkSync(tmp, dest)
  unlinkSync(tmp)
  return dest
}

export function importProgress(dir, username, source) {
  if (!username || !source) throw new Error('请提供账号与本地记录快照路径')
  const accounts = new DatabaseSync(join(dir, 'accounts.db'), { readOnly: true })
  try {
    const row = accounts
      .prepare('SELECT id FROM accounts WHERE name=?')
      .get(username.normalize('NFKC').trim().toLowerCase())
    if (!row || !/^[a-f0-9-]{36}$/.test(row.id)) throw new Error('未找到该账号')
    return copyProgress(source, join(dir, 'users', row.id + '.db'))
  } finally {
    accounts.close()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077)
  const dir = statePath()
  const [, , mode, arg, source] = process.argv
  if (mode === '--local') {
    const local = process.env.STUDY_DB || fileURLToPath(new URL('../data/study.db', import.meta.url))
    const out = resolve(arg || 'backups')
    mkdirSync(out, { recursive: true, mode: 0o700 })
    console.log(copyProgress(local, join(out, 'study-' + Date.now() + '.db')))
  } else if (mode === '--import-local') {
    console.log(importProgress(dir, arg, source))
  } else {
    console.log(snapshot(dir, resolve(mode || join(dir, 'backups'))))
  }
}
