import AppKit
import PencilKit
import SwiftUI

@main struct SnapshotTests {
  @MainActor static func main() async throws {
    let scratchURL = URL(fileURLWithPath: CommandLine.arguments[1])
    let site = Site()
    let app = Study(site: site)
    app.sample()
    let sample = Sample.fresh()
    precondition(!sample.questions.contains { $0.answer != nil || $0.guide != nil })
    let stroke = Stroke(
      id: "red", tool: "pen", color: "#DC3C4A", width: 3, area: "paper",
      points: [[0.13, 0.235, 0.4], [0.21, 0.22, 0.5], [0.25, 0.26, 0.55], [0.29, 0.24, 0.7]])
    let record = InkWrite(id: "test-123", question: "question-2", revision: "", strokes: [stroke])
    let payload = try JSONEncoder().encode(record)
    try payload.write(to: scratchURL.appending(path: "ink-test.json"))
    let drawing = StrokeConversion.pencil(stroke, size: CGSize(width: 800, height: 300))!
    let converted = StrokeConversion.record(
      drawing, area: "paper", size: CGSize(width: 800, height: 300), color: stroke.color, width: 3)!
    precondition(converted.points == stroke.points)
    let book = Notebook(
      site: site, id: "scratch-test-" + UUID().uuidString, question: sample.question.id,
      localOnly: true, directory: scratchURL)
    await book.open()
    book.change([stroke])
    book.undo()
    precondition(book.strokes.isEmpty && book.canRedo)
    book.redo()
    precondition(book.strokes == [stroke])
    let resume = Notebook(
      site: site, id: book.id, question: book.question, localOnly: true, directory: scratchURL)
    await resume.open()
    precondition(resume.strokes == [stroke])
    let suite = "sg-ink-test-" + UUID().uuidString
    let storage = UserDefaults(suiteName: suite)!
    defer { storage.removePersistentDomain(forName: suite) }
    let pen = PenSettings(defaults: storage)
    precondition(pen.questionFormat == .comfortable && pen.paperColor == .white)
    let landscape = CGSize(width: 1376, height: 1032)
    let regular = QuestionLayout(size: landscape, format: pen.questionFormat)
    let original = QuestionLayout(size: landscape, format: .original)
    let large = QuestionLayout(size: landscape, format: .large)
    precondition(original.stemSize == 17 && original.bodySize == 16 && original.columnWidth == 856)
    precondition(regular.stemSize == 24 && regular.bodySize == 23)
    precondition(regular.columnWidth > landscape.width * 0.8 && regular.columnWidth < landscape.width)
    precondition(large.columnWidth == regular.columnWidth && large.bodySize > regular.bodySize)
    for width: CGFloat in [375, 590, 834, 1024, 1032, 1194] {
      let portrait = QuestionLayout(size: CGSize(width: width, height: 1376), format: .comfortable)
      precondition(portrait.columnWidth == width && portrait.stemSize >= original.stemSize)
    }
    pen.questionFormat = .large
    pen.paperColor = .cream
    pen.paper = .grid
    pen.select(.marker)
    pen.nib = .crayon
    pen.color = "#F99AB7"
    pen.thickness = 18
    pen.pattern = .dashed
    pen.pencilTap()
    precondition(pen.instrument == .eraser)
    pen.pencilTap()
    precondition(
      pen.instrument == .marker && pen.nib == .crayon && pen.thickness == 18
        && pen.pattern == .dashed)
    pen.autoReturn = true
    pen.select(.eraser)
    pen.erased()
    precondition(pen.instrument == .marker)
    let loaded = PenSettings(defaults: storage)
    precondition(loaded.questionFormat == .large && loaded.paperColor == .cream && loaded.paper == .grid)
    pen.questionFormat = .comfortable
    pen.paperColor = .white
    pen.paper = .dots
    loaded.select(.marker)
    precondition(loaded.brush == pen.brush)
    pen.select(.pen)
    precondition(pen.nib == .fountainPen && pen.thickness == 2.5 && pen.pattern == .solid)
    let key = "Shangan.brushes.2"
    let saved = storage.data(forKey: key)!
    var old = try JSONSerialization.jsonObject(with: saved) as! [String: Any]
    old["pen"] = "pen"
    old["marker"] = "underline"
    old["questionFormat"] = nil
    old["paperColor"] = nil
    old["paper"] = SheetStyle.lines.rawValue
    storage.set(try JSONSerialization.data(withJSONObject: old), forKey: key)
    let migrated = PenSettings(defaults: storage)
    precondition(migrated.questionFormat == .comfortable && migrated.paperColor == .white && migrated.paper == .lines)
    precondition(migrated.nib == .fountainPen)
    migrated.select(.marker)
    precondition(migrated.nib == .marker && migrated.color == "#F99AB7")
    let legacy = Stroke(
      id: "old", tool: "underline", color: stroke.color, width: 2, area: stroke.area,
      points: stroke.points)
    precondition(Brush(legacy).nib == .underline && Brush(stroke).nib == .pen)
    storage.set(saved, forKey: key)
    let start = CGPoint(x: 88, y: 220)
    let end = CGPoint(x: 728, y: 225)
    let path = [start, CGPoint(x: 260, y: 237), CGPoint(x: 520, y: 207), end]
    precondition(InkMath.straightEnough(path))
    precondition(!InkMath.straightEnough([start, CGPoint(x: 320, y: 430), end]))
    precondition(!InkMath.straightEnough([start, CGPoint(x: 98, y: 220)]))
    precondition(InkMath.aligned(start, end).y == start.y)
    let layout1 = PaperLayout(
      size: CGSize(width: 1000, height: 800),
      blocks: [
        "stem": CGRect(x: 20, y: 10, width: 620, height: 260),
        "option-A": CGRect(x: 20, y: 280, width: 640, height: 50),
      ])
    precondition(layout1.anchor(for: [start, path[1]]).0 == "stem")
    let frame = layout1.anchor(for: path)
    precondition(frame.0 == "page")
    let samples = path.map { StrokeSample(point: $0, force: 0.65) }
    let free = StrokeConversion.encode(
      samples, area: frame.0, rect: frame.1, tool: "monoline", color: "#215CE8", width: 2,
      pattern: .dashed)
    let layout2 = PaperLayout(size: CGSize(width: 1000, height: 1850), blocks: [:])
    let restored = StrokeConversion.points(free, rect: layout2.rect(for: free)!)
    precondition(InkMath.distance(restored.last!.point, end) < 0.01)
    let narrow = PaperLayout(size: CGSize(width: 750, height: 1200), blocks: [:])
    let resized = StrokeConversion.points(free, rect: narrow.rect(for: free)!)
    precondition(
      abs(resized[0].point.x - start.x * 0.75) < 0.01
        && abs(resized[0].point.y - start.y * 0.75) < 0.01)
    for pattern in Pattern.allCases {
      let parts = InkMath.segments(samples, pattern: pattern, width: 2)
      precondition(pattern == .solid ? parts.count == 1 : parts.count > 12)
      precondition(parts.allSatisfy { $0.count >= 2 })
    }
    let dashed = StrokeConversion.pieces(free, rect: frame.1)
    precondition(dashed.count > 1)
    let strokes = try PKDrawing(data: PKDrawing(strokes: dashed).dataRepresentation()).strokes
    precondition(strokes.count == dashed.count)
    let script = try InkRenderingTests.run(pen)
    pen.eraserStyle = .precision
    pen.eraserSlot = 2
    pen.eraserDiameter = 56
    pen.highlighterOnly = true
    let restoredPen = PenSettings(defaults: storage)
    precondition(restoredPen.eraserStyle == .precision && restoredPen.eraserDiameter == 56)
    precondition(
      restoredPen.highlighterOnly && restoredPen.tip == 0.82 && restoredPen.sensitivity == 0.63)
    pen.eraserStyle = .standard
    pen.eraserSlot = 1
    pen.highlighterOnly = false
    pen.tip = 0.75
    pen.sensitivity = 0.25
    pen.thickness = 2.5
    let testRecord = InkWrite(
      id: "test-123", question: "question-2", revision: "", strokes: [stroke, free, script])
    try JSONEncoder().encode(testRecord).write(to: scratchURL.appending(path: "ink-test.json"))
    book.change([stroke, free])
    book.undo()
    precondition(book.strokes == [stroke])
    print(
      "Brush presets, eraser switching, line detection, page geometry, fragment round trip and undo passed"
    )
    let marker = Stroke(
      id: "after-writing", tool: "marker", color: "#F434CF", width: 22, area: "stem",
      points: [[0.18, 0.29, 0.5], [0.425, 0.29, 0.5]])
    let green = Stroke(
      id: "over-script", tool: "marker", color: "#4FE871", width: 24, area: "paper",
      points: [[0.12, 0.238, 0.5], [0.3, 0.238, 0.5]])
    book.change([stroke, marker, green])
    let comparison = HStack(spacing: 0) {
      ForEach(EraserStyle.allCases, id: \.self) { style in
        VStack(spacing: 10) {
          Text(style.rawValue).font(.system(size: 17, weight: .semibold))
          EraserPreview(style: style, diameter: 24, onlyMarker: false)
        }.frame(width: 216).padding(.vertical, 20)
      }
    }.background(Palette.paper).foregroundStyle(Palette.ink)
    let strip = ImageRenderer(content: comparison)
    strip.scale = 2
    let stripPNG = NSBitmapImageRep(cgImage: strip.cgImage!)
    try stripPNG.representation(using: .png, properties: [:])?.write(
      to: scratchURL.appending(path: "eraser-comparison.png"))
    try renderShapes(book, scratchURL)
    let letter = EraserExample.strokes(onlyMarker: false)
    func demo(_ style: EraserStyle) -> [Stroke] {
      EraserExample.remaining(letter, style: style, diameter: 24, onlyMarker: false)
    }
    for mode in EraserStyle.allCases {
      let planes = InkPlanes()
      planes.render(letter, layout: EraserExample.layout)
      planes.begin(pen.brush, erasing: true)
      planes.erase([EraserExample.cursor], diameter: 24, style: mode, only: false)
      let applied = planes.applyingCuts(to: letter)
      let shown = demo(mode)
      precondition(applied.map(\.points) == shown.map(\.points))
      book.change(letter)
      book.change(applied)
      book.undo()
      precondition(book.strokes == letter)
      book.redo()
      precondition(book.strokes == applied)
    }
    book.change([stroke, marker, green])
    let fine = demo(.precision)
    let standard = demo(.standard)
    let entire = demo(.stroke)
    precondition(fine.count == 5 && standard.count == 5 && entire == Array(letter.dropFirst()))
    func cutHeights(_ pieces: [Stroke]) -> [Double] {
      [pieces[0].points.last![1], pieces[1].points.first![1]].map { $0 * EraserExample.size.height }
    }
    let a = cutHeights(fine)
    let b = cutHeights(standard)
    print("Aa precision endpoints", a, "standard endpoints", b)
    precondition(a[0] > 18 && a[1] < 50 && abs(b[0] - 11) < 0.1 && abs(b[1] - 55) < 0.1)
    precondition(Array(standard.suffix(3)) == Array(letter.suffix(3)))
    for (tool, style) in [
      (Instrument.pen, EraserStyle.standard), (.eraser, .precision), (.eraser, .stroke),
      (.eraser, .standard), (.marker, .standard),
    ] {
      pen.select(tool)
      pen.eraserStyle = style
      let panel = BrushOptions().environmentObject(pen).environmentObject(book)
        .frame(width: 348, height: 680).environment(\.locale, Locale(identifier: "zh_CN"))
      // AppKit controls such as Switch and Picker are omitted by ImageRenderer.
      // Use an offscreen host for the real scrollable popover and its controls.
      let host = NSHostingView(rootView: panel)
      let window = NSWindow(
        contentRect: NSRect(x: 0, y: 0, width: 348, height: 680),
        styleMask: .borderless, backing: .buffered, defer: false)
      window.appearance = NSAppearance(named: .aqua)
      window.contentView = host
      host.layoutSubtreeIfNeeded()
      let bitmap = host.bitmapImageRepForCachingDisplay(in: host.bounds)!
      host.cacheDisplay(in: host.bounds, to: bitmap)
      try bitmap.representation(using: .png, properties: [:])?.write(
        to: scratchURL.appending(path: (tool == .eraser ? style.rawValue : tool.rawValue) + ".png"))
    }
    pen.select(.pen)
    let layout = Workspace(exam: sample).environmentObject(app).environmentObject(book)
      .environmentObject(pen)
    for (w, h, name) in [
      (1376, 1032, "landscape13"), (1032, 1376, "portrait13"),
      (1194, 834, "workspace"), (834, 1194, "portrait"), (744, 1024, "small"), (590, 825, "split"),
    ] {
      let target = layout.frame(width: CGFloat(w), height: CGFloat(h)).background(.white)
        .foregroundStyle(Palette.ink).tint(Palette.accent).environment(
          \.locale, Locale(identifier: "zh_CN"))
      let renderer = ImageRenderer(content: target)
      guard let image = renderer.cgImage else { preconditionFailure("Missing preview") }
      let rep = NSBitmapImageRep(cgImage: image)
      try rep.representation(using: .png, properties: [:])?.write(
        to: scratchURL.appending(path: name + ".png"))
      print("SwiftUI offscreen snapshot", image.width, image.height)
    }
    let source = scratchURL.appending(path: "fixtures")
    let decoder = JSONDecoder()
    _ = try decoder.decode(Home.self, from: Data(contentsOf: source.appending(path: "home.json")))
    let papers = try decoder.decode(
      [Paper].self, from: Data(contentsOf: source.appending(path: "papers.json")))
    let added = papers.filter { $0.id.hasPrefix("xc27-") }
    let essays2027 = papers.filter { $0.id.hasPrefix("sl27-") }
    precondition(papers.count - added.count - essays2027.count == 2439)
    precondition(added.isEmpty || (added.count == 6 && added.map(\.count).reduce(0, +) == 727))
    precondition(essays2027.isEmpty || (essays2027.count == 3 && essays2027.allSatisfy { $0.subject == "申论" && $0.count == 3 }))
    let fresh = try decoder.decode(
      Exam.self, from: Data(contentsOf: source.appending(path: "exam.json")))
    precondition(fresh.questions.count == 120 && fresh.questions.allSatisfy { $0.answer == nil })
    let done = try decoder.decode(
      Exam.self, from: Data(contentsOf: source.appending(path: "done.json")))
    precondition(done.finished && done.questions[99].guide?.steps?.count == 3)
    let essay = try decoder.decode(
      Exam.self, from: Data(contentsOf: source.appending(path: "essay.json")))
    precondition(essay.questions.allSatisfy { $0.essay })
    print(
      "Paper catalogue, real study response shapes, timed exam, review, essay, PencilKit stroke conversion, storage, undo and redo passed"
    )
  }

  @MainActor static func renderShapes(_ book: Notebook, _ scratchURL: URL) throws {
    let inkLayout = PaperLayout(size: CGSize(width: 600, height: 132), blocks: [:])
    let shapePen = Brush(
      nib: .monoline, color: "#215CE8", width: 2.6, pattern: .solid,
      straight: false, hold: 0.45)
    func uneven(_ joints: [CGPoint]) -> [CGPoint] {
      var raw = [joints[0]]
      for (a, b) in zip(joints, joints.dropFirst()) {
        for i in 1...22 {
          let t = CGFloat(i) / 22
          raw.append(
            CGPoint(
              x: a.x + t * (b.x - a.x) + 1.5 * sin(t * 8),
              y: a.y + t * (b.y - a.y) + 1.4 * sin(t * 10)))
        }
      }
      return raw
    }
    let triangle = uneven([
      CGPoint(x: 89, y: 26), CGPoint(x: 153, y: 102),
      CGPoint(x: 32, y: 104), CGPoint(x: 85, y: 28),
    ])
    let arrow = uneven([
      CGPoint(x: 229, y: 72), CGPoint(x: 363, y: 71), CGPoint(x: 330, y: 51),
      CGPoint(x: 363, y: 71), CGPoint(x: 328, y: 88),
    ])
    let loop = (0...110).map { i -> CGPoint in
      let t = CGFloat(i) * 1.97 * .pi / 110
      let r = 42 + 9 * sin(3 * t) + 4 * cos(5 * t) + 1.4 * sin(t * 20)
      return CGPoint(x: 499 + 1.30 * r * cos(t), y: 68 + r * sin(t))
    }
    let cases: [([CGPoint], CGFloat, CGFloat)] = [
      (triangle, -0.40, 0.82), (arrow, -0.38, 1.14), (loop, 0.95, 0.80),
    ]
    var inputs = [Path]()
    var outputs = [Path]()
    var adjusted = [Path]()
    var pivots = [CGPoint]()
    for (raw, angle, factor) in cases {
      let samples = raw.map { StrokeSample(point: $0, force: 0.5) }
      var held = HoldPreview()
      precondition(held.recognize(samples, in: inkLayout.bounds))
      precondition(held.freeform == (raw == loop))
      let pivot = held.pivot
      pivots.append(pivot)
      inputs.append(Path(InkShape.path(samples, brush: shapePen)))
      outputs.append(Path(InkShape.path(held.points!, brush: shapePen)))
      let start = raw.last!
      let vector = CGPoint(x: start.x - pivot.x, y: start.y - pivot.y)
      let planes = InkPlanes()
      planes.render([], layout: inkLayout)
      planes.begin(shapePen, erasing: false)
      planes.showPivot(pivot)
      for frame in 1...32 {
        let t = CGFloat(frame) / 32
        let delta = vector.applying(CGAffineTransform(rotationAngle: t * angle))
        let s = 1 + (factor - 1) * t
        held.moved(to: CGPoint(x: pivot.x + s * delta.x, y: pivot.y + s * delta.y))
        planes.draw(held.points!, predicted: [], brush: shapePen, aligned: true)
        precondition(planes.upper.sublayers?.count == 2, "Drag left stale ink")
      }
      planes.clearPreview()
      precondition(planes.upper.sublayers?.isEmpty != false, "Pivot survived pen lift")
      let line = shapePen.record(held.points!, layout: inkLayout)
      let restored = try JSONDecoder().decode(Stroke.self, from: JSONEncoder().encode(line))
      let result = StrokeConversion.points(restored, rect: inkLayout.rect(for: restored)!)
      precondition(result.count == held.points!.count)
      for (p, q) in zip(result, held.points!) {
        precondition(InkMath.distance(p.point, q.point) < 0.01)
      }
      let previous = book.strokes
      book.change(previous + [restored])
      book.undo()
      precondition(book.strokes == previous)
      book.redo()
      precondition(book.strokes == previous + [line])
      adjusted.append(Path(InkShape.path(result, brush: Brush(restored))))
    }
    func row(_ name: String, _ paths: [Path], _ color: Color, anchors: [CGPoint] = []) -> some View
    {
      HStack(spacing: 5) {
        Text(name).font(.system(size: 15, weight: .semibold)).frame(width: 80)
        Canvas { ctx, _ in
          for path in paths { ctx.fill(path, with: .color(color)) }
          for p in anchors {
            let dot = Path(ellipseIn: CGRect(x: p.x - 4, y: p.y - 4, width: 8, height: 8))
            ctx.fill(dot, with: .color(.white))
            ctx.stroke(dot, with: .color(Palette.accent), lineWidth: 1.6)
          }
        }.frame(width: 600, height: 132)
      }.foregroundStyle(color)
    }
    let shapes = VStack(spacing: 0) {
      row("手绘", inputs, Palette.soft)
      Rectangle().fill(Palette.line).frame(height: 1)
      row("停笔后", outputs, Palette.accent, anchors: pivots)
      Rectangle().fill(Palette.line).frame(height: 1)
      row("拖动后", adjusted, Palette.accent)
    }.padding(12).frame(width: 716).background(Palette.paper)
    let renderer = ImageRenderer(content: shapes)
    renderer.scale = 2
    let bitmap = NSBitmapImageRep(cgImage: renderer.cgImage!)
    try bitmap.representation(using: .png, properties: [:])!.write(
      to: scratchURL.appending(path: "hold-preview.png"))
    func compare(_ traces: [[CGPoint]], name: String) throws {
      var rough = [Path]()
      var fitted = [Path]()
      for raw in traces {
        let samples = raw.map { StrokeSample(point: $0, force: 0.5) }
        var preview = HoldPreview()
        precondition(preview.recognize(samples, in: inkLayout.bounds))
        rough.append(Path(InkShape.path(samples, brush: shapePen)))
        fitted.append(Path(InkShape.path(preview.points!, brush: shapePen)))
      }
      let comparison = VStack(spacing: 0) {
        row("手绘", rough, Palette.soft)
        Rectangle().fill(Palette.line).frame(height: 1)
        row("停笔后", fitted, Palette.accent)
      }.padding(12).frame(width: 716).background(Palette.paper)
      let curveRenderer = ImageRenderer(content: comparison)
      curveRenderer.scale = 2
      let curveBitmap = NSBitmapImageRep(cgImage: curveRenderer.cgImage!)
      try curveBitmap.representation(using: .png, properties: [:])!.write(
        to: scratchURL.appending(path: name))
    }
    try compare(CurveFitTests.traces(), name: "curve-preview.png")
    try compare(PolygonFixtures.shapes(), name: "polygon-preview.png")
    print("32 live drag frames per shape, pivot cleanup, storage and single undo/redo passed")
  }
}
