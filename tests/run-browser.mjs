// Run against production assets and an isolated, disposable learning database.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
const tmp = mkdtempSync(join(tmpdir(), 'shangan-browser-'))
const port = String(30000 + Math.floor(Math.random() * 20000))
process.env.TEST_ORIGIN = 'http://127.0.0.1:' + port
const server = spawn(process.execPath, ['server.mjs'], {
  env: { ...process.env, APP_MODE: 'local', STUDY_DB: join(tmp, 'study.db'), PORT: port },
  stdio: ['ignore', 'pipe', 'inherit'],
})
try {
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => {
      throw new Error('测试服务启动失败')
    }),
  ])
  for (const test of process.argv.includes('--topics') ? ['topic-browser'] : process.argv.includes('--figures')
    ? ['figures']
    : ['screens', 'browser', 'topic-browser', 'clock-browser', 'method-browser', 'figure-methods-browser', 'report-browser', 'library-cache-browser', 'region-browser']) {
    const child = spawn(process.execPath, ['tests/' + test + '.mjs'], { stdio: 'inherit' })
    const [code] = await once(child, 'exit')
    if (code) throw new Error(test + ' 测试失败')
  }
} finally {
  if (server.exitCode === null) {
    server.kill('SIGTERM')
    await once(server, 'exit')
  }
  rmSync(tmp, { force: true, recursive: true })
}
