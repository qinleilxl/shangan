import Combine
import QuartzCore
import SwiftUI

struct QuestionNavigation {
  let position: Int
  let count: Int
  let turn: (Int) -> Bool

  func canMove(_ step: Int) -> Bool { (0..<count).contains(position + step) }
}

// Two sibling surfaces sandwich the real SwiftUI / WebKit question content.
// Neither surface intercepts taps. The recognizer on the enclosing scroll view
// separates Pencil ink, finger-only option taps and multi-finger shortcuts.
struct WritingSurface: ViewModifier {
  let choose: ((String) -> Void)?
  let navigation: QuestionNavigation?
  let materialOnly: Bool
  @EnvironmentObject private var notes: Notebook
  @EnvironmentObject private var pen: PenSettings
  #if os(iOS)
    @StateObject private var planes = InkPlanes()
  #endif

  func body(content: Content) -> some View {
    #if os(iOS)
      content
        .background {
          HighlightHost(planes: planes).allowsHitTesting(false).accessibilityHidden(true)
        }
        .overlayPreferenceValue(PaperAnchors.self) { anchors in
          GeometryReader { p in
            NativeCanvas(
              planes: planes,
              layout: PaperLayout(size: p.size, blocks: anchors.mapValues { p[$0] }, materialOnly: materialOnly),
              notes: notes, pen: pen, enabled: !notes.readOnly && pen.enabled && notes.ready,
              finger: pen.finger, choose: choose, navigation: navigation
            ).allowsHitTesting(false).accessibilityHidden(true)
          }
        }
    #else
      content
        .backgroundPreferenceValue(PaperAnchors.self) { anchors in sheet(anchors, below: true) }
        .overlayPreferenceValue(PaperAnchors.self) { anchors in sheet(anchors, below: false) }
    #endif
  }
  #if !os(iOS)
    private func sheet(_ anchors: [String: Anchor<CGRect>], below: Bool) -> some View {
      GeometryReader { p in
        let layout = PaperLayout(size: p.size, blocks: anchors.mapValues { p[$0] }, materialOnly: materialOnly)
        Canvas { context, _ in
          for line in notes.strokes {
            let brush = Brush(line)
            guard brush.belowText == below, let rect = layout.rect(for: line), !rect.isEmpty else {
              continue
            }
            let shape = InkShape.path(StrokeConversion.points(line, rect: rect), brush: brush)
            context.fill(Path(shape), with: .color(Color(hex: line.color).opacity(brush.opacity)))
          }
        }
      }.allowsHitTesting(false)
    }
  #endif
}

extension CAShapeLayer {
  fileprivate func paint(_ path: CGPath) {
    // Bound each shape to its own ink, even on a very long, scrolling question.
    let box = path.boundingBoxOfPath.insetBy(dx: -1, dy: -1)
    guard !box.isNull else {
      self.path = nil
      return
    }
    bounds = box
    position = CGPoint(x: box.midX, y: box.midY)
    self.path = path
  }
}

@MainActor final class InkPlanes: ObservableObject {
  let lower = CALayer(), upper = CALayer()
  private struct Item {
    let line: Stroke
    let rect: CGRect
    let layer: CAShapeLayer
  }
  private var cache: [String: Item] = [:]
  private var visible: [Stroke] = []
  private var drawnLayout: PaperLayout?
  private var cuts: [String: [Stroke]] = [:]
  private let cursor = CAShapeLayer()
  private let pivotMark = CAShapeLayer()
  private let preview = CAShapeLayer()
  private var frozen: [CAShapeLayer] = []
  private var parked: [CAShapeLayer] = []
  private var through = 0

  private func group(_ brush: Brush) -> CALayer { brush.belowText ? lower : upper }
  private func color(_ brush: Brush) -> CGColor {
    let color = Color(hex: brush.color).opacity(brush.opacity)
    if #available(iOS 17.0, macOS 14.0, *) {
      return color.resolve(in: EnvironmentValues()).cgColor
    }
    #if os(iOS)
      return UIColor(color).cgColor
    #else
      return NSColor(color).cgColor
    #endif
  }
  private func make(_ line: Stroke, rect: CGRect) -> CAShapeLayer {
    let brush = Brush(line)
    let layer = CAShapeLayer()
    layer.fillColor = color(brush)
    layer.paint(InkShape.path(StrokeConversion.points(line, rect: rect), brush: brush))
    cache[line.id] = Item(line: line, rect: rect, layer: layer)
    return layer
  }

  func render(_ lines: [Stroke], layout: PaperLayout) {
    guard !layout.bounds.isEmpty, layout != drawnLayout || visible != lines || !cuts.isEmpty else {
      return
    }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    defer { CATransaction.commit() }
    // A normal pen lift appends just one layer. Existing curves are never
    // decoded or re-tessellated as part of that operation.
    if layout == drawnLayout, cuts.isEmpty, lines.count == visible.count + 1,
      let last = lines.last, lines.dropLast().elementsEqual(visible)
    {
      if let rect = layout.rect(for: last), !rect.isEmpty {
        group(Brush(last)).addSublayer(make(last, rect: rect))
      }
      visible = lines
      return
    }
    for plane in [lower, upper] {
      plane.anchorPoint = .zero
      plane.bounds = layout.bounds
    }
    var front: [CALayer] = []
    var back: [CALayer] = []
    var current = Set<String>()
    for line in lines {
      guard let rect = layout.rect(for: line), !rect.isEmpty else { continue }
      let layer: CAShapeLayer
      if let item = cache[line.id], item.rect == rect, item.line == line, cuts[line.id] == nil {
        layer = item.layer
      } else {
        layer = make(line, rect: rect)
      }
      current.insert(line.id)
      if line.tool == "marker" { back.append(layer) } else { front.append(layer) }
    }
    cache = cache.filter { current.contains($0.key) }
    lower.sublayers = back
    upper.sublayers = front
    cuts.removeAll(keepingCapacity: true)
    drawnLayout = layout
    visible = lines
  }

  func begin(_ brush: Brush, erasing: Bool) {
    if erasing {
      cursor.fillColor = CGColor(gray: 1, alpha: 0.28)
      cursor.strokeColor = CGColor(gray: 0.23, alpha: 0.65)
      cursor.lineWidth = 1
      upper.addSublayer(cursor)
    } else {
      preview.fillColor = color(brush)
      group(brush).addSublayer(preview)
    }
  }

  func draw(_ points: [StrokeSample], predicted: [StrokeSample], brush: Brush, aligned: Bool) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    defer { CATransaction.commit() }
    if aligned {
      unfreeze()
    } else if points.count - through > 160, brush.pattern == .solid, brush.opacity == 1 {
      // A long handwritten line has a bounded active tail. Frozen chunks overlap
      // by one real point only. Predicted points never enter a frozen chunk.
      let segment = CAShapeLayer()
      segment.fillColor = preview.fillColor
      let end = through + 112
      segment.paint(
        InkShape.path(
          Array(points[through...end]), brush: brush,
          taperStart: through == 0, taperEnd: false))
      upper.addSublayer(segment)
      frozen.append(segment)
      through = end
    }
    var tail = Array(points[through...])
    tail.append(contentsOf: predicted)
    preview.paint(InkShape.path(tail, brush: brush, taperStart: through == 0))
  }

  func erase(_ path: [CGPoint], diameter: Double, style: EraserStyle, only: Bool) {
    guard let layout = drawnLayout, let point = path.last else { return }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    defer { CATransaction.commit() }
    let r = diameter / 2
    cursor.paint(
      CGPath(
        ellipseIn: CGRect(x: point.x - r, y: point.y - r, width: diameter, height: diameter),
        transform: nil))
    var area = CGRect(origin: point, size: .zero)
    for p in path { area = area.union(CGRect(origin: p, size: .zero)) }
    area = area.insetBy(dx: -r - 1, dy: -r - 1)
    for (id, item) in cache
    where (!only || item.line.tool == "marker")
      && !item.layer.isHidden && item.layer.bounds.intersects(area)
    {
      let original = cuts[id] ?? [item.line]
      let parts = InkEraser.erase(
        original, layout: layout, path: path, diameter: diameter,
        style: style, highlighterOnly: only,
        nearby: { [self] rect in
          cache.values.compactMap { other in
            guard other.line.id != id, other.layer.bounds.intersects(rect) else { return nil }
            return other.line
          }
        })
      guard parts != original else { continue }
      cuts[id] = parts
      if parts.isEmpty {
        item.layer.isHidden = true
        continue
      }
      let shape = CGMutablePath()
      for part in parts {
        shape.addPath(
          InkShape.path(StrokeConversion.points(part, rect: item.rect), brush: Brush(part)))
      }
      item.layer.paint(shape)
    }
  }
  func applyingCuts(to latest: [Stroke]) -> [Stroke] {
    guard !cuts.isEmpty else { return latest }
    // A GET can finish mid-gesture. Only change strokes the user actually saw.
    return latest.flatMap { line in cuts[line.id] ?? [line] }
  }
  private func unfreeze() {
    for layer in frozen { layer.removeFromSuperlayer() }
    frozen.removeAll(keepingCapacity: true)
    through = 0
  }
  // A confirmed break in the sensor stream starts a disconnected fragment.
  // Keep earlier fragments visible until the whole gesture commits in one undo.
  func park(_ samples: [StrokeSample], brush: Brush) {
    unfreeze()
    let layer = CAShapeLayer()
    layer.fillColor = color(brush)
    layer.paint(InkShape.path(samples, brush: brush))
    group(brush).addSublayer(layer)
    parked.append(layer)
    preview.path = nil
  }

  func showPivot(_ pivot: CGPoint) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    pivotMark.fillColor = CGColor(gray: 1, alpha: 0.96)
    pivotMark.strokeColor = CGColor(red: 0.13, green: 0.36, blue: 0.91, alpha: 1)
    pivotMark.lineWidth = 1.6
    pivotMark.paint(
      CGPath(ellipseIn: CGRect(x: pivot.x - 4, y: pivot.y - 4, width: 8, height: 8), transform: nil)
    )
    upper.addSublayer(pivotMark)
    CATransaction.commit()
  }

  func clearPreview() {
    pivotMark.removeFromSuperlayer()
    for layer in parked { layer.removeFromSuperlayer() }
    parked.removeAll(keepingCapacity: true)
    unfreeze()
    preview.removeFromSuperlayer()
    preview.path = nil
    cursor.removeFromSuperlayer()
    cursor.path = nil
  }
}

#if os(iOS)
  import UIKit

  private struct HighlightHost: UIViewRepresentable {
    let planes: InkPlanes
    func makeUIView(context: Context) -> UIView {
      let view = UIView()
      view.backgroundColor = .clear
      view.isOpaque = false
      view.isUserInteractionEnabled = false
      view.layer.addSublayer(planes.lower)
      return view
    }
    func updateUIView(_ view: UIView, context: Context) {
      if planes.lower.superlayer !== view.layer { view.layer.addSublayer(planes.lower) }
    }
  }

  private struct NativeCanvas: UIViewRepresentable {
    let planes: InkPlanes
    let layout: PaperLayout
    let notes: Notebook
    let pen: PenSettings
    let enabled, finger: Bool
    let choose: ((String) -> Void)?
    let navigation: QuestionNavigation?
    func makeUIView(context: Context) -> PaperCanvas { PaperCanvas(page: self) }
    func updateUIView(_ view: PaperCanvas, context: Context) { view.update(self) }
    static func dismantleUIView(_ view: PaperCanvas, coordinator: ()) { view.disconnect() }
  }

  // Separate recognizers keep a resting hand out of Pencil's lifecycle.
  // When finger drawing is enabled the first contact stays provisional until
  // it moves, so a multi-finger shortcut never writes a dot into the history.
  private final class InkGesture: UIGestureRecognizer, UIGestureRecognizerDelegate {
    weak var canvas: PaperCanvas?
    private weak var active: UITouch?
    private let source: UITouch.TouchType
    private var start = CGPoint.zero

    init(_ source: UITouch.TouchType) {
      self.source = source
      super.init(target: nil, action: nil)
      allowedTouchTypes = [NSNumber(value: source.rawValue)]
      delegate = self
      delaysTouchesBegan = false
      delaysTouchesEnded = false
      cancelsTouchesInView = true
      requiresExclusiveTouchType = true
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch)
      -> Bool
    {
      guard let canvas, canvas.window != nil, canvas.page.enabled, touch.type == source,
        canvas.bounds.contains(touch.preciseLocation(in: canvas))
      else { return false }
      if source == .pencil { return active == nil }
      return canvas.page.finger && canvas.acceptsFinger(touch)
    }

    override func canBePrevented(by other: UIGestureRecognizer) -> Bool {
      // A pan already tracking a resting hand must not steal the pen.
      if source == .pencil { return false }
      return super.canBePrevented(by: other)
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
      guard let canvas, let touch = touches.first else { return }
      guard touches.count == 1, active == nil else {
        cancelTrace()
        return
      }
      active = touch
      start = touch.preciseLocation(in: canvas)
      if source == .pencil { state = .began }
      canvas.begin(touch, event: event)
    }
    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
      guard let active, touches.contains(where: { $0 === active }) else { return }
      if state == .possible {
        guard InkMath.distance(start, active.preciseLocation(in: canvas)) >= 4 else { return }
        state = .began
      } else {
        state = .changed
      }
      canvas?.sample(active, event: event, ending: false)
    }
    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
      guard let active, touches.contains(where: { $0 === active }) else { return }
      canvas?.sample(active, event: event, ending: true)
      canvas?.finish(active)
      state = .ended
    }
    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
      guard let active, touches.contains(where: { $0 === active }) else { return }
      // UIKit can cancel a Pencil stream when the system claims a gesture.
      // Keep real ink already received, never a provisional finger dot or erase.
      if source == .pencil { canvas?.keepInterruptedInk(active) }
      cancelTrace()
    }
    private func cancelTrace() {
      if let active { canvas?.finish(active, cancelled: true) }
      state = state == .possible ? .failed : .cancelled
    }
    override func reset() {
      if let active { canvas?.finish(active, cancelled: true) }
      active = nil
      super.reset()
    }
  }

  // The edge stretches under the finger. The paper and its ink stay in the
  // same coordinate space, including when a Pencil takes over mid-pull.
  private final class PullHint: UIView {
    private let tab = UIView()
    private let ring = CAShapeLayer()
    private let icon = UIImageView()
    private let label = UILabel()
    private let reduced = UIAccessibility.isReduceMotionEnabled
    private let sign: CGFloat
    let boundary: Bool

    init(host: UIView, start: CGPoint, step: Int, boundary: Bool) {
      self.boundary = boundary
      sign = step > 0 ? -1 : 1
      super.init(frame: .zero)
      guard let window = host.window else { return }
      isUserInteractionEnabled = false
      accessibilityElementsHidden = true
      let area = host.convert(host.bounds, to: window).intersection(window.bounds)
      let y = start.y > area.minY + 162 ? start.y - 84 : start.y + 84
      center = CGPoint(x: step > 0 ? area.maxX : area.minX,
                       y: min(area.maxY - 78, max(area.minY + 78, y)))
      window.addSubview(self)

      let path = UIBezierPath()
      path.move(to: CGPoint(x: 0, y: -78))
      path.addCurve(to: CGPoint(x: 76, y: 0), controlPoint1: CGPoint(x: 0, y: -32),
                    controlPoint2: CGPoint(x: 76, y: -42))
      path.addCurve(to: CGPoint(x: 0, y: 78), controlPoint1: CGPoint(x: 76, y: 42),
                    controlPoint2: CGPoint(x: 0, y: 32))
      let shape = CAShapeLayer()
      shape.path = path.cgPath
      shape.fillColor = UIColor(Color(hex: boundary ? "#64748B" : "#305EE8")).cgColor
      tab.layer.addSublayer(shape)
      addSubview(tab)

      icon.image = UIImage(systemName: step > 0 ? "arrow.left" : "arrow.right",
                          withConfiguration: UIImage.SymbolConfiguration(pointSize: 15, weight: .semibold))
      icon.tintColor = .white
      icon.bounds.size = CGSize(width: 32, height: 32)
      icon.contentMode = .center
      icon.layer.cornerRadius = 16
      icon.layer.borderColor = UIColor.white.withAlphaComponent(0.32).cgColor
      icon.layer.borderWidth = 2
      ring.path = UIBezierPath(arcCenter: CGPoint(x: 16, y: 16), radius: 15, startAngle: -.pi / 2,
                               endAngle: 1.5 * .pi, clockwise: true).cgPath
      ring.strokeColor = UIColor.white.cgColor
      ring.lineWidth = 2
      ring.lineCap = .round
      ring.fillColor = nil
      if !boundary { icon.layer.addSublayer(ring) }
      addSubview(icon)

      label.text = boundary ? (step > 0 ? "已是最后一题" : "已是第一题")
                            : (step > 0 ? "继续左滑，切换到下一题" : "继续右滑，切换到上一题")
      label.font = .systemFont(ofSize: 14, weight: .medium)
      label.textAlignment = .center
      label.textColor = .white
      label.backgroundColor = UIColor(Color(hex: "#17253E"))
      label.bounds.size = CGSize(width: ceil(label.intrinsicContentSize.width) + 28, height: 36)
      label.layer.cornerRadius = 18
      label.clipsToBounds = true
      addSubview(label)
    }

    required init?(coder: NSCoder) { nil }

    func pull(_ progress: CGFloat) {
      let p = min(1, progress)
      let stretch = reduced ? 1 : 2 * p / (1 + p)
      let width = (boundary ? 54 : 76) * stretch
      tab.transform = CGAffineTransform(scaleX: sign * max(0.001, width / 76), y: 1)
      tab.alpha = min(1, p * 4)
      icon.center.x = sign * max(0, width - 25)
      icon.alpha = min(1, max(0, (width - 30) / 16))
      label.center.x = sign * (width + 9 + label.bounds.width / 2)
      label.alpha = min(1, max(0, (p - 0.18) * 6))
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      ring.strokeEnd = p
      CATransaction.commit()
    }

    func retract() {
      UIView.animate(withDuration: reduced ? 0.1 : 0.23, delay: 0, usingSpringWithDamping: 0.79,
                     initialSpringVelocity: 1.2, options: [.beginFromCurrentState, .allowUserInteraction]) {
        if !self.reduced {
          self.tab.transform = CGAffineTransform(scaleX: self.sign * 0.001, y: 1)
          self.icon.center.x = 0
          self.label.center.x -= self.sign * 18
        }
        self.alpha = 0
      } completion: { _ in self.removeFromSuperview() }
    }
  }

  private final class QuestionSwipe: UIGestureRecognizer {
    weak var canvas: PaperCanvas?
    private var start = CGPoint.zero
    private var began: TimeInterval = 0
    private var hint: PullHint?
    private let impact = UIImpactFeedbackGenerator(style: .light)
    private(set) var step = 0

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
      guard numberOfTouches == 1, let touch = touches.first, let window = view?.window else {
        state = .failed
        return
      }
      start = touch.location(in: window)
      began = touch.timestamp
      if start.x < 24 || start.x > window.bounds.width - 24 { state = .failed }
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
      guard state == .possible, let touch = touches.first, let host = view,
        let navigation = canvas?.page.navigation else { return }
      let point = touch.location(in: host.window)
      let dx = point.x - start.x
      let dy = abs(point.y - start.y)
      let distance = abs(dx)
      guard max(distance, dy) >= 12 || hint != nil else { return }
      if (dy > 10 && distance < 1.8 * dy) || dx * CGFloat(step) > 0 {
        state = .failed
        return
      }
      if hint == nil {
        guard touch.timestamp - began < 0.55 else {
          state = .failed
          return
        }
        step = dx < 0 ? 1 : -1
        let boundary = !navigation.canMove(step)
        hint = PullHint(host: host, start: start, step: step, boundary: boundary)
        if !boundary { impact.prepare() }
      }
      let threshold = min(112, max(88, host.bounds.width * 0.25))
      hint?.pull(max(0, (distance - 12) / (threshold - 12)))
      if distance >= threshold && hint?.boundary == false {
        // Recognize here, while the finger is still down. The same contact
        // cannot start a second swipe on the newly mounted question.
        state = .recognized
      }
    }

    func dismissHint() {
      hint?.retract()
      hint = nil
    }

    func confirm() {
      dismissHint()
      impact.impactOccurred()
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
      if state == .possible { state = .failed }
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
      if state == .possible { state = .failed }
    }

    override func reset() {
      dismissHint()
      step = 0
      super.reset()
    }
  }

  private final class PaperCanvas: UIView, UIPencilInteractionDelegate, UIGestureRecognizerDelegate
  {
    fileprivate private(set) var page: NativeCanvas
    private let gesture = InkGesture(.pencil)
    private let fingerGesture = InkGesture(.direct)
    private var writingTouch: UITouch?
    private var paperOffset = CGPoint.zero
    private var lastPencilLift: TimeInterval = -1
    private weak var suspendedPan: UIPanGestureRecognizer?
    private var filter = PencilTraceFilter()
    private let pencil = UIPencilInteraction()
    private let optionTap = UITapGestureRecognizer()
    private let swipe = QuestionSwipe()
    private var pressedOption: String?
    private let undoTap = UITapGestureRecognizer()
    private let redoTap = UITapGestureRecognizer()
    private var inkUpdates: AnyCancellable?
    private var lowLatency: AnyObject?
    private var brush: Brush?
    private var erasing = false
    private var diameter = 0.0
    private var eraserStyle = EraserStyle.standard
    private var highlighterOnly = false
    private var samples: [StrokeSample] = []
    private var strokeLayout: PaperLayout?
    private var still = CGPoint.zero
    private var timer: Timer?
    private var holdPreview = HoldPreview()
    private var smoother = StrokeSmoother()
    private var fragments: [Stroke] = []
    private var lastTime: TimeInterval = -1

    init(page: NativeCanvas) {
      self.page = page
      super.init(frame: .zero)
      backgroundColor = .clear
      isOpaque = false
      isUserInteractionEnabled = false
      layer.addSublayer(page.planes.upper)
      gesture.canvas = self
      fingerGesture.canvas = self
      pencil.delegate = self
      optionTap.delegate = self
      optionTap.allowedTouchTypes = [NSNumber(value: UITouch.TouchType.direct.rawValue)]
      optionTap.cancelsTouchesInView = false
      optionTap.delaysTouchesEnded = false
      optionTap.addTarget(self, action: #selector(selectOption(_:)))
      swipe.canvas = self
      swipe.delegate = self
      swipe.allowedTouchTypes = [NSNumber(value: UITouch.TouchType.direct.rawValue)]
      swipe.delaysTouchesEnded = false
      swipe.addTarget(self, action: #selector(changeQuestion))
      for tap in [undoTap, redoTap] {
        tap.delegate = self
        tap.numberOfTapsRequired = 2
        tap.numberOfTouchesRequired = tap === undoTap ? 2 : 3
        tap.allowedTouchTypes = [NSNumber(value: UITouch.TouchType.direct.rawValue)]
        tap.delaysTouchesBegan = false
        tap.delaysTouchesEnded = false
        tap.cancelsTouchesInView = true
        tap.addTarget(self, action: #selector(historyTap(_:)))
      }
      undoTap.require(toFail: redoTap)
      if #available(iOS 18.0, *) {
        let link = UIUpdateLink(view: self)
        link.wantsLowLatencyEventDispatch = true
        lowLatency = link
      }
    }
    required init?(coder: NSCoder) { nil }

    override func didMoveToWindow() {
      super.didMoveToWindow()
      if window == nil { disconnect() } else { connect() }
    }
    private func connect() {
      guard window != nil, gesture.view == nil else { return }
      var parent = superview
      while let current = parent, !(current is UIScrollView) { parent = current.superview }
      guard let host = parent ?? window else { return }
      host.addGestureRecognizer(gesture)
      host.addGestureRecognizer(fingerGesture)
      host.addGestureRecognizer(optionTap)
      host.addGestureRecognizer(swipe)
      host.addGestureRecognizer(undoTap)
      host.addGestureRecognizer(redoTap)
      // A Pencil barrel tap is global to the tool palette, even with two panes.
      if !page.layout.materialOnly { host.addInteraction(pencil) }
      observeInk()
    }
    func disconnect() {
      timer?.invalidate()
      timer = nil
      inkUpdates = nil
      if let writingTouch { finish(writingTouch, cancelled: true) }
      gesture.view?.removeGestureRecognizer(gesture)
      fingerGesture.view?.removeGestureRecognizer(fingerGesture)
      optionTap.view?.removeGestureRecognizer(optionTap)
      swipe.dismissHint()
      swipe.view?.removeGestureRecognizer(swipe)
      undoTap.view?.removeGestureRecognizer(undoTap)
      redoTap.view?.removeGestureRecognizer(redoTap)
      pencil.view?.removeInteraction(pencil)
      if #available(iOS 18.0, *) { (lowLatency as? UIUpdateLink)?.isEnabled = false }
      page.planes.clearPreview()
    }

    func acceptsFinger(_ touch: UITouch) -> Bool {
      writingTouch?.type != .pencil && touch.timestamp - lastPencilLift > 0.12
    }
    func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool
    {
      guard window != nil, touch.type == .direct, acceptsFinger(touch),
        bounds.contains(touch.preciseLocation(in: self))
      else { return false }
      if recognizer === optionTap {
        guard page.choose != nil, brush == nil else { return false }
        pressedOption = page.layout.option(at: touch.preciseLocation(in: self))
        return pressedOption != nil
      }
      if recognizer === swipe {
        guard canSwipe else { return false }
      } else if !page.notes.ready || page.notes.readOnly { return false }
      // Preserve native text editing gestures in an essay answer field.
      var origin = touch.view
      while let view = origin, view !== recognizer.view {
        if view is UITextView || view is UITextField { return false }
        if recognizer === swipe, let scroll = view as? UIScrollView,
          scroll.contentSize.width > scroll.bounds.width + 1 { return false }
        origin = view.superview
      }
      return true
    }

    private var canSwipe: Bool {
      page.navigation != nil && !page.notes.readOnly && brush == nil && !(page.pen.enabled && page.finger)
    }

    func gestureRecognizer(_ recognizer: UIGestureRecognizer,
      shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
      // A text or web view may install its own multi-finger editing taps.
      // Let the sheet's history shortcuts finish without also choosing a row.
      if recognizer === undoTap || recognizer === redoTap {
        return other is UITapGestureRecognizer && other !== optionTap && other !== undoTap && other !== redoTap
      }
      return recognizer === swipe && other === (swipe.view as? UIScrollView)?.panGestureRecognizer
    }

    @objc private func changeQuestion() {
      guard canSwipe, window != nil, let navigation = page.navigation,
        navigation.canMove(swipe.step), navigation.turn(swipe.step) else { return }
      swipe.confirm()
    }

    @objc private func selectOption(_ tap: UITapGestureRecognizer) {
      guard tap.state == .ended, brush == nil, let letter = pressedOption,
        page.layout.option(at: tap.location(in: self)) == letter
      else { return }
      pressedOption = nil
      page.choose?(letter)
    }

    @objc private func historyTap(_ tap: UITapGestureRecognizer) {
      guard tap.state == .ended, brush == nil, page.notes.ready else { return }
      if tap === undoTap { page.notes.undo() } else { page.notes.redo() }
    }

    // A button or gesture changes the model without a Pencil lift. Render its
    // published value immediately, even when no anchor or layout has changed.
    private func observeInk() {
      inkUpdates = page.notes.$strokes.sink { [weak self] lines in
        guard let self, self.brush == nil else { return }
        self.page.planes.render(lines, layout: self.page.layout)
      }
    }

    func update(_ value: NativeCanvas) {
      let replacing = page.notes !== value.notes || page.planes !== value.planes
      if replacing, let writingTouch { finish(writingTouch, cancelled: true) }
      page = value
      if value.planes.upper.superlayer !== layer { layer.addSublayer(value.planes.upper) }
      connect()
      if replacing && window != nil { observeInk() }
      guard brush == nil else { return }
      if gesture.isEnabled != value.enabled { gesture.isEnabled = value.enabled }
      let useFinger = value.enabled && value.finger
      if fingerGesture.isEnabled != useFinger { fingerGesture.isEnabled = useFinger }
      page.planes.render(value.notes.strokes, layout: value.layout)
    }
    func pencilInteractionDidTap(_ interaction: UIPencilInteraction) { page.pen.pencilTap() }
    @available(iOS 17.5, *)
    func pencilInteraction(
      _ interaction: UIPencilInteraction, didReceiveTap tap: UIPencilInteraction.Tap
    ) {
      page.pen.pencilTap()
    }
    func begin(_ touch: UITouch, event: UIEvent) {
      if touch.type == .pencil {
        if let prior = writingTouch, prior.type == .direct { finish(prior, cancelled: true) }
        fingerGesture.isEnabled = false
        pressedOption = nil
        optionTap.isEnabled = false
        swipe.dismissHint()
        swipe.isEnabled = false
        undoTap.isEnabled = false
        redoTap.isEnabled = false
        if let scroll = gesture.view as? UIScrollView {
          if scroll.isDecelerating {
            scroll.setContentOffset(scroll.contentOffset, animated: false)
          }
          if scroll.panGestureRecognizer.isEnabled {
            suspendedPan = scroll.panGestureRecognizer
            scroll.panGestureRecognizer.isEnabled = false
          }
        }
      }
      guard writingTouch == nil else { return }
      writingTouch = touch
      filter = PencilTraceFilter()
      let local = touch.preciseLocation(in: self)
      let screen = touch.preciseLocation(in: window)
      paperOffset = CGPoint(x: local.x - screen.x, y: local.y - screen.y)
      let pen = page.pen
      let active = pen.brush
      brush = active
      erasing = pen.instrument == .eraser
      diameter = pen.eraserDiameter
      eraserStyle = pen.eraserStyle
      highlighterOnly = pen.highlighterOnly
      strokeLayout = page.layout
      holdPreview = HoldPreview()
      smoother = StrokeSmoother()
      fragments.removeAll(keepingCapacity: true)
      lastTime = -1
      still = touch.preciseLocation(in: self)
      samples.removeAll(keepingCapacity: true)
      if #available(iOS 18.0, *), let link = lowLatency as? UIUpdateLink {
        link.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
        link.isEnabled = true
      }
      page.planes.begin(active, erasing: erasing)
      sample(touch, event: event, ending: false)
    }

    private func point(_ touch: UITouch) -> StrokeSample {
      // Pin this stroke to the paper's position at pen-down. A scrolling or
      // resizing ancestor must never become part of a Pencil stroke.
      let raw = touch.preciseLocation(in: window)
      let p = CGPoint(
        x: min(bounds.maxX, max(0, raw.x + paperOffset.x)),
        y: min(bounds.maxY, max(0, raw.y + paperOffset.y)))
      let force: Double
      if touch.type == .pencil && touch.maximumPossibleForce > 0 && touch.force > 0 {
        // Map the lighter half of the Pencil's pressure range to useful handwriting widths.
        force = sqrt(min(1, touch.force / touch.maximumPossibleForce))
      } else {
        force = samples.last?.force ?? 0.5
      }
      return StrokeSample(point: p, force: force)
    }

    private func appendPoint(_ next: StrokeSample, brush: Brush) {
      if let last = samples.last, InkMath.distance(last.point, next.point) < 0.22 { return }
      if !erasing && brush.nib.writing {
        smoother.append(next, to: &samples)
      } else {
        samples.append(next)
      }
    }

    private func eraseTail(from before: Int) {
      guard before < samples.count else { return }
      let trail = samples[max(0, before - 1)...].map(\.point)
      page.planes.erase(trail, diameter: diameter, style: eraserStyle, only: highlighterOnly)
    }

    private func restart(at next: StrokeSample, brush: Brush, before: Int) {
      if erasing {
        eraseTail(from: before)
      } else if let layout = strokeLayout, !samples.isEmpty {
        let current = outputBrush(brush)
        let path = actual(current)
        fragments.append(current.record(path, layout: layout))
        page.planes.park(path, brush: current)
      }
      timer?.invalidate()
      timer = nil
      still = next.point
      samples.removeAll(keepingCapacity: true)
      smoother = StrokeSmoother()
      holdPreview = HoldPreview()
      appendPoint(next, brush: brush)
    }

    func sample(_ touch: UITouch, event: UIEvent, ending: Bool) {
      guard touch === writingTouch, let brush else { return }
      var before = samples.count
      var dragTarget: CGPoint?
      // Coalesced touches normally include the primary touch. Also handle an
      // empty batch and a final sample absent from the batch without duplicating it.
      func ingest(_ raw: UITouch) {
        guard raw.type == touch.type, raw.timestamp > lastTime else { return }
        let next = point(raw)
        // Once fitted, the Pencil controls the preview. Neither a drag nor
        // a discontinuity while dragging may append ink, restart or split it.
        if holdPreview.points != nil {
          if touch.type == .pencil, case .ignore = filter.consume(next, at: raw.timestamp) {
            return
          }
          dragTarget = next.point
          lastTime = raw.timestamp
          return
        }
        if touch.type == .pencil {
          switch filter.consume(next, at: raw.timestamp) {
          case .ignore:
            timer?.invalidate()
            timer = nil
            return
          case .append: break
          case .recover(let missed):
            appendPoint(missed, brush: brush)
          case .restart(let start):
            restart(at: start, brush: brush, before: before)
            before = 0
          }
        }
        lastTime = raw.timestamp
        appendPoint(next, brush: brush)
      }
      for raw in event.coalescedTouches(for: touch) ?? [] { ingest(raw) }
      ingest(touch)
      if let dragTarget { holdPreview.moved(to: dragTarget) }
      guard let last = samples.last else { return }
      if erasing {
        eraseTail(from: before)
        return
      }
      if ending { return }
      if brush.straight || holdPreview.points != nil {
        page.planes.draw(actual(brush), predicted: [], brush: outputBrush(brush), aligned: true)
        return
      }
      if let delay = brush.hold, InkMath.distance(still, last.point) > 3 {
        still = last.point
        if timer == nil {
          let hold = Timer(
            timeInterval: delay, target: self, selector: #selector(align), userInfo: nil,
            repeats: false)
          RunLoop.main.add(hold, forMode: .common)
          timer = hold
        }
        timer?.fireDate = Date(timeIntervalSinceNow: delay)
      }
      // A small forward lead can reduce apparent latency, but long predictions
      // flicker at hooks and reversals. Never store or smooth a predicted point.
      var ahead: [StrokeSample] = []
      if touch.type == .pencil, before < samples.count, samples.count >= 2,
        event.allTouches?.contains(where: { $0.type == .direct }) != true
      {
        let prev = samples[samples.count - 2].point
        let vx = last.point.x - prev.x
        let vy = last.point.y - prev.y
        for candidate in (event.predictedTouches(for: touch) ?? []).prefix(2) {
          guard candidate.type == touch.type, candidate.timestamp > lastTime,
            candidate.timestamp - lastTime <= 0.010
          else { break }
          let next = point(candidate)
          let dx = next.point.x - last.point.x
          let dy = next.point.y - last.point.y
          guard hypot(dx, dy) <= min(9, 2 * hypot(vx, vy)),
            vx * dx + vy * dy > 0.65 * hypot(vx, vy) * hypot(dx, dy)
          else { break }
          ahead.append(next)
        }
      }
      page.planes.draw(samples, predicted: ahead, brush: brush, aligned: false)
    }
    @objc private func align() {
      timer = nil
      guard let brush, !erasing, let layout = strokeLayout,
        holdPreview.recognize(samples, in: layout.bounds)
      else { return }
      page.planes.draw(actual(brush), predicted: [], brush: outputBrush(brush), aligned: true)
      page.planes.showPivot(holdPreview.pivot)
      UISelectionFeedbackGenerator().selectionChanged()
    }
    private func outputBrush(_ brush: Brush) -> Brush {
      var result = brush
      if holdPreview.points != nil {
        // Fitted lines and curves use the selected width throughout, including the seam.
        result.tip = 0
        result.sensitivity = 0
      }
      return result
    }
    private func actual(_ brush: Brush) -> [StrokeSample] {
      if let points = holdPreview.points { return points }
      guard brush.straight, let first = samples.first, let last = samples.last,
        InkMath.distance(first.point, last.point) > 3
      else { return samples }
      return [
        StrokeSample(point: first.point, force: 0.5),
        StrokeSample(point: InkMath.aligned(first.point, last.point), force: 0.5),
      ]
    }
    func keepInterruptedInk(_ touch: UITouch) {
      if !erasing && samples.count > 1 { finish(touch) }
    }
    func finish(_ touch: UITouch, cancelled: Bool = false) {
      guard touch === writingTouch, let active = brush, let layout = strokeLayout else { return }
      writingTouch = nil
      if touch.type == .pencil {
        lastPencilLift = touch.timestamp
        suspendedPan?.isEnabled = true
        suspendedPan = nil
        optionTap.isEnabled = true
        swipe.isEnabled = true
        undoTap.isEnabled = true
        redoTap.isEnabled = true
        fingerGesture.isEnabled = page.enabled && page.finger
      }
      timer?.invalidate()
      timer = nil
      if #available(iOS 18.0, *) { (lowLatency as? UIUpdateLink)?.isEnabled = false }
      brush = nil
      strokeLayout = nil
      let notes = page.notes
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      page.planes.clearPreview()
      if !cancelled && !samples.isEmpty && !layout.bounds.isEmpty {
        if erasing {
          notes.change(page.planes.applyingCuts(to: notes.strokes))
          page.pen.erased()
        } else {
          let line = outputBrush(active).record(actual(active), layout: layout)
          notes.change(notes.strokes + fragments + [line])
        }
      }
      page.planes.render(notes.strokes, layout: page.layout)
      CATransaction.commit()
    }
  }
#endif
