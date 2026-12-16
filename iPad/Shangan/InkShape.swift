import SwiftUI

extension Brush {
  init(_ line: Stroke) {
    let nib = Nib(rawValue: line.tool) ?? .pen
    // Pre-1.2 pressure curves were 0.7 + 0.6 * force for these three nibs.
    let legacyPressure = [.pen, .pencil, .fountainPen].contains(nib)
    self.init(
      nib: nib, color: line.color, width: line.width,
      pattern: line.pattern.flatMap(Pattern.init(rawValue:)) ?? .solid,
      straight: false, hold: nil, tip: line.tip ?? 0,
      sensitivity: line.sensitivity ?? (legacyPressure ? 0.3 : 0))
  }

  var belowText: Bool { nib == .marker }
  var opacity: Double {
    switch nib {
    case .marker: 0.56
    case .pencil: 0.82
    case .crayon: 0.78
    default: 1
    }
  }

  func record(_ samples: [StrokeSample], layout: PaperLayout) -> Stroke {
    let (area, rect) = layout.anchor(for: samples.map(\.point))
    var line = StrokeConversion.encode(
      samples, area: area, rect: rect, tool: nib.rawValue, color: color,
      width: width, pattern: pattern)
    if nib.writing {
      line.tip = tip
      line.sensitivity = sensitivity
    }
    return line
  }
}

// The tool preview, live drawing, persistent layers and snapshot renderer all use
// this outline. The saved points remain unmodified by the width and taper curves.
enum InkShape {
  static func width(_ brush: Brush, force: Double, edge: Double = 1) -> Double {
    guard brush.nib.writing else { return brush.width }
    let pressure = min(1, max(0, force))
    let gain = brush.nib == .brush ? 1.55 : 1.0
    let response = max(0.14, 1 + (2 * pressure - 1) * brush.sensitivity * gain)
    let taper = 1 - 0.9 * brush.tip * (1 - min(1, max(0, edge)))
    return max(0.24, brush.width * response * taper)
  }

  static func preview(brush: Brush, size: CGSize) -> CGPath {
    let b = Brush(
      nib: brush.nib, color: brush.color,
      width: brush.nib.writing ? 3 + 1.6 * brush.width : brush.width, pattern: brush.pattern,
      straight: brush.straight, hold: brush.hold, tip: brush.tip, sensitivity: brush.sensitivity)
    let wave = (0...100).map { n -> StrokeSample in
      let t = Double(n) / 100
      let x = 20 + (size.width - 40) * t
      let y = size.height * (0.5 + (brush.straight ? 0 : 0.28 * sin(t * 2 * .pi)))
      return StrokeSample(point: CGPoint(x: x, y: y), force: 0.08 + 0.9 * sin(t * .pi))
    }
    return path(wave, brush: b)
  }

  static func path(
    _ samples: [StrokeSample], brush: Brush,
    taperStart: Bool = true, taperEnd: Bool = true
  ) -> CGPath {
    guard let first = samples.first else { return CGMutablePath() }
    if samples.count == 1 {
      let r = width(brush, force: first.force) / 2
      return CGPath(
        ellipseIn: CGRect(x: first.point.x - r, y: first.point.y - r, width: 2 * r, height: 2 * r),
        transform: nil)
    }
    if !brush.nib.writing || (brush.tip == 0 && brush.sensitivity == 0) {
      let center = CGMutablePath()
      smooth(samples.map(\.point), to: center)
      let line: CGPath =
        brush.pattern == .solid
        ? center : center.copy(dashingWithPhase: 0, lengths: brush.pattern.intervals(brush.width))
      return line.copy(
        strokingWithWidth: brush.width, lineCap: .round, lineJoin: .round, miterLimit: 1)
    }
    let path = CGMutablePath()
    if brush.pattern == .solid {
      outline(samples, brush, path, taperStart: taperStart, taperEnd: taperEnd)
    } else {
      for chunk in InkMath.segments(samples, pattern: brush.pattern, width: brush.width) {
        outline(chunk, brush, path, taperStart: false, taperEnd: false)
      }
    }
    return path
  }

  private static func smooth(_ points: [CGPoint], to path: CGMutablePath, join: Bool = false) {
    guard let first = points.first, let last = points.last else { return }
    if join { path.addLine(to: first) } else { path.move(to: first) }
    for i in 1..<(max(1, points.count - 1)) {
      let a = points[i]
      let b = points[i + 1]
      path.addQuadCurve(to: CGPoint(x: (a.x + b.x) / 2, y: (a.y + b.y) / 2), control: a)
    }
    path.addLine(to: last)
  }

  // The taper is measured in points along the paper, independent of Pencil
  // sampling rate. Leave two-point ruler lines and single dots full width.
  private static func outline(
    _ s: [StrokeSample], _ b: Brush, _ path: CGMutablePath,
    taperStart: Bool, taperEnd: Bool
  ) {
    let end = s.count - 1
    guard end > 0 else { return }
    var leading = [CGPoint]()
    var trailing = [CGPoint]()
    leading.reserveCapacity(s.count)
    trailing.reserveCapacity(s.count)
    let reach = max(4, b.width * (2 + b.tip * 4))
    var remaining = [Double](repeating: reach, count: s.count)
    if end > 1 && taperEnd && b.tip > 0 {
      remaining[end] = 0
      for i in (0..<end).reversed() {
        remaining[i] = remaining[i + 1] + InkMath.distance(s[i].point, s[i + 1].point)
        if remaining[i] >= reach { break }
      }
    }
    var start: Double = taperStart && end > 1 ? 0 : reach
    var r0 = 0.0
    var r1 = 0.0
    for i in s.indices {
      let a = s[max(0, i - 1)]
      let p = s[i]
      let z = s[min(i + 1, end)]
      start += InkMath.distance(a.point, p.point)
      let force = (a.force + 2 * p.force + z.force) / 4
      let r = width(b, force: force, edge: min(start, remaining[i]) / reach) / 2
      let d = max(0.0001, InkMath.distance(a.point, z.point))
      let nx = (a.point.y - z.point.y) * r / d
      let ny = (z.point.x - a.point.x) * r / d
      leading.append(CGPoint(x: p.point.x + nx, y: p.point.y + ny))
      trailing.append(CGPoint(x: p.point.x - nx, y: p.point.y - ny))
      if i == 0 { r0 = r }
      if i == end { r1 = r }
    }
    smooth(leading, to: path)
    smooth(trailing.reversed(), to: path, join: true)
    path.closeSubpath()
    // Clockwise in the unflipped Core Graphics coordinate space, like the rails.
    for (p, r) in [(s[0].point, r0), (s[end].point, r1)] {
      path.move(to: CGPoint(x: p.x + r, y: p.y))
      path.addArc(center: p, radius: r, startAngle: 0, endAngle: -2 * .pi, clockwise: true)
      path.closeSubpath()
    }
  }
}
