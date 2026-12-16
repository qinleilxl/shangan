import Foundation

enum EraserStyle: String, Codable, CaseIterable {
  case precision = "精细橡皮擦"
  case standard = "标准橡皮擦"
  case stroke = "笔画橡皮擦"
}

enum InkEraser {
  static func erase(
    _ lines: [Stroke], layout: PaperLayout, path: [CGPoint], diameter: CGFloat, style: EraserStyle,
    highlighterOnly: Bool, nearby: ((CGRect) -> [Stroke])? = nil
  ) -> [Stroke] {
    guard let start = path.first, diameter > 0 else { return lines }
    let sweep =
      path.count == 1 ? [Sweep(start, start)] : zip(path, path.dropFirst()).map(Sweep.init)
    var result: [Stroke] = []
    result.reserveCapacity(lines.count)
    for line in lines {
      guard !highlighterOnly || line.tool == "marker",
        let rect = layout.rect(for: line), !rect.isEmpty,
        let first = line.points.first, first.count == 3
      else {
        result.append(line)
        continue
      }
      // Include the round end caps of both pieces left after a cut.
      let brush = Brush(line)
      let minimum = style == .standard ? max(2, line.width, diameter * 0.25) : 0
      func position(_ p: [Double]) -> CGPoint {
        CGPoint(x: rect.minX + p[0] * rect.width, y: rect.minY + p[1] * rect.height)
      }
      // A fractional sample index locates each cut without resampling the rest of the stroke.
      var cuts: [ClosedRange<CGFloat>] = []
      var a = position(first)
      let count = max(1, line.points.count - 1)
      scan: for i in 0..<count {
        let next = line.points[min(i + 1, line.points.count - 1)]
        guard next.count == 3 else {
          cuts.removeAll()
          break
        }
        let b = position(next)
        let force = (line.points[i][2] + next[2]) / 2
        let radius = (diameter + InkShape.width(brush, force: force)) / 2
        for leg in sweep {
          guard let span = leg.intersection(a, b, radius: radius) else { continue }
          cuts.append((CGFloat(i) + span.lowerBound)...(CGFloat(i) + span.upperBound))
          if style == .stroke || line.points.count == 1 { break scan }
        }
        a = b
      }
      guard !cuts.isEmpty else {
        result.append(line)
        continue
      }
      guard style != .stroke, line.points.count > 1 else { continue }

      func sample(_ index: CGFloat) -> [Double] {
        let i = Int(index)
        let f = index - CGFloat(i)
        let p = line.points[i]
        guard f > 0 else { return p }
        let q = line.points[i + 1]
        return (0..<3).map { j in
          let value = p[j] + f * (q[j] - p[j])
          return (value * 100000).rounded() / 100000
        }
      }
      func keep(from start: CGFloat, to end: CGFloat) {
        guard end > start else { return }
        var points = [sample(start)]
        let lower = Int(start) + 1
        let upper = Int(end.rounded(.up))
        if lower < upper { points.append(contentsOf: line.points[lower..<upper]) }
        points.append(sample(end))
        if minimum > 0 {
          var length: CGFloat = 0
          var last = position(points[0])
          for p in points.dropFirst() {
            let next = position(p)
            length += hypot(next.x - last.x, next.y - last.y)
            if length >= minimum { break }
            last = next
          }
          guard length >= minimum else { return }
        }
        var piece = line
        piece.id = UUID().uuidString
        piece.points = points
        result.append(piece)
      }
      // Adjacent sweeps may overlap or cross the same segment in reverse order.
      if sweep.count > 1 { cuts.sort { $0.lowerBound < $1.lowerBound } }
      var merged: [ClosedRange<CGFloat>] = []
      for cut in cuts {
        if let last = merged.last, last.upperBound >= cut.lowerBound {
          merged[merged.count - 1] = last.lowerBound...max(last.upperBound, cut.upperBound)
        } else {
          merged.append(cut)
        }
      }
      var cursor: CGFloat = 0
      for cut in merged {
        var lo = cut.lowerBound
        var hi = cut.upperBound
        if style == .standard {
          // Grow only along ink the circle actually touched. Enlarging the hit
          // circle would also erase neighboring letters and parallel rules.
          let reach = min(28, max(6, diameter * 0.55, line.width * 0.7))
          func extend(_ index: CGFloat, _ direction: Int) -> CGFloat {
            let center = position(sample(index))
            let box = CGRect(origin: center, size: .zero).insetBy(dx: -reach, dy: -reach)
            var junctions: [(CGPoint, CGPoint)] = []
            for other in nearby?(box) ?? lines
            where other.id != line.id
              && (other.tool == "marker") == (line.tool == "marker")
            {
              guard let frame = layout.rect(for: other), !frame.isEmpty else { continue }
              let ps = StrokeConversion.points(other, rect: frame)
              for (a, b) in zip(ps, ps.dropFirst()) {
                if max(a.point.x, b.point.x) >= box.minX && min(a.point.x, b.point.x) <= box.maxX
                  && max(a.point.y, b.point.y) >= box.minY && min(a.point.y, b.point.y) <= box.maxY
                {
                  junctions.append((a.point, b.point))
                }
              }
            }
            var here = index
            var a = center
            var remaining = reach
            while remaining > 0 {
              let vertex = direction > 0 ? Int(here) + 1 : Int(ceil(here)) - 1
              guard line.points.indices.contains(vertex) else { return here }
              let b = position(line.points[vertex])
              let length = InkMath.distance(a, b)
              if length > 0.00001 {
                var t = min(1, remaining / length)
                var stop = false
                for (p, q) in junctions {
                  if let hit = crossing(a, b, p, q), hit <= t {
                    t = hit
                    stop = true
                  }
                }
                if stop || t < 1 { return here + (CGFloat(vertex) - here) * t }
              }
              remaining -= length
              let next = vertex + direction
              if line.points.indices.contains(next) {
                let c = position(line.points[next])
                let dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)
                // Stop at a pronounced bend such as the apex of a handwritten A.
                if dot < 0.55 * length * InkMath.distance(b, c) { return CGFloat(vertex) }
              }
              a = b
              here = CGFloat(vertex)
            }
            return here
          }
          lo = extend(lo, -1)
          hi = extend(hi, 1)
        }
        keep(from: cursor, to: lo)
        cursor = max(cursor, hi)
      }
      keep(from: cursor, to: CGFloat(count))
    }
    return result
  }

  private static func crossing(_ a: CGPoint, _ b: CGPoint, _ p: CGPoint, _ q: CGPoint) -> CGFloat? {
    let dx = b.x - a.x
    let dy = b.y - a.y
    let ex = q.x - p.x
    let ey = q.y - p.y
    let det = dx * ey - dy * ex
    guard abs(det) > 0.000001 else { return nil }
    let t = ((p.x - a.x) * ey - (p.y - a.y) * ex) / det
    let u = ((p.x - a.x) * dy - (p.y - a.y) * dx) / det
    return (0...1).contains(t) && (0...1).contains(u) ? t : nil
  }

  // A moving eraser sweeps out a rectangle and two semicircular caps. Intersect
  // with the complete segment so a fast swipe cannot skip sparse pencil samples.
  private struct Sweep {
    let p, q: CGPoint
    let length, ux, uy: CGFloat

    init(_ p: CGPoint, _ q: CGPoint) {
      self.p = p
      self.q = q
      length = hypot(q.x - p.x, q.y - p.y)
      ux = length == 0 ? 0 : (q.x - p.x) / length
      uy = length == 0 ? 0 : (q.y - p.y) / length
    }

    func intersection(_ a: CGPoint, _ b: CGPoint, radius r: CGFloat) -> ClosedRange<CGFloat>? {
      guard max(a.x, b.x) >= min(p.x, q.x) - r, min(a.x, b.x) <= max(p.x, q.x) + r,
        max(a.y, b.y) >= min(p.y, q.y) - r, min(a.y, b.y) <= max(p.y, q.y) + r
      else { return nil }
      let dx = b.x - a.x
      let dy = b.y - a.y
      let square = dx * dx + dy * dy
      var lo: CGFloat = 1
      var hi: CGFloat = 0
      func disk(_ center: CGPoint) {
        let x = center.x - a.x
        let y = center.y - a.y
        if square == 0 {
          if x * x + y * y <= r * r {
            lo = 0
            hi = 1
          }
          return
        }
        let cross = x * dy - y * dx
        let delta = r * r * square - cross * cross
        guard delta > 0 else { return }
        let dot = x * dx + y * dy
        let root = sqrt(delta)
        let l = max(0, (dot - root) / square)
        let h = min(1, (dot + root) / square)
        if l < h {
          lo = min(lo, l)
          hi = max(hi, h)
        }
      }
      disk(p)
      if length > 0 {
        disk(q)
        var left: CGFloat = 0
        var right: CGFloat = 1
        func clip(_ origin: CGFloat, _ d: CGFloat, _ low: CGFloat, _ high: CGFloat) -> Bool {
          if d == 0 { return origin >= low && origin <= high }
          let t = (low - origin) / d
          let u = (high - origin) / d
          left = max(left, min(t, u))
          right = min(right, max(t, u))
          return left < right
        }
        let x = a.x - p.x
        let y = a.y - p.y
        if clip(x * ux + y * uy, dx * ux + dy * uy, 0, length),
          clip(y * ux - x * uy, dy * ux - dx * uy, -r, r)
        {
          lo = min(lo, left)
          hi = max(hi, right)
        }
      }
      return lo < hi ? lo...hi : nil
    }
  }
}
