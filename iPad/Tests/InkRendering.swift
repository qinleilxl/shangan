import QuartzCore
import SwiftUI

// The same native shape layers used on iPad are rendered into known sRGB
// coordinates. A screenshot alone can miss a subtle tint over existing ink.
@MainActor enum InkRenderingTests {
  static func run(_ pen: PenSettings) throws -> Stroke {
    HoldShapeTests.run()
    ArrowFitTests.run()
    AdjustmentTests.run()
    CurveFitTests.run()
    PolygonFixtures.run()
    func trace(_ stream: [(Double, Double, Double)]) -> [[Double]] {
      var filter = PencilTraceFilter()
      var runs = [[Double]]()
      var path = [Double]()
      for (x, y, t) in stream {
        let sample = StrokeSample(point: CGPoint(x: x, y: y), force: 0.5)
        switch filter.consume(sample, at: t) {
        case .ignore: continue
        case .append: break
        case .recover(let pending): path.append(pending.point.x)
        case .restart(let start):
          runs.append(path)
          path = [start.point.x]
        }
        path.append(x)
      }
      return runs + [path]
    }
    let stream: [(Double, Double, Double)] = [
      (80, 42, 1.0), (82, 45, 1.004), (610, 510, 1.008), (84, 46, 1.012),
      (900, 740, 1.014), (85, 45, 1.016), (85, 43, 1.010), (86, 46, 1.02),
      (700, 40, 1.6), (87, 47, 1.604),
    ]
    precondition(trace(stream) == [[80, 82, 84, 85, 86, 87]])
    func sweep(_ xs: [Double]) -> [[Double]] {
      trace(xs.enumerated().map { i, x in (x, 40, Double(i) / 240) })
    }
    for speed in [19.0, 46, 60] {
      let xs = (0...60).map { Double($0) * speed }
      precondition(sweep(xs) == [xs])
    }
    precondition(
      sweep([0, 5, 10, 160, 165, 170, 175, 180]) == [[0, 5, 10], [160, 165, 170, 175, 180]])
    precondition(sweep([0, 5, 10, 600, 12, 14, 15]) == [[0, 5, 10, 12, 14, 15]])
    precondition(sweep([0, 5, 10, 600]) == [[0, 5, 10]])
    var smoother = StrokeSmoother()
    var smoothed: [StrokeSample] = []
    for i in 0...40 {
      let p = CGPoint(x: Double(i) * 3, y: i % 2 == 0 ? 8.0 : 9.0)
      smoother.append(StrokeSample(point: p, force: 0.6), to: &smoothed)
      precondition(smoothed.last?.point == p)
    }
    precondition(smoothed.count == 41 && smoothed[0].point == CGPoint(x: 0, y: 8))
    precondition(smoothed.dropFirst().dropLast().allSatisfy { abs($0.point.y - 8.5) < 0.2 })
    precondition(smoothed.allSatisfy { $0.force == 0.6 })
    let corners = [
      CGPoint(x: 20, y: 20), CGPoint(x: 90, y: 20), CGPoint(x: 90, y: 90),
      CGPoint(x: 20, y: 90), CGPoint(x: 20, y: 20),
    ]
    smoothed.removeAll()
    smoother = StrokeSmoother()
    for p in corners { smoother.append(StrokeSample(point: p, force: 0.6), to: &smoothed) }
    precondition(smoothed.map(\.point) == corners)
    var preview = HoldPreview()
    let paperBounds = CGRect(x: 0, y: 0, width: 220, height: 180)
    precondition(preview.recognize(smoothed, in: paperBounds) && preview.closed)
    let captured = preview.points!.map(\.point)
    preview.moved(to: CGPoint(x: 21, y: 21))
    precondition(preview.points!.map(\.point) == captured)
    preview.moved(to: CGPoint(x: 36, y: 20))
    precondition(preview.closed && preview.points!.map(\.point) != captured)
    precondition(preview.recognize(Array(smoothed.prefix(2)), in: paperBounds) && !preview.closed)
    preview.moved(to: CGPoint(x: 90, y: 49))
    precondition(InkMath.distance(preview.points!.last!.point, CGPoint(x: 90, y: 49)) < 0.01)
    precondition(pen.choices == [.fountainPen, .monoline, .pencil, .brush])
    pen.select(.marker)
    precondition(pen.choices == [.marker, .crayon])
    pen.select(.pen)
    print(
      "Fast sweeps, outlier recovery, disjoint paths, live tip, smoothing and hold adjustment passed"
    )
    let layout = PaperLayout(size: CGSize(width: 240, height: 120), blocks: [:])
    pen.select(.pen)
    pen.nib = .fountainPen
    precondition(pen.tip == 0.75 && pen.sensitivity == 0.25)
    pen.tip = 0.82
    pen.sensitivity = 0.63
    pen.color = "#17253E"
    pen.thickness = 6
    var b = pen.brush
    precondition(InkShape.width(b, force: 0.8) > InkShape.width(b, force: 0.2) * 1.5)
    precondition(InkShape.width(b, force: 0.5, edge: 0) < InkShape.width(b, force: 0.5) / 2)
    b.sensitivity = 0
    precondition(InkShape.width(b, force: 0) == InkShape.width(b, force: 1))
    let actual = [
      StrokeSample(point: CGPoint(x: 150, y: 15), force: 0.5),
      StrokeSample(point: CGPoint(x: 150, y: 105), force: 0.5),
    ]
    let script = pen.brush.record(actual, layout: layout)
    precondition(script.tip == 0.82 && script.sensitivity == 0.63)
    let saved = try JSONDecoder().decode(Stroke.self, from: JSONEncoder().encode(script))
    precondition(Brush(saved).tip == pen.tip && Brush(saved).sensitivity == pen.sensitivity)
    pen.select(.marker)
    pen.nib = .marker
    pen.color = "#F434CF"
    pen.thickness = 28
    let line = [
      StrokeSample(point: CGPoint(x: 20, y: 60), force: 0.5),
      StrokeSample(point: CGPoint(x: 220, y: 60), force: 0.5),
    ]
    let marker = pen.brush.record(line, layout: layout)
    precondition(marker.sensitivity == nil && marker.tip == nil)
    let planes = InkPlanes()
    let paper = CALayer()
    paper.frame = layout.bounds
    paper.backgroundColor = CGColor(gray: 1, alpha: 1)
    paper.addSublayer(planes.lower)
    let printed = CALayer()
    printed.frame = CGRect(x: 60, y: 15, width: 12, height: 85)
    printed.backgroundColor = CGColor(red: 0.08, green: 0.18, blue: 0.32, alpha: 1)
    paper.addSublayer(printed)
    paper.addSublayer(planes.upper)
    func pixels() -> [[UInt8]] {
      let ctx = CGContext(
        data: nil, width: 240, height: 120, bitsPerComponent: 8, bytesPerRow: 960,
        space: CGColorSpace(name: CGColorSpace.sRGB)!,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
      paper.render(in: ctx)
      let bytes = ctx.data!.assumingMemoryBound(to: UInt8.self)
      return [65, 150, 100].map { x in (0..<3).map { i in bytes[(60 * 240 + x) * 4 + i] } }
    }
    planes.render([script], layout: layout)
    let plain = pixels()
    precondition(plain[0][0] < 60 && plain[1][0] < 60 && plain[2][0] > 250, "Layout \(plain)")
    func assertUnder() {
      let p = pixels()
      precondition(plain[0] == p[0] && plain[1] == p[1], "Tinted text \(p)")
      precondition(p[2][0] > 210 && p[2][1] < 210, "Missing highlight \(p)")
    }
    planes.begin(pen.brush, erasing: false)
    planes.draw(line, predicted: [], brush: pen.brush, aligned: false)
    assertUnder()
    planes.clearPreview()
    planes.render([script, marker], layout: layout)
    assertUnder()
    planes.render([marker, script], layout: layout)
    assertUnder()
    planes.begin(pen.brush, erasing: true)
    planes.erase([CGPoint(x: 150, y: 60)], diameter: 22, style: .stroke, only: true)
    let arrived = Stroke(
      id: "remote", tool: "pen", color: "#000000", width: 2, area: "material",
      points: [[0, 0, 0.1]])
    precondition(planes.applyingCuts(to: [marker, script, arrived]) == [script, arrived])
    planes.clearPreview()
    planes.render([marker, script], layout: layout)
    assertUnder()
    planes.render([script], layout: layout)
    precondition(pixels() == plain)
    pen.select(.pen)
    precondition(pen.tip == 0.82 && pen.sensitivity == 0.63)
    print(
      "Native live, restored and reordered highlights leave print and pen RGB unchanged. Erase, undo and pressure passed."
    )
    return script
  }
}

enum HoldShapeTests {
  static func run() {
    func area(_ points: [CGPoint]) -> CGFloat {
      zip(points, points.dropFirst()).reduce(CGFloat.zero) {
        $0 + $1.0.x * $1.1.y - $1.0.y * $1.1.x
      } / 2
    }
    func fit(_ points: [CGPoint]) -> [CGPoint] {
      guard let result = HoldShape.recognized(points) else { fatalError("Expected closed shape") }
      precondition(result.first == result.last && area(result) * area(points) > 0)
      return result
    }
    func stroke(_ coordinates: [(CGFloat, CGFloat)]) -> [CGPoint] {
      coordinates.map { CGPoint(x: $0.0, y: $0.1) }
    }
    let square = stroke([
      (53, 0), (61, 0), (62, 1), (99, 1), (100, 20), (102, 65), (102, 95),
      (76, 94), (30, 96), (3, 94), (0, 38), (0, 3), (16, 1), (44, 0),
    ])
    let aligned = fit(square)
    let width = aligned.map(\.x).max()! - aligned.map(\.x).min()!
    let height = aligned.map(\.y).max()! - aligned.map(\.y).min()!
    precondition(abs(width - height) < 0.01 && abs(width - 98) < 3)
    precondition(abs(abs(area(aligned)) - width * height) < 0.1)
    let box = stroke([(0, 0), (120, 0), (120, 48), (0, 48), (0, 0)])
    for angle in [CGFloat.pi / 4, -0.42] {
      let rotated = box.reversed().map { $0.applying(CGAffineTransform(rotationAngle: angle)) }
      let corrected = fit(rotated)
      precondition(abs(abs(area(corrected)) - 120 * 48) < 20)
      let front = corrected[1]
      let start = corrected[0]
      let heading = atan2(front.y - start.y, front.x - start.x)
      precondition(cos(4 * (heading - angle)) > 0.999)
    }
    func loop(_ sweep: CGFloat, _ aspect: CGFloat = 1) -> [CGPoint] {
      (0...144).map { i -> CGPoint in
        let t = CGFloat(i) / 144
        let angle = 0.62 + sweep * t * t
        let r = 50 + 1.2 * sin(CGFloat(i) * 1.17)
        return CGPoint(x: 120 + r * cos(angle), y: 250 + r * aspect * sin(angle))
      }
    }
    for sweep in [CGFloat.pi * 1.93, -.pi * 2] {
      let circle = fit(loop(sweep, 0.92))
      let radius = InkMath.distance(circle[0], circle[(circle.count - 1) / 2]) / 2
      precondition(abs(radius - 48) < 1 && abs(abs(area(circle)) - .pi * radius * radius) < 15)
    }
    // A tilted oval must retain both radii even when drawn backwards and
    // sampled at varying speeds. Check the fit in the intended local axes.
    func oval(_ a: CGFloat, _ b: CGFloat, at angle: CGFloat, sweep: CGFloat = 2 * .pi) -> [CGPoint]
    {
      (0...200).map { i in
        let t = CGFloat(i) / 200
        let phase = 0.8 + sweep * t * t
        let dx = a * cos(phase) + 0.75 * sin(1.3 * CGFloat(i))
        let dy = b * sin(phase) + 0.55 * cos(1.7 * CGFloat(i))
        return CGPoint(
          x: 180 + dx * cos(angle) - dy * sin(angle),
          y: 180 + dy * cos(angle) + dx * sin(angle))
      }
    }
    for (a, b, angle, sweep) in [
      (CGFloat(78), CGFloat(36), CGFloat(0), CGFloat.pi * 2),
      (68, 42, 0.58, -1.94 * .pi), (116, 17, 1.1, 2 * .pi), (71, 24, .pi / 2, -2 * .pi),
    ] {
      let result = fit(oval(a, b, at: angle, sweep: sweep))
      let local = result.map {
        CGPoint(x: $0.x - 180, y: $0.y - 180).applying(CGAffineTransform(rotationAngle: -angle))
      }
      precondition(abs(local.map(\.x).max()! - a) < 3 && abs(local.map(\.y).max()! - b) < 3)
      precondition(local.allSatisfy { abs(hypot($0.x / a, $0.y / b) - 1) < 0.08 })
    }
    let paper = CGRect(x: 0, y: 0, width: 640, height: 480)
    func held(_ raw: [CGPoint]) -> [CGPoint]? {
      var preview = HoldPreview()
      let samples = raw.map { StrokeSample(point: $0, force: 0.6) }
      guard preview.recognize(samples, in: paper), let adjusted = preview.points else { return nil }
      precondition(preview.closed == (adjusted.first?.point == adjusted.last?.point))
      preview.moved(to: CGPoint(x: 630, y: 470))
      precondition(preview.points?.count == adjusted.count)
      return adjusted.map(\.point)
    }
    func shaky(_ corners: [CGPoint]) -> [CGPoint] {
      var points = [corners[0]]
      for (a, b) in zip(corners, corners.dropFirst()) {
        for i in 1...32 {
          let t = CGFloat(i * i) / 1024
          points.append(
            CGPoint(
              x: a.x + (b.x - a.x) * t + 0.75 * sin(CGFloat(i) * 1.6),
              y: a.y + (b.y - a.y) * t + 0.6 * cos(CGFloat(i) * 1.1)))
        }
      }
      return points
    }
    let stairs = stroke([(40, 32), (120, 33), (121, 92), (215, 90), (213, 152), (310, 150)])
    let zigzag = stroke([(15, 98), (56, 28), (109, 107), (171, 42), (239, 127)])
    // Small steps on a long span used to be flattened by the single-line fit.
    let step = stroke([(10, 60), (150, 60), (150, 80), (350, 80)])
    for path in [stairs, zigzag, step, Array(zigzag.reversed())] {
      for samples in [path, shaky(path)] {
        guard let line = held(samples) else { fatalError("Missed folded line \(path)") }
        precondition(line.first != line.last)
        for joint in path {
          precondition(line.contains { InkMath.distance($0, joint) < 3.5 }, "Lost corner \(joint)")
        }
      }
    }
    let alignedSteps = held(stairs)!
    for (a, b) in zip(alignedSteps, alignedSteps.dropFirst()) {
      precondition(abs(a.x - b.x) < 0.001 || abs(a.y - b.y) < 0.001)
    }
    let halfCircle = oval(86, 70, at: 0.2, sweep: .pi)
    let wave = (0...120).map { i in
      CGPoint(x: 20 + CGFloat(i) * 2, y: 80 + sin(CGFloat(i) * 0.065) * 32)
    }
    for path in [halfCircle, wave] {
      guard let contour = held(path) else { fatalError("Missed free curve") }
      precondition(contour.count > 10 && contour.first == path.first && contour.last == path.last)
    }
    for path in [
      stroke([(45, 38), (51, 40), (50, 48), (58, 45)]),
      stroke([(60, 10), (60, 110), (60, 75), (50, 85)]),
    ] {
      precondition(held(path) == nil, "Freehand was snapped: \(path.prefix(3))")
    }
    precondition(held(stroke([(15, 30), (40, 32), (140, 31)]))?.count == 2)
    print("Tilted and narrow ellipses, steps, zigzags, open curves and hold adjustment passed")
    let rejected = [
      stroke([(0, 0), (10, 0), (10, 9), (0, 9), (0, 0)]),

      stroke([(0, 0), (80, 80), (80, 0), (0, 80), (0, 0)]),
      stroke([(0, 50), (100, 50), (51, 50), (50, 100), (51, 0), (1, 50)]),
      stroke([(0, 0), (120, 0), (120, 48), (0, 48), (0, 0), (85, 0), (0, 0)]),
      loop(.pi * 1.5), loop(.pi * 4), oval(112, 4, at: 0.35),
    ]
    for (index, path) in rejected.enumerated() {
      precondition(HoldShape.recognized(path) == nil, "Unexpected shape for case \(index)")
    }
    print(
      "Held squares, rotated rectangles, clockwise and reversed circles, open/complex strokes passed"
    )
  }
}

enum ArrowFitTests {
  static func run() {
    let tail = CGPoint.zero
    let tip = CGPoint(x: 110, y: 0)
    let up = CGPoint(x: 86, y: -14)
    let down = CGPoint(x: 86, y: 14)
    let base = CGPoint(x: 86, y: 0)
    let open = [tail, tip, up, tip, down]
    let hollow = [tail, base, up, tip, down, base]
    for (input, expected) in [
      (open, open), (open + [tip], open),
      ([tail, tip, up, down, tip], hollow), (hollow, hollow),
    ] {
      for angle in [CGFloat(0), CGFloat.pi / 2, -0.73, 2.81] {
        func place(_ p: CGPoint) -> CGPoint {
          let v = p.applying(CGAffineTransform(rotationAngle: angle))
          return CGPoint(x: v.x + 190, y: v.y + 210)
        }
        var rough = [place(input[0])]
        for (a, b) in zip(input, input.dropFirst()) {
          for i in 1...24 {
            let t = CGFloat(i * i) / 576
            let x = a.x + t * (b.x - a.x) + 0.7 * sin(CGFloat(i))
            let y = a.y + t * (b.y - a.y) + 0.65 * cos(CGFloat(i))
            rough.append(place(CGPoint(x: x, y: y)))
          }
        }
        for stroke in [input.map(place), rough, Array(rough.reversed())] {
          guard let arrow = HoldShape.arrow(stroke) else {
            fatalError("Missed arrow at angle \(angle)")
          }
          precondition(arrow.count == 4 * (expected.count - 1) + 1)
          for i in expected.indices {
            precondition(InkMath.distance(arrow[4 * i], place(expected[i])) < 3)
          }
        }
      }
    }
    for path in [
      [tail, tip, up, tip, up], [tail, base, tip, up, down],
      [tail, tip, up, down, tail], [tail, CGPoint(x: 60, y: 80), tip, base, tail],
      [tail, tip, up, tip, CGPoint(x: 70, y: 1)],
      [tail, CGPoint(x: 45, y: 52), CGPoint(x: 75, y: -43), tip, down],
      [tail, tip, up, base, down, base],
    ] {
      precondition(HoldShape.arrow(path) == nil, "False arrow for \(path)")
    }
    print("Held open and hollow arrows, noisy rotations, reverse input and rejection passed")
  }
}

enum AdjustmentTests {
  static func run() {
    let bounds = CGRect(x: 0, y: 0, width: 640, height: 480)
    func fit(_ path: [CGPoint]) -> HoldPreview {
      var preview = HoldPreview()
      let samples = path.map { StrokeSample(point: $0, force: 0.55) }
      precondition(preview.recognize(samples, in: bounds), "Unrecognized stroke \(path.prefix(4))")
      return preview
    }
    func near(_ a: CGPoint, _ b: CGPoint) -> Bool { InkMath.distance(a, b) < 0.001 }
    func exercise(_ path: [CGPoint], closed: Bool, free: Bool = false) {
      var preview = fit(path)
      precondition(preview.closed == closed && preview.freeform == free)
      let original = preview.points!.map(\.point)
      let center = preview.pivot
      let grab = path.last!
      func rotate(_ p: CGPoint, _ s: CGFloat) -> CGPoint {
        CGPoint(x: center.x - (p.y - center.y) * s, y: center.y + (p.x - center.x) * s)
      }
      for factor in [CGFloat(0.6), 1.12, 0.76] {
        preview.moved(to: rotate(grab, factor))
        precondition(preview.points!.count == original.count)
        for (v, p) in zip(preview.points!, original) {
          precondition(near(v.point, rotate(p, factor)), "Unexpected rotation about \(center)")
        }
      }
      preview.moved(to: CGPoint(x: 620, y: 455))
      let limited = preview.points!
      let ratios = zip(limited, original).compactMap { pair -> CGFloat? in
        let (p, q) = pair
        precondition(bounds.insetBy(dx: -0.01, dy: -0.01).contains(p.point))
        let before = InkMath.distance(q, center)
        return before > 0.01 ? InkMath.distance(p.point, center) / before : nil
      }
      precondition(ratios.max()! - ratios.min()! < 0.001)
      for _ in 0..<30 {
        preview.moved(to: rotate(grab, 0.7))
        preview.moved(to: grab)
      }
      precondition(preview.points!.map(\.point) == original)
      precondition(preview.closed == closed)
    }
    func pts(_ pairs: [(CGFloat, CGFloat)]) -> [CGPoint] {
      pairs.map { CGPoint(x: $0.0, y: $0.1) }
    }
    let triangle = pts([(180, 110), (236, 216), (119, 214), (180, 110)])
    let seam = pts([(183, 216), (120, 215), (180, 110), (236, 216), (189, 214)])
    let slanted = pts([(102, 140), (209, 126), (280, 208), (172, 231), (102, 140)])
    let concave = pts([
      (125, 115), (227, 118), (198, 160), (225, 207), (131, 208), (154, 162), (125, 115),
    ])
    for shape in [triangle, seam, slanted, concave] {
      exercise(shape, closed: true)
      exercise(Array(shape.reversed()), closed: true)
    }
    let box = fit(seam).points!
    precondition(box.count == 13 && box.first!.point == box.last!.point)
    for sides in 3...8 {
      for degrees in stride(from: 0, to: 180, by: 15) {
        let phase = CGFloat(degrees) * .pi / 180
        let corners = (0...sides).map { i -> CGPoint in
          let a = phase + 2 * .pi * CGFloat(i) / CGFloat(sides)
          return CGPoint(x: 220 + 78 * cos(a), y: 190 + 78 * sin(a))
        }
        var rough = [corners[0]]
        for (a, b) in zip(corners, corners.dropFirst()) {
          for i in 1...24 {
            let t = CGFloat(i) / 24
            rough.append(
              CGPoint(
                x: a.x + (b.x - a.x) * t + 0.9 * sin(t * 10),
                y: a.y + (b.y - a.y) * t + 0.8 * cos(t * 12)))
          }
        }
        let poly = fit(rough)
        precondition(
          poly.closed && !poly.freeform && poly.points!.count == sides * 4 + 1,
          "Lost \(sides)-gon at \(degrees) degrees, \(poly.points!.count) samples")
      }
    }
    let arrow = pts([(160, 180), (280, 180), (250, 164), (280, 180), (250, 196)])
    exercise(arrow, closed: false)
    exercise(Array(arrow.reversed()), closed: false)
    exercise(pts([(120, 124), (230, 126)]), closed: false)
    exercise(pts([(140, 151), (180, 153), (180, 180), (240, 180)]), closed: false)
    let wave = (0...96).map {
      CGPoint(x: 120 + CGFloat($0) * 2, y: 132 + 24 * sin(CGFloat($0) * 0.08))
    }
    exercise(wave, closed: false, free: true)
    let blob = (0...120).map { i -> CGPoint in
      let theta = CGFloat(i) * 2 * .pi / 120
      let r = 64 + 14 * sin(3 * theta) + 7 * cos(5 * theta)
      return CGPoint(x: 250 + r * cos(theta), y: 180 + r * sin(theta))
    }
    exercise(blob, closed: true, free: true)
    var line = fit(pts([(40, 60), (120, 60)]))
    line.moved(to: CGPoint(x: 40, y: 180))
    precondition(near(line.points![0].point, CGPoint(x: 40, y: 60)))
    precondition(near(line.points![1].point, CGPoint(x: 40, y: 180)))
    print(
      "Triangles, polygons, curves, no-drift rotation, edge scaling, forward and reverse arrow drag passed"
    )
  }
}

enum CurveFitTests {
  // The same noisy traces drive the numerical checks and the rendered comparison.
  static func traces(phase: CGFloat = 0, count: Int = 120) -> [[CGPoint]] {
    var line = [CGPoint]()
    var arc = [CGPoint]()
    var wave = [CGPoint]()
    var loop = [CGPoint]()
    for i in 0...count {
      let t = CGFloat(i) / CGFloat(count)
      let a = t * .pi
      let w = 3.2 * cos(15 * a + phase) + 1.6 * sin(33 * a - phase)
      let x = 16 + 119 * t
      line.append(CGPoint(x: x, y: 70 + w))
      let r = 58 + w * sin(a)
      arc.append(CGPoint(x: 224 - r * cos(a), y: 94 - r * sin(a)))
      wave.append(CGPoint(x: 300 + 140 * t, y: 66 + 32 * sin(2 * a) + w))
      let radius = 44 + 9 * sin(6 * a) + 4 * cos(10 * a) + 0.75 * w
      loop.append(CGPoint(x: 523 + 1.18 * radius * cos(2 * a), y: 69 + radius * sin(2 * a)))
    }
    return [line, arc, wave, loop]
  }

  static func run() {
    let sheet = CGRect(x: 0, y: 0, width: 600, height: 132)
    func fit(_ points: [CGPoint]) -> [CGPoint] {
      var preview = HoldPreview()
      let samples = points.enumerated().map {
        StrokeSample(point: $0.element, force: $0.offset.isMultiple(of: 2) ? 0.2 : 0.9)
      }
      precondition(preview.recognize(samples, in: sheet))
      let result = preview.points!
      precondition(
        result.allSatisfy {
          $0.force == 0.5 && sheet.insetBy(dx: -0.01, dy: -0.01).contains($0.point)
        })
      return result.map(\.point)
    }
    func turns(_ points: [CGPoint]) -> [CGFloat] {
      (1..<(points.count - 1)).map { i -> CGFloat in
        let a = points[i - 1]
        let b = points[i]
        let c = points[i + 1]
        let x = b.x - a.x
        let y = b.y - a.y
        let u = c.x - b.x
        let v = c.y - b.y
        return atan2(x * v - y * u, x * u + y * v)
      }
    }
    for count in [80, 120, 224] {
      for phase in [CGFloat(0), 0.65, 1.3, 2.4] {
        let raw = traces(phase: phase, count: count)
        let line = fit(raw[0])
        precondition(line.count == 2 && line[0].y == line[1].y, "Wavy line \(phase) / \(count)")
        for input in [raw[1], Array(raw[1].reversed())] {
          let arc = fit(input)
          precondition(arc.first == input.first && arc.last == input.last)
          let angles = turns(arc)
          precondition(
            angles.count > 20 && angles.max()! - angles.min()! < 0.0001,
            "Uneven arc \(phase) / \(count)")
          precondition(abs(abs(angles.reduce(0, +)) - .pi) < 0.2)
        }
        let wave = fit(raw[2])
        precondition(wave.first == raw[2].first && wave.last == raw[2].last)
        let ys = wave.map(\.y)
        precondition(ys.max()! > 89 && ys.min()! < 43, "S curve lost a bend")
        let bends = turns(wave)
        precondition(
          bends.map(abs).max()! < 0.24 && bends.map(abs).reduce(0, +) < 5,
          "Ripple \(phase) / \(count)")
        let loop = fit(raw[3])
        precondition(loop.first == loop.last)
        // Include the join. A closed outline must not have a kink at pen-down.
        let outline = turns(loop + [loop[1]])
        precondition(
          outline.map(abs).max()! < 0.38 && outline.map(abs).reduce(0, +) < 13,
          "Rough loop \(phase) / \(count)")
      }
    }
    let circle = (0...120).map { i -> CGPoint in
      let t = CGFloat(i) * 2 * .pi / 120
      return CGPoint(x: 56 + 56 * cos(t), y: max(0, 53 + 56 * sin(t)))
    }
    let edge = fit(circle)
    let box = edge.reduce(CGRect.null) { $0.union(CGRect(origin: $1, size: .zero)) }
    precondition(abs(box.width - box.height) < 0.2)
    print("Noisy lines, arcs in both directions, S curves, closed seams and edge fit passed")
  }
}

enum PolygonFixtures {
  static let raised = [
    (-76, 56), (-76, -4), (-27, -4), (-27, -54), (27, -54), (27, -4), (76, -4), (76, 56),
  ]
  static let notch = [
    (-72, 55), (-72, -55), (-26, -55), (-26, 4), (24, 4), (24, -55), (72, -55), (72, 55),
  ]
  static let steps = [
    (-78, 52), (-78, 14), (-27, 14), (-27, -21), (20, -21), (20, -55), (78, -55), (78, 52),
  ]
  static let cross = [
    (-72, 19), (-72, -19), (-20, -19), (-20, -66), (20, -66), (20, -19), (72, -19), (72, 19),
    (20, 19), (20, 66), (-20, 66), (-20, 19),
  ]
  static let irregular = [
    (-80, 50), (-68, -18), (-20, -9), (5, -59), (43, -22), (75, -34), (61, 48),
  ]
  static func trace(
    _ corners: [(Int, Int)], scale: CGFloat, angle: CGFloat, seed: Int, noise: CGFloat,
    rounding: Int, gap: Int
  ) -> [CGPoint] {
    let rotate = CGAffineTransform(rotationAngle: angle)
    let verts = corners.map {
      CGPoint(x: CGFloat($0.0) * scale, y: CGFloat($0.1) * scale).applying(rotate)
    }
    var pts = [CGPoint]()
    for i in verts.indices {
      let a = verts[i]
      let b = verts[(i + 1) % verts.count]
      let count = max(6, Int(InkMath.distance(a, b) / 2.4))
      for j in 0..<count {
        let t = CGFloat(j) / CGFloat(count)
        let k = CGFloat(pts.count) + CGFloat(seed) * 9
        let dx = noise * (sin(k * 0.32) + 0.33 * sin(k * 1.6))
        let dy = noise * (cos(k * 0.27) + 0.33 * sin(k * 1.3))
        pts.append(
          CGPoint(x: 240 + a.x + (b.x - a.x) * t + dx, y: 184 + a.y + (b.y - a.y) * t + dy))
      }
    }
    for _ in 0..<rounding {
      let raw = pts
      for i in pts.indices {
        let a = raw[(i + raw.count - 1) % raw.count]
        let b = raw[i]
        let c = raw[(i + 1) % raw.count]
        pts[i] = CGPoint(x: (a.x + 2 * b.x + c.x) / 4, y: (a.y + 2 * b.y + c.y) / 4)
      }
    }
    let start = (seed * 37) % pts.count
    let path = Array(pts[start...]) + Array(pts.prefix(start + 1))
    return Array(path.dropLast(gap))
  }
  static func shapes() -> [[CGPoint]] {
    [raised, notch, steps, cross].enumerated().map { i, shape in
      let raw = trace(
        shape, scale: 0.75, angle: 0, seed: 4 * (i + 1), noise: 2.25, rounding: 5, gap: 3)
      return raw.map { CGPoint(x: $0.x - 240 + 75 + CGFloat(i) * 150, y: $0.y - 184 + 66) }
    }
  }

  static func run() {
    let sheet = CGRect(x: 0, y: 0, width: 550, height: 420)
    for corners in [raised, notch, steps, cross] {
      for scale in [CGFloat(0.48), 0.8, 1.25] {
        for seed in 0..<36 {
          let raw = trace(
            corners, scale: scale, angle: CGFloat(seed % 4) * 0.28, seed: seed,
            noise: scale * 2.2, rounding: 2 + seed % 7, gap: seed % 5)
          let path = seed.isMultiple(of: 2) ? raw : Array(raw.reversed())
          var preview = HoldPreview()
          let samples = path.map { StrokeSample(point: $0, force: 0.5) }
          precondition(preview.recognize(samples, in: sheet) && preview.closed && !preview.freeform)
          let points = preview.points!.map(\.point)
          precondition(points.count == corners.count * 4 + 1, "Step was lost or split")
          let vertices = stride(from: 0, to: points.count - 1, by: 4).map { points[$0] }
          var positive = 0
          for i in vertices.indices {
            let a = vertices[i]
            let b = vertices[(i + 1) % vertices.count]
            let c = vertices[(i + 2) % vertices.count]
            let ux = b.x - a.x
            let uy = b.y - a.y
            let vx = c.x - b.x
            let vy = c.y - b.y
            precondition(hypot(ux, uy) >= 6 && abs(ux * vx + uy * vy) < 0.001)
            if ux * vy - uy * vx > 0 { positive += 1 }
          }
          precondition(abs(positive * 2 - vertices.count) == 4, "Lost an inward corner")
        }
      }
    }
    let oblique = trace(
      irregular, scale: 0.9, angle: 0.27, seed: 0, noise: 1.6, rounding: 3, gap: 3)
    let polygon = HoldShape.recognized(oblique)
    precondition(polygon?.count == irregular.count * 4 + 1 && polygon?.first == polygon?.last)
    print("432 closed right-angle outlines and an oblique concave polygon passed")
  }
}
