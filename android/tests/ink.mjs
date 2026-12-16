import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { validateInk } from '../../sites/shangan/worker/ink.mjs'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'

await mkdir('android/build', { recursive: true })
await build({
  stdin: {
    contents: ['model', 'erase', 'shapes', 'notebook']
      .map((m) => "export * from './android/src/ink/" + m + "'")
      .join('\n'),
    resolveDir: process.cwd(),
  },
  outfile: 'android/build/ink.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  external: ['/guest.js'],
  jsx: 'automatic',
})
globalThis.window = globalThis
const { initial, brush, record, decode, width, erase, fit, adjust, Notebook } = await import(
  pathToFileURL('android/build/ink.mjs')
)
const page = { x: 0, y: 0, w: 1000, h: 1800 }
const layout = { page, stem: { x: 40, y: 20, w: 500, h: 180 }, 'option-A': { x: 40, y: 250, w: 500, h: 60 } }
const pen = brush(initial)
assert.equal(pen.sensitivity, 0.25)
assert.ok(width(pen, 0.8) > width(pen, 0.2))
assert.ok(width(pen, 0.8) > width(pen, 0.8, 0))
const stroke = record(
  [
    [60, 100, 0.1],
    [500, 100, 0.9],
  ],
  layout,
  pen,
)
const marker = record(
  [
    [50, 100, 0.5],
    [710, 100, 0.5],
  ],
  layout,
  brush({ ...initial, previous: 'marker' }),
)
const option = record(
  [
    [50, 260, 0.3],
    [520, 300, 0.5],
  ],
  layout,
  pen,
)
const check = (strokes) => validateInk({ id: 'pad', question: 'one', revision: '', strokes })
check([stroke, marker, option])
assert.equal(stroke.area, 'stem')
assert.equal(option.area, 'option-A')
assert.equal(marker.area, 'page')
assert.equal(marker.aspect, 1.8)
assert.ok(Math.abs(decode(marker, { page: { ...page, w: 500 } })[1][1] - 50) < 0.01)
assert.ok(Math.abs(decode(stroke, { ...layout, stem: { ...layout.stem, y: 70 } })[0][1] - 150) < 0.01)
const path = [
  [200, 40, 0.5],
  [200, 170, 0.5],
]
const cut = erase([stroke], layout, path, { ...initial, rubber: 'precision' })
const wide = erase([stroke], layout, path, initial)
assert.equal(cut.length, 2)
assert.ok(decode(cut[0], layout).at(-1)[0] > decode(wide[0], layout).at(-1)[0])
check(cut)
check(wide)
assert.deepEqual(erase([marker, stroke], layout, path, { ...initial, rubber: 'stroke', onlyMarker: true }), [
  stroke,
])
assert.deepEqual(erase([stroke], layout, path, { ...initial, rubber: 'stroke' }), [])
const straight = fit([
  [20, 20, 0.5],
  [60, 22, 0.5],
  [100, 20, 0.5],
])
assert.equal(straight.points.length, 2)
assert.deepEqual(adjust(straight, [20, 100, 0.5], page).at(-1), [20, 100, 0.5])
const square = fit([
  [20, 20, 0.5],
  [120, 21, 0.5],
  [119, 120, 0.5],
  [20, 118, 0.5],
  [21, 20, 0.5],
])
assert.equal(square.points.length, 5)
assert.equal(
  fit([
    [0, 0, 0.5],
    [3, 2, 0.5],
  ]),
  undefined,
)
const round = fit(
  Array.from({ length: 101 }, (_, i) => [
    150 + 60 * Math.cos((Math.PI * i) / 50),
    150 + 60 * Math.sin((Math.PI * i) / 50),
    0.5,
  ]),
)
assert.equal(round.points.length, 97)
console.log('Wire validation, anchors, pressure and taper, erasers and fitted shapes passed')

const waiting = Promise.withResolvers(),
  read = Promise.withResolvers()
let remote = { revision: 'r1', strokes: [stroke] },
  cache
const storage = {
  async read() {
    return cache
  },
  async save(value) {
    cache = value
  },
  async exchange(snapshot) {
    if (!snapshot) {
      read.resolve()
      await waiting.promise
      return remote
    }
    if (remote.revision !== snapshot.revision) throw Object.assign(new Error('conflict'), { status: 409 })
    check(snapshot.strokes)
    return (remote = { revision: crypto.randomUUID(), strokes: snapshot.strokes })
  },
}
const book = new Notebook(storage)
const open = book.open()
await read.promise
book.change([marker])
waiting.resolve()
await open
assert.deepEqual(remote.strokes, [stroke, marker])
book.undo()
await book.sync()
assert.deepEqual(remote.strokes, [stroke])
book.redo()
await book.sync()
assert.deepEqual(remote.strokes, [stroke, marker])
remote = { revision: 'r2', strokes: [option] }
book.change([stroke])
await book.sync()
assert.ok(book.conflict && cache)
book.resolve(true)
await book.sync()
assert.deepEqual(remote.strokes, [option, stroke])
assert.equal(cache, undefined)
const failed = new Notebook({
  ...storage,
  async exchange() {
    throw Error('offline')
  },
})
await failed.open()
failed.change([marker])
await failed.sync()
assert.ok(failed.dirty && cache)
const restored = new Notebook(storage)
await restored.open()
assert.deepEqual(remote.strokes, [option, stroke, marker])
assert.equal(cache, undefined)
console.log('Slow initial read, undo and redo rebase, revision conflict, offline recovery passed')
