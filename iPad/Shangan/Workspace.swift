import Combine
import SwiftUI

// A preview never enters Study.present, moves the original cursor or owns a writer.
struct InkHistoryReader: View {
  @EnvironmentObject private var app: Study
  @Environment(\.dismiss) private var dismiss
  let request: InkReviewRequest
  @State private var selected: String?
  @State private var page: Exam?
  @State private var notes: Notebook?
  @State private var error: String?
  @State private var loading = true
  @State private var versions = false
  @State private var reload = UUID()

  private var attempts: [InkAttempt] { page?.reviewAttempts ?? [] }
  private var current: InkAttempt? { page?.reviewAttempt }
  private func load() async {
    loading = true
    error = nil
    let question = request.page.question.id
    do {
      let result: Exam
      if let selected {
        result = try await app.historyPage(question, attempt: selected)
      } else {
        result = request.page
      }
      try Task.checkCancellation()
      guard app.inkReview?.id == request.id else { return }
      let book = Notebook(site: app.site, id: result.id, question: question, readOnly: true)
      notes = book
      page = result
      loading = false
      if request.fromWorkspace && selected == nil && attempts.count > 1 { versions = true }
    } catch {
      if !Task.isCancelled { self.error = error.localizedDescription; loading = false }
    }
  }
  var body: some View {
    VStack(spacing: 0) {
      HStack(spacing: 12) {
        IconAction(title: "返回", symbol: "ink-ChevronLeft") { dismiss() }
        VStack(alignment: .leading, spacing: 2) {
          Text(current?.title.cleanTitle ?? "原始作答").font(.headline).lineLimit(1)
          if let current {
            Text("\(current.date) · 第 \(current.number) 题 · 只读").font(.caption)
              .foregroundStyle(Palette.soft).lineLimit(1).minimumScaleFactor(0.75)
          }
        }
        Spacer()
        if !attempts.isEmpty {
          Button("历史笔迹（\(attempts.count)）") { versions = true }
            .disabled(loading)
            .accessibilityIdentifier("ink.versions")
            .studyPopover(isPresented: $versions) {
              ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                  Text("选择历史笔迹").font(.headline).padding(.bottom, 10)
                  ForEach(attempts) { item in
                    Divider()
                    Button {
                      versions = false
                      if item.id != page?.id || error != nil {
                        selected = item.id
                        reload = UUID()
                      }
                    } label: {
                      HStack {
                        VStack(alignment: .leading, spacing: 4) {
                          Text(item.date).font(.body.monospacedDigit())
                          Text(item.title.cleanTitle + " · 第 \(item.number) 题" + (item.wrong ? " · 答错" : ""))
                            .font(.caption).foregroundStyle(Palette.soft).lineLimit(2)
                        }
                        Spacer()
                        if page?.id == item.id { StudyIcon("ink-Check").foregroundStyle(Palette.accent) }
                      }.padding(.vertical, 12).contentShape(Rectangle())
                    }.buttonStyle(.plain).accessibilityIdentifier("ink.attempt." + item.id)
                  }
                }.padding(18)
              }.frame(width: 332, height: min(440, 74 + 78 * CGFloat(attempts.count)))
            }
        }
      }.padding(.horizontal, 14).frame(height: 60)
      Divider()
      if loading {
        StationeryState("正在读取原答卷…", loading: true)
      } else if let error {
        VStack(spacing: 16) {
          Text(error).foregroundStyle(Palette.bad)
          Button("重试") { reload = UUID() }.buttonStyle(Action())
        }.frame(maxWidth: .infinity, maxHeight: .infinity)
      } else if let page, let notes {
        Workspace(exam: page).environmentObject(notes).id(page.id)
      }
    }
    .background(Palette.paper).foregroundStyle(Palette.ink).tint(Palette.accent)
    .task(id: reload) { await load() }
  }
}

struct QuestionLayout {
  let columnWidth: CGFloat
  let stemSize: CGFloat
  var bodySize: CGFloat { stemSize - 1 }

  init(size: CGSize, format: QuestionFormat) {
    let width = size.width
    if format == .original {
      // Keep the old line breaks and writing area available for earlier annotations.
      columnWidth = width >= 960 ? min(856, width * 0.665) : width
      stemSize = 17
    } else {
      let landscape = width >= 1100 && width > size.height
      columnWidth = landscape ? min(1360, (width * 0.82).rounded()) : width
      // About 44 Chinese characters per line on a full-size 13-inch iPad.
      let automatic = min(26, max(17, (13 + width / 120).rounded()))
      stemSize = automatic + (format == .large ? 3 : 0)
    }
  }
}

struct Workspace: View {
  @Environment(\.scenePhase) private var phase
  @EnvironmentObject var app: Study
  @EnvironmentObject var pen: PenSettings
  @EnvironmentObject var notes: Notebook
  let exam: Exam
  @State private var showMaterial = true
  @State private var showGrid = false
  @State private var askSubmit = false
  @State private var showConflict = false
  @State private var answerConflict = false
  @State private var status = false
  @State private var now = Date()
  @State private var loadedParts: Set<String> = []
  @State private var loadedMaterial: String?
  private let timer = Timer.publish(every: 1, on: .main, in: .common).autoconnect()
  var q: Question { exam.question }
  var left: Int? { exam.remaining(now: now, offset: app.offset) }
  var kind: String { q.essay ? "主观题" : (q.kind == "multi" ? "多选题" : "单选题") }
  private var splitMaterial: String? {
    guard pen.questionFormat != .original, let material = q.material, !material.isEmpty else { return nil }
    // Some papers classify individual questions in the same passage differently.
    guard q.topic == "资料分析" || exam.questions.contains(where: {
      $0.topic == "资料分析" && $0.title == q.title && $0.material == material
    }) else { return nil }
    return material
  }
  private var readyQuestion: String? {
    guard exam.usesClock, phase == .active, loadedParts.contains(q.id + "/stem") else { return nil }
    if let splitMaterial {
      // The same material stays mounted as the questions change.
      if loadedMaterial != splitMaterial { return nil }
    } else if showMaterial, q.material?.isEmpty == false, !loadedParts.contains(q.id + "/material") {
      return nil
    }
    if !q.essay && !q.options.indices.allSatisfy({ loadedParts.contains(q.id + "/\($0)") }) { return nil }
    return q.id
  }
  private func loaded(_ part: String) {
    if exam.usesClock { loadedParts.insert(q.id + "/" + part) }
  }
  var topic: String {
    [q.topic, q.skill ?? q.subtopic ?? "", "原题第 \(q.originalNum) 题"].filter { !$0.isEmpty }.joined(
      separator: " · ")
  }
  var body: some View {
    GeometryReader { screen in
      VStack(spacing: 0) {
        if notes.readOnly {
          HStack(spacing: 12) {
            let answer = exam.answers[q.id] ?? ""
            Text("我的答案 " + (answer.isEmpty ? "未作答" : answer))
              .lineLimit(1)
            Spacer()
            if notes.failed {
              Text(notes.status).foregroundStyle(Palette.bad)
              Button("重试") { Task { await notes.open() } }
            } else if notes.status == "草稿已同步" {
              Text(notes.strokes.isEmpty ? "这次作答没有已保存的笔迹" : "已保存 \(notes.strokes.count) 笔")
            } else { Text(notes.status) }
          }.font(.subheadline).padding(.horizontal, 20).frame(minHeight: 42).background(Palette.wash)
        } else {
          header(screen.size.width)
          Divider()
          BrushShelf(available: screen.size.width)
        }
        Divider()
        GeometryReader { geo in
          pages(size: geo.size, screen: screen.size)
            .background(pen.paperColor.color)
            // Keep the entire writing surface, including history and rich text,
            // in the same appearance as its paper, independently of the toolbar.
            .foregroundStyle(Palette.ink).tint(Palette.accent)
            .environment(\.colorScheme, .light)
            .scrollDismissesKeyboard(.interactively)
            .scrollDisabled(!notes.readOnly && pen.finger && pen.enabled)
        }
      }
    }
    .background(Palette.paper)
    .allowsHitTesting(app.clockRunning)
    .accessibilityHidden(!app.clockRunning)
    .overlay {
      if !app.clockRunning {
        ZStack {
          Palette.ground.ignoresSafeArea()
          VStack(spacing: 20) {
            if case .failed(let issue) = app.clockState {
              Text(issue).foregroundStyle(Palette.bad)
              Button("重新同步并继续") {
                if let readyQuestion { app.startClock(id: exam.id, question: readyQuestion) }
              }.buttonStyle(Action())
            } else {
              StationeryState(readyQuestion == nil ? "正在加载试题…" : "正在同步考试时间…", loading: true)
            }
            Button("保存并退出") { app.leave() }.buttonStyle(Action(primary: false)).disabled(app.busy)
          }.padding(28)
        }
      }
    }
    .onStudyChange(of: readyQuestion, initial: true) { question in
      if let question { app.startClock(id: exam.id, question: question) }
    }
    .onStudyChange(of: phase) { phase in
      if phase != .active { app.hideClock(id: exam.id) }
    }
    .onDisappear { app.hideClock(id: exam.id) }
    .onStudyChange(of: app.clockState) { state in
      if state == .running { now = Date() }
    }
    .task(id: q.id) {
      showMaterial = true
      await notes.open()
    }
    .onStudyChange(of: app.syncConflict?.number) { number in
      if number != nil { answerConflict = true }
    }
    .onReceive(timer) { time in
      guard exam.deadline != nil && !exam.finished && app.clockRunning && phase == .active else { return }
      now = time
      app.tickClock(now: time)
    }
    .sheet(isPresented: $showGrid) { AnswerSheet(exam: exam) }
    .confirmationDialog("确认交卷？", isPresented: $askSubmit, titleVisibility: .visible) {
      Button("确认交卷") { app.finish() }
      Button("继续答题", role: .cancel) {}
    } message: {
      Text("已答 \(exam.answered) 题，还有 \(exam.questions.count-exam.answered) 题未作答。交卷后仍可查看和批注。")
    }
    .confirmationDialog("其他设备修改了本题草稿", isPresented: $showConflict, titleVisibility: .visible) {
      Button("保留两边的笔迹") { if let current = notes.conflict { notes.combine(current) } }
      Button("只保留云端版本", role: .destructive) {
        if let current = notes.conflict { notes.accept(current) }
      }
      Button("稍后处理", role: .cancel) {}
    } message: {
      Text("合并会保留两边新增的笔迹，也可能恢复曾经擦掉的笔画。")
    }
    .confirmationDialog(
      "其他设备修改了答案", isPresented: $answerConflict, titleVisibility: .visible,
      presenting: app.syncConflict
    ) { conflict in
      if conflict.canKeepLocal { Button("保留我的答案") { app.resolveConflict(keepLocal: true) } }
      Button("采用云端答案") { app.resolveConflict(keepLocal: false) }
      Button("稍后处理", role: .cancel) {}
    } message: { c in
      Text(
        "第 \(c.number) 题\n本机　\(c.local.isEmpty ? "未作答":String(c.local.prefix(140)))\n云端　\(c.remote.isEmpty ? "未作答":String(c.remote.prefix(140)))"
      )
    }
  }

  @ViewBuilder private func header(_ width: CGFloat) -> some View {
    let compact = width < 980
    let slim = width < 710
    HStack(spacing: compact ? 2 : 8) {
      if let title = app.methodBackTitle, width >= 500 {
        Button { app.leave() } label: {
          HStack(spacing: 3) {
            StudyIcon("ink-ChevronLeft", size: 17)
            Text(title).font(.system(size: 15, weight: .medium))
          }.fixedSize().frame(minHeight: 44).contentShape(Rectangle())
        }.buttonStyle(.plain).foregroundStyle(Palette.accent).disabled(app.busy)
      } else {
        IconAction(title: app.methodBackTitle ?? "保存并退出", symbol: "ink-ChevronLeft") {
          app.leave()
        }.disabled(app.busy)
      }
      if !slim {
        VStack(alignment: .leading, spacing: 3) {
          HStack(spacing: 8) {
            Text(exam.title.cleanTitle).font(.system(size: 16, weight: .semibold)).lineLimit(1)
            if !compact {
              Text(kind).font(.system(size: 12, weight: .medium)).foregroundStyle(Palette.accent)
                .padding(.horizontal, 8).padding(.vertical, 3).background(
                  Palette.wash, in: Capsule()
                ).fixedSize()
            }
          }
          Text((compact ? kind + " · " : "") + topic).font(.system(size: 12)).foregroundStyle(
            Palette.soft
          ).lineLimit(1)
        }.frame(maxWidth: .infinity, alignment: .leading)
      }
      if !exam.finished, let left {
        Text(Timing.duration(left)).accessibilityIdentifier("exam.clock")
          .font(.system(size: compact ? 13 : 15, weight: .medium)).monospacedDigit().fixedSize()
          .foregroundStyle(left < 300 ? Palette.bad : Palette.ink)
      }
      if !slim {
        syncButton
        if !exam.finished {
          let marked = exam.marks[q.id] == true
          IconAction(
            title: marked ? "取消标记" : "标记", symbol: marked ? "ink-FlagFilled" : "ink-Flag", active: marked
          ) { app.flag() }
        }
        if !app.localPractice {
          let starred = app.favorites.contains(q.id)
          IconAction(
            title: starred ? "取消收藏" : "收藏", symbol: starred ? "ink-StarFilled" : "ink-Star", active: starred
          ) { app.star() }
        }
        Divider().frame(height: 22).padding(.horizontal, 4)
      }
      HStack(spacing: 0) {
        IconAction(title: "上一题", symbol: "ink-ChevronLeft") { app.move(exam.pos - 1) }.disabled(
          exam.pos == 0 || app.busy
        ).opacity(exam.pos == 0 ? 0.3 : 1)
        Button {
          showGrid = true
        } label: {
          HStack(spacing: 6) {
            if !compact {
              StudyIcon("ink-LayoutGrid", size: 15)
              Text("答题卡").font(.system(size: 14, weight: .medium))
            }
            Text("\(exam.pos+1)").font(.system(size: 18, weight: .bold))
            Text("/ \(exam.questions.count)").font(.system(size: 14, weight: .medium))
              .foregroundStyle(Palette.soft)
          }.monospacedDigit().fixedSize().padding(.horizontal, 6).frame(minWidth: 54, minHeight: 44)
            .contentShape(Rectangle())
        }.buttonStyle(.plain).foregroundStyle(Palette.accent)
          .accessibilityLabel("答题卡，第 \(exam.pos+1) 题，共 \(exam.questions.count) 题").help("答题卡")
        IconAction(title: "下一题", symbol: "ink-ChevronRight") { app.move(exam.pos + 1) }
          .disabled(exam.pos + 1 >= exam.questions.count || app.busy).opacity(
            exam.pos + 1 >= exam.questions.count ? 0.3 : 1)
      }
      if slim { Spacer(minLength: 0) }
      if !exam.finished && !exam.timed && q.answer == nil {
        Button {
          app.confirm()
        } label: {
          if app.isConfirming(q.id) {
            Text(compact ? "核对中" : "正在核对…").fixedSize()
          } else if slim {
            StudyIcon("ink-Check")
          } else {
            Text(compact ? "确认" : "确认答案").fixedSize()
          }
        }.buttonStyle(Action()).accessibilityLabel(app.isConfirming(q.id) ? "正在核对答案" : compact && !slim ? "确认" : "确认答案").disabled(
          app.busy || app.syncConflict?.number == exam.pos + 1 || app.isConfirming(q.id)
            || (q.essay ? app.essayText : (exam.answers[q.id] ?? "")).trimmingCharacters(
              in: .whitespacesAndNewlines
            ).isEmpty)
      }
      if !app.localPractice && (exam.finished || q.answer != nil) {
        Button("历史笔迹") { app.showInkHistory(q.id, attempt: exam.id) }
          .font(.subheadline.weight(.medium)).fixedSize().frame(minHeight: 44)
          .accessibilityIdentifier("ink.history").disabled(app.busy)
      }
      Button(exam.finished ? "报告" : "交卷") {
        if exam.finished { app.reporting = true } else { askSubmit = true }
      }.buttonStyle(
        Action(
          primary: exam.pos + 1 == exam.questions.count && (q.answer != nil || exam.timed)
        )
      ).fixedSize().disabled(app.busy)
    }.padding(.horizontal, compact ? 5 : 14).frame(height: slim ? 48 : 58)
    if slim {
      HStack(spacing: 1) {
        VStack(alignment: .leading, spacing: 2) {
          Text(exam.title.cleanTitle).font(.system(size: 14, weight: .semibold)).lineLimit(1)
          Text(kind + " · " + topic).font(.caption).foregroundStyle(Palette.soft).lineLimit(1)
        }
        Spacer(minLength: 0)
        syncButton
        if !exam.finished {
          IconAction(
            title: "标记", symbol: exam.marks[q.id] == true ? "ink-FlagFilled" : "ink-Flag",
            active: exam.marks[q.id] == true
          ) { app.flag() }
        }
        if !app.localPractice {
          IconAction(
            title: "收藏", symbol: app.favorites.contains(q.id) ? "ink-StarFilled" : "ink-Star",
            active: app.favorites.contains(q.id)
          ) { app.star() }
        }
      }.padding(.horizontal, 12).frame(height: 45)
    }
  }

  var syncButton: some View {
    let problem = notes.failed || app.syncIssue != nil
    let pending = app.syncing || notes.status.contains("待同步") || notes.status.contains("正在同步")
    return Button {
      if app.syncConflict != nil {
        answerConflict = true
      } else if app.syncIssue != nil {
        app.retrySync()
      } else if notes.conflict != nil {
        showConflict = true
      } else if notes.failed {
        Task { await notes.open() }
      } else {
        status.toggle()
      }
    } label: {
      StudyIcon(
        problem
          ? "ink-CloudOff"
          : (app.localPractice || !app.site.cloud
            ? "ink-Tablet" : (pending ? "ink-CloudUpload" : "ink-CloudCheck")), size: 19
      )
      .foregroundStyle(
        problem ? Palette.bad : (pending ? Palette.accent : Palette.soft)
      )
      .frame(width: 44, height: 44).contentShape(Rectangle())
    }.buttonStyle(.plain).accessibilityLabel(app.syncIssue ?? notes.status)
      .studyPopover(isPresented: $status) {
        VStack(alignment: .leading, spacing: 12) {
          StudyLabel(app.syncIssue ?? app.draftStatus, icon: "ink-ListChecks")
          StudyLabel(!app.site.cloud && !notes.failed && !pending ? "笔迹保存在本机" : notes.status, icon: "ink-FountainPen")
        }.font(.callout).padding(20)
      }
  }

  @ViewBuilder private func pages(size: CGSize, screen: CGSize) -> some View {
    if let material = splitMaterial {
      let sideBySide = screen.width >= 920 && screen.width > screen.height
      let layout = sideBySide ? AnyLayout(HStackLayout(spacing: 0)) : AnyLayout(VStackLayout(spacing: 0))
      layout {
        materialPage(material, screen: screen)
          .frame(width: sideBySide ? (size.width * 0.52).rounded() : nil,
                 height: sideBySide ? nil : (size.height * 0.45).rounded())
        Rectangle().fill(Palette.fieldLine)
          .frame(width: sideBySide ? 1 : nil, height: sideBySide ? nil : 1)
          .accessibilityHidden(true)
        GeometryReader { pane in
          ScrollView {
            sheet(pane.size, layout: QuestionLayout(size: pane.size, format: pen.questionFormat))
          }.id(q.id).accessibilityIdentifier("exam.question")
        }
      }
    } else {
      ScrollView {
        sheet(size, layout: QuestionLayout(size: screen, format: pen.questionFormat))
      }.id(q.id)
    }
  }

  private func materialPage(_ material: String, screen: CGSize) -> some View {
    let outside: (Question) -> Bool = { $0.title != q.title || $0.material != material }
    let start = (exam.questions[..<exam.pos].lastIndex(where: outside) ?? -1) + 1
    let end = exam.questions[exam.pos...].firstIndex(where: outside) ?? exam.questions.count
    return VStack(spacing: 0) {
      HStack {
        Text("阅读材料").font(.subheadline.bold()).foregroundStyle(Palette.accent)
        Spacer()
        if end - start > 1 {
          Text("本篇第 \(exam.pos - start + 1) 题，共 \(end - start) 题")
            .font(.footnote.monospacedDigit()).foregroundStyle(Palette.soft)
        }
      }.padding(.horizontal, 18).padding(.vertical, 8).background(Palette.accent.opacity(0.05))
      ScrollView {
        Reading(html: material, size: QuestionLayout(size: screen, format: pen.questionFormat).bodySize) {
          if exam.usesClock { loadedMaterial = material }
        }
        .padding(.vertical, 10)
        .writingSurface(choose: nil, navigation: nil, materialOnly: true)
        .padding(.horizontal, 18)
      }
      .id(material)
      .accessibilityIdentifier("exam.material")
    }
  }

  func sheet(_ size: CGSize, layout: QuestionLayout) -> some View {
    let wide = layout.columnWidth < size.width
    let margin: CGFloat = size.width > 720 ? 32 : 18
    let tail: CGFloat = wide ? 100 : 320
    let lastY = notes.pageExtent * size.width
    return VStack(alignment: .leading, spacing: 0) {
      questionContent(layout).padding(.horizontal, margin).padding(.top, 20)
        .frame(width: layout.columnWidth, alignment: .leading)
      if !wide { Color.clear.frame(height: tail).inkAnchor("paper") }

    }
    .frame(width: size.width, alignment: .topLeading)
    .frame(minHeight: max(size.height + tail, lastY + 80), alignment: .topLeading)
    .overlay {
      if wide {
        HStack(spacing: 0) {
          Color.clear.frame(width: layout.columnWidth)
          Color.clear.inkAnchor("paper")
        }.allowsHitTesting(false)
      }
    }
    .writingSurface(choose: canChoose ? chooseOption : nil, navigation: navigation)
    .background(SheetBackground(style: pen.paper))
  }
  private var navigation: QuestionNavigation? {
    guard !notes.readOnly, !app.busy, app.clockRunning, !showGrid, !askSubmit,
      !showConflict, !answerConflict, !status else { return nil }
    return QuestionNavigation(position: exam.pos, count: exam.questions.count) { step in
      guard app.exam?.question.id == q.id else { return false }
      let target = exam.pos + step
      app.move(target)
      return app.exam?.pos == target
    }
  }
  func questionContent(_ layout: QuestionLayout) -> some View {
    VStack(alignment: .leading, spacing: max(15, layout.bodySize - 2)) {
      if splitMaterial == nil, let material = q.material, !material.isEmpty {
        DisclosureGroup("阅读材料", isExpanded: $showMaterial) {
          Reading(html: material, size: layout.bodySize) { loaded("material") }.padding(.vertical, 10).inkAnchor("material")
        }.font(.system(size: layout.stemSize)).padding(14).background(
          Palette.accent.opacity(0.035), in: RoundedRectangle(cornerRadius: 11))
      }
      Reading(html: q.stem, size: layout.stemSize) { loaded("stem") }.padding(.vertical, 8).inkAnchor("stem")
      if q.essay {
        Text("我的作答").font(.system(size: layout.stemSize, weight: .semibold))
        if notes.readOnly || exam.finished || q.answer != nil {
          Text(exam.answers[q.id] ?? "未作答").font(.system(size: layout.stemSize)).textSelection(.enabled)
        } else {
          TextEditor(text: Binding(get: { app.essayText }, set: app.editEssay)).disabled(
            app.isConfirming(q.id) || app.syncConflict?.number == exam.pos + 1 || app.busy
          )
          .scrollContentBackground(.hidden).font(.system(size: layout.stemSize)).frame(minHeight: 220).padding(8)
          .notebookEntry().accessibilityLabel("我的作答")
          Text("\(app.essayText.count) 字   \(app.draftStatus)").font(.footnote).foregroundStyle(
            Palette.soft)
        }
      } else {
        VStack(spacing: (layout.bodySize * 0.66).rounded()) {
          ForEach(q.options.indices, id: \.self) { index in
            option(index, size: layout.bodySize)
          }
        }.inkAnchor("options")
      }
      if exam.finished || q.answer != nil {
        Explanation(question: q, choice: exam.answers[q.id] ?? "", size: layout.bodySize)
      }
    }.frame(maxWidth: .infinity, alignment: .leading)
  }

  private var canChoose: Bool {
    !notes.readOnly && !q.essay && !exam.finished && q.answer == nil && !app.busy && !app.isConfirming(q.id)
      && app.syncConflict?.number != exam.pos + 1 && left != 0 && !(pen.finger && pen.enabled)
  }
  private func chooseOption(_ letter: String) {
    guard canChoose, app.exam?.question.id == q.id else { return }
    app.choose(letter)
  }

  @ViewBuilder func option(_ i: Int, size: CGFloat) -> some View {
    let letter = String(UnicodeScalar(65 + i) ?? "?")
    let selected = (exam.answers[q.id] ?? "").contains(letter)
    let yes = q.answer?.contains(letter) == true
    let answered = exam.finished || q.answer != nil
    let color = yes ? Palette.good : (answered && selected ? Palette.bad : Palette.accent)
    let row = HStack(alignment: .center, spacing: 13) {
      Text(letter).font(.system(size: size, weight: .semibold)).frame(width: size * 2, height: size * 2)
        .foregroundStyle(selected || yes ? Color.white : Palette.soft)
        .background(selected || yes ? color : Palette.ground, in: RoundedRectangle(cornerRadius: 8))
      Reading(html: q.options[i], size: size) { loaded(String(i)) }.allowsHitTesting(false)
      if yes || (answered && selected) {
        StudyIcon(yes ? "ink-Check" : "ink-X").foregroundStyle(color)
      }
    }.padding(.horizontal, 14).padding(.vertical, 12).frame(
      maxWidth: .infinity, minHeight: 56, alignment: .leading
    )
    .background(
      (selected || yes) ? color.opacity(0.065) : .clear, in: RoundedRectangle(cornerRadius: 11)
    )
    .overlay(
      RoundedRectangle(cornerRadius: 11).strokeBorder(
        (selected || yes) ? color : Palette.fieldLine, lineWidth: 1.4)
    )
    .contentShape(Rectangle())
    #if os(iOS)
      // Standard SwiftUI buttons can activate on Pencil-down. Only the sheet's
      // direct-touch recognizer selects rows. Keep VoiceOver activation explicit.
      row.inkAnchor("option-" + letter)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(letter + "、" + q.options[i].plain)
        .accessibilityIdentifier("answer.option." + letter)
        .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
        .accessibilityAction { chooseOption(letter) }
        .disabled(!canChoose)
    #else
      Button {
        chooseOption(letter)
      } label: {
        row
      }
      .buttonStyle(.plain).disabled(!canChoose).inkAnchor("option-" + letter)
    #endif
  }

}

struct SheetBackground: View {
  let style: SheetStyle
  var body: some View {
    Canvas { context, size in
      guard style != .plain else { return }
      var path = Path()
      if style == .dots {
        for y in stride(from: CGFloat(12), to: size.height, by: 24) {
          for x in stride(from: CGFloat(12), to: size.width, by: 24) {
            path.addEllipse(in: CGRect(x: x, y: y, width: 1.5, height: 1.5))
          }
        }
        context.fill(path, with: .color(Palette.binding.opacity(0.18)))
      } else {
        let step: CGFloat = style == .grid ? 25 : 32
        for y in stride(from: step, to: size.height, by: step) {
          path.move(to: CGPoint(x: 0, y: y))
          path.addLine(to: CGPoint(x: size.width, y: y))
        }
        if style == .grid {
          for x in stride(from: step, to: size.width, by: step) {
            path.move(to: CGPoint(x: x, y: 0))
            path.addLine(to: CGPoint(x: x, y: size.height))
          }
        }
        context.stroke(path, with: .color(Palette.binding.opacity(0.22)), lineWidth: 0.65)
      }
    }.allowsHitTesting(false).accessibilityHidden(true)
  }
}

private enum ToolPalette {
  static let bar = Palette.paper
  static let panel = Palette.paper
  static let blue = Palette.accent
  static let muted = Palette.soft

  static func colorName(_ value: String) -> String {
    switch value {
    case "#215CE8": "蓝色"
    case "#17253E": "深蓝色"
    case "#DC3C4A": "红色"
    case "#169975": "绿色"
    case "#874FCC": "紫色"
    case "#F18339": "橙色"
    case "#FFD440": "黄色"
    case "#7EDDB1": "薄荷绿"
    case "#F99AB7": "粉色"
    case "#72C7FA": "天蓝色"
    case "#B59AF7": "淡紫色"
    case "#FF9956": "珊瑚色"
    case "#000000": "黑色"
    case "#FFFFFF": "白色"
    case "#4FE871": "荧光绿"
    case "#F434CF": "荧光粉"
    case "#19D2C3": "青绿色"
    case "#828891": "灰色"
    default: "色值 \(value)"
    }
  }

  static func symbol(_ nib: Nib) -> String {
    switch nib {
    case .fountainPen: "ink-FountainPen"
    case .monoline: "ink-Ballpoint"
    case .brush: "ink-Brush"
    case .pen: "ink-PencilLine"
    case .pencil: "ink-Pencil"
    case .marker: "ink-Highlighter"
    case .underline: "ink-Underline"
    case .crayon: "ink-Crayon"
    }
  }
}

extension View {
  fileprivate func toolPanel() -> some View {
    self.foregroundStyle(Palette.ink).tint(ToolPalette.blue)
      .background(ToolPalette.panel)
  }
}

struct BrushShelf: View {
  @EnvironmentObject var pen: PenSettings
  @EnvironmentObject var notes: Notebook
  let available: CGFloat
  @State private var menu: Instrument?
  @State private var paperMenu = false
  @State private var colorMenu = false
  @State private var sizeMenu: Int?
  private var erasing: Bool { pen.enabled && pen.instrument == .eraser }
  private var swatches: [String] {
    // Keep the three tools, widths and undo controls on screen in Split View.
    let reserved: CGFloat = pen.finger ? 568 : 524
    let limit = max(1, Int((available - reserved) / 44))
    var visible = Array(pen.colors.prefix(limit))
    if !visible.contains(pen.color), !visible.isEmpty { visible[visible.count - 1] = pen.color }
    return visible
  }

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 0) {
        if pen.finger {
          icon("浏览与点选", "ink-Hand", selected: !pen.enabled) { pen.enabled.toggle() }
            .accessibilityHint(pen.enabled ? "暂停手写，可滚动、点选和左右滑动切题" : "恢复刚才的书写工具")
        }
        instrument(.pen, symbol: "ink-Ballpoint")
        instrument(.eraser, symbol: erasing ? "ink-EraserFilled" : "ink-Eraser")
        instrument(.marker, symbol: "ink-Highlighter")
        separator
        if erasing {
          eraserSizes
          if pen.highlighterOnly {
            StudyLabel("仅荧光笔", icon: "ink-Highlighter").font(.footnote)
              .foregroundStyle(ToolPalette.blue).fixedSize().padding(.horizontal, 8)
          }
        } else {
          widths
          separator
          HStack(spacing: 0) {
            ForEach(swatches, id: \.self) { value in
              let selected = value == pen.color
              Button {
                pen.resumePen()
                if selected { colorMenu = true } else { pen.color = value }
              } label: {
                ColorDot(value: value, selected: selected).frame(width: 44, height: 44)
                  .contentShape(Rectangle())
              }
              .accessibilityLabel(ToolPalette.colorName(value))
              .accessibilityHint(selected ? "轻点以自选颜色" : "设为笔迹颜色")
              .accessibilityAddTraits(selected ? .isSelected : [])
            }
          }.studyPopover(isPresented: $colorMenu, panel: ToolPalette.panel) {
            BrushColors().environmentObject(pen).padding(16).frame(width: 348).toolPanel()
          }
        }
        Spacer(minLength: 4)
        separator
        historyButton("撤销", symbol: "arrow.uturn.backward", enabled: notes.canUndo) { notes.undo() }
          .accessibilityIdentifier("ink.undo").accessibilityHint("也可在答题纸上双指双击")
        historyButton("重做", symbol: "arrow.uturn.forward", enabled: notes.canRedo) { notes.redo() }
          .accessibilityIdentifier("ink.redo").accessibilityHint("也可在答题纸上三指双击")
        historyButton("清空本题笔迹", symbol: "trash", enabled: !notes.strokes.isEmpty) { notes.change([]) }
          .accessibilityIdentifier("ink.clear").accessibilityHint("清空后可点撤销恢复，答案不变")
        icon("纸张与手势", "ink-NotebookPen", selected: paperMenu) { paperMenu.toggle() }
          .studyPopover(isPresented: $paperMenu, panel: ToolPalette.panel) {
            PaperOptions().environmentObject(pen).toolPanel()
          }
      }
      .padding(.horizontal, available > 910 ? 18 : 8)
      .frame(minWidth: available, minHeight: 50)
    }
    .frame(height: 50).background(ToolPalette.bar).buttonStyle(.plain)
    .onStudyChange(of: pen.instrument) { _ in
      menu = nil
      sizeMenu = nil
      colorMenu = false
    }
  }

  private var separator: some View {
    Rectangle().fill(Palette.line).frame(width: 1, height: 28).padding(.horizontal, 7)
  }
  private func historyButton(_ label: String, symbol: String, enabled: Bool, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      Image(systemName: symbol).font(.system(size: 19)).foregroundStyle(Palette.ink)
        .frame(width: 44, height: 44).contentShape(Rectangle())
    }
    .accessibilityLabel(label).help(label).disabled(!enabled)
  }
  private func icon(
    _ label: String, _ symbol: String, selected: Bool = false,
    action: @escaping () -> Void
  ) -> some View {
    Button(action: action) {
      StudyIcon(symbol, size: 21)
        .foregroundStyle(selected ? ToolPalette.blue : Palette.ink)
        .frame(width: 40, height: 40)
        .background(selected ? Palette.wash : .clear, in: RoundedRectangle(cornerRadius: 9))
        .frame(width: 44, height: 44).contentShape(Rectangle())
    }
    .accessibilityLabel(label).accessibilityAddTraits(selected ? .isSelected : []).help(label)
  }

  private func instrument(_ tool: Instrument, symbol: String) -> some View {
    let selected = pen.enabled && pen.instrument == tool
    return icon(tool.rawValue, symbol, selected: selected) {
      if selected { menu = tool } else { pen.select(tool) }
    }
    .accessibilityHint(selected ? "再次轻点以调整设置" : "轻点选用，再次轻点以调整设置")
    .overlay(alignment: .bottom) {
      if selected {
        Capsule().fill(tool == .eraser ? ToolPalette.blue : Color(hex: pen.color))
          .frame(width: 23, height: 2.5).padding(.bottom, 3).allowsHitTesting(false)
      }
    }
    // Each tool owns its own presentation anchor, including after a Pencil double tap.
    .studyPopover(
      isPresented: Binding(
        get: { menu == tool },
        set: { if !$0 && menu == tool { menu = nil } }), panel: ToolPalette.panel
    ) {
      BrushOptions().environmentObject(pen).environmentObject(notes).toolPanel()
    }
  }

  private var widths: some View {
    ForEach(0..<3, id: \.self) { index in
      let width = pen.widths[index]
      Button {
        pen.resumePen()
        if pen.slot == index { sizeMenu = index } else { pen.slot = index }
      } label: {
        ZStack {
          if pen.slot == index {
            RoundedRectangle(cornerRadius: 8).fill(Palette.wash).frame(
              width: 38, height: 38)
          }
          if pen.marking && pen.nib.thick {
            Circle().fill(pen.slot == index ? Palette.accent : Palette.ink).frame(
              width: min(32, width), height: min(32, width))
          } else {
            Capsule().fill(pen.slot == index ? Palette.accent : Palette.ink).frame(
              width: 21, height: max(1, width))
          }
        }.frame(width: 44, height: 44).contentShape(Rectangle())
      }
      .accessibilityLabel("粗细 \(String(format: "%.1f", width)) 点")
      .accessibilityAddTraits(pen.slot == index ? .isSelected : [])
      .studyPopover(
        isPresented: Binding(
          get: { sizeMenu == index },
          set: { if !$0 && sizeMenu == index { sizeMenu = nil } }), panel: ToolPalette.panel
      ) {
        BrushSlider("粗细", value: $pen.thickness, range: pen.nib.range, step: 0.1)
          .padding(18).frame(width: 285).toolPanel()
      }
    }
  }

  private var eraserSizes: some View {
    ForEach(pen.eraserSizes.indices, id: \.self) { i in
      let size = pen.eraserSizes[i]
      Button {
        pen.eraserSlot = i
      } label: {
        EraserDisc(diameter: min(40, size), selected: pen.eraserSlot == i)
          .frame(width: 52, height: 44).contentShape(Rectangle())
      }
      .accessibilityLabel("橡皮擦直径 \(Int(size)) 点")
      .accessibilityAddTraits(pen.eraserSlot == i ? .isSelected : [])
    }
  }
}

private struct EraserDisc: View {
  let diameter: CGFloat
  let selected: Bool
  var body: some View {
    Canvas { context, size in
      let edge = 3
      for y in stride(from: 0, to: Int(size.height), by: edge) {
        for x in stride(from: 0, to: Int(size.width), by: edge)
        where ((x + y) / edge).isMultiple(of: 2) {
          context.fill(
            Path(CGRect(x: x, y: y, width: edge, height: edge)), with: .color(.gray.opacity(0.24)))
        }
      }
    }
    .frame(width: diameter, height: diameter).background(.white).clipShape(Circle())
    .overlay(
      Circle().strokeBorder(
        selected ? ToolPalette.blue : Palette.soft.opacity(0.5), lineWidth: selected ? 3 : 1))
  }
}

private struct ColorDot: View {
  let value: String
  let selected: Bool
  var body: some View {
    let color = Color(hex: value)
    Circle().fill(color).frame(width: 22, height: 22)
      .overlay(Circle().strokeBorder(Palette.ink.opacity(0.45), lineWidth: 0.8))
      .overlay {
        if selected {
          let c = color.brushRGB
          let light = 0.3 * c.red + 0.59 * c.green + 0.11 * c.blue > 0.58
          StudyIcon("ink-ChevronDown", size: 9)
            .foregroundStyle(light ? Color.black : Color.white)
        }
      }
      .padding(3)
      .overlay(Circle().strokeBorder(selected ? Palette.accent : .clear, lineWidth: 1.8))
  }
}

private struct BrushColors: View {
  @EnvironmentObject var pen: PenSettings
  private var customColor: Binding<Color> {
    Binding(
      get: { Color(hex: pen.color) },
      set: { value in
        let c = value.brushRGB
        func byte(_ x: Float) -> Int { Int((min(1, max(0, x)) * 255).rounded()) }
        pen.color = String(format: "#%02X%02X%02X", byte(c.red), byte(c.green), byte(c.blue))
      })
  }
  var body: some View {
    VStack(spacing: 8) {
      HStack(spacing: 0) {
        ForEach(pen.colors, id: \.self) { value in
          Button {
            pen.color = value
          } label: {
            ColorDot(value: value, selected: value == pen.color).frame(maxWidth: .infinity)
              .frame(height: 40).contentShape(Rectangle())
          }.accessibilityLabel(ToolPalette.colorName(value))
        }
      }.buttonStyle(.plain)
      ColorPicker("自选颜色", selection: customColor, supportsOpacity: false)
    }
  }
}

private struct BrushSlider: View {
  let title: String
  @Binding var value: Double
  let range: ClosedRange<Double>
  let step: Double
  init(
    _ title: String, value: Binding<Double>, range: ClosedRange<Double> = 0...1, step: Double = 0.01
  ) {
    self.title = title
    self._value = value
    self.range = range
    self.step = step
  }
  private var label: String {
    if range == 0...1 { return "\(Int((value * 100).rounded()))%" }
    if range.upperBound < 1 { return String(format: "%.2f 秒", value) }
    return String(format: "%.1f pt", value)
  }
  var body: some View {
    VStack(spacing: 4) {
      HStack {
        Text(title)
        Spacer()
        Text(label).monospacedDigit().foregroundStyle(ToolPalette.muted)
      }.font(.system(size: 14, weight: .medium))
      Slider(value: $value, in: range, step: step).accessibilityLabel(title).accessibilityValue(
        label)
    }.frame(minHeight: 58)
  }
}

private struct PaperOptions: View {
  @EnvironmentObject var pen: PenSettings
  var body: some View {
    ViewThatFits(in: .vertical) {
      settings.fixedSize(horizontal: false, vertical: true)
      ScrollView { settings }
    }.frame(width: 348).toggleStyle(.switch).font(.system(size: 16))
  }

  private var settings: some View {
    VStack(alignment: .leading, spacing: 14) {
      Text("纸张与手势").font(.headline)
      HStack(spacing: 16) {
        Text("应用外观").fixedSize()
        AppearancePicker()
      }
      Divider()
      HStack {
        Text("题目排版")
        Spacer()
        IndexTabs(title: "题目排版", selection: $pen.questionFormat, choices: QuestionFormat.allCases, label: { $0.rawValue })
      }
      Text("切换排版会重新换行。查看旧笔迹时可选「原版」。")
        .font(.footnote).foregroundStyle(ToolPalette.muted)
      HStack {
        Text("纸张纹理")
        Spacer()
        IndexTabs(title: "纸张纹理", selection: $pen.paper, choices: SheetStyle.allCases, label: { $0.rawValue })
      }
      VStack(alignment: .leading, spacing: 8) {
        Text("纸张颜色")
        HStack(spacing: 8) {
          ForEach(SheetColor.allCases, id: \.self) { tone in
            let selected = tone == pen.paperColor
            let shape = RoundedRectangle(cornerRadius: 8, style: .continuous)
            Button { pen.paperColor = tone } label: {
              VStack(spacing: 5) {
                shape.fill(tone.color).frame(height: 38)
                  .overlay { shape.strokeBorder(selected ? Palette.accent : Palette.fieldLine, lineWidth: selected ? 2 : 1) }
                  .overlay {
                    if selected { StudyIcon("ink-Check", size: 20).foregroundStyle(Palette.accent) }
                  }
                  .environment(\.colorScheme, .light)
                Text(tone.rawValue).font(.footnote.weight(selected ? .bold : .regular))
                  .foregroundStyle(selected ? Palette.accent : Palette.soft)
              }.contentShape(Rectangle())
            }.buttonStyle(.plain).accessibilityLabel(tone.rawValue)
              .accessibilityAddTraits(selected ? .isSelected : [])
          }
        }
      }
      Divider()
      LabeledContent("单指左滑 / 右滑", value: "下一题 / 上一题")
      Text("看到提示后继续滑动即可切题，提前松手可取消。")
        .font(.footnote).foregroundStyle(ToolPalette.muted)
      LabeledContent("双指双击", value: "撤销笔迹")
      LabeledContent("三指双击", value: "重做笔迹")
      Text("手势被系统占用时，可点工具栏的撤销或重做。点垃圾桶可清空本题笔迹，也可撤销。")
        .font(.footnote).foregroundStyle(ToolPalette.muted)
      Divider()
      Toggle("轻点两下笔身切换橡皮擦", isOn: $pen.doubleTap)
      Toggle("允许手指书写", isOn: Binding(
        get: { pen.finger },
        set: { enabled in
          pen.finger = enabled
          // Leaving finger browsing must not leave Pencil input silently disabled.
          pen.enabled = true
        }))
      if pen.finger {
        Text("轻点手掌切换到浏览，即可点选、滚动和左右滑动切题。再点一次恢复书写。").font(.footnote).foregroundStyle(ToolPalette.muted)
      }
    }.padding(20)
  }
}

struct BrushOptions: View {
  @EnvironmentObject var pen: PenSettings
  @EnvironmentObject var notes: Notebook
  @Environment(\.dismiss) private var dismiss
  @State private var clear = false
  private var erasing: Bool { pen.instrument == .eraser }

  var body: some View {
    VStack(spacing: 0) {
      Text(erasing ? pen.eraserStyle.rawValue : pen.nib.title)
        .font(.system(size: 17, weight: .semibold))
        .frame(maxWidth: .infinity, minHeight: 48)
        .overlay(alignment: .trailing) {
          Button {
            dismiss()
          } label: {
            StudyIcon("ink-CircleX", size: 20)
              .foregroundStyle(Palette.soft.opacity(0.75)).frame(width: 44, height: 44)
          }.accessibilityLabel("关闭设置")
        }
      ScrollView {
        VStack(alignment: .leading, spacing: 11) {
          if erasing { eraserPanel } else { penPanel }
          Divider()
          Button {
            pen.enabled = false
            dismiss()
          } label: {
            StudyLabel("暂停手写，切到浏览", icon: "ink-Hand")
              .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
              .contentShape(Rectangle())
          }
        }.padding(.horizontal, 18).padding(.bottom, 20)
      }
    }
    .frame(width: 348).frame(idealHeight: 642, maxHeight: 690)
    .font(.system(size: 16)).buttonStyle(.plain).toggleStyle(.switch)
    .foregroundStyle(Palette.ink).tint(ToolPalette.blue)
    .background(ToolPalette.panel)
    .confirmationDialog("清除本题的全部笔迹？", isPresented: $clear, titleVisibility: .visible) {
      Button("清除页面", role: .destructive) {
        notes.change([])
        dismiss()
      }
      Button("取消", role: .cancel) {}
    } message: {
      Text("手写字和荧光笔痕迹都会清除，试题与答案保持不变。可点撤销恢复。")
    }
  }

  @ViewBuilder private var penPanel: some View {
    let brush = pen.brush
    Canvas { context, size in
      let path = Path(InkShape.preview(brush: brush, size: size))
      context.fill(path, with: .color(Color(hex: brush.color)))
    }
    .frame(height: 83).padding(.horizontal, 18)
    .background(pen.paperColor.color, in: RoundedRectangle(cornerRadius: 10))
    .accessibilityHidden(true)
    sectionTitle("笔样式")
    HStack(spacing: 0) {
      ForEach(pen.choices, id: \.self) { nib in
        styleButton(nib.title, symbol: ToolPalette.symbol(nib), selected: nib == pen.nib) {
          pen.nib = nib
        }
      }
    }
    Divider()
    if !pen.marking {
      BrushSlider("笔尖", value: $pen.tip)
      BrushSlider("压力灵敏度", value: $pen.sensitivity)
    }
    BrushSlider("粗细", value: $pen.thickness, range: pen.nib.range, step: 0.1)
    IndexTabs(title: "线型", selection: $pen.pattern, choices: Pattern.allCases, label: { $0.label })
    Divider()
    DisclosureGroup("绘制并对齐") {
      VStack(alignment: .leading, spacing: 12) {
        if pen.marking { Toggle("始终画直线", isOn: $pen.straightMarker) }
        if !pen.marking || !pen.straightMarker {
          Toggle("停笔规整线条和图形", isOn: $pen.snap)
          if pen.snap {
            Text("一笔画完箭头、线条或图形后停住。出现蓝色支点后，按住拖动可缩放、旋转，抬笔保存。")
              .font(.footnote).foregroundStyle(Palette.soft).fixedSize(
                horizontal: false, vertical: true)
            BrushSlider("停顿时长", value: $pen.delay, range: 0.25...0.9, step: 0.05)
          }
        }
      }.padding(.vertical, 10)
    }.frame(minHeight: 36)
    Divider()
    DisclosureGroup {
      BrushColors().padding(.vertical, 8)
    } label: {
      HStack {
        Text("颜色")
        Spacer()
        Circle().fill(Color(hex: pen.color)).frame(width: 20, height: 20)
          .overlay(Circle().strokeBorder(Palette.ink.opacity(0.2)))
      }
    }.frame(minHeight: 36)
  }

  @ViewBuilder private var eraserPanel: some View {
    EraserPreview(
      style: pen.eraserStyle, diameter: pen.eraserDiameter, onlyMarker: pen.highlighterOnly)
      .environment(\.colorScheme, .light)
      .background(pen.paperColor.color, in: RoundedRectangle(cornerRadius: 10))
    sectionTitle("橡皮擦样式")
    HStack(spacing: 0) {
      ForEach(EraserStyle.allCases, id: \.self) { style in
        styleButton(style.rawValue, symbol: eraserSymbol(style), selected: style == pen.eraserStyle)
        {
          pen.eraserStyle = style
        }
      }
    }
    Text(eraserDetail).font(.system(size: 13)).foregroundStyle(ToolPalette.muted)
    Divider()
    BrushSlider("橡皮擦直径", value: $pen.eraserDiameter, range: 2...96, step: 1)
    Toggle("仅擦除荧光笔痕迹", isOn: $pen.highlighterOnly).frame(minHeight: 36)
    Divider()
    Button {
      clear = true
    } label: {
      Text("清除页面").foregroundStyle(Palette.bad)
        .frame(maxWidth: .infinity, minHeight: 40, alignment: .leading).contentShape(Rectangle())
    }.disabled(notes.strokes.isEmpty).opacity(notes.strokes.isEmpty ? 0.42 : 1)
    Divider()
    Toggle("自动取消选择", isOn: $pen.autoReturn).frame(minHeight: 36)
    Text("擦完抬笔后，自动切回刚才使用的笔。").font(.system(size: 13)).foregroundStyle(ToolPalette.muted)
  }

  private func sectionTitle(_ text: String) -> some View {
    Text(text).font(.system(size: 13, weight: .medium)).foregroundStyle(ToolPalette.muted)
  }
  private func styleButton(
    _ title: String, symbol: String, selected: Bool,
    action: @escaping () -> Void
  ) -> some View {
    Button(action: action) {
      VStack(spacing: 7) {
        StudyIcon(symbol, size: 23).frame(height: 28)
        Text(title).font(.system(size: 12, weight: .medium)).lineLimit(1).minimumScaleFactor(0.8)
      }.foregroundStyle(selected ? ToolPalette.blue : Palette.ink)
        .frame(maxWidth: .infinity, minHeight: 59).contentShape(Rectangle())
    }.accessibilityAddTraits(selected ? .isSelected : [])
  }
  private func eraserSymbol(_ style: EraserStyle) -> String {
    switch style {
    case .precision: "ink-Eraser"
    case .standard: "ink-EraserFilled"
    case .stroke: "ink-StrokeEraser"
    }
  }
  private var eraserDetail: String {
    switch pen.eraserStyle {
    case .precision: "只擦圆圈扫过的部分，保留细节。"
    case .standard: "沿碰到的线擦掉一段，保留两端的笔形。"
    case .stroke: "碰到笔画的任意位置，擦掉整笔。"
    }
  }
}

// Render the actual removed section in red, with the real surviving pieces
// drawn on top. The example and the writing surface share the same geometry.
struct EraserExample {
  static let size = CGSize(width: 136, height: 102)
  static let layout = PaperLayout(size: size, blocks: ["stem": CGRect(origin: .zero, size: size)])
  static let cursor = CGPoint(x: 57, y: 34)
  static func strokes(onlyMarker: Bool) -> [Stroke] {
    func line(_ id: String, _ points: [CGPoint], marker: Bool = false) -> Stroke {
      Stroke(
        id: id, tool: marker ? "marker" : "monoline", color: marker ? "#F434CF" : "#17253E",
        width: marker ? 22 : 4.6, area: "stem",
        points: points.map { [$0.x / size.width, $0.y / size.height, 0.5] })
    }
    // One continuous stroke for both legs, plus a separate crossbar.
    let left = (0...32).map { i -> CGPoint in
      let t = Double(i) / 32
      return CGPoint(x: 15 + 34 * t, y: 85 - 74 * t - 4 * sin(t * .pi))
    }
    let right = (1...32).map { i -> CGPoint in
      let t = Double(i) / 32
      return CGPoint(x: 49 + 23 * t + 2 * sin(t * .pi), y: 11 + 74 * t)
    }
    let bowl = (0...40).map { i -> CGPoint in
      let t = Double(i) / 40
      let a = -0.5 - 5.6 * t
      return CGPoint(x: 99 + 17 * cos(a) - 4 * sin(a), y: 65 + 17 * sin(a))
    }
    var example = [
      line("legs", left + right),
      line("crossbar", [CGPoint(x: 28, y: 55), CGPoint(x: 66, y: 55)]),
      line("bowl", bowl),
      line(
        "tail",
        [
          CGPoint(x: 113, y: 54), CGPoint(x: 113, y: 78), CGPoint(x: 120, y: 84),
          CGPoint(x: 126, y: 82),
        ]),
    ]
    if onlyMarker {
      example.insert(
        line("mark", [CGPoint(x: 12, y: 34), CGPoint(x: 124, y: 34)], marker: true), at: 0)
    }
    return example
  }
  static func remaining(_ lines: [Stroke], style: EraserStyle, diameter: Double, onlyMarker: Bool)
    -> [Stroke]
  {
    InkEraser.erase(
      lines, layout: layout, path: [cursor], diameter: diameter, style: style,
      highlighterOnly: onlyMarker)
  }
}
struct EraserPreview: View {
  let style: EraserStyle
  let diameter: Double
  let onlyMarker: Bool
  var body: some View {
    Canvas { context, size in
      let cursor = EraserExample.cursor
      let s = EraserExample.size
      let scale = min(1, size.height / (diameter + 8), size.height / s.height)
      context.translateBy(
        x: (size.width - s.width * scale) / 2, y: (size.height - s.height * scale) / 2)
      context.scaleBy(x: scale, y: scale)
      let lines = EraserExample.strokes(onlyMarker: onlyMarker)
      let kept = EraserExample.remaining(
        lines, style: style, diameter: diameter, onlyMarker: onlyMarker)
      func shape(_ line: Stroke) -> Path {
        let points = StrokeConversion.points(line, rect: EraserExample.layout.bounds)
        return Path(InkShape.path(points, brush: Brush(line)))
      }
      for line in lines where !onlyMarker || line.tool == "marker" {
        context.fill(shape(line), with: .color(Color(hex: "#FF3A3A")))
      }
      for line in kept {
        context.fill(shape(line), with: .color(Color(hex: line.color)))
      }
      let ring = Path(
        ellipseIn: CGRect(
          x: cursor.x - diameter / 2, y: cursor.y - diameter / 2, width: diameter, height: diameter)
      )
      context.fill(ring, with: .color(Palette.soft.opacity(0.14)))
      context.stroke(ring, with: .color(Palette.soft.opacity(0.65)), lineWidth: 1)
    }.frame(height: 108).accessibilityHidden(true)
  }
}

struct Explanation: View {
  let question: Question
  let choice: String
  var size: CGFloat = 16
  @State private var expanded = true
  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      Divider()
      if !question.essay {
        HStack {
          Text("参考答案  " + (question.answer ?? "—")).foregroundStyle(Palette.good)
          Text("你的答案  " + (choice.isEmpty ? "未答" : choice)).foregroundStyle(Palette.soft)
        }.font(size > 16 ? .system(size: size, weight: .semibold) : .headline)
      }
      if let guide = question.guide {
        DisclosureGroup("白话解析", isExpanded: $expanded) {
          VStack(alignment: .leading, spacing: 10) {
            ForEach(Array((guide.steps ?? []).enumerated()), id: \.offset) { i, step in
              Text("\(i+1).  ") + Text(markedText(step, focus: guide.focus?.steps.indices.contains(i) == true ? guide.focus?.steps[i] : nil))
            }
            if let evidence = guide.evidence { Reading(html: evidence, size: size, focus: guide.focus?.evidence) }
            if let mistake = guide.mistake {
              (Text("你选的 \(choice) 项  ") + Text(markedText(mistake, focus: guide.focus?.mistake))).foregroundStyle(Palette.bad)
            }
            if guide.conditional {
              Text("如果是猫，就一定是动物。把它写成“猫 → 动物”。").bold()
              Text("肯前　是猫，所以是动物。\n否后　如果不是动物，那也不可能是猫。\n肯后　是动物，不一定是猫，也可能是狗。\n否前　不是猫，可能是狗，也可能是石头。")
            }
            ForEach(guide.terms.indices, id: \.self) { i in
              Text(guide.terms[i].joined(separator: "　"))
            }
          }.font(size > 16 ? .system(size: size) : .body).lineSpacing(max(7, size * 0.4)).padding(.top, 9).frame(
            maxWidth: .infinity, alignment: .leading)
        }.font(size > 16 ? .system(size: size) : .body).padding(15).background(
          Palette.accent.opacity(0.065), in: RoundedRectangle(cornerRadius: 12))
      }
      if question.essay, let reference = question.answer, !reference.isEmpty {
        Reading(html: reference, size: size, focus: question.focus?.reference)
      }
      if let analysis = question.analysis, !analysis.isEmpty {
        Reading(html: analysis, size: size, focus: question.focus?.analysis)
      } else {
        StationeryState("该题暂无参考解析。", compact: true)
      }
    }.padding(.vertical, 8).inkAnchor("analysis")
  }
}
struct AnswerSheet: View {
  @EnvironmentObject var app: Study
  @Environment(\.dismiss) private var dismiss
  let exam: Exam
  var body: some View {
    NavigationStack {
      ScrollView {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 48))], spacing: 12) {
          ForEach(exam.questions.indices, id: \.self) { i in
            let q = exam.questions[i]
            let value = exam.answers[q.id] ?? ""
            let color =
              value.isEmpty
              ? Palette.ground
              : (q.answer == nil || q.essay
                ? Palette.wash
                : (q.answer == value ? Palette.good.opacity(0.13) : Palette.bad.opacity(0.12)))
            Button {
              app.move(i)
              dismiss()
            } label: {
              Text("\(i+1)").frame(maxWidth: .infinity, minHeight: 48).background(
                color, in: RoundedRectangle(cornerRadius: 9)
              )
              .overlay(
                RoundedRectangle(cornerRadius: 9).strokeBorder(
                  i == exam.pos ? Palette.accent : .clear)
              )
              .overlay(alignment: .topTrailing) {
                if exam.marks[q.id] == true {
                  StudyIcon("ink-FlagFilled", size: 12).foregroundStyle(.orange)
                }
              }
            }.buttonStyle(.plain)
          }
        }.padding()
      }.navigationTitle("答题卡 · 已答 \(exam.answered)/\(exam.questions.count)")
        .toolbar { Button("完成") { dismiss() } }
    }.frame(minWidth: 300, minHeight: 420)
  }
}
