// Wire format shared with iPad Notebook.swift and the Sites ink validator.
export type Point = [number, number, number]
export type Nib = 'fountainPen' | 'monoline' | 'pencil' | 'brush' | 'marker' | 'crayon'
export type Pattern = 'dashed' | 'dotted'
export type Brush = {
  tool: Nib | 'pen' | 'underline'
  color: string
  width: number
  pattern?: Pattern
  sensitivity?: number
  tip?: number
}
export type Stroke = Brush & { id: string; area: string; aspect?: number; points: Point[] }
export type Rect = { x: number; y: number; w: number; h: number }
export type Layout = Record<string, Rect>
export type Rubber = 'precision' | 'standard' | 'stroke'
type Setting = { tip: number; sensitivity: number; widths: number[]; slot: number; pattern?: Pattern }
export const paperColors = {
  纯白: '#FFFFFF',
  米黄: '#FBF3DC',
  豆绿: '#E2F1E3',
  雾蓝: '#E5EFF8',
  浅灰: '#EDEDEB',
}
export const questionFormats = ['原版', '舒适', '大字'] as const
const defaults = (tip: number, sensitivity: number, thick = false): Setting => ({
  tip,
  sensitivity,
  widths: thick ? [8, 15, 24] : [1.2, 2.5, 4.5],
  slot: 1,
})
export const initial = {
  tool: 'pen' as 'pen' | 'marker' | 'eraser',
  previous: 'pen' as 'pen' | 'marker',
  pen: 'fountainPen' as Nib,
  marker: 'marker' as Nib,
  style: {
    fountainPen: defaults(0.75, 0.25),
    monoline: defaults(0, 0),
    brush: defaults(0.9, 0.82),
    pencil: defaults(0.2, 0.6),
    marker: defaults(0, 0, true),
    crayon: defaults(0, 0, true),
  },
  ink: '#215CE8',
  highlight: '#FFD440',
  rubber: 'standard' as Rubber,
  diameters: [10, 24, 48],
  diameterSlot: 1,
  onlyMarker: false,
  autoReturn: false,
  sideButton: true,
  straight: false,
  snap: true,
  delay: 0.45,
  paper: '点阵',
  paperColor: '纯白' as keyof typeof paperColors,
  questionFormat: '舒适' as (typeof questionFormats)[number],
  finger: false,
  enabled: true,
}
export type Prefs = typeof initial

// Match iPad QuestionLayout. Keep the original column and text metrics for
// returning to handwritten annotations made with earlier versions.
export function questionLayout(width: number, height: number, format: Prefs['questionFormat']) {
  const original = format === '原版'
  const wide = original ? width >= 960 : width >= 1100 && width > height
  const column = original ? Math.min(856, width * 0.665) : Math.min(1360, Math.round(width * 0.82))
  const automatic = Math.min(26, Math.max(17, Math.round(13 + width / 120)))
  const stem = original ? 17 : automatic + (format === '大字' ? 3 : 0)
  return { wide, column: wide ? column + 'px' : '100%', stem, body: stem - 1 }
}
export function preferences(): Prefs {
  try {
    return {
      ...initial,
      ...JSON.parse(localStorage.getItem('pad-pens-1') || '{}'),
      tool: 'pen',
      previous: 'pen',
      enabled: true,
    }
  } catch {
    return initial
  }
}
export function brush(p: Prefs): Brush {
  const tool = p[p.previous],
    s = p.style[tool]
  return {
    tool,
    width: s.widths[s.slot],
    color: p.previous === 'marker' ? p.highlight : p.ink,
    ...(s.pattern && { pattern: s.pattern }),
    ...(p.previous === 'pen' && { tip: s.tip, sensitivity: s.sensitivity }),
  }
}
export const unit = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1e5) / 1e5
export const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
export function mix(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}
export function record(points: Point[], layout: Layout, b: Brush): Stroke {
  const area =
    Object.keys(layout).find((k) => {
      if (['page', 'paper', 'options'].includes(k)) return false
      const { x, y, w, h } = layout[k]
      return w && h && points.every(([a, b]) => a >= x && a <= x + w && b >= y && b <= y + h)
    }) ?? (layout.page ? 'page' : 'material')
  const { x, y, w, h } = layout[area]
  return {
    ...b,
    id: crypto.randomUUID(),
    area,
    ...(area === 'page' && { aspect: h / w }),
    points: points.map(([a, b, p]) => [unit((a - x) / w), unit((b - y) / h), unit(p)]),
  }
}
export function decode(line: Stroke, layout: Layout): Point[] {
  const rect = layout[line.area]
  if (!rect || rect.w <= 0 || rect.h <= 0) return []
  const h = line.aspect ? line.aspect * rect.w : rect.h
  return line.points.map(([x, y, p]) => [rect.x + x * rect.w, rect.y + y * h, p])
}
export function width(b: Brush, p: number, edge = 1) {
  const pressure = b.sensitivity ?? (['pen', 'pencil', 'fountainPen'].includes(b.tool) ? 0.3 : 0)
  const gain = b.tool === 'brush' ? 1.55 : 1
  const taper = 1 - 0.9 * (b.tip || 0) * (1 - Math.min(1, edge))
  return Math.max(0.24, b.width * taper * Math.max(0.14, 1 + (2 * p - 1) * pressure * gain))
}
