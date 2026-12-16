import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { manageAccount } from '../lib/access.mjs'

process.umask(0o077)
async function readPassword() {
  // Passwords never travel through argv, the command history, or environment variables.
  if (!process.stdin.isTTY) {
    let pass = ''
    process.stdin.setEncoding('utf8')
    for await (const part of process.stdin) {
      pass += part
      if (pass.length > 258) throw new Error('密码过长')
    }
    return pass.replace(/\r?\n$/, '')
  }
  const hidden = new Writable({
    write(_chunk, _encoding, done) {
      done()
    },
  })
  const rl = createInterface({ input: process.stdin, output: hidden, terminal: true, historySize: 0 })
  rl.on('SIGINT', () => rl.close())
  try {
    process.stderr.write('输入新密码（至少 12 位，输入不回显） ')
    const first = await rl.question('')
    process.stderr.write('\n再次输入密码 ')
    const second = await rl.question('')
    if (first !== second) throw new Error('两次密码不同，未修改账号')
    return first
  } finally {
    rl.close()
    process.stderr.write('\n')
  }
}

const [, , action, username, ...rest] = process.argv
try {
  if (!username || rest.length || !['create', 'passwd', 'enable', 'disable', 'revoke'].includes(action)) {
    throw new Error('用法 node scripts/account.mjs create|passwd|enable|disable|revoke 用户名')
  }
  await manageAccount(
    action,
    username,
    ['create', 'passwd'].includes(action) ? await readPassword() : undefined,
  )
  console.log('账号操作已完成')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
