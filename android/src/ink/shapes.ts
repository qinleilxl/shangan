import { distance, mix, type Point, type Rect } from './model'

function simplify(points: Point[], tolerance: number): Point[] {
  const keep = new Set([0, points.length - 1])
  const jobs = [[0, points.length - 1]]
  while (jobs.length) {
    const [i, j] = jobs.pop()!,
      a = points[i],
      b = points[j]
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      sq = dx * dx + dy * dy
    let far = tolerance,
      k = -1
    for (let n = i + 1; n < j; n++) {
      const p = points[n],
        t = sq ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / sq : 0
      const d = distance(p, mix(a, b, Math.min(1, Math.max(0, t))))
      if (d > far) {
        far = d
        k = n
      }
    }
    if (k >= 0) {
      keep.add(k)
      jobs.push([i, k], [k, j])
    }
  }
  return points.filter((_, i) => keep.has(i))
}

function smooth(ps: Point[]) {
  for (let k = 0; k < 3; k++) {
    const parts = [ps[0]]
    for (let i = 1; i < ps.length; i++) parts.push(mix(ps[i - 1], ps[i], 0.25), mix(ps[i - 1], ps[i], 0.75))
    ps = [...parts, ps.at(-1)!]
  }
  return ps
}

function align(ps: Point[], tol: number) {
  return ps.map((p) => {
    const out: Point = [...p]
    for (const axis of [0, 1]) {
      const near = ps.filter((q) => Math.abs(q[axis] - p[axis]) < tol)
      out[axis] = near.reduce((sum, q) => sum + q[axis], 0) / near.length
    }
    return out
  })
}
export type Shape = { points: Point[]; pivot: Point; handle: Point }
export function fit(ps: Point[]): Shape | undefined {
  if (ps.length < 2) return
  const a = ps[0],
    z = ps.at(-1)!
  let l = a[0],
    r = l,
    t = a[1],
    b = t,
    length = 0
  ps.forEach(([x, y], i) => {
    l = Math.min(x, l)
    r = Math.max(x, r)
    t = Math.min(y, t)
    b = Math.max(y, b)
    if (i) length += distance(ps[i], ps[i - 1])
  })
  const w = r - l,
    h = b - t,
    d = Math.hypot(w, h)
  if (d < 32 || length > 7 * d) return
  const vertices = simplify(ps, Math.max(2.8, Math.min(d * 0.035, 9)))
  const shape = (points: Point[], pivot: Point = a) => ({ points, pivot, handle: z })
  if (vertices.length === 2 || distance(a, z) > length * 0.985) return shape(align([a, z], d * 0.06))
  // One continuous arrow, open wings or a triangular head.
  if (vertices.length === 5 && distance(a, vertices[1]) > d * 0.55) {
    const [, tip, wing, back] = vertices
    if (distance(tip, back) < d * 0.14 && distance(tip, wing) < d * 0.46) return shape([a, tip, wing, tip, z])
    if (distance(tip, z) < d * 0.13) return shape([a, tip, wing, back, tip])
  }
  if (distance(a, z) < Math.max(14, d * 0.16) && length > 1.65 * d && Math.min(w, h) > 12) {
    const center: Point = [(l + r) / 2, (t + b) / 2, 0.5]
    const radial = ps.map(([x, y]) =>
      Math.abs(Math.hypot(((x - center[0]) * 2) / w, ((y - center[1]) * 2) / h) - 1),
    )
    if (
      vertices.length >= 7 &&
      radial.reduce((n, x) => n + x, 0) / ps.length < 0.084 &&
      radial.every((x) => x < 0.25)
    ) {
      const circle = Math.abs(w - h) < 0.09 * Math.max(w, h)
      const rx = circle ? (w + h) / 4 : w / 2,
        ry = circle ? rx : h / 2
      return shape(
        Array.from({ length: 97 }, (_, i) => [
          center[0] + rx * Math.cos((i * Math.PI) / 48),
          center[1] + ry * Math.sin((i * Math.PI) / 48),
          0.5,
        ]),
        center,
      )
    }
    let corners = vertices.slice(0, -1)
    // Merge a redundant seam in the middle of a side.
    if (corners.length > 3) {
      const p = corners.at(-1)!,
        q = corners[1]
      if (distance(p, q) > 0.96 * (distance(p, a) + distance(a, q))) corners = corners.slice(1)
    }
    if (corners.length >= 3 && corners.length <= 16) {
      const aligned = align(corners, Math.min(14, d * 0.075))
      if (
        aligned.length === 4 &&
        aligned.every(([x, y]) => Math.min(x - l, r - x) < w * 0.14 && Math.min(y - t, b - y) < h * 0.14)
      ) {
        const side = Math.abs(w - h) < 0.09 * Math.max(w, h) ? Math.min(w, h) : 0
        return shape(
          [
            [l, t, 0.5],
            [l + (side || w), t, 0.5],
            [l + (side || w), t + (side || h), 0.5],
            [l, t + (side || h), 0.5],
            [l, t, 0.5],
          ],
          center,
        )
      }
      return shape([...aligned, aligned[0]], center)
    }
    return shape(smooth([...vertices.slice(0, -1), a]), center)
  }
  // Fit a circular arc through the two ends and the midpoint, if the rest follows it.
  const mid = ps[Math.floor(ps.length / 2)]
  const x = mid[0] - a[0],
    y = mid[1] - a[1],
    u = z[0] - a[0],
    v = z[1] - a[1],
    det = 2 * (x * v - y * u)
  if (vertices.length >= 4 && Math.abs(det) > 1) {
    const c: Point = [
      a[0] + ((x * x + y * y) * v - (u * u + v * v) * y) / det,
      a[1] + ((u * u + v * v) * x - (x * x + y * y) * u) / det,
      0.5,
    ]
    const radius = distance(a, c)
    if (ps.every((p) => Math.abs(distance(p, c) - radius) < d * 0.04)) {
      const start = Math.atan2(a[1] - c[1], a[0] - c[0])
      let sweep = Math.atan2(z[1] - c[1], z[0] - c[0]) - start
      if (sweep * det < 0) sweep += Math.sign(det) * 2 * Math.PI
      return shape(
        Array.from({ length: 65 }, (_, i) => [
          c[0] + radius * Math.cos(start + (sweep * i) / 64),
          c[1] + radius * Math.sin(start + (sweep * i) / 64),
          0.5,
        ]),
      )
    }
  }
  return shape(vertices.length <= 5 ? align(vertices, d * 0.045) : smooth(vertices))
}

export function adjust({ points, pivot, handle }: Shape, tip: Point, bounds: Rect): Point[] {
  const [x, y] = pivot,
    dx = handle[0] - x,
    dy = handle[1] - y,
    sq = dx * dx + dy * dy
  if (sq < 9) return points
  const co = ((tip[0] - x) * dx + (tip[1] - y) * dy) / sq,
    si = ((tip[1] - y) * dx - (tip[0] - x) * dy) / sq
  let scale = 1
  const offsets = points.map(([a, b]) => {
    const u = co * (a - x) - si * (b - y),
      v = si * (a - x) + co * (b - y)
    if (u) scale = Math.min(scale, (u > 0 ? bounds.w - x : -x) / u)
    if (v) scale = Math.min(scale, (v > 0 ? bounds.h - y : -y) / v)
    return [u, v]
  })
  return offsets.map(([u, v]) => [x + scale * u, y + scale * v, 0.5])
}
