import SwiftUI
import WebKit

enum StudyAppearance: String, CaseIterable {
  case system, light, dark
  static let key = "Shangan.appearance"

  var title: String {
    switch self {
    case .system: "跟随系统"
    case .light: "浅色"
    case .dark: "深色"
    }
  }

  var scheme: ColorScheme? {
    switch self {
    case .system: nil
    case .light: .light
    case .dark: .dark
    }
  }
}

struct AppearancePicker: View {
  @AppStorage(StudyAppearance.key) private var appearance = StudyAppearance.system

  var body: some View {
    HStack(spacing: 3) {
      ForEach(StudyAppearance.allCases, id: \.self) { mode in
        let selected = appearance == mode
        let shape = RoundedRectangle(cornerRadius: 8, style: .continuous)
        Button { appearance = mode } label: {
          Text(mode.title).font(.footnote.weight(selected ? .bold : .medium))
            .lineLimit(1).minimumScaleFactor(0.8)
            .frame(minWidth: 40, maxWidth: .infinity, minHeight: 36)
            .foregroundStyle(selected ? Palette.accent : Palette.soft)
            .background(selected ? Palette.wash : .clear, in: shape)
            .overlay { if selected { shape.strokeBorder(Palette.accent, lineWidth: 1.4) } }
            .frame(minHeight: 44).contentShape(Rectangle())
        }.buttonStyle(.plain)
          .accessibilityIdentifier("appearance." + mode.rawValue)
          .accessibilityAddTraits(selected ? .isSelected : [])
      }
    }.accessibilityElement(children: .contain).accessibilityLabel("应用外观")
  }
}

// Only interface colors respond to the local SwiftUI appearance. Stored ink,
// paper colors and diagram colors always use their original sRGB values.
extension Color {
  init(day: String, night: String) {
    #if os(iOS)
      let light = UIColor(Color(hex: day)), dark = UIColor(Color(hex: night))
      self.init(uiColor: UIColor { $0.userInterfaceStyle == .dark ? dark : light })
    #else
      let light = NSColor(Color(hex: day)), dark = NSColor(Color(hex: night))
      self.init(nsColor: NSColor(name: nil) {
        $0.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? dark : light
      })
    #endif
  }
}

enum Palette {
  static let ground = Color(day: "#F8F5EC", night: "#151C28")
  static let paper = Color(day: "#FFFEF9", night: "#202B3B")
  static let ink = Color(day: "#20334F", night: "#E6EDF7")
  static let soft = Color(day: "#51617A", night: "#B5C4DA")
  static let line = Color(day: "#CFD5D5", night: "#415169")
  static let accent = Color(day: "#305ABD", night: "#9ABCFF")
  static let wash = Color(day: "#EAF1FC", night: "#2B4060")
  static let tab = Color(day: "#FFDB83", night: "#644B21")
  static let binding = Color(day: "#394E68", night: "#BFCDE0")
  static let fieldLine = Color(day: "#8493A4", night: "#798DA8")
  static let good = Color(day: "#048566", night: "#7BDBB6")
  static let bad = Color(day: "#C23D46", night: "#FF949D")
}
extension View {
  // The clock, lesson navigation and formula sizing also need their first value.
  @ViewBuilder
  func onStudyChange<Value: Equatable>(
    of value: Value, initial: Bool = false, _ action: @escaping (Value) -> Void
  ) -> some View {
    if #available(iOS 17.0, macOS 14.0, *) {
      onChange(of: value, initial: initial) { _, newValue in action(newValue) }
    } else {
      onChange(of: value, perform: action)
        .onAppear { if initial { action(value) } }
    }
  }

  func paper(_ radius: CGFloat = 16) -> some View {
    background(Palette.paper, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
      .overlay(
        RoundedRectangle(cornerRadius: radius, style: .continuous).strokeBorder(
          Palette.line, lineWidth: 1.3
        ).allowsHitTesting(false))
  }
}
struct StationeryState: View {
  let text: String
  var loading = false
  var compact = false

  init(_ text: String, loading: Bool = false, compact: Bool = false) {
    self.text = text
    self.loading = loading
    self.compact = compact
  }

  var body: some View {
    let layout = compact ? AnyLayout(HStackLayout(spacing: 8)) : AnyLayout(VStackLayout(spacing: 10))
    layout {
      StudyIcon(loading ? "sticker-loading" : "sticker-empty", size: compact ? 29 : 86)
      HStack(alignment: .lastTextBaseline, spacing: 3) {
        Text(loading && text.hasSuffix("…") ? String(text.dropLast()) : text)
          .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
        if loading { LoadingDots().accessibilityHidden(true) }
      }.font(compact ? .footnote : .body).foregroundStyle(Palette.soft)
    }.frame(maxWidth: compact ? nil : .infinity, minHeight: compact ? 32 : 152)
      .accessibilityElement(children: .combine)
  }
}

extension View {
  func studyActivity(_ message: String?) -> some View {
    self.disabled(message != nil)
      .accessibilityHidden(message != nil)
      .overlay {
        if let message {
          ZStack {
            Palette.ground.opacity(0.72)
            StationeryState(message, loading: true)
              .frame(maxWidth: 280).paper(18).padding(18)
              .accessibilityIdentifier("study.activity")
          }
        }
      }
  }
}

private struct LoadingDots: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @ScaledMetric(relativeTo: .body) private var diameter: CGFloat = 3
  @State private var phase = 0

  var body: some View {
    Group {
      if reduceMotion { dots(active: nil) }
      else if #available(iOS 17.0, macOS 14.0, *) {
        PhaseAnimator([0, 1, 2]) { active in dots(active: active) }
          animation: { _ in .easeInOut(duration: 0.38) }
      } else {
        dots(active: phase).task {
          while !Task.isCancelled {
            withAnimation(.easeInOut(duration: 0.38)) { phase = (phase + 1) % 3 }
            do { try await Task.sleep(for: .milliseconds(380)) } catch { return }
          }
        }
      }
    }.alignmentGuide(.lastTextBaseline) { $0[.bottom] }
  }

  private func dots(active: Int?) -> some View {
    HStack(spacing: diameter) {
      ForEach(0..<3) { index in
        Circle().frame(width: diameter, height: diameter)
          .opacity(active == nil || active == index ? 1 : 0.4)
      }
    }.fixedSize()
  }
}

struct IndexTabs<Value: Hashable>: View {
  let title: String
  @Binding var selection: Value
  let choices: [Value]
  var sticker: ((Value) -> String)? = nil
  let label: (Value) -> String
  @FocusState private var focused: Value?

  private func move(from value: Value, by step: Int) {
    guard let index = choices.firstIndex(of: value) else { return }
    let next = choices[(index + step + choices.count) % choices.count]
    selection = next
    focused = next
  }

  private func tabButton(_ value: Value) -> some View {
    let selected = value == selection
    let shape = UnevenRoundedRectangle(topLeadingRadius: 10, bottomLeadingRadius: 0,
      bottomTrailingRadius: 0, topTrailingRadius: 12)
    return Button { selection = value } label: {
      HStack(spacing: 5) {
        if let sticker { StudyIcon(sticker(value), size: 25) }
        Text(label(value)).font(.subheadline.weight(selected ? .bold : .medium))
          .fixedSize(horizontal: false, vertical: true)
      }
      .padding(.horizontal, 10).frame(minHeight: 44)
      .foregroundStyle(selected ? Palette.ink : Palette.soft)
      .background(selected ? Palette.tab : Color(day: "#EFEEE2", night: "#253246"), in: shape)
      .overlay { shape.strokeBorder(selected ? Palette.binding : Palette.fieldLine, lineWidth: 1.4) }
      .overlay(alignment: .topLeading) {
        if selected {
          Capsule().fill(Palette.binding).frame(width: 18, height: 4)
            .padding(.leading, 10).offset(y: -1)
        }
      }
      .contentShape(Rectangle())
    }.buttonStyle(.plain).focused($focused, equals: value)
      .accessibilityLabel(label(value)).accessibilityAddTraits(selected ? .isSelected : [])
  }

  @available(iOS 17.0, macOS 14.0, *)
  private func tabWithKeyPress(_ value: Value) -> some View {
    tabButton(value).onKeyPress(keys: [.leftArrow, .rightArrow]) { press in
      guard press.modifiers.isEmpty else { return .ignored }
      move(from: value, by: press.key == .leftArrow ? -1 : 1)
      return .handled
    }
  }

  @ViewBuilder private func tab(_ value: Value) -> some View {
    #if os(iOS)
      if #available(iOS 17.0, *) {
        tabWithKeyPress(value)
      } else {
        // Shortcuts are scene-wide on 16. Register them only for the focused tab.
        tabButton(value).background {
          if focused == value {
            Group {
              Button { move(from: value, by: -1) } label: { Color.clear }
                .keyboardShortcut(.leftArrow, modifiers: [])
              Button { move(from: value, by: 1) } label: { Color.clear }
                .keyboardShortcut(.rightArrow, modifiers: [])
            }.frame(width: 0, height: 0).accessibilityHidden(true)
          }
        }
      }
    #else
      tabWithKeyPress(value)
    #endif
  }

  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(alignment: .bottom, spacing: 2) {
        ForEach(choices, id: \.self) { tab($0) }
      }.fixedSize(horizontal: true, vertical: false)
      LazyVGrid(columns: [GridItem(.adaptive(minimum: 72), spacing: 2)], alignment: .leading, spacing: 4) {
        ForEach(choices, id: \.self) { tab($0) }
      }
    }
    .padding(.top, 2).padding(.bottom, 1)
    .overlay(alignment: .bottom) { Rectangle().fill(Palette.binding).frame(height: 2) }
    .accessibilityElement(children: .contain).accessibilityLabel(title)
  }
}

private struct BookmarkTail: Shape {
  func path(in r: CGRect) -> Path {
    Path { path in
      path.move(to: CGPoint(x: r.minX, y: r.minY))
      path.addLine(to: CGPoint(x: r.maxX, y: r.minY))
      path.addLine(to: CGPoint(x: r.maxX, y: r.maxY))
      path.addLine(to: CGPoint(x: r.midX, y: r.maxY - 5))
      path.addLine(to: CGPoint(x: r.minX, y: r.maxY))
      path.closeSubpath()
    }
  }
}

struct BookmarkLabel: View {
  let current: String
  var textWidth: CGFloat? = nil

  var body: some View {
    HStack(alignment: .center, spacing: 10) {
      Text(current).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.ink)
        .lineLimit(textWidth == nil ? nil : 1).truncationMode(.tail)
        .fixedSize(horizontal: false, vertical: true)
        .frame(width: textWidth, alignment: .leading).clipped()
      StudyIcon("ink-ChevronDown", size: 17)
        .foregroundStyle(Color(hex: "#213F44")).frame(width: 22, height: 44)
        .background(alignment: .top) {
          BookmarkTail().fill(Color(hex: "#8ABDAA")).frame(width: 22, height: 33)
        }
    }.padding(.leading, 12).padding(.trailing, 8).frame(minHeight: 44)
      .background(Color(day: "#F2F8EE", night: "#213D39"), in: RoundedRectangle(cornerRadius: 8))
      .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(Color(hex: "#798E85"), lineWidth: 1.4) }
      .contentShape(Rectangle())
  }
}

struct BookmarkMenu<Value: Hashable, Options: View>: View {
  let title: String
  let current: String
  @Binding var selection: Value
  @ViewBuilder let options: () -> Options

  var body: some View {
    Menu {
      Picker(title, selection: $selection) { options() }.pickerStyle(.inline)
    } label: {
      BookmarkLabel(current: current)
    }.buttonStyle(.plain).accessibilityLabel(title).accessibilityValue(current)
  }
}

private struct NotebookEntry: ViewModifier {
  let search: Bool
  @FocusState private var focused: Bool
  @Environment(\.dynamicTypeSize) private var typeSize

  func body(content: Content) -> some View {
    HStack(spacing: 8) {
      if search {
        StudyIcon("ink-Search", size: 19).frame(width: 35)
          .foregroundStyle(Color(day: "#385D83", night: "#BCD6FF"))
      }
      content.focused($focused)
    }
    .padding(.leading, search ? 0 : 22).padding(.trailing, 12).padding(.vertical, 4).frame(minHeight: 44)
    .background {
      Canvas { context, size in
        let margin: CGFloat = search ? 36 : 14
        if search {
          context.fill(Path(CGRect(x: 0, y: 0, width: margin, height: size.height)),
            with: .color(Color(day: "#E3EDF7", night: "#30435E")))
        } else {
          let spacing: CGFloat = typeSize.isAccessibilitySize ? 44 : 32
          for y in stride(from: spacing, to: size.height, by: spacing) {
            context.fill(Path(CGRect(x: 0, y: y, width: size.width, height: 1)),
              with: .color(Color(day: "#DCE4E7", night: "#405169")))
          }
        }
        context.fill(Path(CGRect(x: margin, y: 0, width: 1, height: size.height)),
          with: .color(Color(day: "#D99A91", night: "#AD796C")))
      }.background(Color(day: "#FFFDF5", night: "#182332")).clipShape(RoundedRectangle(cornerRadius: 9))
    }
    .overlay {
      RoundedRectangle(cornerRadius: 9).strokeBorder(focused ? Palette.accent : Palette.fieldLine,
        lineWidth: focused ? 2.5 : 1.4).allowsHitTesting(false)
    }
  }
}

extension View {
  func notebookEntry(search: Bool = false) -> some View { modifier(NotebookEntry(search: search)) }
}

struct Action: ButtonStyle {
  var primary = true
  @Environment(\.isEnabled) private var enabled
  func makeBody(configuration: Configuration) -> some View {
    let down = enabled && configuration.isPressed
    let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
    let edge = enabled
      ? (primary ? Color(day: "#213958", night: "#819FCC") : Color(day: "#7E765F", night: "#917E61"))
      : Palette.fieldLine
    let fill = enabled
      ? (primary ? Color(day: "#3058A3", night: "#365EAC") : Color(day: "#FFF7DF", night: "#40382C"))
      : Color(day: "#E5E6E1", night: "#303B4B")
    configuration.label.font(.system(size: 16, weight: .semibold)).padding(.horizontal, 16)
      .frame(minHeight: 44).foregroundStyle(enabled ? (primary ? Color.white : Palette.ink) : Palette.soft)
      .background(fill, in: shape)
      .overlay { shape.strokeBorder(edge, lineWidth: 1.5) }
      .background { shape.fill(edge).offset(y: down || !enabled ? 1 : 3) }
      .offset(y: down ? 2 : 0).padding(.bottom, 3)
  }
}

func topicSticker(_ topic: String) -> String {
  switch topic {
  case "资料分析": "sticker-data"
  case "数量关系": "sticker-quantity"
  case "判断推理": "sticker-logic"
  case "言语理解", "言语理解与表达": "sticker-language"
  case "常识判断": "sticker-knowledge"
  case "政治理论": "sticker-theory"
  case "考场策略": "sticker-strategy"
  default: "sticker-topics"
  }
}

struct StudyIcon: View {
  let name: String
  let size: CGFloat

  init(_ name: String, size: CGFloat = 18) {
    self.name = name
    self.size = size
  }

  var body: some View {
    Image(name, bundle: .main)
      .renderingMode(name.hasPrefix("ink-") ? .template : .original)
      .resizable().scaledToFit().frame(width: size, height: size)
      .accessibilityHidden(true)
  }
}

struct StudyLabel: View {
  let title: String
  let icon: String
  let size: CGFloat

  init(_ title: String, icon: String, size: CGFloat = 19) {
    self.title = title
    self.icon = icon
    self.size = size
  }

  var body: some View {
    Label { Text(title) } icon: { StudyIcon(icon, size: size) }
  }
}

struct IconAction: View {
  let title: String
  let symbol: String
  var active = false
  var action: () -> Void
  var body: some View {
    Button(action: action) {
      StudyIcon(symbol, size: 18).frame(width: 33, height: 33)
      .foregroundStyle(active ? Palette.accent : Palette.ink)
      .background(active ? Palette.wash : Color(day: "#F4F2E7", night: "#283548"), in: RoundedRectangle(cornerRadius: 9))
      .overlay { RoundedRectangle(cornerRadius: 9).strokeBorder(active ? Palette.accent : Palette.fieldLine) }
      .frame(width: 44, height: 44)
      .contentShape(Rectangle())
    }.buttonStyle(.plain).accessibilityLabel(title).help(title)
  }
}
struct Mountain: View {
  @Environment(\.colorScheme) private var scheme
  static let artwork: Image? = {
    #if os(iOS)
      let url = Bundle.main.url(forResource: "chongqing", withExtension: "webp")
    #else
      let url: URL? = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appending(
        path: "Resources/chongqing.webp")
    #endif
    guard let url else { return nil }
    #if os(iOS)
      return UIImage(contentsOfFile: url.path).map { Image(uiImage: $0) }
    #else
      return NSImage(contentsOf: url).map { Image(nsImage: $0) }
    #endif
  }()
  var body: some View {
    GeometryReader { proxy in
      let shade = Color(day: "#FFF8E9", night: "#202B3B")
      ZStack {
        Color(day: "#FFF6E3", night: "#151C28")
        Self.artwork?.resizable().scaledToFill().frame(
          width: proxy.size.width, height: proxy.size.height, alignment: .trailing
        ).clipped().opacity(scheme == .dark ? 0.48 : 1)
        LinearGradient(
          stops: [
            .init(color: shade, location: 0),
            .init(color: shade.opacity(0.88), location: 0.32),
            .init(color: shade.opacity(0), location: 0.69),
          ], startPoint: .leading, endPoint: .trailing)
      }
    }.accessibilityHidden(true)
  }
}
private func markedSource(_ html: String, ranges: FocusRanges, opening: String, closing: String) -> String {
  let raw = html as NSString
  var offset = 0
  var result = ""
  for pair in ranges {
    guard pair.count == 2, pair[0] >= offset, pair[0] < pair[1], pair[1] <= raw.length else { continue }
    result += raw.substring(with: NSRange(location: offset, length: pair[0] - offset))
    result += opening + raw.substring(with: NSRange(location: pair[0], length: pair[1] - pair[0])) + closing
    offset = pair[1]
  }
  return result + raw.substring(from: offset)
}

func markedText(_ html: String, focus: FocusRanges?) -> AttributedString {
  guard let focus, !focus.isEmpty else { return AttributedString(html.plain) }
  let raw = markedSource(html, ranges: focus, opening: "\u{E000}", closing: "\u{E001}").plain
  var result = AttributedString()
  for (i, segment) in raw.components(separatedBy: "\u{E000}").enumerated() {
    let parts = segment.components(separatedBy: "\u{E001}")
    var text = AttributedString(parts[0])
    if i > 0 {
      text.backgroundColor = Color(day: "#FFDF83", night: "#694F1E")
      text.foregroundColor = Palette.ink
      text.inlinePresentationIntent = .stronglyEmphasized
    }
    result += text
    for remainder in parts.dropFirst() { result += AttributedString(remainder) }
  }
  return result
}

struct Reading: View {
  let html: String
  var size: CGFloat = 17
  var focus: FocusRanges? = nil
  var onReady: (() -> Void)? = nil
  var body: some View {
    if html.contains("<img") || html.contains("<table") || html.contains("<sup")
      || html.contains("<sub") || html.contains("<u>")
    {
      FormulaBlock(source: markedSource(html, ranges: focus ?? [], opening: "<mark>", closing: "</mark>"), size: size, onReady: onReady)
    } else {
      Text(markedText(html, focus: focus)).font(.system(size: size, weight: .regular)).lineSpacing(size * 0.52)
        .frame(maxWidth: .infinity, alignment: .leading).fixedSize(
          horizontal: false, vertical: true).onAppear { onReady?() }
    }
  }
}

struct FormulaBlock: View {
  let source: String
  let size: CGFloat
  var onReady: (() -> Void)?
  @Environment(\.colorScheme) private var scheme
  @State private var height: CGFloat = 76
  @State private var width: CGFloat = 0
  var body: some View {
    HTMLView(content: source, size: size, width: width, scheme: scheme, height: $height, onReady: onReady)
      .frame(height: height).background(
        GeometryReader { proxy in
          Color.clear.onStudyChange(of: proxy.size.width, initial: true) { new in width = new }
        })
  }
}

struct HTMLView {
  // Bundle the placeholder so it remains available when the original diagram cannot load.
  private static let placeholder: String = {
      let bundle = Bundle.main
    #if os(iOS)
      let data = UIImage(named: "sticker-figure", in: bundle, compatibleWith: nil)?.pngData()
    #else
      let data = bundle.image(forResource: "sticker-figure")?.tiffRepresentation
        .flatMap { NSBitmapImageRep(data: $0)?.representation(using: .png, properties: [:]) }
    #endif
    return data.map { "data:image/png;base64," + $0.base64EncodedString() } ?? ""
  }()
  let content: String
  let size, width: CGFloat
  let scheme: ColorScheme
  @Binding var height: CGFloat
  var onReady: (() -> Void)?
  @MainActor func make(_ context: BridgeContext) -> WKWebView {
    let config = WKWebViewConfiguration()
    config.defaultWebpagePreferences.allowsContentJavaScript = false
    let view = WKWebView(frame: .zero, configuration: config)
    view.navigationDelegate = context
    #if os(iOS)
      view.scrollView.isScrollEnabled = false
      view.isOpaque = false
      view.backgroundColor = .clear
    #endif
    return view
  }
  @MainActor func refresh(_ view: WKWebView, _ context: BridgeContext) {
    context.height = $height
    context.onReady = onReady
    let key = "\(Int(width)):\(size):\(scheme):\(content)"
    guard width > 0, key != context.key else { return }
    context.key = key
    let nightStyle = scheme == .dark ? """
      body{color:#e6edf7}td,th{border-color:#798da8}img{background:#fff}
      mark{color:#e6edf7;background:#694f1e}.missing-media{background-color:#40382c;color:#e6edf7}
      """ : ""
    let html = """
      <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: \(Service.origin) https://fb.fenbike.cn https://fb.fbstatic.cn; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
      <style>html,body,p{margin:0;background:transparent}body{font:\(size)px/1.86 -apple-system,'PingFang SC',sans-serif;color:#17253e;overflow-wrap:anywhere}
      p+p{margin-top:.45em}img{max-width:100%;vertical-align:middle;height:auto}img[alt="公式"]{max-height:3.8em}
      .missing-media{display:inline-block;padding:3px 7px 3px 32px;border:1px dashed #8493a4;border-radius:8px;font:14px/22px -apple-system,sans-serif;color:#445775;background:#fff8e5 url('\(Self.placeholder)') 4px center/24px 24px no-repeat}
      mark{background:#ffdf83;color:#192b44;font-weight:650}mark img{outline:2px solid #e5a739}table{border-collapse:collapse;max-width:100%;font-size:.9em}td,th{border:1px solid #cad6e8;padding:4px}
      \(nightStyle)</style>
      <body><main>\(content)</main></body>
      """
    view.loadHTMLString(html, baseURL: Service.connect.deletingLastPathComponent())
  }
  @MainActor final class BridgeContext: NSObject, WKNavigationDelegate {
    var key = ""
    var height: Binding<CGFloat>
    var onReady: (() -> Void)?
    init(height: Binding<CGFloat>) { self.height = height }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
      let current = key
      webView.evaluateJavaScript("""
        for (const image of document.querySelectorAll('main img')) {
          if (image.complete && !image.naturalWidth && !image.hidden) {
            const note = document.createElement('span');
            note.className = 'missing-media';
            note.textContent = image.alt === '公式' ? '公式未加载' : '原题图片未加载';
            image.hidden = true;
            image.after(note);
          }
        }
        Math.ceil(document.body.getBoundingClientRect().height)
        """) {
        [weak self] result, _ in
        guard let self, current == self.key else { return }
        if let n = result as? NSNumber, n.doubleValue > 0 {
          self.height.wrappedValue = max(30, CGFloat(n.doubleValue) + 3)
        }
        self.onReady?()
      }
    }
    func webView(
      _ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
      decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
      decisionHandler(navigationAction.navigationType == .other ? .allow : .cancel)
    }
  }
  @MainActor func makeCoordinator() -> BridgeContext { BridgeContext(height: $height) }
}
#if os(iOS)
  extension HTMLView: UIViewRepresentable {
    func makeUIView(context: Context) -> WKWebView { make(context.coordinator) }
    func updateUIView(_ view: WKWebView, context: Context) { refresh(view, context.coordinator) }
  }
#else
  extension HTMLView: NSViewRepresentable {
    func makeNSView(context: Context) -> WKWebView { make(context.coordinator) }
    func updateNSView(_ view: WKWebView, context: Context) { refresh(view, context.coordinator) }
  }
#endif
