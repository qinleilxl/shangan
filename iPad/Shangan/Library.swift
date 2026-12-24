import SwiftUI

private let libraryPadding: CGFloat = 22

private enum MethodPage: Hashable {
  case lesson(MethodLesson)
  case practice(Exam)

  private var id: String {
    switch self {
    case .lesson(let lesson): "lesson:" + lesson.id
    case .practice(let run): "practice:" + run.id
    }
  }

  static func == (lhs: Self, rhs: Self) -> Bool { lhs.id == rhs.id }
  func hash(into hasher: inout Hasher) { hasher.combine(id) }
}

struct Library: View {
  @EnvironmentObject var app: Study
  let home: Home
  let route: Route
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var showMethodTop = false
  @State private var methodPath: [MethodPage] = []
  @State private var historyPractice: Exam?
  @State private var topic: Topic?
  @State private var selection: Paper?
  @State private var region = "重庆"
  @State private var year = 0
  @State private var subject = "全部"
  @State private var query = ""
  @State private var savedViewportHeight: CGFloat?
  @State private var goal = 20
  @State private var settingGoal = false
  var papers: [Paper] {
    app.papers.filter {
      (region.isEmpty || $0.region == region) && (year == 0 || $0.year == year)
        && (subject == "全部" || $0.subject == subject)
        && (query.isEmpty || $0.title.localizedCaseInsensitiveContains(query))
    }
  }
  var regions: [String] { Set(app.papers.map(\.region)).sorted() }
  var body: some View {
    if route == .methods {
      NavigationStack(path: $methodPath) {
        libraryList.navigationDestination(for: MethodPage.self) { page in
          switch page {
          case .lesson(let lesson):
            MethodDetail(lesson: lesson) { run in
              guard app.route == .methods, methodPath.last == .lesson(lesson) else { return }
              methodPath.append(.practice(run))
            }
          case .practice(let run):
            MethodQuickPractice(initial: run)
          }
        }
      }
      .onStudyChange(of: app.methodResume?.id, initial: true) { _ in resumeMethod() }
      .onStudyChange(of: app.methodCatalogue) { _ in resumeMethod() }
    } else if route == .history {
      NavigationStack {
        libraryList.navigationDestination(isPresented: Binding(
          get: { historyPractice != nil }, set: { if !$0 { historyPractice = nil } }
        )) {
          if let historyPractice {
            MethodQuickPractice(initial: historyPractice, backLabel: "返回学习记录")
          }
        }
      }
    } else { libraryList }
  }

  private func resumeMethod() {
    guard app.route == .methods, let run = app.methodResume,
      let lesson = app.methodCatalogue?.first(where: { $0.id == run.method })
    else { return }
    app.methodResume = nil
    methodPath = [.lesson(lesson), .practice(run)]
  }

  private var libraryList: some View {
    ScrollViewReader { reader in
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 22) {
          switch route {
          case .home:
            hero
            progress
            heading("专项练习", to: .topics)
            modules
            heading(home.region + "真题", to: .papers)
            ForEach(app.papers.filter { $0.region == home.region && $0.subject == "行测" }.prefix(4)) {
              row($0)
            }
          case .topics:
            Button { app.route = .methods } label: {
              StudyLabel("按解题方法练习", icon: Route.methods.symbol)
            }.buttonStyle(Action(primary: false))
            modules
          case .methods:
            MethodLibrary(scrolledDown: $showMethodTop) { lesson in
              if app.methodResume != nil { app.methodResume = nil }
              methodPath.append(.lesson(lesson))
            }
          case .mock:
            MockSetup()
            let matches = papers
            VStack(alignment: .leading, spacing: 12) {
              HStack(alignment: .firstTextBaseline) {
                Text("真题模考").font(.title3.bold())
                Spacer()
                Text("共 \(matches.count) 套").font(.subheadline).foregroundStyle(Palette.soft)
              }
              filters
            }
            if matches.isEmpty { StationeryState("换个年份或地区再试试。") }
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 380), spacing: 14, alignment: .topLeading)], spacing: 12) {
              ForEach(matches) { row($0) }
            }
          case .papers:
            filters
            if papers.isEmpty { StationeryState("换个年份或地区再试试。") }
            ForEach(papers) { row($0) }
          case .wrong, .stars:
            SavedQuestions(
              wrong: route == .wrong, count: route == .wrong ? home.wrong.count : home.stars.count,
              viewportHeight: savedViewportHeight)
          case .history:
            if home.recent.isEmpty { StationeryState("完成第一组练习后，这里就会有学习记录。") }
            ForEach(home.recent) { recent in
              HistoryRow(recent: recent) { historyPractice = $0 }
            }
          }
        }.padding(libraryPadding).padding(.bottom, route == .methods ? 64 : 0).frame(maxWidth: 1170)
          .frame(maxWidth: .infinity)
          .id("libraryTop")
      }
        .measureSavedViewport(route: route, height: $savedViewportHeight)
        .overlay(alignment: .bottomTrailing) {
          if route == .methods && showMethodTop {
            Button {
              withAnimation(reduceMotion ? nil : .easeOut(duration: 0.25)) {
                reader.scrollTo("libraryTop", anchor: .top)
              }
            } label: {
              HStack(spacing: 6) {
                StudyIcon("ink-BookmarkTop", size: 25)
                Text("回到顶部").font(.subheadline.weight(.semibold))
              }
              .padding(.horizontal, 14).frame(minHeight: 48)
              .foregroundStyle(Color(day: "#254A78", night: "#C5DAFF"))
              .background(Color(day: "#FFFAF0", night: "#263954"), in: RoundedRectangle(cornerRadius: 16))
              .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(Color(day: "#BACCE6", night: "#8195B1")) }
              .shadow(color: .black.opacity(0.12), radius: 5, y: 2)
            }.buttonStyle(.plain).accessibilityLabel("回到顶部")
              .accessibilityIdentifier("method.backToTop").padding(16)
          }
        }
    }.frame(maxWidth: .infinity, maxHeight: .infinity)
      .background(Palette.ground.ignoresSafeArea())
      .navigationTitle(route.rawValue)
      .onAppear { region = home.region }
      .sheet(item: $topic) { topic in
        TopicSetup(topic: topic, initialRegion: home.region)
      }
      .sheet(item: $selection) { paper in
        PaperSetup(paper: paper, initialTimed: route == .mock)
      }
      .sheet(isPresented: $settingGoal) {
        VStack(spacing: 26) {
          Text("每日学习目标").font(.title2.bold())
          Stepper("每天 \(goal) 题", value: $goal, in: 1...1000, step: 5).frame(maxWidth: 320)
          Button("保存目标") {
            settingGoal = false
            app.perform("正在保存每日目标…") {
              app.home = try await app.site.request("/api/prefs", body: ["goal": goal])
            }
          }.buttonStyle(Action())
        }.padding(32).presentationDetents([.medium])
      }
  }
  var hero: some View {
    HStack {
      VStack(alignment: .leading, spacing: 13) {
        StudyLabel(
          Date().formatted(
            .dateTime.month().day().weekday(.wide).locale(Locale(identifier: "zh_CN"))),
          icon: "ink-CalendarDays"
        )
        .font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.soft)
        Text(home.active == nil ? "每日一练" : "继续学习").font(.system(size: 36, weight: .bold)).tracking(
          1.26)
        Text(home.active?.progress ?? (home.offline?.kind == "cache" ? "离线行测 · 10 道练习题" : home.region + "行测精选 · 10 道真题")).font(
          .system(size: 15, weight: .medium))
        Button {
          if let current = home.active {
            app.resume(current.id)
          } else {
            app.begin(["mode": "daily"])
          }
        } label: {
          HStack(spacing: 16) {
            Text(home.active == nil ? "开始练习" : "继续答题")
            StudyIcon("ink-ArrowRight")
          }
        }.buttonStyle(Action()).padding(.top, 7)
      }
      Spacer()
    }.padding(26).frame(minHeight: 226).background(Mountain()).clipShape(
      RoundedRectangle(cornerRadius: 18))
  }
  var progress: some View {
    let done = home.days[home.today]?.n ?? 0
    return HStack(spacing: 22) {
      ZStack {
        Circle().stroke(Palette.wash, lineWidth: 6)
        Circle().trim(from: 0, to: min(1, CGFloat(done) / CGFloat(max(home.goal, 1)))).stroke(
          Palette.accent, style: .init(lineWidth: 6, lineCap: .round)
        ).rotationEffect(.degrees(-90))
        Text("\(done)/\(home.goal)").font(.system(size: 15, weight: .semibold)).minimumScaleFactor(
          0.65
        ).padding(6)
      }.frame(width: 68, height: 68)
      stat("总题次", String(home.total))
      stat(
        "正确率",
        home.graded == 0 ? "—" : "\(Int(round(Double(home.correct)*100/Double(home.graded))))%")
      stat("连续学习", "\(home.streak) 天")
      Spacer(minLength: 0)
      IconAction(title: "设置每日目标", symbol: "ink-SlidersHorizontal") {
        goal = home.goal
        settingGoal = true
      }
    }.padding(16).paper()
  }
  func stat(_ title: String, _ value: String) -> some View {
    VStack(alignment: .leading, spacing: 5) {
      Text(title).font(.system(size: 13)).foregroundStyle(Palette.soft)
      Text(value).font(.system(size: 19, weight: .semibold)).monospacedDigit()
    }.lineLimit(1).minimumScaleFactor(0.65).frame(maxWidth: .infinity, alignment: .leading)
  }
  func heading(_ title: String, to: Route) -> some View {
    HStack {
      Text(title).font(.system(size: 21, weight: .semibold))
      Spacer()
      Button("查看全部") { app.route = to }.foregroundStyle(Palette.accent)
    }.buttonStyle(.plain)
  }
  var modules: some View {
    LazyVGrid(columns: [GridItem(.adaptive(minimum: 156), spacing: 14)], spacing: 14) {
      ForEach(home.topics) { item in
        Button {
          topic = item
        } label: {
          VStack(alignment: .leading, spacing: 9) {
            StudyIcon(topicSticker(item.topic), size: 38)
            Text(item.topic).font(.system(size: 16, weight: .semibold)).lineLimit(1)
              .minimumScaleFactor(0.8)
            Text("已练 \(item.done) / \(item.count)").font(.caption).foregroundStyle(Palette.soft)
            Label("选择考点", systemImage: "chevron.right")
              .labelStyle(.titleAndIcon).font(.caption.weight(.semibold)).foregroundStyle(Palette.accent)
          }.frame(maxWidth: .infinity, alignment: .leading).padding(18).paper()
        }.buttonStyle(.plain).accessibilityIdentifier("topic.module." + item.topic)
      }
    }
  }
  private var paperSearch: some View {
    TextField("搜索试卷标题", text: $query).textFieldStyle(.plain).notebookEntry(search: true)
  }
  private var filterMenus: some View {
    HStack(spacing: 8) {
      BookmarkMenu(title: "地区", current: region.isEmpty ? "全国" : region, selection: $region) {
        Text("全国").tag("")
        ForEach(regions, id: \.self) { Text($0).tag($0) }
      }
      BookmarkMenu(title: "年份", current: year == 0 ? "全部年份" : String(year), selection: $year) {
        Text("全部年份").tag(0)
        ForEach(Set(app.papers.map(\.year)).sorted(by: >), id: \.self) {
          Text(String($0)).tag($0)
        }
      }
      BookmarkMenu(title: "科目", current: subject, selection: $subject) {
        ForEach(["全部", "行测", "申论", "职测", "综应"], id: \.self) { Text($0).tag($0) }
      }
    }
  }
  var filters: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: 14) {
        paperSearch.frame(minWidth: 230)
        filterMenus.fixedSize(horizontal: true, vertical: false)
      }
      VStack(alignment: .leading, spacing: 10) {
        paperSearch
        ScrollView(.horizontal) { filterMenus }.scrollIndicators(.hidden)
      }
    }.padding(14).paper()
  }
  func row(_ item: Paper) -> some View {
    Button {
      selection = item
    } label: {
      HStack(spacing: 14) {
        StudyIcon(["申论", "综应"].contains(item.subject) ? "sticker-lesson" : "sticker-answercard", size: 38)
          .frame(width: 44, height: 48).background(
            Palette.wash, in: RoundedRectangle(cornerRadius: 10))
        VStack(alignment: .leading, spacing: 7) {
          Text(item.title.cleanTitle).font(.system(size: 17, weight: .semibold))
            .multilineTextAlignment(.leading)
          Text("\(item.subject)  ·  \(item.count) 题  ·  \(item.minutes) 分钟").font(.subheadline)
            .foregroundStyle(Palette.soft)
        }
        Spacer()
        StudyIcon("ink-ChevronRight").foregroundStyle(Palette.soft)
      }.frame(maxHeight: route == .mock ? .infinity : nil).padding(18).paper()
    }.buttonStyle(.plain).accessibilityIdentifier("paper." + item.id)
  }
}

private struct MethodLibrary: View {
  @Binding var scrolledDown: Bool
  @EnvironmentObject var app: Study
  private var lessons: [MethodLesson] { app.methodCatalogue ?? [] }
  let open: (MethodLesson) -> Void
  @State private var topic = "全部"
  @State private var query = ""
  @State private var section = "全部方法"
  private var essentials: Bool { section == "精华方法" }
  @State private var scope = "全部方法"
  @State private var limit = 20
  private let scopes = ["全部方法", "总表", "补充篇", "专项篇", "优先清单"]

  private var collection: [MethodLesson] {
    if section == "图形推理" { return lessons.filter { $0.chapter == "图形推理" } }
    guard essentials else { return lessons }
    return lessons.filter { $0.essential != nil }.sorted { $0.essential!.order < $1.essential!.order }
  }

  private var topics: [String] {
    collection.reduce(into: ["全部"]) { result, lesson in
      if !result.contains(lesson.topic) { result.append(lesson.topic) }
    }
  }

  private func normalized(_ text: String) -> String {
    text.filter { !$0.isWhitespace }.lowercased()
  }

  private var matches: [MethodLesson] {
    let needle = normalized(query)
    let numbered = scope != "全部方法" && scope != "优先清单"
    let result = collection.filter { m in
      guard topic == "全部" || topic == m.topic else { return false }
      if scope == "优先清单" && m.priority == nil { return false }
      if numbered && !m.refs.contains(where: { $0.series == scope }) { return false }
      if needle.isEmpty { return true }
      if needle.range(of: #"^(总表|专项篇|补充篇)?[0-9]+$"#, options: .regularExpression) != nil {
        return m.title.contains(needle) || m.refs.contains { needle == String($0.number) || needle == normalized($0.label) }
      }
      let names = [m.title, m.topic, m.chapter, m.priority ?? ""] + m.aliases + m.refs.flatMap { [$0.label, $0.name] }
      return names.contains { normalized($0).contains(needle) }
    }
    if numbered {
      func number(_ m: MethodLesson) -> Int { m.refs.first { $0.series == scope }?.number ?? 0 }
      return result.sorted { number($0) < number($1) }
    }
    return result
  }
  @State private var error = ""
  @State private var attempt = 0

  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      if !error.isEmpty {
        Text(error).foregroundStyle(Palette.bad)
        Button("重新加载") { attempt += 1 }
      } else if app.methodCatalogue == nil {
        StationeryState("正在加载解题方法…", loading: true)
      } else if lessons.isEmpty {
        StationeryState("当前题库暂无配套真题。")
      } else {
        VStack(alignment: .leading, spacing: 14) {
          IndexTabs(title: "方法分类", selection: $section, choices: ["全部方法", "精华方法", "图形推理"],
            sticker: { $0 == "图形推理" ? "sticker-logic" : $0 == "精华方法" ? "sticker-stars" : "sticker-papers" }) { $0 }
            .onGeometryChange(for: Bool.self) { geometry in
              geometry.frame(in: .global).maxY < -160
            } action: { scrolledDown = $0 }
            .onStudyChange(of: section) { _ in
              query = ""; topic = "全部"; scope = "全部方法"; limit = 20
            }
          HStack {
            TextField("搜索方法", text: $query, prompt: Text("搜方法、别名或编号，如「专项篇 66」"))
              .textFieldStyle(.plain).notebookEntry(search: true).accessibilityIdentifier("method.search")
              .onStudyChange(of: query) { _ in topic = "全部"; limit = 20 }
            if section == "全部方法" {
              BookmarkMenu(title: "筛选范围", current: scope == "全部方法" ? "全部范围" : scope, selection: $scope) {
                ForEach(scopes, id: \.self) { Text($0 == "全部方法" ? "全部范围" : $0).tag($0) }
              }.onStudyChange(of: scope) { _ in limit = 20 }
            }
          }
          if section != "图形推理" {
          ScrollView(.horizontal) {
            HStack {
              ForEach(topics, id: \.self) { name in
                Button { topic = name; limit = 20 } label: {
                  HStack(spacing: 6) {
                    if topic == name { StudyIcon("ink-Check", size: 13) }
                    else { Circle().strokeBorder(Palette.fieldLine, lineWidth: 1.3).frame(width: 8, height: 8) }
                    Text(name)
                  }.padding(.horizontal, 11).frame(minHeight: 44)
                    .foregroundStyle(topic == name ? Palette.accent : Palette.ink)
                    .background(topic == name ? Color(day: "#D7EDDF", night: "#213D39") : Palette.paper, in: RoundedRectangle(cornerRadius: 10))
                    .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(topic == name ? Palette.accent : Palette.fieldLine) }
                    .contentShape(Rectangle())
                }.buttonStyle(.plain)
                  .accessibilityAddTraits(topic == name ? .isSelected : [])
              }
            }
          }.scrollIndicators(.hidden, axes: .horizontal)
          }
        }.padding(14).frame(maxWidth: .infinity, alignment: .leading).paper(12)
        let filtered = matches
        let visible = filtered.prefix(limit)
        let upcomingPage = visible.count < filtered.count
        let preloadCards = Set(visible.suffix(8).map(\.id))
        Text((section == "图形推理" ? "图形推理 · " : essentials ? "精华方法 · " : scope == "优先清单" ? "优先掌握的 30 组技巧 · " : "") + "\(filtered.count) 种方法")
          .font(.subheadline).foregroundStyle(Palette.soft)
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 180), spacing: 12)], spacing: 12) {
          ForEach(visible) { lesson in
            Button { open(lesson) } label: {
              VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 6) {
                  StudyIcon(topicSticker(lesson.topic), size: 29)
                  Text(lesson.topic).font(.caption.weight(.semibold)).foregroundStyle(Palette.soft)
                }
                Text(lesson.title).font(.headline).foregroundStyle(Palette.ink)
                Text(essentials ? (lesson.essential?.tip ?? lesson.cue) : lesson.cue).font(.subheadline).foregroundStyle(Palette.soft)
                Spacer(minLength: 0)
                Divider()
                HStack {
                  StudyLabel("\(lesson.questions.count) 道配套真题", icon: "sticker-answercard", size: 23)
                  Spacer()
                  StudyIcon("ink-ArrowUpRight").accessibilityHidden(true)
                }.font(.caption).foregroundStyle(Palette.soft)
              }.multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .padding(15).paper().contentShape(Rectangle())
            }.buttonStyle(.plain).accessibilityIdentifier("method.card." + lesson.id)
              .onAppear {
                if upcomingPage && limit == visible.count && preloadCards.contains(lesson.id) {
                  limit += 20
                }
              }
          }
        }
        if filtered.isEmpty { StationeryState("没有找到匹配的方法。可以换个关键词或调整筛选条件。") }
      }
    }.task(id: attempt) {
      error = ""
      do {
        _ = try await app.loadMethods()
      } catch {
        if !Task.isCancelled && app.methodCatalogue == nil { self.error = error.localizedDescription }
      }
    }
  }
}

private struct MethodExample: Decodable {
  struct Stage: Decodable { let title, html: String; let focus: FocusRanges; let figure: StepFigure? }
  struct StepFigure: Decodable {
    let src: String
    let width, height, pen: CGFloat
    let crop: [CGFloat]
    let regions, points, lines: [[CGFloat]]
    var original: Image {
      let name = "exam-figure-" + URL(fileURLWithPath: src).deletingPathExtension().lastPathComponent
      return Image(name, bundle: .main)
    }
  }

  struct Parts: Decodable { let base, gain: Int; let caption: String }
  let question: Question
  let cue: String
  struct Signal: Decodable { let label, text: String; let range: [Int] }
  let signals: [Signal]
  let stages: [Stage]
  let parts: Parts?
}

private struct MarkedExamFigure: View {
  let figure: MethodExample.StepFigure
  let title: String

  var body: some View {
    if figure.crop.count == 4, figure.crop[2] > 0, figure.crop[3] > 0 {
      let ratio = figure.crop[2] / figure.crop[3]
      Canvas { context, size in
        let scale = size.width / figure.crop[2]
        context.scaleBy(x: scale, y: scale)
        context.translateBy(x: -figure.crop[0], y: -figure.crop[1])
        context.draw(figure.original, in: CGRect(x: 0, y: 0, width: figure.width, height: figure.height))
        let pen = figure.pen
        var outlines = Path()
        for box in figure.regions where box.count == 4 {
          let rect = CGRect(x: box[0], y: box[1], width: box[2]-box[0], height: box[3]-box[1])
          outlines.addRoundedRect(in: rect, cornerSize: CGSize(width: pen*1.6, height: pen*1.6))
        }
        for point in figure.points where point.count == 2 {
          let r = pen*2.6
          outlines.addEllipse(in: CGRect(x: point[0]-r, y: point[1]-r, width: 2*r, height: 2*r))
        }
        var axes = Path()
        for line in figure.lines where line.count == 4 {
          axes.move(to: CGPoint(x: line[0], y: line[1]))
          axes.addLine(to: CGPoint(x: line[2], y: line[3]))
        }
        for (color, width) in [(Color.white, pen*2.1), (Color(hex: "#BE531E"), pen)] {
          context.stroke(outlines, with: .color(color), lineWidth: width)
          context.stroke(axes, with: .color(color), style: StrokeStyle(lineWidth: width, dash: [pen*3, pen*1.6]))
        }
      }.aspectRatio(ratio, contentMode: .fit).frame(maxWidth: min(440, 260*ratio))
        .background(.white).clipShape(RoundedRectangle(cornerRadius: 6))
        .accessibilityElement(children: .ignore).accessibilityLabel(title).accessibilityAddTraits(.isImage)
    }
  }
}

private struct WorkedQuestion: View {
  let example: MethodExample
  @Environment(\.dynamicTypeSize) private var textSize
  private var q: Question { example.question }
  private func signals(in label: String) -> FocusRanges {
    example.signals.filter { $0.label == label }.map(\.range).sorted { ($0.first ?? 0) < ($1.first ?? 0) }
  }
  var body: some View {
    GeometryReaderWidth { width in
      let layout = width >= 770 && !textSize.isAccessibilitySize
        ? AnyLayout(HStackLayout(alignment: .top, spacing: 18))
        : AnyLayout(VStackLayout(alignment: .leading, spacing: 14))
      layout { original; solution }
    }
  }

  private var original: some View {
    VStack(alignment: .leading, spacing: 12) {
      Text("例题原题").font(.title3.bold())
      Text("\(q.title.cleanTitle) · 第 \(q.originalNum) 题").font(.caption).foregroundStyle(Palette.soft)
      if let figure = example.stages.first?.figure,
        let tag = q.stem.range(of: #"<img\b[^>]*"# + NSRegularExpression.escapedPattern(for: figure.src) + #"[^>]*>"#, options: .regularExpression) {
        Reading(html: String(q.stem[..<tag.lowerBound]))
        figure.original.resizable().scaledToFit().frame(maxWidth: min(480, figure.width))
          .background(.white)
          .accessibilityLabel("例题原图")
        let remainder = String(q.stem[tag.upperBound...])
        if !remainder.isEmpty { Reading(html: remainder) }
      } else {
        Reading(html: q.stem, focus: signals(in: "题干"))
      }
      if let material = q.material, !material.isEmpty {
        DisclosureGroup("查看这题的完整材料") { Reading(html: material, size: 16, focus: signals(in: "材料")) }
      }
      Divider()
      ForEach(q.options.indices, id: \.self) { i in
        HStack(alignment: .top) {
          Text(methodLetter(i)).bold().foregroundStyle(Palette.accent)
          Reading(html: q.options[i], size: 16)
        }
      }
    }.padding(18).frame(maxWidth: .infinity, alignment: .leading).paper()
  }
  private var solution: some View {
    VStack(alignment: .leading, spacing: 15) {
      Text("这题怎么解").font(.title3.bold())
      VStack(alignment: .leading, spacing: 4) {
        Text("从哪里入手").font(.caption.bold()).foregroundStyle(Palette.accent)
        Text(example.cue)
        ForEach(Array(example.signals.enumerated()), id: \.offset) { _, signal in
          Text(signal.label + " · " + signal.text).font(.subheadline.bold()).foregroundStyle(Palette.accent)
        }
      }
      if let parts = example.parts {
        HStack(spacing: 3) {
          ForEach(0..<(parts.base + parts.gain), id: \.self) { i in
            RoundedRectangle(cornerRadius: 3).fill(i < parts.base ? Color(hex: "#6896C6") : Color(hex: "#CD761F"))
          }
        }.frame(height: 20).accessibilityHidden(true)
        Text(parts.caption).font(.subheadline)
      }
      ForEach(Array(example.stages.enumerated()), id: \.offset) { i, stage in
        VStack(alignment: .leading, spacing: 5) {
          Text("\(i + 1) · " + stage.title).font(.headline)
          if let figure = stage.figure {
            MarkedExamFigure(figure: figure, title: stage.title + "，橙色标注处为本步观察位置")
              .accessibilityIdentifier("method.figure.step." + String(i + 1))
          }
          Reading(html: stage.html, size: 16, focus: stage.focus)
        }
      }
      if let answer = q.answer {
        VStack(alignment: .leading, spacing: 4) {
          Text("核对答案　" + answer).font(.headline).foregroundStyle(Palette.good)
          ForEach(q.options.indices.filter { answer.contains(methodLetter($0)) }, id: \.self) { i in
            Reading(html: q.options[i], size: 16)
          }
        }.padding(12).frame(maxWidth: .infinity, alignment: .leading)
          .background(Color(day: "#E3F3E9", night: "#213D39"), in: RoundedRectangle(cornerRadius: 10))
      }
      if let analysis = q.analysis {
        DisclosureGroup("查看原卷完整解析") { Reading(html: analysis, size: 16, focus: q.focus?.analysis) }
      }
    }.padding(18).frame(maxWidth: .infinity, alignment: .leading).paper()
  }
}

private struct GeometryReaderWidth<Content: View>: View {
  @State private var width: CGFloat = 0
  @ViewBuilder let content: (CGFloat) -> Content
  var body: some View {
    content(width).frame(maxWidth: .infinity)
      .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
  }
}

private func methodLetter(_ i: Int) -> String { String(UnicodeScalar(65 + i)!) }

private struct MethodDetail: View {
  @EnvironmentObject var app: Study
  @Environment(\.dismiss) private var dismiss
  let lesson: MethodLesson
  let openPractice: (Exam) -> Void
  @State private var opening: String?
  @State private var startError = ""

  private func openQuestion(_ id: String) async {
    startError = ""
    defer { opening = nil }
    do {
      let run: Exam = try await app.site.request("/api/start", body: [
        "mode": "method", "method": lesson.id, "quick": true, "question": id
      ])
      try Task.checkCancellation()
      openPractice(run)
    } catch {
      if !Task.isCancelled { startError = error.localizedDescription }
    }
  }

  var body: some View {
    ScrollViewReader { reader in
      ScrollView {
        VStack(alignment: .leading, spacing: 18) {
          HStack(alignment: .center, spacing: 18) {
            VStack(alignment: .leading, spacing: 8) {
              Text(lesson.topic + " · " + lesson.chapter).font(.subheadline.bold()).foregroundStyle(Palette.accent)
              Text(lesson.title).font(.largeTitle.bold())
              Text(lesson.essential?.tip ?? lesson.cue)
            }
            Spacer()
            StudyIcon("sticker-lesson", size: 74)
          }.padding(18).paper()
          let path = Service.path("/api/method-example", ["method": lesson.id])
          if lesson.questions.isEmpty {
            Text("本机可查看方法步骤。导入题库或联网后可练配套真题。").foregroundStyle(Palette.soft)
          } else {
            CachedExample(page: app.reads.entry(path), path: path)
          }
          DisclosureGroup("方法步骤速查") {
            VStack(alignment: .leading, spacing: 8) {
              ForEach(Array(lesson.steps.enumerated()), id: \.offset) { i, step in Text("\(i + 1).  " + step) }
            }.frame(maxWidth: .infinity, alignment: .leading)
          }.padding(16).paper()
          Text("配套真题（\(lesson.questions.count) 题）").font(.title3.bold()).id("questions")
          ForEach(lesson.questions) { q in
            Button { opening = q.id } label: {
              HStack {
                StudyIcon("sticker-answercard", size: 26)
                Text(opening == q.id ? "正在打开这道真题…" : "\(q.title.cleanTitle) · 第 \(q.originalNum) 题").multilineTextAlignment(.leading)
                Spacer()
                StudyIcon("ink-ArrowUpRight")
              }.padding(.horizontal, 14).frame(minHeight: 48).paper(12).contentShape(Rectangle())
            }.disabled(opening != nil).accessibilityIdentifier("method.question." + q.id)
          }
          if !startError.isEmpty { Text(startError).foregroundStyle(Palette.bad) }
          if !lesson.aliases.isEmpty { Text("别名 · " + lesson.aliases.joined(separator: "、")).font(.caption) }
          if !lesson.refs.isEmpty { Text(lesson.refs.map(\.label).joined(separator: " · ")).font(.caption).foregroundStyle(Palette.soft) }
        }.padding(20).frame(maxWidth: 1180, alignment: .leading).frame(maxWidth: .infinity)
      }.background(Palette.ground).navigationBarBackButtonHidden()
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .toolbar {
          ToolbarItem(placement: .navigation) { Button("返回方法列表") { dismiss() } }
          ToolbarItem(placement: .primaryAction) { Button("配套真题") { reader.scrollTo("questions", anchor: .top) } }
        }
    }.task(id: opening) {
      if let opening { await openQuestion(opening) }
    }
  }
}

private struct CachedExample: View {
  @EnvironmentObject var app: Study
  @ObservedObject var page: LibraryResource<MethodExample>
  let path: String
  var body: some View {
    Group {
      if let example = page.value { WorkedQuestion(example: example) }
      else if let error = page.error {
        Text(error).foregroundStyle(Palette.bad)
        Button("重试例题") { Task { await load() } }
      } else { StationeryState("正在加载真题示例…", loading: true) }
    }.task(id: ObjectIdentifier(page)) { await load() }
  }
  private func load() async {
    _ = try? await page.read { _ in try await app.site.request(path) }
  }
}

private struct MethodQuickPractice: View {
  #if os(iOS)
  private let practiceControlsPlacement: ToolbarItemPlacement = .bottomBar
  #else
  private let practiceControlsPlacement: ToolbarItemPlacement = .automatic
  #endif
  @EnvironmentObject var app: Study
  @Environment(\.dismiss) private var dismiss
  private let backLabel: String
  @State private var run: Exam
  @State private var index: Int
  @State private var choice: String
  @State private var activity: String?
  private var busy: Bool { activity != nil }
  @State private var error = ""

  init(initial: Exam, backLabel: String = "返回解题方法") {
    self.backLabel = backLabel
    _run = State(initialValue: initial)
    _index = State(initialValue: initial.pos)
    _choice = State(initialValue: initial.answers[initial.question.id] ?? "")
  }

  private func change(_ pos: Int, answer: String? = nil, refreshOnly: Bool = false) {
    guard !busy, run.questions.indices.contains(pos) else { return }
    if let answer { choice = answer }
    activity = answer != nil ? "正在核对答案…" : "正在读取第 \(pos + 1) 题…"
    error = ""
    Task {
      defer { activity = nil }
      do {
        if !run.finished && !refreshOnly {
          var payload: [String: Any] = ["id": run.id, "pos": pos]
          if let answer {
            payload["choice"] = answer
            payload["base"] = run.answers[run.questions[pos].id] ?? ""
            payload["lock"] = true
          }
          let _: Change = try await app.site.request("/api/update", body: payload)
        }
        let latest: Exam = try await app.site.request(Service.path("/api/session", ["id": run.id]))
        run = latest
        index = pos
        choice = latest.answers[latest.questions[pos].id] ?? ""
      } catch { self.error = error.localizedDescription }
    }
  }

  var body: some View {
    let q = run.questions[index]
    let actual = run.answers[q.id] ?? ""
      ScrollViewReader { reader in
        ScrollView {
          VStack(alignment: .leading, spacing: 14) {
            Text("第 \(index + 1) / \(run.questions.count) 题").font(.title2.bold()).id("question")
            Text("\(q.title.cleanTitle) · 原卷第 \(q.originalNum) 题").font(.subheadline).foregroundStyle(Palette.soft)
            if let material = q.material { Reading(html: material, size: 16) }
            Reading(html: q.stem)
            ForEach(q.options.indices, id: \.self) { i in
              let key = methodLetter(i)
              let selected = (q.answer == nil ? choice : actual).contains(key)
              let tint = q.answer?.contains(key) == true ? Palette.good :
                (selected ? (q.answer == nil ? Palette.accent : Palette.bad) : Palette.soft)
              Button {
                let value = q.next(key, current: choice)
                if q.kind == "multi" { choice = value } else { change(index, answer: value) }
              } label: {
                HStack(alignment: .top, spacing: 14) {
                  Text(key).bold().frame(width: 30, height: 30).foregroundStyle(tint)
                    .background(tint.opacity(0.12), in: RoundedRectangle(cornerRadius: 8))
                  Reading(html: q.options[i], size: 16).allowsHitTesting(false)
                }.padding(12).frame(maxWidth: .infinity, alignment: .leading)
                  .background(selected ? tint.opacity(0.08) : Palette.paper, in: RoundedRectangle(cornerRadius: 12))
                  .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(selected || q.answer?.contains(key) == true ? tint : Palette.fieldLine).allowsHitTesting(false) }
              }.buttonStyle(.plain).disabled(busy || q.answer != nil)
                .accessibilityIdentifier("answer.option." + key)
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
            if q.kind == "multi" && q.answer == nil {
              Button("核对本题") { change(index, answer: choice) }.buttonStyle(Action()).disabled(busy || choice.isEmpty)
            }
            if let answer = q.answer {
              Text(actual.isEmpty ? "此题未作答" : actual == answer ? "答对了" : "答错了")
                .font(.headline).foregroundStyle(actual == answer ? Palette.good : Palette.bad)
              Explanation(question: q, choice: actual).id(q.id)
            }
            if !error.isEmpty {
              Text(error).foregroundStyle(Palette.bad)
              Button("刷新本题") { change(index, refreshOnly: true) }
            }
          }.padding(22).frame(maxWidth: .infinity, alignment: .leading)
        }.onStudyChange(of: index) { _ in reader.scrollTo("question", anchor: .top) }
      }.background(Palette.ground).studyActivity(activity).navigationBarBackButtonHidden().navigationTitle("逐题练习")
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .toolbar {
          ToolbarItem(placement: .cancellationAction) { Button(backLabel) { dismiss() } }
          ToolbarItemGroup(placement: practiceControlsPlacement) {
            Button("上一题") { change(index - 1) }.buttonStyle(Action(primary: false)).disabled(busy || index == 0)
            Spacer()
            Button("下一题") { change(index + 1) }.buttonStyle(Action()).disabled(busy || index + 1 == run.questions.count)
          }
        }
  }
}

private struct HistoryRow: View {
  @EnvironmentObject var app: Study
  let recent: Summary
  let openMethod: (Exam) -> Void
  @State private var confirming = false

  var body: some View {
    HStack(spacing: 16) {
      Button {
        app.resume(recent.id, openMethod: openMethod)
      } label: {
        HStack {
          VStack(alignment: .leading, spacing: 8) {
            Text(recent.title.cleanTitle).font(.headline)
            Text(Date(timeIntervalSince1970: recent.started / 1000).formatted(
              date: .abbreviated, time: .shortened) + "   ·   " + recent.progress)
              .font(.subheadline).foregroundStyle(Palette.soft)
            if recent.timed && recent.ended == nil {
              TimelineView(.periodic(from: .now, by: recent.deadline == nil ? 60 : 1)) { context in
                Text(recent.clockText(now: context.date, offset: app.homeOffset))
                  .font(.subheadline).monospacedDigit().foregroundStyle(Palette.soft)
              }
            }
          }.multilineTextAlignment(.leading)
          Spacer()
          Text(recent.ended == nil ? "继续答题" : "查看复盘").foregroundStyle(Palette.accent)
            .fixedSize()
        }.contentShape(Rectangle())
      }.buttonStyle(.plain).accessibilityIdentifier("history.resume." + recent.id)
      if recent.timed && recent.ended == nil {
        Button("放弃本次", role: .destructive) { confirming = true }
          .buttonStyle(.plain).foregroundStyle(Palette.bad).fixedSize().frame(minHeight: 44)
          .accessibilityIdentifier("history.abandon." + recent.id)
          .confirmationDialog("放弃本次模考？", isPresented: $confirming, titleVisibility: .visible) {
            Button("确认放弃", role: .destructive) { app.abandon(recent.id) }
            Button("取消", role: .cancel) {}
          } message: {
            Text("放弃后不能继续本次作答，也不能查看本次笔迹。")
          }
      }
    }.padding(20).paper().disabled(app.busy)
  }
}

private struct TimingPicker: View {
  @Binding var timing: Timing
  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      IndexTabs(title: "计时方式", selection: $timing, choices: [.daily, .strict], label: { $0.title })
      Text(timing.hint).font(.subheadline).foregroundStyle(Palette.soft)
        .fixedSize(horizontal: false, vertical: true)
    }
  }
}

struct PaperSetup: View {
  @EnvironmentObject var app: Study
  @Environment(\.dismiss) var dismiss
  let paper: Paper
  let initialTimed: Bool
  @State private var timed = false
  @State private var minutes = 120
  @State private var timing = Timing.daily
  @State private var restart = false
  private var previous: Summary? {
    app.home?.recent.first { $0.ended == nil && $0.paper == paper.id && $0.timed }
  }
  private func start(replacing previous: Summary? = nil) {
    var params: [String: Any] = ["mode": "paper", "paper": paper.id, "minutes": timed ? minutes : 0]
    if timed { params["timing"] = timing.rawValue }
    if let previous { params["replaceId"] = previous.id }
    dismiss()
    app.begin(params)
  }
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 20) {
        Text(paper.title.cleanTitle).font(.title2.bold())
        Text("共 \(paper.count) 题").foregroundStyle(Palette.soft)
        Toggle("限时模考", isOn: $timed)
        if timed {
          Stepper("限时 \(minutes) 分钟", value: $minutes, in: 1...300, step: 5)
          TimingPicker(timing: $timing)
        } else {
          Text("每题确认后即可查看解析。").foregroundStyle(Palette.soft)
        }
        if let previous {
          VStack(alignment: .leading, spacing: 8) {
            Text("上次模考 · " + previous.progress).font(.headline)
            Text(previous.clockText(now: Date(), offset: app.homeOffset)).foregroundStyle(Palette.soft)
          }.font(.subheadline)
        }
        HStack {
          Button("取消") { dismiss() }.buttonStyle(Action(primary: false))
          Spacer()
          if let previous {
            if timed {
              Button("重新开始") { restart = true }.buttonStyle(Action(primary: false))
                .confirmationDialog("重新开始模考？", isPresented: $restart, titleVisibility: .visible) {
                  Button("确认重新开始", role: .destructive) { start(replacing: previous) }
                  Button("取消", role: .cancel) {}
                } message: {
                  Text("将放弃上次模考的作答和笔迹，按当前设置重新计时。")
                }
            } else {
              Button("开始练习") { start() }.buttonStyle(Action(primary: false))
            }
            Button("继续上次") {
              dismiss()
              app.resume(previous.id)
            }.buttonStyle(Action())
          } else {
            Button(timed ? "开始模考" : "开始练习") { start() }.buttonStyle(Action())
          }
        }
      }.padding(30)
    }.onAppear {
      timed = initialTimed || previous != nil
      minutes = max(1, min(300, paper.minutes))
    }.presentationDetents([.large])
  }
}
private struct TopicSubset: Decodable {
  let name: String?
  let count: Int
  let total: Int?
  let skills: [Skill]?
  struct Skill: Decodable {
    let name: String
    let count: Int
  }
}

private struct TopicSetup: View {
  @EnvironmentObject private var app: Study
  let topic: Topic
  @State private var region: String
  @State private var year = 0

  init(topic: Topic, initialRegion: String) {
    self.topic = topic
    _region = State(initialValue: initialRegion)
  }

  var body: some View {
    let path = Service.path("/api/subsets", [
      "topic": topic.topic, "region": region, "year": year == 0 ? "" : String(year),
    ])
    TopicSetupForm(topic: topic.topic, region: $region, year: $year,
      papers: app.papers.filter { $0.subject == "行测" }, path: path, page: app.reads.entry(path))
      .presentationDetents([.large])
  }
}

private struct TopicSetupForm: View {
  @EnvironmentObject private var app: Study
  @Environment(\.dismiss) private var dismiss
  let topic: String
  @Binding var region: String
  @Binding var year: Int
  let papers: [Paper]
  let path: String
  @ObservedObject var page: LibraryResource<[TopicSubset]>
  @State private var subtopic = ""
  @State private var skill = ""
  @State private var count = 10
  @State private var timed = false
  @State private var timing = Timing.daily

  private var selectedGroup: TopicSubset? { page.value?.first { $0.name == subtopic } }

  private var total: Int {
    guard let rows = page.value else { return 0 }
    return rows.first?.total ?? rows.reduce(0) { $0 + $1.count }
  }

  private var available: Int {
    if !skill.isEmpty { return selectedGroup?.skills?.first { $0.name == skill }?.count ?? 0 }
    return subtopic.isEmpty ? total : selectedGroup?.count ?? 0
  }

  private func selectGroup(_ name: String) {
    subtopic = name
    skill = ""
  }

  private func load(force: Bool = false) async {
    _ = try? await page.read(force: force) { _ in try await app.site.request(path) }
  }

  private var filters: some View {
    HStack {
      BookmarkMenu(title: "地区", current: region.isEmpty ? "全国" : region, selection: Binding(
        get: { region }, set: { if $0 != region { selectGroup(""); year = 0; region = $0 } }
      )) {
        Text("全国").tag("")
        ForEach(Set(papers.map(\.region)).sorted(), id: \.self) { Text($0).tag($0) }
      }
      BookmarkMenu(title: "年份", current: year == 0 ? "全部年份" : String(year), selection: Binding(
        get: { year }, set: { if $0 != year { selectGroup(""); year = $0 } }
      )) {
        Text("全部年份").tag(0)
        ForEach(Set(papers.filter { region.isEmpty || $0.region == region }.map(\.year)).sorted(by: >),
          id: \.self) { Text(String($0)).tag($0) }
      }
    }
  }

  private let columns = [GridItem(.adaptive(minimum: 146), spacing: 8)]

  private func choice(_ value: String, title: String, count: Int, detail: Bool = false) -> some View {
    let selected = (detail ? skill : subtopic) == value
    return Button {
      if detail { skill = value } else { selectGroup(value) }
    } label: {
      HStack(spacing: 5) {
        if selected { Image(systemName: "checkmark").font(.caption.bold()) }
        Text(title).font(.subheadline.weight(selected ? .semibold : .regular))
          .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
        Spacer(minLength: 0)
        Text(count.formatted()).font(.caption.monospacedDigit()).foregroundStyle(Palette.soft)
      }.padding(.horizontal, 10).padding(.vertical, 5).frame(maxWidth: .infinity, minHeight: 44)
        .foregroundStyle(selected ? Palette.accent : Palette.ink)
        .background(selected ? Palette.wash : Palette.paper, in: RoundedRectangle(cornerRadius: 10))
        .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(selected ? Palette.accent : Palette.line) }
    }.buttonStyle(.plain).accessibilityLabel(title).accessibilityValue("\(count) 道题")
      .accessibilityIdentifier((detail ? "topic.skill." : "topic.sub.") + value)
      .accessibilityAddTraits(selected ? .isSelected : [])
  }

  @ViewBuilder private var choices: some View {
    let grouped = page.value?.contains { !($0.skills ?? []).isEmpty } == true
    HStack {
      Text(grouped ? "选择题型" : "选择考点").font(.headline)
      if grouped { Text("选中题型后可细分考点").font(.footnote).foregroundStyle(Palette.soft) }
    }
    if let error = page.error {
      Text(error).foregroundStyle(Palette.soft)
      Button("重新加载考点") { Task { await load(force: true) } }
    } else if let rows = page.value {
      if rows.isEmpty {
        Text("当前范围暂无题目，请调整地区或年份。").foregroundStyle(Palette.soft)
      } else {
        LazyVGrid(columns: columns, spacing: 8) {
          choice("", title: "全部考点", count: total)
          ForEach(rows, id: \.name) { row in
            if let name = row.name, !name.isEmpty { choice(name, title: name, count: row.count) }
          }
        }
        if let group = selectedGroup, let skills = group.skills, !skills.isEmpty {
          Text("细分考点").font(.headline)
          LazyVGrid(columns: columns, spacing: 8) {
            choice("", title: "本类全部", count: group.count, detail: true)
            ForEach(skills, id: \.name) { item in
              choice(item.name, title: item.name, count: item.count, detail: true)
            }
          }
        }
        Text("可选 \(available) 道题，随机抽取").font(.footnote).foregroundStyle(Palette.soft)
          .accessibilityIdentifier("topic.available")
      }
    } else {
      ProgressView("正在加载考点…")
    }
  }

  private func start() {
    var params: [String: Any] = [
      "mode": "topic", "topic": topic, "subtopic": skill.isEmpty ? subtopic : skill, "count": count, "minutes": timed ? count : 0,
    ]
    if timed { params["timing"] = timing.rawValue }
    if !region.isEmpty { params["region"] = region }
    if year > 0 { params["year"] = year }
    dismiss()
    app.begin(params)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      Text(topic).font(.title2.bold())
      filters
      ScrollView {
        VStack(alignment: .leading, spacing: 12) {
          choices
          Text("练习题量").font(.headline).padding(.top, 6)
          IndexTabs(title: "题量", selection: $count, choices: [5, 10, 15, 20, 30, 50]) { "\($0) 题" }
          Toggle("限时测试 · \(count) 分钟", isOn: $timed)
            .padding(.trailing, 6) // Keep the switch's painted edge inside the scroll view.
          if timed { TimingPicker(timing: $timing) }
        }.frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 4)
      }
      Divider()
      HStack {
        Button("取消") { dismiss() }.buttonStyle(Action(primary: false))
        Spacer()
        Button("开始练习", action: start).buttonStyle(Action())
          .disabled(page.loading || page.error != nil || available == 0)
      }
    }.padding(24).task(id: path) { await load() }
  }
}
struct MockSetup: View {
  @EnvironmentObject var app: Study
  @State private var count = 120
  @State private var timing = Timing.daily
  private var title: some View {
    HStack(spacing: 10) {
      StudyIcon("sticker-strategy", size: 35)
      Text("全国行测随机组卷").font(.title2.bold())
    }
  }
  private var start: some View {
    Button("开始模考 · \(min(count, 120)) 分钟") {
      app.begin(["mode": "mock", "count": count, "minutes": min(120, count), "timing": timing.rawValue])
    }.buttonStyle(Action()).accessibilityIdentifier("mock.start")
  }
  private var quantity: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text("试卷题量").font(.subheadline.bold())
      IndexTabs(title: "题量", selection: $count, choices: [30, 60, 120, 135]) { "\($0) 题" }
    }
  }
  private var clock: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text("计时方式").font(.subheadline.bold())
      TimingPicker(timing: $timing)
    }
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      ViewThatFits(in: .horizontal) {
        HStack {
          title.fixedSize(horizontal: true, vertical: false)
          Spacer()
          start.fixedSize(horizontal: true, vertical: false)
        }
        VStack(alignment: .leading, spacing: 10) {
          title
          start
        }
      }
      Divider()
      ViewThatFits(in: .horizontal) {
        HStack(alignment: .top, spacing: 20) {
          quantity.frame(minWidth: 255, maxWidth: .infinity, alignment: .leading)
          clock.frame(minWidth: 190, maxWidth: .infinity, alignment: .leading)
        }
        VStack(alignment: .leading, spacing: 14) {
          quantity
          clock
        }
      }
    }.frame(maxWidth: .infinity, alignment: .leading).padding(18).paper()
  }
}
private extension View {
  @ViewBuilder func measureSavedViewport(route: Route, height: Binding<CGFloat?>) -> some View {
    if #available(iOS 17.0, macOS 14.0, *) {
      self
    } else if route == .wrong || route == .stars {
      // The scroll view's proposed size already accounts for the navigation bars.
      onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height.wrappedValue = $0 }
    } else {
      self
    }
  }
}

struct SavedQuestions: View {
  @EnvironmentObject var app: Study
  let wrong: Bool
  let count: Int
  let viewportHeight: CGFloat?
  var body: some View {
    let list = wrong ? "wrong" : "stars"
    SavedQuestionPage(page: app.reads.entry("saved/" + list), list: list, count: count,
      viewportHeight: viewportHeight)
  }
}

private struct SavedQuestionPage: View {
  @EnvironmentObject var app: Study
  @ObservedObject var page: LibraryResource<SearchResult>
  let list: String
  let count: Int
  let viewportHeight: CGFloat?
  private var wrong: Bool { list == "wrong" }
  private var hits: [SearchResult.Hit] { page.value?.rows ?? [] }
  var body: some View {
    let initialLoad = count > 0 && page.value == nil && page.error == nil
    let contents = VStack(alignment: .leading, spacing: 14) {
      if count > 0 {
        Button(wrong ? "重练错题（最多 150 题）" : "练习收藏（最多 150 题）") {
          app.begin(["mode": wrong ? "wrong" : "stars"])
        }.buttonStyle(Action())
        ForEach(hits) { hit in
          Button {
            if wrong { app.showInkHistory(hit.id) }
            else { app.begin(["mode": "review", "ids": [hit.id]]) }
          } label: {
            VStack(alignment: .leading, spacing: 10) {
              Text(hit.stem.plain.isEmpty ? "图形题 · 点按查看" : hit.stem.plain).lineLimit(3)
              Text(hit.title.cleanTitle + " · 第 \(hit.originalNum) 题" + (wrong ? " · 查看原作答与笔迹" : "")).font(.caption)
                .foregroundStyle(Palette.soft)
            }.multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
              .padding(16).paper()
          }.buttonStyle(.plain)
            .accessibilityIdentifier("saved.question." + hit.id)
        }
        if initialLoad {
          StationeryState("正在加载题目…", loading: true)
            .accessibilityIdentifier("saved.loading")
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if page.loading { StationeryState("正在加载题目…", loading: true, compact: true) }
        else if let error = page.error {
          Text(error).foregroundStyle(Palette.bad)
          Button("重试") { Task { await load(more: !hits.isEmpty) } }
        } else if hits.count < count { Button("加载更多") { Task { await load(more: true) } } }
      } else {
        StationeryState(wrong ? "目前没有待复习的错题。" : "收藏的题目会保存在这里。")
      }
    }
    Group {
      if #available(iOS 17.0, macOS 14.0, *) {
        contents.containerRelativeFrame(initialLoad ? .vertical : []) { height, _ in
          max(0, height - 2 * libraryPadding)
        }
      } else {
        contents.frame(height: initialLoad ? viewportHeight.map { max(0, $0 - 2 * libraryPadding) } : nil)
      }
    }.task(id: ObjectIdentifier(page)) { await load() }
  }

  private func fetch(_ offset: Int) async throws -> SearchResult {
    try await app.site.request(Service.path("/api/search", ["list": list, "offset": String(offset)]))
  }
  private func load(more: Bool = false) async {
    guard count > 0 else { return }
    _ = try? await page.read(force: more) { old in
      if more, let old {
        let next = try await fetch(old.rows.count)
        let existing = Set(old.rows.map(\.id))
        return SearchResult(rows: old.rows + next.rows.filter { !existing.contains($0.id) }, count: next.count)
      }
      let first = try await fetch(0)
      var rows = first.rows
      let target = min(old?.rows.count ?? 0, first.count)
      while rows.count < target {
        let next = try await fetch(rows.count)
        guard !next.rows.isEmpty else { break }
        rows += next.rows
      }
      return SearchResult(rows: rows, count: first.count)
    }
  }
}
