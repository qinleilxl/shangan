// Check a local export against the current build's credits and allowed data sections.
import { createHash } from 'node:crypto'
import { open } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { creditsFor } from './bank-credits.mjs'

const file = fileURLToPath(new URL('../data/offline/Shangan.bank', import.meta.url))

async function verify() {
  const stream = await open(file, 'r')
  try {
    const bytes = Buffer.alloc(16384)
    if ((await stream.read(bytes)).bytesRead !== bytes.length) throw Error('题库文件头不完整。')
    const { format, size, revision, directory, attribution } = JSON.parse(bytes.toString().split('\n')[0])
    if (
      format !== 'shangan-1' ||
      size !== (await stream.stat()).size ||
      !directory['bank/index.gz'] ||
      !directory['media/index.bin'] ||
      createHash('sha256').update(JSON.stringify(directory)).digest('hex').slice(0, 10) !== revision
    )
      throw Error('题库目录、来源信息或长度不正确。')
    const sha = createHash('sha256').update(bytes)
    let offset = bytes.length
    for (const [name, [position, length, hash]] of Object.entries(directory)) {
      if (!/^(?:bank\/(?:index\.gz|papers-\d+\.bin|search-\d+\.gz)|media\/(?:index\.bin|pack-[a-f0-9]{16}\.bin))$/.test(name))
        throw Error('未知分段 ' + name)
      if (position !== offset || !Number.isSafeInteger(length) || length < 1 || length > 8388608)
        throw Error('分段范围异常 ' + name)
      const section = Buffer.alloc(length)
      const data = await stream.read(section, 0, length, position)
      if (data.bytesRead !== length || createHash('sha256').update(section).digest('hex') !== hash)
        throw Error('校验失败 ' + name)
      if (name === 'bank/index.gz') {
        const expected = creditsFor(JSON.parse(gunzipSync(section)).papers)
        if (JSON.stringify(attribution) !== JSON.stringify(expected)) throw Error('题库来源信息不匹配。')
      }
      sha.update(section)
      offset += length
    }
    if (offset !== size) throw Error('题库数据不完整。')
    console.log('题库验证通过，版本 ' + revision + '，共 ' + size + ' 字节。')
    console.log('SHA-256  ' + sha.digest('hex'))
    console.log('请将以下文件传到自己的设备，打开上岸手记，选择「导入离线题库」或「更新题库」。\n' + file)
  } finally {
    await stream.close()
  }
}

await verify()
