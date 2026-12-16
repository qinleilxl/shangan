// Check the actual browser decoder and the HTTP asset routes, including formulas.
// Read from the bank directly, keeping test-only inventory out of the public API.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from '@playwright/test'

const db = new DatabaseSync('data/bank.db', { readOnly: true })
const paths = new Set()
const external = new Set()
const source = db.prepare(`
  SELECT questions.rowid AS seq, stem, options, material, analysis, answer FROM questions
  JOIN papers ON papers.id=questions.paper WHERE papers.year>=2022 AND questions.rowid>?
  ORDER BY questions.rowid LIMIT 256`)
let seq = 0
while (true) {
  const batch = source.all(seq)
  if (!batch.length) break
  for (const q of batch) {
    seq = q.seq
    for (const field of [q.stem, ...JSON.parse(q.options), q.material, q.analysis, q.answer]) {
      for (const [, src] of field.matchAll(/<img src="([^"]+)"/g)) {
        if (/^\/(formula|tarzan-img)\/[\w.-]+$/.test(src)) paths.add(src)
        else external.add(src)
      }
    }
  }
}
db.close()
assert(paths.size > 1000)
assert.equal(external.size, 0, '近五年试卷仍有外部图片')
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome', headless: true })
try {
  const page = await browser.newPage()
  await page.goto(process.env.TEST_ORIGIN)
  const broken = await page.evaluate(
    async (list) => {
      const failed = []
      let next = 0
      async function decode() {
        while (next < list.length) {
          const path = list[next++]
          const img = new Image()
          img.src = path
          try {
            await img.decode()
            if (!img.naturalWidth || !img.naturalHeight) failed.push(path)
          } catch {
            failed.push(path)
          }
        }
      }
      await Promise.all(Array.from({ length: 8 }, decode))
      return failed
    },
    [...paths],
  )
  console.log('近五年本地题图与公式共', paths.size, '张，Chrome 无法解码', broken.length, '张')
  assert.deepEqual(broken, [])
} finally {
  await browser.close()
}
