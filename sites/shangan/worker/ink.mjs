// Keep this validation identical in the SQLite app and the standalone Sites Worker.
export const MAX_INK_BYTES = 2 * 1024 * 1024

function requireInk(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status })
}

const identifier = (s) => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(s)
const normalized = (n) => Number.isFinite(n) && n >= 0 && n <= 1
const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

export function checkInkTarget(input) {
  requireInk(record(input) && identifier(input.id) && identifier(input.question), '草稿位置无效')
}

export function requireInkQuestion(session, question) {
  // Return the same error for an unknown session and a question outside it.
  requireInk(session?.ids?.includes(question), '这份答卷中没有这道题', 404)
}

export function requireInkWrite(ok) {
  requireInk(ok, '草稿已在别处修改，请先同步最新笔迹。', 409)
}

export function validateInk(input) {
  checkInkTarget(input)
  const { revision, strokes } = input
  requireInk(revision === '' || identifier(revision), '草稿版本无效')
  requireInk(Array.isArray(strokes), '笔迹格式无效')
  requireInk(strokes.length <= 4096, '本题笔迹已达上限，请擦除部分笔迹后重试。', 413)
  const ids = new Set()
  let points = 0
  for (const s of strokes) {
    requireInk(
      record(s) &&
        Object.keys(s).length ===
          6 +
            Number('aspect' in s) +
            Number('pattern' in s) +
            Number('tip' in s) +
            Number('sensitivity' in s) &&
        typeof s.id === 'string' &&
        /^[a-zA-Z0-9._:-]{1,128}$/.test(s.id) &&
        !ids.has(s.id) &&
        ['pen', 'monoline', 'fountainPen', 'brush', 'pencil', 'marker', 'underline', 'crayon'].includes(
          s.tool,
        ) &&
        (!('tip' in s) || normalized(s.tip)) &&
        (!('sensitivity' in s) || normalized(s.sensitivity)) &&
        (!('pattern' in s) || ['dashed', 'dotted'].includes(s.pattern)) &&
        typeof s.color === 'string' &&
        /^#[0-9a-fA-F]{6}$/.test(s.color) &&
        Number.isFinite(s.width) &&
        s.width >= 1 &&
        s.width <= 36 &&
        typeof s.area === 'string' &&
        /^(stem|material|options|paper|analysis|option-[A-Z]|page)$/.test(s.area) &&
        (s.area === 'page'
          ? Number.isFinite(s.aspect) && s.aspect > 0 && s.aspect <= 512
          : !('aspect' in s)) &&
        Array.isArray(s.points) &&
        s.points.length > 0,
      '笔画格式无效',
    )
    ids.add(s.id)
    points += s.points.length
    requireInk(points <= 120000, '本题笔迹已达上限，请擦除部分笔迹后重试。', 413)
    for (const point of s.points)
      requireInk(Array.isArray(point) && point.length === 3 && point.every(normalized), '笔迹坐标无效')
  }
  // Every accepted stroke field is ASCII. Leave room for the next revision in a round trip.
  const serialized = JSON.stringify(strokes)
  requireInk(serialized.length <= MAX_INK_BYTES - 512, '单题草稿不能超过 2 MiB', 413)
  return serialized
}
