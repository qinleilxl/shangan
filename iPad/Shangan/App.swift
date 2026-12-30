import SwiftUI
import UniformTypeIdentifiers

#if !SNAPSHOT
  @main
  struct ShanganApp: App {
    var body: some Scene { WindowGroup { ReaderRoot() } }
  }
#endif

@MainActor struct ReaderRoot: View {
  @Environment(\.scenePhase) private var phase
  @AppStorage(StudyAppearance.key) private var appearance = StudyAppearance.system
  @StateObject private var site: Site
  @StateObject private var app: Study
  @StateObject private var pen = PenSettings()
  @State private var launched = false
  init() {
    let connection = Site()
    _site = StateObject(wrappedValue: connection)
    _app = StateObject(wrappedValue: Study(site: connection))
  }
  var body: some View {
    ZStack {
      Palette.ground.ignoresSafeArea()
      let unavailable = app.home?.offline?.kind == "cache" && app.home?.offline?.count == 0
      let welcome = (site.choosing || unavailable) && !app.localPractice && app.exam == nil
      let login = !site.connected && !app.localPractice && !welcome
      VStack(spacing: 0) {
        HStack {
          StudyIcon("sticker-brand", size: 46).clipShape(RoundedRectangle(cornerRadius: 10))
          Text("上岸手记").font(.title2.bold())
          Spacer()
          if site.authenticating {
            Button("返回练习") { site.useLocal() }.buttonStyle(Action(primary: false))
          }
          Button("本机练习") { site.useLocal() }.buttonStyle(Action(primary: false))
          Button("体验手写") { app.sample() }.buttonStyle(Action(primary: false))
          IconAction(title: "重新连接", symbol: "ink-Sync") { site.connect() }
        }.padding(.horizontal, 24).frame(height: 72)
        Divider()
        if let issue = site.issue {
          Text(issue).foregroundStyle(Palette.bad).padding()
          Link("在 Safari 中打开学习空间", destination: Service.connect.deletingLastPathComponent())
        }
        LoginWebView(site: site)
          .accessibilityHidden(site.waiting)
          .overlay {
            if site.waiting {
              StationeryState("正在连接学习空间…", loading: true)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Palette.ground)
            }
          }
      }.background(Palette.paper).opacity(login ? 1 : 0).allowsHitTesting(login).accessibilityHidden(
        !login)
      if welcome {
        BankWelcome(site: site, offline: unavailable)
      } else if !login {
        // Preserve the lesson's filters and exact scroll position while solving.
        if let home = app.home, app.exam == nil || app.exam?.isMethodPractice == true {
          LibraryShell(home: home, site: site)
            .opacity(app.exam == nil ? 1 : 0)
            .allowsHitTesting(app.exam == nil)
            .accessibilityHidden(app.exam != nil)
        }
        if let exam = app.exam {
          if app.reporting {
            Report(exam: exam).studyActivity(app.activity)
          } else {
            Workspace(exam: exam)
              .environmentObject(app.notebook(exam))
              .id(exam.id)
              .studyActivity(app.activity)
          }
        } else if app.home == nil {
          VStack(spacing: 14) {
            if app.busy {
              StationeryState("正在读取学习记录…", loading: true)
            } else {
              Button("重新加载") { app.sync() }.buttonStyle(Action())
            }
            Button("体验手写") { app.sample() }.buttonStyle(Action(primary: false))
          }
        }
      }
    }
    .accessibilityHidden(app.inkReview != nil)
    #if os(iOS)
    .fullScreenCover(item: $app.inkReview) { request in
      InkHistoryReader(request: request).environmentObject(app).environmentObject(pen)
    }
    #else
    .sheet(item: $app.inkReview) { request in
      InkHistoryReader(request: request).environmentObject(app).environmentObject(pen)
        .frame(minWidth: 820, minHeight: 620)
    }
    #endif
    .environmentObject(app).environmentObject(pen)
      .foregroundStyle(Palette.ink).tint(Palette.accent).preferredColorScheme(appearance.scheme)
      .environment(\.locale, Locale(identifier: "zh_CN"))
      .onAppear {
        if !launched {
          launched = true
          site.start()
        }
      }
      .onStudyChange(of: site.connected) { connected in
        if connected && !app.localPractice { app.sync(automatically: true) }
        if !connected { app.clearLibrary() }
      }
      .task(id: phase) {
        guard phase == .active else { return }
        while !Task.isCancelled {
          do { try await Task.sleep(for: .seconds(30)) } catch { return }
          await app.checkLibraryUpdates()
        }
      }
      .onStudyChange(of: phase) { p in
        if p == .background { app.persist() }
        if p == .active && site.connected && !app.localPractice && !app.reporting
          && app.exam?.usesClock != true
        { app.sync(automatically: true) }
      }
      .alert(
        "学习空间", isPresented: Binding(get: { app.error != nil }, set: { if !$0 { app.error = nil } })
      ) {
        Button("知道了", role: .cancel) {}
      } message: {
        Text(app.error ?? "")
      }
  }
}
private struct BankImportButton: View {
  @EnvironmentObject private var app: Study
  @ObservedObject var site: Site
  var first = false
  @State private var importing = false
  @State private var confirm = false
  var body: some View {
    Group {
      if first {
        Button { choose() } label: {
          StudyLabel("导入离线题库", icon: "ink-ListChecks").frame(minWidth: 224)
        }.buttonStyle(Action())
      } else {
        Button { choose() } label: {
          StudyLabel(site.hasBank ? "更新题库" : "导入离线题库", icon: "ink-ListChecks")
        }
      }
    }.disabled(app.busy)
      .alert("更新本机题库？", isPresented: $confirm) {
        Button("选择新题库") { importing = true }
        Button("取消", role: .cancel) {}
      } message: {
        Text("新题库校验通过后才会替换当前文件。答卷、收藏和笔迹会保留，缺少原题的答卷需导回对应题库才能继续。")
      }
      .fileImporter(isPresented: $importing, allowedContentTypes: [.data], onCompletion: accept)
  }
  private func accept(_ result: Result<URL, Error>) {
    app.perform("正在校验并保存题库…") {
      try await site.importBank(result.get())
    }
  }
  private func choose() {
    if site.hasBank { confirm = true } else { importing = true }
  }
}

private struct BankWelcome: View {
  @EnvironmentObject private var app: Study
  @ObservedObject var site: Site
  let offline: Bool
  var body: some View {
    VStack(spacing: 18) {
      StudyIcon("sticker-brand", size: 72).clipShape(RoundedRectangle(cornerRadius: 16))
      Text("上岸手记").font(.title.bold()).padding(.bottom, 10)
      Text("导入题库，开始离线练习").font(.title2.bold())
      Text((offline ? "暂时无法读取在线题库。" : "") + "在「文件」中选择 Shangan.bank。导入一次即可断网练习，之后在侧栏更新题库。")
        .foregroundStyle(Palette.soft).multilineTextAlignment(.center).lineSpacing(5)
        .frame(maxWidth: 360).fixedSize(horizontal: false, vertical: true)
      BankImportButton(site: site, first: true).padding(.top, 8)
      HStack(spacing: 28) {
        Button("体验手写") { app.sample() }
        Button("在线练习") { site.useOnline() }
      }
    }.padding(40).frame(maxWidth: 530).paper(24).padding(24)
      .disabled(app.busy).studyActivity(app.activity)
  }
}

struct LibraryShell: View {
  @EnvironmentObject var app: Study
  let home: Home
  @ObservedObject var site: Site
  @State private var signOut = false
  var body: some View {
    NavigationSplitView {
      List(selection: $app.route) {
        Section {
          ForEach([Route.home, .topics, .methods, .papers, .mock]) { item in
            NavigationLink(value: item) {
              StudyLabel(item.rawValue, icon: item.symbol, size: 27).frame(minHeight: 38)
            }
          }
        }
        Section("复习") {
          ForEach([Route.wrong, .stars, .history]) { item in
            NavigationLink(value: item) {
              StudyLabel(item.rawValue, icon: item.symbol, size: 27).frame(minHeight: 38)
            }
          }
        }
        Section {
          Button {
            app.sample()
          } label: {
            StudyLabel("手写体验", icon: "ink-FountainPen")
          }
          if site.cloud {
            Button { site.useLocal() } label: { StudyLabel("本机练习", icon: "ink-ListChecks") }
            if site.hasLocalRecords {
              Button { site.offerMerge = true } label: {
                StudyLabel("合并本机记录", icon: "ink-CloudUpload")
              }
            }
            Button { signOut = true } label: {
              StudyLabel("退出登录", icon: "ink-LogOut")
            }
          } else {
            Button { app.signIn() } label: {
              StudyLabel("使用 ChatGPT 登录", icon: "ink-CloudUpload")
            }
            if let offline = home.offline {
              Text(offline.label).font(.footnote).foregroundStyle(Palette.soft)
              Button { site.useOnline() } label: { StudyLabel("重新联网", icon: "ink-Sync") }
            } else if site.hasBank {
              Text("在线题库 · 本机题库已保留").font(.footnote).foregroundStyle(Palette.soft)
              Button { site.useLocal() } label: { StudyLabel("本机练习", icon: "ink-ListChecks") }
            }
            if home.offline != nil || !site.hasBank { BankImportButton(site: site) }
            Text("未登录，记录仅保存在本机").font(.footnote).foregroundStyle(Palette.soft)
          }
        }
      }.disabled(app.busy || app.exam != nil)
        .accessibilityHidden(app.exam != nil)
        .scrollContentBackground(.hidden).background(Palette.ground.ignoresSafeArea())
        .navigationTitle("上岸手记").navigationSplitViewColumnWidth(min: 202, ideal: 222, max: 255)
    } detail: {
      Library(home: home, route: app.route ?? .home).id(app.route)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Palette.ground.ignoresSafeArea())
        .studyActivity(app.activity)
        .accessibilityHidden(app.exam != nil)
        .toolbar {
          if #available(iOS 26, macOS 26, *) {
            libraryTools.sharedBackgroundVisibility(.hidden)
          } else {
            libraryTools
          }
        }
    }.navigationSplitViewStyle(.balanced)
      .alert("合并本机学习记录？", isPresented: $site.offerMerge) {
        Button("合并到当前账号") {
          app.perform("正在合并本机记录…") {
            try await site.mergeLocalRecords()
            app.clearLibrary()
            try await app.refresh()
          }
        }
        Button("暂不合并", role: .cancel) {}
      } message: {
        Text("本机答卷、笔迹和收藏将加入当前账号，已有云端记录和设置会保留。全部成功后，已合并的数据将从本机游客区移出。")
      }
      .confirmationDialog("退出当前账号？", isPresented: $signOut, titleVisibility: .visible) {
        Button("退出登录", role: .destructive) { app.signOut() }
        Button("取消", role: .cancel) {}
      }
  }
  private var libraryTools: some ToolbarContent {
    ToolbarItem(placement: .primaryAction) {
      HStack(spacing: 6) {
        RegionPicker(current: home.region)
        Button { app.sync() } label: { StudyIcon("ink-Sync", size: 18) }
          .buttonStyle(LibraryToolStyle()).accessibilityLabel("同步").help("同步")
        LibraryAppearanceMenu()
      }.disabled(app.busy)
    }
  }
}

private struct LibraryToolStyle: ButtonStyle {
  var region = false
  func makeBody(configuration: Configuration) -> some View {
    let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)
    configuration.label
      .padding(.horizontal, 10).frame(minWidth: 44, minHeight: 44)
      .foregroundStyle(region ? Color(day: "#254B46", night: "#B5E9D7") : Palette.ink)
      .background(region ? Color(day: "#EDF5E9", night: "#213D39") : Palette.paper, in: shape)
      .overlay { shape.strokeBorder(region ? Color(hex: "#809B8D") : Palette.fieldLine) }
      .opacity(configuration.isPressed ? 0.72 : 1)
      .contentShape(shape)
  }
}

private struct LibraryAppearanceMenu: View {
  @AppStorage(StudyAppearance.key) private var appearance = StudyAppearance.system
  @State private var presented = false

  private func icon(_ mode: StudyAppearance) -> String {
    switch mode {
    case .system: "circle.lefthalf.filled"
    case .light: "sun.max"
    case .dark: "moon"
    }
  }

  var body: some View {
    Button { presented = true } label: {
      Image(systemName: icon(appearance)).font(.system(size: 19, weight: .medium))
    }.buttonStyle(LibraryToolStyle())
      .accessibilityLabel("应用外观").accessibilityValue(appearance.title)
      .accessibilityIdentifier("appearance.menu").help("应用外观")
      .studyPopover(isPresented: $presented, panel: Palette.paper) {
        VStack(alignment: .leading, spacing: 2) {
          Text("应用外观").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.soft)
            .padding(.horizontal, 12).padding(.vertical, 6)
          ForEach(StudyAppearance.allCases, id: \.self) { mode in
            let selected = mode == appearance
            Button {
              appearance = mode
              presented = false
            } label: {
              HStack(spacing: 10) {
                Image(systemName: icon(mode)).frame(width: 22)
                Text(mode.title)
                Spacer()
                if selected { Image(systemName: "checkmark").font(.body.bold()) }
              }.font(.body.weight(selected ? .semibold : .regular))
                .foregroundStyle(selected ? Palette.accent : Palette.ink)
                .padding(.horizontal, 12).frame(minHeight: 46)
                .background(selected ? Palette.wash : .clear, in: RoundedRectangle(cornerRadius: 10))
                .contentShape(Rectangle())
            }.buttonStyle(.plain)
              .accessibilityLabel(mode.title).accessibilityIdentifier("appearance." + mode.rawValue)
              .accessibilityAddTraits(selected ? .isSelected : [])
          }
        }.padding(8).frame(width: 212).background(Palette.paper)
      }
  }
}

private struct RegionPicker: View {
  @EnvironmentObject private var app: Study
  let current: String
  @State private var presented = false
  @State private var saving: String?
  @State private var error: String?

  var body: some View {
    Button {
      error = nil
      presented = true
    } label: {
      HStack(spacing: 5) {
        StudyIcon("ink-MapPin", size: 17)
        Text(current).font(.subheadline.weight(.semibold)).fixedSize()
        StudyIcon("ink-ChevronDown", size: 13)
      }
    }.buttonStyle(LibraryToolStyle(region: true))
      .accessibilityLabel("备考地区").accessibilityValue(current).accessibilityIdentifier("region.picker")
      .studyPopover(isPresented: $presented) {
        VStack(alignment: .leading, spacing: 8) {
          Text("选择备考地区").font(.headline).padding(.horizontal, 14)
          ScrollViewReader { reader in
            ScrollView {
              VStack(spacing: 3) {
                ForEach(Set(app.papers.filter { $0.subject == "行测" }.map(\.region)).sorted(), id: \.self) { region in
                  let selected = region == current
                  Button {
                    select(region)
                  } label: {
                    HStack {
                      Text(region).fontWeight(selected ? .semibold : .regular)
                      Spacer()
                      if saving == region { Text("正在保存…").font(.footnote) }
                      else if selected { StudyIcon("ink-RegionBookmark", size: 22) }
                    }.padding(.horizontal, 12).frame(minHeight: 44)
                      .foregroundStyle(selected ? Color(day: "#244C40", night: "#B5E9D7") : Palette.ink)
                      .background(selected ? Color(day: "#DFEDDF", night: "#28504A") : .clear, in: RoundedRectangle(cornerRadius: 7))
                      .contentShape(Rectangle())
                  }.buttonStyle(.plain).disabled(saving != nil)
                    .accessibilityAddTraits(selected ? .isSelected : [])
                    .accessibilityIdentifier("region.option." + region).id(region)
                }
              }.padding(.horizontal, 6)
            }
            .accessibilityIdentifier("region.options")
            .task(id: current) { reader.scrollTo(current, anchor: .center) }
          }
          if let error { Text(error).font(.footnote).foregroundStyle(Palette.bad).padding(.horizontal, 14) }
        }.padding(.vertical, 12).frame(width: 230, height: 336)
          .background(Palette.paper)
      }
  }

  private func select(_ region: String) {
    guard saving == nil else { return }
    guard region != current else { presented = false; return }
    saving = region
    error = nil
    Task {
      defer { saving = nil }
      do {
        app.home = try await app.site.request("/api/prefs", body: ["region": region])
        presented = false
      } catch { self.error = error.localizedDescription }
    }
  }
}
struct Report: View {
  @EnvironmentObject var app: Study
  let exam: Exam

  private enum Outcome: String {
    case correct = "答对", wrong = "答错", unanswered = "未作答", answered = "已作答"

    var color: Color {
      switch self {
      case .correct: Palette.good
      case .wrong: Palette.bad
      case .unanswered, .answered: Palette.soft
      }
    }
  }

  private var objective: [Question] { exam.questions.filter { !$0.essay } }
  private var wrong: Int { objective.filter { result($0) == .wrong }.count }
  private var correct: Int { objective.filter { result($0) == .correct }.count }

  private func result(_ q: Question) -> Outcome {
    let choice = (exam.answers[q.id] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    if choice.isEmpty { return .unanswered }
    if q.essay || q.answer == nil { return .answered }
    return choice == q.answer ? .correct : .wrong
  }

  private func group(_ q: Question) -> String {
    if ["topic", "method"].contains(exam.mode), let subtopic = q.skill ?? q.subtopic, !subtopic.isEmpty {
      return subtopic
    }
    return q.topic
  }

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
        HStack(spacing: 14) {
          StudyIcon("sticker-report", size: 58)
          Text("答题报告").font(.largeTitle.bold()).accessibilityAddTraits(.isHeader)
        }
        Text(exam.title.cleanTitle).font(.headline).foregroundStyle(Palette.soft)
        if !objective.isEmpty {
          HStack(alignment: .firstTextBaseline) {
            Text((Double(correct) * 100 / Double(objective.count)).formatted(.number.precision(.fractionLength(1))))
              .font(.system(size: 42, weight: .bold)).monospacedDigit().foregroundStyle(Palette.accent)
            Text("分 / 100").foregroundStyle(Palette.soft)
          }.accessibilityElement(children: .combine)
          Text("客观题等权计分，未作答计零分。").font(.subheadline).foregroundStyle(Palette.soft)
        } else {
          Text("主观题自行复盘，可对照参考作答查看自己的答案。")
        }
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 128), alignment: .leading)], alignment: .leading, spacing: 10) {
          Text("已答 \(exam.answered) / \(exam.questions.count) 题")
          if !objective.isEmpty {
            Text("答对 \(correct) 题").foregroundStyle(Palette.good)
            Text("答错 \(wrong) 题").foregroundStyle(Palette.bad)
          }
          Text("未作答 \(exam.questions.count - exam.answered) 题")
        }.font(.headline)
        if let end = exam.ended {
          let ms = exam.elapsedMs ?? (end - exam.started)
          Text("用时 " + Timing.duration(Int((max(0, ms) / 1000).rounded()))).monospacedDigit()
        }
        if app.localPractice {
          StudyLabel("手写体验只在本机保存笔迹，不计入云端成绩。", icon: "ink-Tablet").font(.callout).foregroundStyle(Palette.soft)
        }
        if !objective.isEmpty {
          Divider()
          Text("考点表现").font(.title2.bold()).accessibilityAddTraits(.isHeader)
          let groups = Dictionary(grouping: objective, by: group)
          ForEach(groups.keys.sorted(), id: \.self) { name in
            let questions = groups[name] ?? []
            let hits = questions.filter { result($0) == .correct }.count
            HStack {
              Text(name)
              Spacer()
              Text("答对 \(hits) / \(questions.count) 题").monospacedDigit()
            }.accessibilityElement(children: .combine)
          }
        }
        Divider()
        Text("逐题结果").font(.title2.bold()).accessibilityAddTraits(.isHeader)
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 76))], spacing: 10) {
          ForEach(exam.questions.indices, id: \.self) { i in
            let q = exam.questions[i]
            let status = result(q)
            Button {
              app.move(i)
            } label: {
              VStack(spacing: 4) {
                Text("\(i + 1)").font(.headline)
                Text(status.rawValue).font(.subheadline)
              }.frame(maxWidth: .infinity, minHeight: 54).foregroundStyle(status.color)
                .background(status.color.opacity(0.09), in: RoundedRectangle(cornerRadius: 8))
            }.buttonStyle(.plain).accessibilityLabel("第 \(i + 1) 题，\(status.rawValue)")
          }
        }
        HStack {
          Button(app.methodBackTitle ?? "返回首页") {
            app.leave(to: exam.isMethodPractice ? nil : .home)
          }.buttonStyle(Action(primary: false))
          Spacer()
          Button("查看解析与笔迹") { app.move(0) }.buttonStyle(Action())
        }
      }.padding(24).frame(maxWidth: 860, alignment: .leading).paper().padding(20)
        .frame(maxWidth: .infinity)
    }.frame(maxWidth: .infinity, maxHeight: .infinity)
      .background(Palette.ground)
  }
}
