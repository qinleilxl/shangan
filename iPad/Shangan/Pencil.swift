import PencilKit
import SwiftUI

enum Instrument: String, CaseIterable {
  case pen = "书写笔"
  case eraser = "橡皮擦"
  case marker = "荧光笔"
  var symbol: String {
    switch self {
    case .pen: "ink-FountainPen"
    case .marker: "ink-Highlighter"
    case .eraser: "ink-Eraser"
    }
  }
}
enum Nib: String, Codable, CaseIterable {
  case monoline, pen, fountainPen, brush, pencil, marker, underline, crayon
  var title: String {
    switch self {
    case .monoline: "圆珠笔"
    case .pen: "签字笔"
    case .fountainPen: "钢笔"
    case .brush: "画笔"
    case .pencil: "铅笔"
    case .marker: "荧光笔"
    case .underline: "下划线"
    case .crayon: "蜡笔"
    }
  }
  // Only the PencilKit export helpers use these types. The canvas and saved
  // notes use the same InkShape paths and Nib identifiers on every OS.
  @available(iOS 17.0, macOS 14.0, *)
  var ink: PKInkingTool.InkType {
    switch self {
    case .monoline, .underline: .monoline
    case .pen, .brush: .pen
    case .fountainPen: .fountainPen
    case .pencil: .pencil
    case .marker: .marker
    case .crayon: .crayon
    }
  }
  var writing: Bool { self != .marker && self != .crayon && self != .underline }
  var defaultTip: Double {
    switch self {
    case .fountainPen: 0.75
    case .brush: 0.9
    case .pen, .pencil: 0.2
    default: 0
    }
  }
  var defaultSensitivity: Double {
    switch self {
    case .fountainPen: 0.25
    case .brush: 0.82
    case .pen: 0.35
    case .pencil: 0.6
    default: 0
    }
  }
  var widths: [Double] {
    switch self {
    case .marker, .crayon: [8, 15, 24]
    case .underline: [1.5, 2.5, 4]
    default: [1.2, 2.5, 4.5]
    }
  }
  var thick: Bool { self == .marker || self == .crayon }
  var range: ClosedRange<Double> { thick ? 4...32 : 1...9 }
}
enum Pattern: String, Codable, CaseIterable {
  case solid, dashed, dotted
  var label: String {
    switch self {
    case .solid: "实线"
    case .dashed: "虚线"
    case .dotted: "点线"
    }
  }
  func intervals(_ w: Double) -> [CGFloat] {
    switch self {
    case .solid: []
    case .dashed: [max(7, 3 * w), max(5, 2 * w)]
    case .dotted: [0.15, max(4, 2.2 * w)]
    }
  }
}
enum SheetStyle: String, Codable, CaseIterable {
  case plain = "空白"
  case dots = "点阵"
  case lines = "横线"
  case grid = "方格"
}
enum SheetColor: String, Codable, CaseIterable {
  case white = "纯白"
  case cream = "米黄"
  case green = "豆绿"
  case blue = "雾蓝"
  case gray = "浅灰"

  var color: Color {
    switch self {
    case .white: .white
    case .cream: Color(hex: "#FBF3DC")
    case .green: Color(hex: "#E2F1E3")
    case .blue: Color(hex: "#E5EFF8")
    case .gray: Color(hex: "#EDEDEB")
    }
  }
}
enum QuestionFormat: String, Codable, CaseIterable {
  case original = "原版"
  case comfortable = "舒适"
  case large = "大字"
}
struct Brush: Equatable {
  let nib: Nib
  let color: String
  let width: Double
  let pattern: Pattern
  let straight: Bool
  let hold: Double?
  var tip: Double = 0
  var sensitivity: Double = 0
}
private struct Preferences: Codable {
  var pen = Nib.fountainPen, marker = Nib.marker
  var ink = "#215CE8", highlight = "#FFD440"
  var widths: [String: [Double]] = [:]
  var selection: [String: Int] = [:]
  var patterns: [String: Pattern] = [:]
  var straightMarker = false, snap = true, doubleTap = true, autoReturn = false
  var delay = 0.45
  var paper = SheetStyle.dots
  // Optional keys let the 1.1 preferences decode without losing favorite widths or colors.
  var tips, sensitivities: [String: Double]?
  var eraserStyle: EraserStyle?
  var eraserSlot: Int?
  var eraserSizes: [Double]?
  var highlighterOnly: Bool?
  var paperColor: SheetColor?
  var questionFormat: QuestionFormat?
}
@MainActor final class PenSettings: ObservableObject {
  private let defaults: UserDefaults
  private static let key = "Shangan.brushes.2"
  @Published private var prefs: Preferences {
    didSet {
      if let data = try? JSONEncoder().encode(prefs) { defaults.set(data, forKey: Self.key) }
    }
  }
  @Published private(set) var instrument = Instrument.pen
  @Published private(set) var previous = Instrument.pen
  @Published var enabled = true
  @Published var finger = false
  init(defaults: UserDefaults = .standard) {
    self.defaults = defaults
    var restored =
      defaults.data(forKey: Self.key).flatMap {
        try? JSONDecoder().decode(Preferences.self, from: $0)
      } ?? Preferences()
    // Keep decoding old strokes and presets, but never reopen a retired tool.
    if !Self.writingNibs.contains(restored.pen) { restored.pen = .fountainPen }
    if !Self.markerNibs.contains(restored.marker) { restored.marker = .marker }
    prefs = restored
  }
  var marking: Bool { (instrument == .eraser ? previous : instrument) == .marker }
  private static let writingNibs: [Nib] = [.fountainPen, .monoline, .pencil, .brush]
  private static let markerNibs: [Nib] = [.marker, .crayon]
  var choices: [Nib] { marking ? Self.markerNibs : Self.writingNibs }
  var nib: Nib {
    get { marking ? prefs.marker : prefs.pen }
    set {
      guard choices.contains(newValue) else { return }
      if marking { prefs.marker = newValue } else { prefs.pen = newValue }
    }
  }
  var colors: [String] {
    marking
      ? ["#FFD440", "#4FE871", "#F434CF", "#72C7FA", "#B59AF7", "#FF9956", "#19D2C3", "#F99AB7"]
      : ["#215CE8", "#17253E", "#DC3C4A", "#169975", "#874FCC", "#F18339", "#000000", "#828891"]
  }
  var color: String {
    get { marking ? prefs.highlight : prefs.ink }
    set { if marking { prefs.highlight = newValue } else { prefs.ink = newValue } }
  }
  var widths: [Double] { prefs.widths[nib.rawValue] ?? nib.widths }
  var slot: Int {
    get { prefs.selection[nib.rawValue] ?? 1 }
    set {
      let key = nib.rawValue
      prefs.selection[key] = newValue
    }
  }
  var thickness: Double {
    get { widths[slot] }
    set {
      var list = widths
      list[slot] = newValue
      let key = nib.rawValue
      prefs.widths[key] = list
    }
  }
  var pattern: Pattern {
    get { prefs.patterns[nib.rawValue] ?? .solid }
    set {
      let key = nib.rawValue
      prefs.patterns[key] = newValue
    }
  }
  var straightMarker: Bool {
    get { prefs.straightMarker }
    set { prefs.straightMarker = newValue }
  }
  var snap: Bool {
    get { prefs.snap }
    set { prefs.snap = newValue }
  }
  var delay: Double {
    get { prefs.delay }
    set { prefs.delay = newValue }
  }
  var doubleTap: Bool {
    get { prefs.doubleTap }
    set { prefs.doubleTap = newValue }
  }
  var autoReturn: Bool {
    get { prefs.autoReturn }
    set { prefs.autoReturn = newValue }
  }
  var paper: SheetStyle {
    get { prefs.paper }
    set { prefs.paper = newValue }
  }
  var paperColor: SheetColor {
    get { prefs.paperColor ?? .white }
    set { prefs.paperColor = newValue }
  }
  var questionFormat: QuestionFormat {
    get { prefs.questionFormat ?? .comfortable }
    set { prefs.questionFormat = newValue }
  }
  var tip: Double {
    get { prefs.tips?[nib.rawValue] ?? nib.defaultTip }
    set {
      var values = prefs.tips ?? [:]
      values[nib.rawValue] = min(1, max(0, newValue))
      prefs.tips = values
    }
  }
  var sensitivity: Double {
    get { prefs.sensitivities?[nib.rawValue] ?? nib.defaultSensitivity }
    set {
      var values = prefs.sensitivities ?? [:]
      values[nib.rawValue] = min(1, max(0, newValue))
      prefs.sensitivities = values
    }
  }
  var highlighterOnly: Bool {
    get { prefs.highlighterOnly ?? false }
    set { prefs.highlighterOnly = newValue }
  }
  var eraserStyle: EraserStyle {
    get { prefs.eraserStyle ?? .standard }
    set { prefs.eraserStyle = newValue }
  }
  var eraserSlot: Int {
    get { prefs.eraserSlot ?? 1 }
    set { prefs.eraserSlot = min(2, max(0, newValue)) }
  }
  var eraserSizes: [Double] { prefs.eraserSizes ?? [10, 24, 48] }
  var eraserDiameter: Double {
    get { eraserSizes[eraserSlot] }
    set {
      var sizes = eraserSizes
      sizes[eraserSlot] = min(96, max(2, newValue))
      prefs.eraserSizes = sizes
    }
  }
  var brush: Brush {
    Brush(
      nib: nib, color: color, width: thickness, pattern: pattern,
      straight: marking && straightMarker, hold: snap ? delay : nil, tip: tip,
      sensitivity: sensitivity)
  }
  func select(_ tool: Instrument) {
    if tool != .eraser { previous = tool }
    instrument = tool
    enabled = true
  }
  func resumePen() { select(previous) }
  func pencilTap() {
    guard doubleTap else { return }
    select(instrument == .eraser && enabled ? previous : .eraser)
  }
  func erased() { if enabled && autoReturn && instrument == .eraser { resumePen() } }
}

extension Color {
  init(hex: String) {
    let rgb = UInt32(hex.dropFirst(), radix: 16) ?? 0
    self.init(
      .sRGB, red: Double(rgb >> 16) / 255, green: Double((rgb >> 8) & 255) / 255,
      blue: Double(rgb & 255) / 255)
  }

  var brushRGB: (red: Float, green: Float, blue: Float) {
    if #available(iOS 17.0, macOS 14.0, *) {
      let c = resolve(in: EnvironmentValues())
      return (c.red, c.green, c.blue)
    }
    #if os(iOS)
      // Match the sRGB space of the stored #RRGGBB value, including P3 picks.
      let color = UIColor(self).resolvedColor(with: UITraitCollection(userInterfaceStyle: .light))
      let rgb = color.cgColor.converted(
        to: CGColorSpace(name: CGColorSpace.sRGB)!, intent: .defaultIntent, options: nil)
      if let components = rgb?.components, components.count >= 3 {
        return (Float(components[0]), Float(components[1]), Float(components[2]))
      }
      var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
      color.getRed(&r, green: &g, blue: &b, alpha: &a)
      return (Float(r), Float(g), Float(b))
    #else
      let color = NSColor(self).usingColorSpace(.sRGB) ?? .black
      return (Float(color.redComponent), Float(color.greenComponent), Float(color.blueComponent))
    #endif
  }
}

// One sheet, with optional anchors for writing that fits inside a question block.
// Cross-block strokes carry the original aspect, so revealing a solution never
// stretches them down the page. Legacy sheets still have an address on the page.
struct PaperLayout: Equatable {
  let size: CGSize
  let blocks: [String: CGRect]
  var materialOnly = false
  var bounds: CGRect { CGRect(origin: .zero, size: size) }
  func rect(for line: Stroke) -> CGRect? {
    // Both panes edit one notebook. Page-wide strokes belong to the question,
    // while the material keeps its existing normalized coordinate system.
    if materialOnly { return line.area == "material" ? bounds : nil }
    if line.area == "page" {
      return CGRect(
        x: 0, y: 0, width: size.width,
        height: size.width * (line.aspect ?? size.height / max(1, size.width)))
    }
    return blocks[line.area]
  }
  func option(at point: CGPoint) -> String? {
    guard
      let key = blocks.first(where: { $0.key.hasPrefix("option-") && $0.value.contains(point) })?
        .key
    else { return nil }
    return String(key.dropFirst("option-".count))
  }
  func anchor(for locations: [CGPoint]) -> (String, CGRect) {
    if materialOnly { return ("material", bounds) }
    guard let a = locations.first else { return ("page", bounds) }
    var box = CGRect(origin: a, size: .zero)
    for p in locations { box = box.union(CGRect(origin: p, size: .zero)) }
    for (name, rect) in blocks
    where name != "paper" && name != "options" && rect.width > 0 && rect.height > 0 {
      if rect.contains(box) { return (name, rect) }
    }
    return ("page", bounds)
  }
}
struct StrokeSample {
  var point: CGPoint
  var force: Double
}
// Keep isolated jumps out of the drawing. If two nearby samples confirm a
// relocation, resume there without drawing (or erasing) across the gap.
struct PencilTraceFilter {
  enum Step {
    case ignore, append
    case recover(StrokeSample)
    case restart(StrokeSample)
  }
  private var previous: (point: CGPoint, time: TimeInterval)?
  private var suspect: (sample: StrokeSample, time: TimeInterval)?

  mutating func consume(_ sample: StrokeSample, at time: TimeInterval) -> Step {
    let p = sample.point
    guard p.x.isFinite, p.y.isFinite, time.isFinite, sample.force.isFinite else { return .ignore }
    guard let last = previous else {
      previous = (p, time)
      return .append
    }
    guard time > (suspect?.time ?? last.time) else { return .ignore }
    func plausible(_ distance: CGFloat, in elapsed: TimeInterval) -> Bool {
      distance <= min(96, max(38, 16 + 8200 * elapsed))
    }
    let gap = InkMath.distance(last.point, p)
    if plausible(gap, in: time - last.time) {
      suspect = nil
      previous = (p, time)
      return .append
    }
    if let pending = suspect {
      let first = InkMath.distance(last.point, pending.sample.point)
      let second = InkMath.distance(pending.sample.point, p)
      // Two fast steps in the same direction are evidence of a sweep, even
      // when each individual step would trip the single-point speed check.
      let forward = first <= 96 && second <= 96 && gap >= 0.94 * (first + second)
      if forward || plausible(second, in: time - pending.time) {
        previous = (p, time)
        suspect = nil
        return first <= 96 ? .recover(pending.sample) : .restart(pending.sample)
      }
    }
    suspect = (sample, time)
    return .ignore
  }
}

// Correct only the previous interior point once its two real neighbours are
// known. Never move the live tip, endpoints or deliberate corners.
struct StrokeSmoother {
  private var preceding: StrokeSample?
  mutating func append(_ next: StrokeSample, to samples: inout [StrokeSample]) {
    guard let middle = samples.last else {
      samples.append(next)
      return
    }
    defer {
      preceding = middle
      samples.append(next)
    }
    guard let preceding else { return }
    let a = preceding.point
    let b = middle.point
    let c = next.point
    let u = InkMath.distance(a, b)
    let v = InkMath.distance(b, c)
    guard u > 0, v > 0 else { return }
    let cosine = ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / (u * v)
    let strength = 0.42 * min(1, max(0, (cosine - 0.1) / 0.5))
    guard strength > 0 else { return }
    let dx = (a.x - b.x) * (v / (u + v)) + (c.x - b.x) * (u / (u + v))
    let dy = (a.y - b.y) * (v / (u + v)) + (c.y - b.y) * (u / (u + v))
    let weight = min(strength, 0.65 / max(0.001, hypot(dx, dy)))
    samples[samples.count - 1].point = CGPoint(x: b.x + dx * weight, y: b.y + dy * weight)
  }
}

// A hold captures one immutable shape. Every drag is relative to that first
// fit, never the preceding frame, so moving back restores the exact geometry.
struct HoldPreview {
  private(set) var points: [StrokeSample]?
  private(set) var pivot = CGPoint.zero
  private(set) var freeform = false
  private var original: [StrokeSample] = []
  private var grab = CGPoint.zero
  private var bounds = CGRect.zero
  private var dragging = false
  var closed: Bool {
    guard let points, points.count > 2 else { return false }
    return points.first?.point == points.last?.point
  }

  mutating func recognize(_ samples: [StrokeSample], in bounds: CGRect) -> Bool {
    let raw = samples.map(\.point)
    guard let first = raw.first, let last = raw.last, !bounds.isEmpty else { return false }
    let fitted =
      HoldShape.arrow(raw) ?? HoldShape.recognized(raw) ?? HoldShape.openArc(raw)
      ?? HoldShape.polyline(raw)
    let regular =
      fitted ?? (InkMath.straightEnough(raw) ? [first, InkMath.aligned(first, last)] : nil)
    guard let shape = regular ?? HoldShape.curve(raw) else { return false }
    let result = HoldShape.contained(shape, in: bounds).map { StrokeSample(point: $0, force: 0.5) }
    freeform = regular == nil
    var anchor = result[0].point
    if result.last?.point == anchor {
      let box = result.reduce(CGRect.null) { $0.union(CGRect(origin: $1.point, size: .zero)) }
      anchor = CGPoint(x: box.midX, y: box.midY)
    }
    // A backwards arrow can end at its tail, and an irregular contour can
    // finish near its center. Use the opposite point for a usable lever arm.
    if InkMath.distance(last, anchor) < 8 {
      anchor =
        result.max { InkMath.distance($0.point, last) < InkMath.distance($1.point, last) }!.point
    }
    guard InkMath.distance(last, anchor) >= 4 else { return false }
    pivot = anchor
    grab = last
    self.bounds = bounds
    dragging = false
    original = result
    points = result
    return true
  }

  mutating func moved(to point: CGPoint) {
    guard points != nil, point.x.isFinite, point.y.isFinite else { return }
    if !dragging && InkMath.distance(grab, point) < 3 { return }
    dragging = true
    if InkMath.distance(grab, point) < 0.25 {
      points = original
      return
    }
    let x = grab.x - pivot.x
    let y = grab.y - pivot.y
    let dx = point.x - pivot.x
    let dy = point.y - pivot.y
    let start = hypot(x, y)
    let radius = hypot(dx, dy)
    guard radius > 0.01 else { return }
    let cosine = (x * dx + y * dy) / (start * radius)
    let sine = (x * dy - y * dx) / (start * radius)
    let rotation = CGAffineTransform(a: cosine, b: sine, c: -sine, d: cosine, tx: 0, ty: 0)
    var scale = max(4, radius) / start
    // Limit the whole shape at the paper edge. Clipping individual samples
    // would squash a circle or bend the arrowhead.
    var transformed = original
    for i in transformed.indices {
      let p = original[i].point
      let v = CGPoint(x: p.x - pivot.x, y: p.y - pivot.y).applying(rotation)
      if v.x > 0 { scale = min(scale, (bounds.maxX - pivot.x) / v.x) }
      if v.x < 0 { scale = min(scale, (bounds.minX - pivot.x) / v.x) }
      if v.y > 0 { scale = min(scale, (bounds.maxY - pivot.y) / v.y) }
      if v.y < 0 { scale = min(scale, (bounds.minY - pivot.y) / v.y) }
      transformed[i].point = v
    }
    guard scale * start >= 2 else { return }
    for i in transformed.indices {
      let v = transformed[i].point
      transformed[i].point = CGPoint(x: pivot.x + scale * v.x, y: pivot.y + scale * v.y)
    }
    points = transformed
  }
}

enum InkMath {
  static func distance(_ a: CGPoint, _ b: CGPoint) -> CGFloat { hypot(a.x - b.x, a.y - b.y) }
  static func straightEnough(_ ps: [CGPoint]) -> Bool {
    guard let a = ps.first, let b = ps.last else { return false }
    let length = distance(a, b)
    guard length >= 24 else { return false }
    let ux = (b.x - a.x) / length
    let uy = (b.y - a.y) / length
    var furthest: CGFloat = 0
    var sum: CGFloat = 0
    var squares: CGFloat = 0
    for p in ps {
      let x = p.x - a.x
      let y = p.y - a.y
      let along = x * ux + y * uy
      // Fine tremor adds travel without reversing the stroke. Reject actual
      // turnbacks using progress along the chord, independent of sample rate.
      let deviation = x * uy - y * ux
      guard along >= furthest - max(6, length * 0.05),
        abs(deviation) <= min(24, max(6, length * 0.10))
      else { return false }
      sum += deviation
      squares += deviation * deviation
      furthest = max(furthest, along)
    }
    let n = CGFloat(ps.count)
    let spread = max(3.5, length * 0.038)
    return squares / n - (sum / n) * (sum / n) <= spread * spread
  }
  static func aligned(_ a: CGPoint, _ b: CGPoint) -> CGPoint {
    var end = b
    let d = distance(a, b)
    if abs(b.y - a.y) < d * 0.065 { end.y = a.y }
    if abs(b.x - a.x) < d * 0.065 { end.x = a.x }
    return end
  }
  // Split on arc length, independent of sampling rate. All pieces keep one
  // logical stroke ID so undo and the vector eraser act on the complete line.
  static func segments(_ path: [StrokeSample], pattern: Pattern, width: Double) -> [[StrokeSample]]
  {
    guard pattern != .solid, path.count > 1 else { return [path] }
    let step = pattern.intervals(width)
    var left = step[0]
    var start = path[0]
    var drawing = true
    var results: [[StrokeSample]] = []
    var chunk = [start]
    for end in path.dropFirst() {
      var len = distance(start.point, end.point)
      while len >= left && len > 0.0001 {
        let f = left / len
        let next = StrokeSample(
          point: CGPoint(
            x: start.point.x + (end.point.x - start.point.x) * f,
            y: start.point.y + (end.point.y - start.point.y) * f),
          force: start.force + (end.force - start.force) * f)
        if drawing {
          chunk.append(next)
          results.append(chunk)
        }
        if results.count >= 1500 { return [path] }
        drawing.toggle()
        start = next
        chunk = [next]
        len -= left
        left = step[drawing ? 0 : 1]
      }
      if drawing { chunk.append(end) }
      left = max(0.0001, left - len)
      start = end
    }
    if drawing && chunk.count > 1 { results.append(chunk) }
    return results.isEmpty ? [path] : results
  }
}
enum StrokeConversion {
  static func points(_ line: Stroke, rect: CGRect) -> [StrokeSample] {
    line.points.compactMap { item in
      guard item.count == 3 else { return nil }
      return StrokeSample(
        point: CGPoint(x: rect.minX + item[0] * rect.width, y: rect.minY + item[1] * rect.height),
        force: item[2])
    }
  }
  static func record(_ stroke: PKStroke, area: String, size: CGSize, color: String, width: Double)
    -> Stroke?
  {
    guard size.width > 0, size.height > 0, !stroke.path.isEmpty else { return nil }
    let pts = stroke.path.map {
      StrokeSample(point: $0.location.applying(stroke.transform), force: $0.force)
    }
    return encode(
      pts, area: area, rect: CGRect(origin: .zero, size: size),
      tool: stroke.ink.inkType == .marker ? "marker" : "pen", color: color, width: width)
  }
  static func encode(
    _ samples: [StrokeSample], area: String, rect: CGRect, tool: String, color: String,
    width: Double, pattern: Pattern = .solid
  ) -> Stroke {
    func unit(_ d: Double) -> Double { (min(1, max(0, d)) * 100000).rounded() / 100000 }
    return Stroke(
      id: UUID().uuidString, tool: tool, color: color, width: width, area: area,
      points: samples.map {
        [
          unit(($0.point.x - rect.minX) / max(1, rect.width)),
          unit(($0.point.y - rect.minY) / max(1, rect.height)), unit($0.force),
        ]
      }, pattern: pattern == .solid ? nil : pattern.rawValue,
      aspect: area == "page" ? rect.height / max(1, rect.width) : nil)
  }
  @available(iOS 17.0, macOS 14.0, *)
  static func pencil(_ line: Stroke, size: CGSize) -> PKStroke? {
    pieces(line, rect: CGRect(origin: .zero, size: size)).first
  }
  @available(iOS 17.0, macOS 14.0, *)
  static func pieces(_ line: Stroke, rect: CGRect) -> [PKStroke] {
    let samples = points(line, rect: rect)
    guard !samples.isEmpty else { return [] }
    let nib = Nib(rawValue: line.tool) ?? .pen
    #if os(iOS)
      let color = UIColor(Color(hex: line.color))
    #else
      let color = NSColor(Color(hex: line.color))
    #endif
    let ink = PKInk(nib.ink, color: color)
    let pattern = line.pattern.flatMap(Pattern.init(rawValue:)) ?? .solid
    return InkMath.segments(samples, pattern: pattern, width: line.width).map { chunk in
      let pts = chunk.enumerated().map { i, item -> PKStrokePoint in
        let w = InkShape.width(Brush(line), force: item.force)
        return PKStrokePoint(
          location: item.point, timeOffset: Double(i) / 120, size: CGSize(width: w, height: w),
          opacity: 1, force: item.force, azimuth: 0, altitude: .pi / 2)
      }
      return PKStroke(ink: ink, path: PKStrokePath(controlPoints: pts, creationDate: Date()))
    }
  }
}
struct PaperAnchors: PreferenceKey {
  static let defaultValue: [String: Anchor<CGRect>] = [:]
  static func reduce(
    value: inout [String: Anchor<CGRect>], nextValue: () -> [String: Anchor<CGRect>]
  ) {
    value.merge(nextValue(), uniquingKeysWith: { _, new in new })
  }
}
extension View {
  func inkAnchor(_ name: String) -> some View {
    // The options container also anchors legacy notes. Add its bounds without
    // replacing the individual option-A ... option-D anchors from its children.
    transformAnchorPreference(key: PaperAnchors.self, value: .bounds) { anchors, bounds in
      anchors[name] = bounds
    }
  }
  func writingSurface(choose: ((String) -> Void)?, navigation: QuestionNavigation?, materialOnly: Bool = false) -> some View {
    modifier(WritingSurface(choose: choose, navigation: navigation, materialOnly: materialOnly))
  }
}
// Recognition runs once on a hold. Equal arc-length spacing keeps a slow corner
// or a burst of coalesced Pencil samples from dominating the fit.
enum HoldShape {
  // A fitted arc can extend a few points beyond the paper. Move the whole
  // figure inwards, scaling uniformly only if it is larger than the sheet.
  static func contained(_ shape: [CGPoint], in bounds: CGRect) -> [CGPoint] {
    let box = shape.reduce(CGRect.null) { $0.union(CGRect(origin: $1, size: .zero)) }
    if bounds.contains(box) { return shape }
    let scale = min(1, bounds.width / max(1, box.width), bounds.height / max(1, box.height))
    let x = max(bounds.minX, min(box.minX, bounds.maxX - scale * box.width))
    let y = max(bounds.minY, min(box.minY, bounds.maxY - scale * box.height))
    return shape.map {
      CGPoint(x: x + ($0.x - box.minX) * scale, y: y + ($0.y - box.minY) * scale)
    }
  }

  private static func resample(_ source: [CGPoint], length: CGFloat, count n: Int) -> [CGPoint]? {
    var samples = [CGPoint]()
    var edge = 1
    var offset: CGFloat = 0
    for i in 0..<n {
      let target = CGFloat(i) * length / CGFloat(n)
      while edge < source.count {
        let a = source[edge - 1]
        let b = source[edge]
        let d = InkMath.distance(a, b)
        if d > 0, target <= offset + d {
          let t = (target - offset) / d
          samples.append(CGPoint(x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y)))
          break
        }
        offset += d
        edge += 1
      }
    }
    return samples.count == n ? samples : nil
  }

  static func recognized(_ points: [CGPoint]) -> [CGPoint]? {
    guard points.count >= 4, let first = points.first, let last = points.last else { return nil }
    let gap = InkMath.distance(first, last)
    let loop = points + [first]
    let length = zip(loop, loop.dropFirst()).reduce(CGFloat.zero) {
      $0 + InkMath.distance($1.0, $1.1)
    }
    guard length.isFinite, length >= 54, gap <= min(32, length * 0.09) else { return nil }

    let count = 64
    guard let ring = resample(loop, length: length, count: count) else { return nil }
    let n = CGFloat(count)
    var area: CGFloat = 0
    var perimeter: CGFloat = 0
    var axisX: CGFloat = 0
    var axisY: CGFloat = 0
    var center = CGPoint.zero
    for i in ring.indices {
      let a = ring[i]
      let b = ring[(i + 1) % count]
      let c = ring[(i + 3) % count]
      // Use the enclosed area, not the mean position of a noisy perimeter.
      // Otherwise dwelling at one end of an oval drags its center off axis.
      let cross = a.x * b.y - a.y * b.x
      center.x += (a.x + b.x) * cross
      center.y += (a.y + b.y) * cross
      area += cross / 2
      perimeter += InkMath.distance(a, b)
      // Four perpendicular edge directions all vote for the same orientation.
      let angle = 4 * atan2(c.y - a.y, c.x - a.x)
      axisX += cos(angle)
      axisY += sin(angle)
    }
    let envelope = ring.reduce(CGRect.null) { $0.union(CGRect(origin: $1, size: .zero)) }
    // Winding twice can otherwise turn a retraced circle into a many-sided
    // polygon. A simple contour cannot enclose more than its bounding box.
    guard abs(area) > 200, abs(area) <= envelope.width * envelope.height * 1.001 else { return nil }
    center.x /= 6 * area
    center.y /= 6 * area
    // Fit angular contours before ovals, so a hexagon keeps its six corners.
    // Let the rectangle fitter have priority for four-sided contours.
    guard let contour = resample(loop, length: length, count: 128) else { return nil }
    for fraction: CGFloat in [0.016, 0.021, 0.011] {
      if let corners = angularLoop(
        contour, perimeter: length, tolerance: max(2.5, length * fraction), orthogonal: true)
      {
        return edged(corners)
      }
    }
    let cornersFound = stableVertices(points, closed: true)
    let polygon = cornersFound.map(edged)
    if let cornersFound, cornersFound.count != 5 { return polygon }
    let direction: CGFloat = area > 0 ? 1 : -1
    let alignment = hypot(axisX, axisY) / n
    if let oval = ellipse(ring, center: center, area: area) { return oval }
    if polygon == nil,
      let corners = angularLoop(
        contour, perimeter: length, tolerance: max(2.5, length * 0.014), orthogonal: false)
    {
      return edged(corners)
    }
    guard alignment >= 0.42 else { return polygon }
    let angle = atan2(axisY, axisX) / 4
    let local = ring.map { $0.applying(CGAffineTransform(rotationAngle: -angle)) }
    let xs = local.map(\.x).sorted()
    let ys = local.map(\.y).sorted()
    // Ignore one extreme sample at either end of each side.
    let lo = CGPoint(x: xs[1], y: ys[1])
    let hi = CGPoint(x: xs[count - 2], y: ys[count - 2])
    let w = hi.x - lo.x
    let h = hi.y - lo.y
    let short = min(w, h)
    let long = max(w, h)
    guard short >= 16, long >= 21, long <= short * 4.5,
      abs(area) > 0.81 * w * h, perimeter < 2.35 * (w + h)
    else { return polygon }
    for x in [lo.x, hi.x] {
      for y in [lo.y, hi.y] {
        let corner = CGPoint(x: x, y: y)
        guard local.contains(where: { InkMath.distance($0, corner) < short * 0.19 }) else {
          return polygon
        }
      }
    }
    var error: CGFloat = 0
    for p in local {
      let d = min(abs(p.x - lo.x), abs(p.x - hi.x), abs(p.y - lo.y), abs(p.y - hi.y))
      guard d < short * 0.20 else { return polygon }
      error += d
    }
    guard error < n * short * 0.065 else { return polygon }

    center = CGPoint(x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2)
      .applying(CGAffineTransform(rotationAngle: angle))
    let square = long <= short * 1.16
    let x = square ? (w + h) / 4 : w / 2
    let y = square ? x : h / 2
    let turn = CGAffineTransform(rotationAngle: abs(angle) < .pi / 24 ? 0 : angle)
    let corners = [
      CGPoint(x: -x, y: -y), CGPoint(x: x, y: -y), CGPoint(x: x, y: y), CGPoint(x: -x, y: y),
    ]
    let vertices = corners.map { point -> CGPoint in
      let p = point.applying(turn)
      return CGPoint(x: center.x + p.x, y: center.y + p.y)
    }
    var box = Array(edged(vertices + [vertices[0]]).dropLast())
    if direction < 0 { box.reverse() }
    let start =
      box.indices.min { InkMath.distance(box[$0], first) < InkMath.distance(box[$1], first) } ?? 0
    return Array(box[start...]) + box[...start]
  }

  // Recover straight sides even if a few corners were rounded by the hand.
  // Work around the entire ring so starting halfway along a side adds no joint.
  private static func angularLoop(
    _ ring: [CGPoint], perimeter: CGFloat, tolerance: CGFloat, orthogonal: Bool
  ) -> [CGPoint]? {
    let n = ring.count
    func point(_ i: Int) -> CGPoint { ring[(i + n) % n] }
    func furthest(from index: Int) -> Int {
      let origin = ring[index]
      return ring.indices.max {
        InkMath.distance(origin, ring[$0]) < InkMath.distance(origin, ring[$1])
      }!
    }
    // Split between opposite extremes, then discard redundant joints,
    // including the two temporary endpoints used to split the loop.
    let first = furthest(from: 0)
    let other = furthest(from: first)
    var joints = [min(first, other), max(first, other)]
    func deviation(_ lo: Int, _ hi: Int) -> (index: Int, error: CGFloat) {
      let a = point(lo)
      let b = point(hi)
      let d = max(0.001, InkMath.distance(a, b))
      let ux = (b.x - a.x) / d
      let uy = (b.y - a.y) / d
      var peak = (index: lo, error: CGFloat.zero)
      for i in (lo + 1)..<hi {
        let p = point(i)
        let x = p.x - a.x
        let y = p.y - a.y
        let t = min(d, max(0, x * ux + y * uy))
        let error = hypot(x - t * ux, y - t * uy)
        if error > peak.error { peak = (i, error) }
      }
      return peak
    }
    var i = 0
    while i < joints.count {
      let next = i + 1 < joints.count ? joints[i + 1] : joints[0] + n
      let peak = deviation(joints[i], next)
      if peak.error > tolerance {
        guard joints.count < 24 else { return nil }
        joints.insert(peak.index, at: i + 1)
      } else {
        i += 1
      }
    }
    i = 0
    while i < joints.count && joints.count >= 5 {
      let before = i == 0 ? joints.last! - n : joints[i - 1]
      let after = i + 1 == joints.count ? joints[0] + n : joints[i + 1]
      let a = point(before)
      let b = point(joints[i])
      let c = point(after)
      let dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)
      let shallow = dot > 0.62 * InkMath.distance(a, b) * InkMath.distance(b, c)
      let limit: CGFloat = orthogonal && shallow ? 1.85 : 1.12
      if deviation(before, after).error < limit * tolerance {
        joints.remove(at: i)
      } else {
        i += 1
      }
    }
    guard joints.count >= 5 else { return nil }
    let corners = joints.map(point)
    let count = corners.count
    var vote = CGPoint.zero
    var sharp = 0
    var direction = [CGFloat]()
    for i in corners.indices {
      let prev = (i + count - 1) % count
      let next = (i + 1) % count
      let a = corners[prev]
      let p = corners[i]
      let b = corners[next]
      let length = InkMath.distance(p, b)
      guard length >= max(7, tolerance * 1.5) else { return nil }
      let angle = atan2(b.y - p.y, b.x - p.x)
      direction.append(angle)
      vote.x += length * cos(4 * angle)
      vote.y += length * sin(4 * angle)

      // A rounded corner can be weak locally. Require concentrated turns
      // across the contour as a whole, rather than at every single joint.
      func turn(_ x: CGPoint, _ y: CGPoint) -> CGFloat {
        let u = p.x - x.x
        let v = p.y - x.y
        let s = y.x - p.x
        let t = y.y - p.y
        return atan2(u * t - v * s, u * s + v * t)
      }
      let bend = turn(a, b)
      guard abs(bend) > .pi / 8, abs(bend) < 0.90 * .pi else { return nil }
      let reach = max(1, Int(0.32 * min(length, InkMath.distance(a, p)) * CGFloat(n) / perimeter))
      let local = turn(point(joints[i] - reach), point(joints[i] + reach))
      // Small direction changes at the peaks of a wavy outline do not
      // establish a polygon, even when they happen over a short distance.
      if abs(bend) > .pi / 3, (0.45...1.65).contains(local / bend) { sharp += 1 }
    }
    // Perpendicular sides share one pair of axes, including inward steps.
    // Intersect the fitted sides instead of connecting rounded corner samples.
    let angle = atan2(vote.y, vote.x) / 4
    let horizontal = direction.map { abs(cos($0 - angle)) > 0.707 }
    if orthogonal, count >= 6, count.isMultiple(of: 2), hypot(vote.x, vote.y) > perimeter * 0.40,
      direction.indices.allSatisfy({ i in
        horizontal[i] != horizontal[(i + 1) % count] && cos(4 * (direction[i] - angle)) > -0.64
      })
    {
      let rotate = CGAffineTransform(rotationAngle: abs(angle) < .pi / 28 ? 0 : angle)
      let inverse = rotate.inverted()
      var levels = [CGFloat]()
      for i in joints.indices {
        let lo = joints[i]
        let hi = i + 1 == count ? joints[0] + n : joints[i + 1]
        let trim = (hi - lo) / 5
        let values = ((lo + trim)...(hi - trim)).map { index -> CGFloat in
          let p = point(index).applying(inverse)
          return horizontal[i] ? p.y : p.x
        }.sorted()
        levels.append(values[values.count / 2])
      }
      // Snap nearly collinear ledges to one level, without joining separate steps.
      let measured = levels
      let snap = min(6, tolerance * 0.85)
      for i in measured.indices {
        let nearby = measured.indices.filter {
          horizontal[$0] == horizontal[i] && abs(measured[$0] - measured[i]) < snap
        }
        levels[i] = nearby.reduce(CGFloat.zero) { $0 + measured[$1] } / CGFloat(nearby.count)
      }
      let fitted = levels.indices.map { i -> CGPoint in
        let prev = (i + count - 1) % count
        let value =
          horizontal[i]
          ? CGPoint(x: levels[prev], y: levels[i]) : CGPoint(x: levels[i], y: levels[prev])
        return value.applying(rotate)
      }
      guard
        fitted.indices.allSatisfy({ i in
          let next = (i + 1) % count
          return InkMath.distance(fitted[i], corners[i]) < max(8, tolerance * 1.9)
            && InkMath.distance(fitted[i], fitted[next]) >= 6
        })
      else {
        return nil
      }
      return fitted + [fitted[0]]
    }
    guard !orthogonal, sharp * 2 >= count else { return nil }
    return corners + [corners[0]]
  }

  // The principal axes of the filled loop are independent of sample density.
  // Undo their scaling before checking circularity so a slim ellipse still
  // passes, but a box, a retraced stroke and a second lap do not.
  private static func ellipse(_ ring: [CGPoint], center: CGPoint, area: CGFloat) -> [CGPoint]? {
    let local = ring.map { CGPoint(x: $0.x - center.x, y: $0.y - center.y) }
    var xx: CGFloat = 0
    var xy: CGFloat = 0
    var yy: CGFloat = 0
    for i in local.indices {
      let p = local[i]
      let q = local[(i + 1) % local.count]
      let cross = p.x * q.y - p.y * q.x
      xx += (p.x * p.x + p.x * q.x + q.x * q.x) * cross
      yy += (p.y * p.y + p.y * q.y + q.y * q.y) * cross
      xy += ((2 * p.x + q.x) * p.y + (p.x + 2 * q.x) * q.y) * cross
    }
    xx /= 12 * area
    yy /= 12 * area
    xy /= 24 * area
    let delta = hypot(xx - yy, 2 * xy)
    guard xx + yy > delta else { return nil }
    var a = sqrt(2 * (xx + yy + delta))
    var b = sqrt(2 * (xx + yy - delta))
    guard b >= 7, a >= 11, a <= b * 8 else { return nil }
    let angle = atan2(2 * xy, xx - yy) / 2
    let rotate = CGAffineTransform(rotationAngle: angle)
    let inverse = rotate.inverted()
    let unit = local.map { p -> CGPoint in
      let v = p.applying(inverse)
      return CGPoint(x: v.x / a, y: v.y / b)
    }
    var residual: CGFloat = 0
    var travel: CGFloat = 0
    for i in unit.indices {
      let p = unit[i]
      let error = hypot(p.x, p.y) - 1
      guard abs(error) < 0.22 else { return nil }
      residual += error * error
      travel += InkMath.distance(p, unit[(i + 1) % unit.count])
    }
    guard residual < CGFloat(unit.count) * 0.0075, abs(travel - 2 * .pi) < 0.9 else { return nil }
    // Preserve the existing circle gesture for nearly round hand-drawn loops.
    if a <= b * 1.13 {
      a = (a + b) / 2
      b = a
    }
    let start = atan2(unit[0].y, unit[0].x)
    let steps = min(256, max(48, Int(ceil(a * .pi / 3))))
    let sweep: CGFloat = area > 0 ? 2 * .pi : -2 * .pi
    let curve = (0..<steps).map { i -> CGPoint in
      let t = start + sweep * CGFloat(i) / CGFloat(steps)
      let p = CGPoint(x: a * cos(t), y: b * sin(t)).applying(rotate)
      return CGPoint(x: center.x + p.x, y: center.y + p.y)
    }
    return curve + [curve[0]]
  }

  // A hold replaces the whole path. Fit on equal distances so dwelling at one
  // end or receiving a dense batch of touch events cannot create extra bends.
  static func curve(_ raw: [CGPoint]) -> [CGPoint]? {
    guard raw.count >= 6, let first = raw.first, let last = raw.last else { return nil }
    let box = raw.reduce(CGRect.null) { $0.union(CGRect(origin: $1, size: .zero)) }
    let span = max(box.width, box.height)
    var length = zip(raw, raw.dropFirst()).reduce(CGFloat.zero) {
      $0 + InkMath.distance($1.0, $1.1)
    }
    guard length.isFinite, length >= 36, span >= 24 else { return nil }
    let gap = InkMath.distance(first, last)
    let closed = gap <= min(24, length * 0.065)
    let source = closed ? raw + [first] : raw
    if closed { length += gap }

    let n = 128
    guard let samples = resample(source, length: length, count: n) else { return nil }

    // Reconstruct a handful of broad bends, never a smoothed copy of the
    // input points. A periodic series keeps the seam tangent-continuous.
    // For open curves, fit sine terms about the chord to pin both endpoints.
    let mean = samples.reduce(CGPoint.zero) {
      CGPoint(x: $0.x + $1.x / CGFloat(n), y: $0.y + $1.y / CGFloat(n))
    }
    let period: CGFloat = closed ? 2 * .pi : .pi
    var fit = (0..<n).map { i -> CGPoint in
      if closed { return mean }
      let t = CGFloat(i) / CGFloat(n)
      return CGPoint(x: first.x + (last.x - first.x) * t, y: first.y + (last.y - first.y) * t)
    }
    let tolerance = max(3.2, span * 0.024)
    // Discard wavelengths below 50 points and bound the work for very long strokes.
    let maxMode = Int(min(closed ? 8 : 14, max(3, length / (closed ? 50 : 25))))
    for mode in 1...maxMode {
      let frequency = period * CGFloat(mode) / CGFloat(n)
      var sine = CGPoint.zero
      var cosine = CGPoint.zero
      let basis = (0..<n).map { i -> CGPoint in
        let angle = frequency * CGFloat(i)
        return CGPoint(x: sin(angle), y: closed ? cos(angle) : 0)
      }
      for i in samples.indices {
        let dx = (samples[i].x - fit[i].x) * 2 / CGFloat(n)
        let dy = (samples[i].y - fit[i].y) * 2 / CGFloat(n)
        sine.x += dx * basis[i].x
        sine.y += dy * basis[i].x
        cosine.x += dx * basis[i].y
        cosine.y += dy * basis[i].y
      }
      let strength = hypot(hypot(sine.x, sine.y), hypot(cosine.x, cosine.y))
      if mode > 1 && strength < tolerance * 0.65 { continue }
      var error: CGFloat = 0
      for i in samples.indices {
        fit[i].x += sine.x * basis[i].x + cosine.x * basis[i].y
        fit[i].y += sine.y * basis[i].x + cosine.y * basis[i].y
        let delta = InkMath.distance(samples[i], fit[i])
        error += delta * delta
      }
      if error <= CGFloat(n) * tolerance * tolerance { break }
    }
    fit.append(closed ? fit[0] : last)
    return fit
  }

  // The center of an arc through both endpoints lies on the perpendicular
  // bisector of their chord. Solve its single unknown by least squares.
  static func openArc(_ raw: [CGPoint]) -> [CGPoint]? {
    guard raw.count >= 10, let start = raw.first, let end = raw.last else { return nil }
    let chord = InkMath.distance(start, end)
    let length = zip(raw, raw.dropFirst()).reduce(CGFloat.zero) {
      $0 + InkMath.distance($1.0, $1.1)
    }
    guard length.isFinite, length >= 36, chord > max(12, min(24, length * 0.065)) else {
      return nil
    }
    let box = raw.reduce(CGRect.null) { $0.union(CGRect(origin: $1, size: .zero)) }
    let span = max(box.width, box.height)
    guard span >= 24, let samples = resample(raw, length: length, count: 64) else { return nil }
    let mid = CGPoint(x: (start.x + end.x) / 2, y: (start.y + end.y) / 2)
    let nx = (start.y - end.y) / chord
    let ny = (end.x - start.x) / chord
    var numerator: CGFloat = 0
    var denominator: CGFloat = 0
    for p in samples {
      let x = p.x - mid.x
      let y = p.y - mid.y
      let h = x * nx + y * ny
      numerator += h * (x * x + y * y - chord * chord / 4)
      denominator += 2 * h * h
    }
    guard denominator > 1 else { return nil }
    let k = numerator / denominator
    let center = CGPoint(x: mid.x + k * nx, y: mid.y + k * ny)
    let radius = hypot(k, chord / 2)
    let tolerance = max(2.2, span * 0.022)
    var previous = start
    var sweep: CGFloat = 0
    var error: CGFloat = 0
    for p in samples.dropFirst() + [end] {
      let residual = InkMath.distance(p, center) - radius
      guard abs(residual) < 2.6 * tolerance else { return nil }
      error += residual * residual
      let x = previous.x - center.x
      let y = previous.y - center.y
      let u = p.x - center.x
      let v = p.y - center.y
      sweep += atan2(x * v - y * u, x * u + y * v)
      previous = p
    }
    guard abs(sweep) > 0.48, abs(sweep) < 2 * .pi,
      error <= CGFloat(samples.count) * tolerance * tolerance
    else { return nil }
    let phase = atan2(start.y - center.y, start.x - center.x)
    let steps = Int(min(256, max(24, ceil(radius * abs(sweep) / 3))))
    let arc = (1..<steps).map { i -> CGPoint in
      let angle = phase + sweep * CGFloat(i) / CGFloat(steps)
      return CGPoint(x: center.x + radius * cos(angle), y: center.y + radius * sin(angle))
    }
    return [start] + arc + [end]
  }

  // Only run when the pen is held. Fit the longest straight legs first, then
  // require each candidate joint to be a real corner rather than part of an arc.
  static func polyline(_ raw: [CGPoint]) -> [CGPoint]? {
    stableVertices(raw, closed: false).map(edged)
  }

  private static func stableVertices(_ raw: [CGPoint], closed: Bool) -> [CGPoint]? {
    guard let corners = verticesForStroke(raw, closed: closed) else { return nil }
    // Repeated tiny alternating peaks inside an otherwise straight, narrow
    // stroke are tremor. Keep distinct steps and larger zigzags intact.
    if corners.count > 8 && InkMath.straightEnough(raw) { return nil }
    // Small oscillations on a curve can look like a chain of corners.
    // Keep a multi-leg fit only when its turns survive a coarser pass.
    if corners.count >= (closed ? 6 : 4), raw.count > 3 * corners.count {
      guard let coarse = verticesForStroke(raw, closed: closed, tolerance: 1.65),
        coarse.count == corners.count,
        zip(coarse, corners).allSatisfy({ InkMath.distance($0, $1) < 9 })
      else { return nil }
    }
    return corners
  }

  private static func verticesForStroke(_ raw: [CGPoint], closed: Bool, tolerance: CGFloat = 1)
    -> [CGPoint]?
  {
    guard raw.count >= 3, let first = raw.first, let last = raw.last else { return nil }
    var points = raw
    if closed {
      // Start at an extreme vertex, not the arbitrary place the user began
      // drawing. Split the loop into two nondegenerate paths at the far end.
      if first == last { points.removeLast() }
      guard points.count >= 3 else { return nil }
      let box = points.reduce(CGRect.null) { $0.union(CGRect(origin: $1, size: .zero)) }
      let mid = CGPoint(x: box.midX, y: box.midY)
      let start = points.indices.max {
        InkMath.distance(points[$0], mid) < InkMath.distance(points[$1], mid)
      }!
      points = Array(points[start...]) + points[...start]
    } else if InkMath.distance(first, last) <= 12 {
      return nil
    }
    // Give sharp endpoints of a nearly flat side priority over noise along
    // that side. Sample a fixed distance away, independent of writing speed.
    var weight = [CGFloat](repeating: 0, count: points.count)
    if closed {
      var left = 0
      var right = 0
      for i in 1..<(points.count - 1) {
        let p = points[i]
        while left + 1 < i && InkMath.distance(points[left + 1], p) >= 13 { left += 1 }
        right = max(right, i + 1)
        while right + 1 < points.count && InkMath.distance(points[right], p) < 13 { right += 1 }
        let a = points[left]
        let b = points[right]
        let span = InkMath.distance(a, p) * InkMath.distance(p, b)
        if span > 1 {
          let cosine = ((p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y)) / span
          weight[i] = 12 * min(1, max(0, 1 - cosine))
        }
      }
    }
    var indices = [0]
    func split(_ lo: Int, _ hi: Int, _ depth: Int) -> Bool {
      guard depth < 24, indices.count <= 32 else { return false }
      let p = points[lo]
      let q = points[hi]
      let length = InkMath.distance(p, q)
      guard length >= 12 else { return false }
      let dx = (q.x - p.x) / length
      let dy = (q.y - p.y) / length
      // A few points of bowing on an otherwise straight edge are normal.
      // Cap the tolerance to keep short steps visible on long spans.
      let threshold = min(7, max(5.8, length * 0.04)) * tolerance
      var score = threshold
      var farthest: Int?
      for i in (lo + 1)..<hi {
        let x = points[i].x - p.x
        let y = points[i].y - p.y
        let along = min(length, max(0, x * dx + y * dy))
        let offset = hypot(x - dx * along, y - dy * along)
        if offset > threshold && offset + weight[i] > score {
          score = offset + weight[i]
          farthest = i
        }
      }
      if let k = farthest {
        return split(lo, k, depth + 1) && split(k, hi, depth + 1)
      }
      indices.append(hi)
      return true
    }
    if closed {
      let opposite = points.indices.max {
        InkMath.distance(points[$0], points[0]) + weight[$0] < InkMath.distance(
          points[$1], points[0]) + weight[$1]
      }!
      guard opposite > 0, opposite < points.count - 1,
        split(0, opposite, 0), split(opposite, points.count - 1, 0), indices.count >= 4
      else { return nil }
    } else {
      guard split(0, points.count - 1, 0), indices.count >= 3 else { return nil }
    }
    // In a nearly symmetric polygon the first split can land halfway along
    // a side. Merge it only if the entire combined edge is still straight.
    var joint = 1
    while joint + 1 < indices.count {
      let lo = indices[joint - 1]
      let hi = indices[joint + 1]
      let a = points[lo]
      let b = points[hi]
      let length = InkMath.distance(a, b)
      let ux = (b.x - a.x) / max(1, length)
      let uy = (b.y - a.y) / max(1, length)
      if length > 12
        && points[lo...hi].allSatisfy({ p in
          let x = p.x - a.x
          let y = p.y - a.y
          let along = x * ux + y * uy
          return along >= -2 && along <= length + 2 && abs(x * uy - y * ux) < 4
        })
      {
        indices.remove(at: joint)
      } else {
        joint += 1
      }
    }
    guard indices.count >= (closed ? 4 : 3) else { return nil }
    var corners = indices.map { points[$0] }
    let lengths = zip(corners, corners.dropFirst()).map { InkMath.distance($0, $1) }
    let total = lengths.reduce(0, +)
    guard total >= 42, closed || InkMath.distance(first, last) > min(32, 0.075 * total) else {
      return nil
    }
    for i in 1..<(indices.count - 1) {
      let k = indices[i]
      let pivot = points[k]
      let reach = min(16, 0.34 * min(lengths[i - 1], lengths[i]))
      var left = k - 1
      var right = k + 1
      while left > indices[i - 1] && InkMath.distance(points[left], pivot) < reach { left -= 1 }
      while right < indices[i + 1] && InkMath.distance(points[right], pivot) < reach { right += 1 }
      func turn(_ a: CGPoint, _ b: CGPoint) -> CGFloat {
        let ux = pivot.x - a.x
        let uy = pivot.y - a.y
        let vx = b.x - pivot.x
        let vy = b.y - pivot.y
        return atan2(ux * vy - uy * vx, ux * vx + uy * vy)
      }
      let bend = turn(corners[i - 1], corners[i + 1])
      let nearby = turn(points[left], points[right])
      let concentration: CGFloat = lengths.count >= 5 ? 0.72 : 0.48
      guard abs(bend) >= .pi / 9, abs(bend) < 0.92 * .pi,
        nearby / bend > concentration, abs(nearby - bend) < .pi / 4
      else { return nil }
    }
    // Move both ends of a near-axis leg together, keeping shared corners joined.
    for i in lengths.indices {
      let p = corners[i]
      let q = corners[i + 1]
      let tolerance = min(9, lengths[i] * 0.075)
      if abs(q.x - p.x) < tolerance {
        corners[i].x = (p.x + q.x) / 2
        corners[i + 1].x = corners[i].x
      } else if abs(q.y - p.y) < tolerance {
        corners[i].y = (p.y + q.y) / 2
        corners[i + 1].y = corners[i].y
      }
    }
    if closed {
      let end = corners.count - 1
      let join = CGPoint(
        x: (corners[0].x + corners[end].x) / 2, y: (corners[0].y + corners[end].y) / 2)
      // Match the seam to the already aligned incident edges.
      let x =
        corners[0].x == corners[1].x
        ? corners[0].x : corners[end].x == corners[end - 1].x ? corners[end].x : join.x
      let y =
        corners[0].y == corners[1].y
        ? corners[0].y : corners[end].y == corners[end - 1].y ? corners[end].y : join.y
      corners[0] = CGPoint(x: x, y: y)
      corners[end] = corners[0]
    }
    return corners
  }

  // Bracket the joints for InkShape's quadratic renderer, which would
  // otherwise round the entire bend between widely separated vertices.
  private static func edged(_ vertices: [CGPoint]) -> [CGPoint] {
    var result = [vertices[0]]
    for (p, q) in zip(vertices, vertices.dropFirst()) {
      let inset = 1.5 / InkMath.distance(p, q)
      for t in [inset, 0.5, 1 - inset] {
        result.append(CGPoint(x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t))
      }
      result.append(q)
    }
    return result
  }
}

// Match a stem followed by two wings. Check their order and the intervening
// edges, not just the bounding box: a checkmark or a zigzag has no arrowhead.
extension HoldShape {
  static func arrow(_ points: [CGPoint]) -> [CGPoint]? {
    guard points.count >= 5 else { return nil }
    return arrowFromTail(points) ?? arrowFromTail(Array(points.reversed()))
  }

  private static func arrowFromTail(_ points: [CGPoint]) -> [CGPoint]? {
    let tail = points[0]
    guard
      let tip = points.max(by: {
        InkMath.distance(tail, $0) < InkMath.distance(tail, $1)
      })
    else { return nil }
    let length = InkMath.distance(tail, tip)
    guard length >= 30, InkMath.distance(tail, points[points.count - 1]) > 0.43 * length
    else { return nil }
    let ux = (tip.x - tail.x) / length
    let uy = (tip.y - tail.y) / length
    let path = points.map { point -> CGPoint in
      let x = point.x - tail.x
      let y = point.y - tail.y
      return CGPoint(x: x * ux + y * uy, y: y * ux - x * uy)
    }
    guard let high = path.indices.max(by: { path[$0].y < path[$1].y }),
      let low = path.indices.min(by: { path[$0].y < path[$1].y })
    else { return nil }
    let p = path[high]
    let q = path[low]
    let depth = length - (p.x + q.x) / 2
    let half = (p.y - q.y) / 2
    guard depth >= 6, depth < length * 0.49, min(p.y, -q.y) >= 4,
      half > 0.24 * depth, half < 1.45 * depth,
      abs(p.x - q.x) <= depth * 0.60, abs(p.y + q.y) <= half * 0.8
    else { return nil }

    let t = CGPoint(x: length, y: 0)
    let base = CGPoint(x: length - depth, y: 0)
    let a = path[min(high, low)]
    let b = path[max(high, low)]
    let tolerance = min(8, max(3.2, 0.45 * min(half, depth)))
    // Walk each edge in sequence, accepting touch jitter but no extra turns.
    func follows(_ route: [CGPoint]) -> Bool {
      var edge = 0
      var progress: CGFloat = 0
      for s in path {
        let from = route[edge]
        if edge + 1 == route.count {
          if InkMath.distance(s, from) > tolerance { return false }
          continue
        }
        let to = route[edge + 1]
        if InkMath.distance(s, to) <= tolerance {
          edge += 1
          progress = 0
          continue
        }
        let dx = to.x - from.x
        let dy = to.y - from.y
        let x = s.x - from.x
        let y = s.y - from.y
        let span = hypot(dx, dy)
        let along = (x * dx + y * dy) / span
        guard along >= progress - tolerance, along <= span + tolerance,
          abs(x * dy - y * dx) <= tolerance * span
        else { return false }
        progress = max(progress, along)
      }
      return edge == route.count - 1
    }

    let open = follows([.zero, t, a, t, b]) || follows([.zero, t, a, t, b, t])
    guard open || follows([.zero, t, a, b, t]) || follows([.zero, base, a, t, b, base])
    else { return nil }
    func wing(_ side: CGFloat) -> CGPoint {
      CGPoint(x: tip.x - depth * ux - side * uy, y: tip.y - depth * uy + side * ux)
    }
    let first = wing(high < low ? half : -half)
    let second = wing(high < low ? -half : half)
    if open { return edged([tail, tip, first, tip, second]) }
    // Stop the stem at the base of a hollow head. Never draw across its interior.
    let join = CGPoint(x: tip.x - depth * ux, y: tip.y - depth * uy)
    return edged([tail, join, first, tip, second, join])
  }
}
