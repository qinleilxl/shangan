import { decode, distance, mix, unit, width, type Layout, type Point, type Stroke, type Prefs } from './model'

// Clip a stroke segment to the capsule swept out by two successive eraser samples.
// This also cuts long two-point ruler lines when neither endpoint is near the tip.
function clip(a: Point, b: Point, p: Point, q: Point, r: number) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    ux = q[0] - p[0],
    uy = q[1] - p[1]
  let lo = 1,
    hi = 0
  const add = (s: number, t: number) => {
    if (s <= 1 && t >= 0 && s <= t) {
      lo = Math.min(lo, Math.max(0, s))
      hi = Math.max(hi, Math.min(1, t))
    }
  }
  const disk = (c: Point) => {
    const x = a[0] - c[0],
      y = a[1] - c[1],
      k = dx * dx + dy * dy,
      v = x * dx + y * dy,
      z = x * x + y * y - r * r
    if (!k) {
      if (z <= 0) add(0, 1)
      return
    }
    const d = v * v - k * z
    if (d >= 0) add((-v - Math.sqrt(d)) / k, (-v + Math.sqrt(d)) / k)
  }
  disk(p)
  const sq = ux * ux + uy * uy
  if (sq) {
    disk(q)
    let start = 0,
      end = 1
    const trim = (v: number, d: number, min: number, max: number) => {
      if (Math.abs(d) < 1e-9) {
        if (v < min || v > max) start = 2
        return
      }
      const s = (min - v) / d,
        t = (max - v) / d
      start = Math.max(start, Math.min(s, t))
      end = Math.min(end, Math.max(s, t))
    }
    const x = a[0] - p[0],
      y = a[1] - p[1],
      size = r * Math.sqrt(sq)
    trim(x * ux + y * uy, dx * ux + dy * uy, 0, sq)
    trim(x * uy - y * ux, dx * uy - dy * ux, -size, size)
    add(start, end)
  }
  return lo <= hi ? [lo, hi] : null
}
function at(ps: Point[], i: number) {
  const j = Math.floor(i)
  return i === j ? ps[j] : mix(ps[j], ps[j + 1], i - j)
}
function extend(ps: Point[], t: number, dir: number, budget: number, others: Point[][]) {
  let a = at(ps, t)
  while (budget > 0) {
    const k = dir > 0 ? Math.floor(t) + 1 : Math.ceil(t) - 1
    const b = ps[k]
    if (!b) break
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      length = distance(a, b)
    let fraction = length ? Math.min(1, budget / length) : 1
    for (const line of others)
      for (let i = 1; i < line.length; i++) {
        const p = line[i - 1],
          q = line[i],
          ex = q[0] - p[0],
          ey = q[1] - p[1],
          det = dx * ey - dy * ex
        if (Math.abs(det) < 1e-6) continue
        const x = p[0] - a[0],
          y = p[1] - a[1],
          u = (x * ey - y * ex) / det,
          v = (x * dy - y * dx) / det
        if (v >= 0 && v <= 1 && u >= 0 && u <= fraction) fraction = u
      }
    if (fraction < 1) return t + fraction * (k - t)
    const c = ps[k + dir]
    if (c && dx * (c[0] - b[0]) + dy * (c[1] - b[1]) < 0.55 * length * distance(b, c)) return k
    budget -= length
    t = k
    a = b
  }
  return t
}

export function erase(lines: Stroke[], layout: Layout, path: Point[], prefs: Prefs): Stroke[] {
  if (!path.length) return lines
  const diameter = prefs.diameters[prefs.diameterSlot],
    standard = prefs.rubber === 'standard'
  const all = lines.map((s) => decode(s, layout))
  let changed = false
  const next = lines.flatMap((s, index) => {
    const ps = all[index]
    if (!ps.length || (prefs.onlyMarker && s.tool !== 'marker')) return [s]
    const cuts: number[][] = []
    for (let i = 0; i < Math.max(1, ps.length - 1); i++) {
      const a = ps[i],
        b = ps[i + 1] ?? a,
        r = (diameter + width(s, (a[2] + b[2]) / 2)) / 2
      for (let j = 0; j < Math.max(1, path.length - 1); j++) {
        const p = path[j],
          q = path[j + 1] ?? p
        if (
          Math.max(a[0], b[0]) + r < Math.min(p[0], q[0]) ||
          Math.min(a[0], b[0]) - r > Math.max(p[0], q[0]) ||
          Math.max(a[1], b[1]) + r < Math.min(p[1], q[1]) ||
          Math.min(a[1], b[1]) - r > Math.max(p[1], q[1])
        )
          continue
        const hit = clip(a, b, p, q, r)
        if (!hit) continue
        changed = true
        if (prefs.rubber === 'stroke' || ps.length === 1) return []
        cuts.push([i + hit[0], i + hit[1]])
      }
    }
    if (!cuts.length) return [s]
    const spans: number[][] = []
    for (const cut of cuts.sort((a, b) => a[0] - b[0])) {
      const last = spans.at(-1)
      if (last && cut[0] <= last[1]) last[1] = Math.max(last[1], cut[1])
      else spans.push(cut)
    }
    const pieces: Stroke[] = []
    function keep(start: number, end: number) {
      if (end <= start) return
      const edge = (t: number) => at(s.points, t).map(unit) as Point
      const points = [edge(start), ...s.points.slice(Math.floor(start) + 1, Math.ceil(end)), edge(end)]
      const piece = { ...s, id: crypto.randomUUID(), points }
      if (standard) {
        const remaining = decode(piece, layout)
        const length = remaining.reduce((n, p, i) => n + (i ? distance(p, remaining[i - 1]) : 0), 0)
        if (length < Math.max(2, s.width, diameter * 0.25)) return
      }
      pieces.push(piece)
    }
    const others = standard
      ? all.filter((_, i) => i !== index && (lines[i].tool === 'marker') === (s.tool === 'marker'))
      : []
    const reach = Math.min(28, Math.max(6, diameter * 0.55, s.width * 0.7))
    let cursor = 0
    for (const [a, b] of spans) {
      keep(cursor, standard ? extend(ps, a, -1, reach, others) : a)
      cursor = Math.max(cursor, standard ? extend(ps, b, 1, reach, others) : b)
    }
    keep(cursor, ps.length - 1)
    return pieces
  })
  return changed ? next : lines
}
