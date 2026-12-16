import { memo } from 'react'
import { distance, width, mix, decode, type Brush, type Point, type Layout, type Stroke } from './model'

function xy(p: Point) {
  return p[0].toFixed(2) + ' ' + p[1].toFixed(2)
}
function smooth(points: Point[]) {
  let d = 'M' + xy(points[0])
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i],
      b = points[i + 1]
    d += 'Q' + xy(a) + ' ' + xy(mix(a, b, 0.5))
  }
  return d + 'L' + xy(points.at(-1)!)
}

function outline(b: Brush, ps: Point[]) {
  const n = ps.length - 1,
    reach = Math.max(4, b.width * (2 + 4 * (b.tip || 0)))
  let length = 0
  const lengths = ps.map((p, i) => (length += i ? distance(ps[i - 1], p) : 0))
  const left: Point[] = [],
    right: Point[] = []
  let caps = ''
  for (let i = 0; i <= n; i++) {
    const a = ps[Math.max(0, i - 1)],
      p = ps[i],
      z = ps[Math.min(i + 1, n)]
    const edge = n < 2 ? 1 : Math.min(lengths[i], length - lengths[i]) / reach
    const r = width(b, (a[2] + 2 * p[2] + z[2]) / 4, edge) / 2
    const m = r / Math.max(0.001, distance(a, z)),
      dx = (a[1] - z[1]) * m,
      dy = (z[0] - a[0]) * m
    left.push([p[0] + dx, p[1] + dy, 0])
    right.push([p[0] - dx, p[1] - dy, 0])
    if (!i || i === n) {
      const arc = 'a' + r + ' ' + r + ' 0 1 0 '
      caps += 'M' + (p[0] + r) + ' ' + p[1] + arc + -2 * r + ' 0' + arc + 2 * r + ' 0Z'
    }
  }
  return smooth(left) + 'L' + smooth(right.reverse()).slice(1) + 'Z' + caps
}

export function Trace({ points, brush: b }: { points: Point[]; brush: Brush }) {
  if (!points.length) return null
  const opacity = b.tool === 'marker' ? 0.56 : b.tool === 'pencil' ? 0.82 : b.tool === 'crayon' ? 0.78 : 1
  if (points.length === 1)
    return (
      <circle
        fill={b.color}
        opacity={opacity}
        cx={points[0][0]}
        cy={points[0][1]}
        r={width(b, points[0][2]) / 2}
      />
    )
  if (
    !b.pattern &&
    (b.tip ||
      b.sensitivity ||
      (['pencil', 'pen', 'fountainPen'].includes(b.tool) && b.sensitivity === undefined))
  )
    return <path fill={b.color} opacity={opacity} d={outline(b, points)} />
  const dash =
    b.pattern === 'dashed'
      ? [Math.max(7, b.width * 3), Math.max(5, b.width * 2)].join(' ')
      : b.pattern === 'dotted'
        ? '.15 ' + Math.max(4, 2.2 * b.width)
        : undefined
  return (
    <path
      fill="none"
      stroke={b.color}
      opacity={opacity}
      strokeWidth={b.width}
      strokeLinejoin="round"
      strokeLinecap="round"
      strokeDasharray={dash}
      d={smooth(points)}
    />
  )
}

export const Line = memo(function Line({ line, layout }: { line: Stroke; layout: Layout }) {
  return <Trace points={decode(line, layout)} brush={line} />
})
