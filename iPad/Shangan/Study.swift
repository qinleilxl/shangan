import CryptoKit
import SwiftUI

// Keep the write queue testable without a real signed-in browser.
@MainActor protocol StudyRequests: AnyObject {
  func request<T: Decodable>(_ path: String, body: [String: Any]?) async throws -> T
}
extension Site: StudyRequests {}

struct AnswerConflict {
  let number: Int
  let local, remote: String
  let canKeepLocal: Bool
  fileprivate let question: Question
}

// A queued edit always refers to the original question, even if the reader has moved.
// The base is the answer preceding this edit, including earlier unacknowledged edits.
private struct AnswerEdit: Codable {
  let id, question: String
  let pos: Int
  let base: String
  var choice: String?
  var mark: Bool?
  var lock: Bool
  var cursorOnly: Bool { choice == nil && mark == nil && !lock }

  init(_ exam: Exam, choice: String? = nil, mark: Bool? = nil, lock: Bool = false) {
    id = exam.id
    question = exam.question.id
    pos = exam.pos
    base = choice != nil || mark != nil || lock ? (exam.answers[question] ?? "") : ""
    self.choice = choice
    self.mark = mark
    self.lock = lock
  }
  var body: [String: Any] {
    var value: [String: Any] = ["id": id, "pos": pos]
    if choice != nil || lock { value["base"] = base }
    if let choice { value["choice"] = choice }
    if let mark { value["mark"] = mark }
    if lock { value["lock"] = true }
    return value
  }
}

@MainActor final class Study: ObservableObject {
  enum ClockState: Equatable {
    case waiting, starting, running, failed(String)
  }
  let site: Site
  private(set) var reads = LibraryReads()
  private var homeRequest: Task<Void, Error>?
  private var homeRevision = 0
  private var deferredRefresh: Task<Void, Never>?
  @Published var home: Home? {
    didSet {
      if oldValue?.wrong != home?.wrong { reads.invalidate("saved/wrong") }
      if oldValue?.stars != home?.stars { reads.invalidate("saved/stars") }
      if let now = home?.serverNow { homeOffset = now - Date().timeIntervalSince1970 * 1000 }
    }
  }
  private(set) var homeOffset: Double = 0
  @Published var papers: [Paper] = []
  @Published private(set) var methodCatalogue: [MethodLesson]?
  private var methodsUpdatedAt = Date.distantPast
  private var methodsRequest: Task<[MethodLesson], Error>?
  // When resuming from Home, restore the lesson behind the full-screen workspace.
  @Published var methodToOpen: String?
  @Published var exam: Exam?
  var methodBackTitle: String? {
    guard exam?.isMethodPractice == true else { return nil }
    return route == .history ? "返回学习记录" : "返回解题方法"
  }
  @Published var inkReview: InkReviewRequest?
  func showInkHistory(_ question: String, attempt: String? = nil) {
    guard !busy, !localPractice else { return }
    perform("正在读取历史笔迹…") { [self] in
      if let attempt, let book = notes[attempt + "/" + question], book.hasUnsavedInk {
        // Finish a pending stroke or clear before checking which versions exist.
        await book.save()
        guard !book.hasUnsavedInk else {
          throw CloudError(status: 409, message: "本题笔迹尚未保存，请先同步后重试。")
        }
      }
      let page = try await historyPage(question, attempt: attempt, allowFallback: true)
      inkReview = InkReviewRequest(page: page, fromWorkspace: attempt != nil)
    }
  }
  func historyPage(_ question: String, attempt: String?, allowFallback: Bool = false) async throws -> Exam {
    let invalid = CloudError(status: 0, message: "未找到原答卷，请刷新后重试。")
    func fetch(_ id: String?) async throws -> Exam {
      var params = ["question": question]
      if let id { params["attempt"] = id }
      let path = Service.path(id == nil ? "/api/wrong-review" : "/api/ink-history", params)
      let page: Exam = try await api.request(path, body: nil)
      guard page.mode == "inkHistory", page.questions.count == 1, page.pos == 0,
        page.question.id == question, page.reviewAttempts != nil else { throw invalid }
      return page
    }
    var page = try await fetch(attempt)
    // Older services listed every graded answer, including blank retries.
    // Only those services need the extra reads to check the actual drawings.
    if page.reviewAttempt == nil, let attempts = page.reviewAttempts {
      guard let current = attempts.first(where: { $0.id == page.id }) else { throw invalid }
      var versions: [InkAttempt] = []
      for item in attempts {
        let path = Service.path("/api/ink", ["id": item.id, "question": question])
        let ink: InkSnapshot = try await api.request(path, body: nil)
        if !ink.strokes.isEmpty { versions.append(item) }
      }
      let target = attempt == nil ? versions.first(where: { $0.wrong }) ?? current
        : versions.first(where: { $0.id == attempt }) ?? versions.first
      guard let target else { throw CloudError(status: 400, message: "这道题还没有保存的笔迹。") }
      if target.id != page.id { page = try await fetch(target.id) }
      page.reviewAttempt = target
      page.reviewAttempts = versions
    }
    guard page.reviewAttempt?.id == page.id,
      attempt == nil || (page.reviewAttempts?.contains(where: { $0.id == page.id }) == true
        && (allowFallback || page.id == attempt)) else { throw invalid }
    return page
  }
  @Published var route: Route? = .home {
    didSet {
      if oldValue == .methods, route != .methods, methodToOpen != nil { methodToOpen = nil }
    }
  }
  @Published var error: String?
  @Published private(set) var activity: String?
  var busy: Bool { activity != nil }
  @Published var reporting = false
  @Published var localPractice = false
  @Published var offset: Double = 0
  @Published var favorites = Set<String>()
  @Published var essayText = ""
  @Published private(set) var syncIssue: String?
  @Published private(set) var syncing = false
  @Published private(set) var syncConflict: AnswerConflict?
  @Published private(set) var clockState: ClockState = .waiting
  private var clockID = UUID().uuidString
  private var clockSequence = 0
  private var refreshOnResume = false
  private var nextPulse = Date.distantFuture
  var clockRunning: Bool { exam?.usesClock != true || clockState == .running }
  var draftStatus: String {
    if syncIssue != nil { return "待同步，点按顶部重试" }
    if localPractice || !site.cloud { return syncing ? "正在保存" : "已保存到本机" }
    return syncing ? "正在保存" : "已同步"
  }

  private let api: any StudyRequests
  private let directory: URL
  private var notes: [String: Notebook] = [:]
  private var edits: [AnswerEdit] = []
  private var writer: Task<Void, Never>?
  private var scheduled: Task<Void, Never>?
  private var generation = UUID()
  private var revision = 0
  private var starRequests = Set<String>()
  private var cacheFailed = false

  init(
    site: Site, api: (any StudyRequests)? = nil,
    directory: URL = URL.applicationSupportDirectory.appending(path: "ShanganAnswers")
  ) {
    self.site = site
    self.api = api ?? site
    self.directory = directory
    site.onStudyChange = { [weak self] in self?.studyChanged() }
  }
  func notebook(_ exam: Exam) -> Notebook {
    let identifier = exam.id + "/" + exam.question.id
    if let found = notes[identifier] { return found }
    let book = Notebook(
      site: site, id: exam.id, question: exam.question.id, localOnly: localPractice)
    notes[identifier] = book
    return book
  }
  func perform(_ message: String, _ work: @escaping @MainActor () async throws -> Void) {
    guard !busy else { return }
    activity = message
    Task {
      defer { activity = nil }
      do { try await work() } catch { self.error = error.localizedDescription }
    }
  }
  func refresh() async throws {
    if let homeRequest { return try await homeRequest.value }
    let task = Task {
      defer { if !Task.isCancelled { homeRequest = nil } }
      let catalogue: LibraryResource<[Paper]> = reads.entry("/api/papers")
      while true {
        let stamp = homeRevision
        let h: Home = try await api.request("/api/home", body: nil)
        let latest: [Paper]
        do {
          latest = try await catalogue.read { [api] _ in try await api.request("/api/papers", body: nil) }
        } catch {
          guard let previous = catalogue.value else { throw error }
          latest = previous
        }
        try Task.checkCancellation()
        if stamp != homeRevision { continue }
        home = h
        papers = latest
        if starRequests.isEmpty { favorites = Set(h.stars) }
        break
      }
    }
    homeRequest = task
    try await task.value
  }

  private func studyChanged() {
    homeRevision &+= 1
    deferredRefresh?.cancel()
    guard exam == nil, site.connected, !localPractice else { return }
    deferredRefresh = Task {
      do {
        try await Task.sleep(for: .milliseconds(180))
        guard exam == nil else { return }
        try await refresh()
      } catch { /* Keep the previous snapshot and retry on the next sync. */ }
    }
  }

  func checkLibraryUpdates() async {
    guard site.connected, !localPractice, exam == nil else { return }
    try? await refresh()
  }

  private func session(_ id: String) async throws -> Exam {
    try await api.request(Service.path("/api/session", ["id": id]), body: nil)
  }
  func sync(automatically: Bool = false) {
    guard site.connected, !localPractice, !busy, inkReview == nil else { return }
    guard let e = exam else {
      if automatically, home != nil {
        Task { await checkLibraryUpdates() }
      } else {
        perform("正在读取学习记录…") { [self] in try await refresh() }
      }
      return
    }
    if !edits.isEmpty {
      retrySync()
      return
    }
    // Foreground refresh races with the first tap. Never replace a newer local page.
    let token = generation
    let stamp = revision
    Task {
      do {
        let updated = try await session(e.id)
        guard generation == token, revision == stamp, !busy else { return }
        present(updated)
        await notebook(updated).open()
      } catch {
        if generation == token, revision == stamp, !busy { syncIssue = "更新失败，点按重试" }
      }
    }
  }
  func present(_ next: Exam) {
    guard next.questions.indices.contains(next.pos) else {
      error = "试卷暂时无法打开"
      return
    }
    var current = next
    let saved: [AnswerEdit]
    do {
      saved = localPractice ? [] : try readEdits(for: current)
    } catch {
      // In particular, leave a protected or damaged journal untouched. Starting a new
      // writer for this session would replace the only copy of its unsent answers.
      self.error = "无法恢复本机待同步作答，请检查存储空间后重新打开。"
      return
    }
    if next.id != exam?.id || next.finished { resetClock() }
    resetWrites()
    offset = next.serverNow - Date().timeIntervalSince1970 * 1000
    if !saved.isEmpty { restore(saved, into: &current) }
    exam = current
    reporting = current.finished
    essayText = current.answers[current.question.id] ?? ""
    if !edits.isEmpty { schedule() }
  }
  func resume(_ id: String) {
    perform("正在打开学习记录…") { [self] in
      let next = try await session(id)
      present(next)
      if exam?.id == id, next.isMethodPractice, route != .history {
        methodToOpen = next.method
        route = .methods
      }
    }
  }
  func begin(_ body: [String: Any]) {
    perform((body["mode"] as? String == "mock" || (body["minutes"] as? Int ?? 0) > 0) ? "正在准备试卷…" : "正在准备练习题…") { [self] in
      let next: Exam = try await api.request("/api/start", body: body)
      present(next)
    }
  }
  func abandon(_ id: String) {
    perform("正在移除这次模考…") { [self] in
      let _: [String: Bool] = try await api.request("/api/abandon", body: ["id": id])
      try await refresh()
    }
  }

  // Reading a session never starts it. Only the visible workspace, after its
  // initial question has rendered, can request a clock for this device.
  private func resetClock() {
    clockID = UUID().uuidString
    clockSequence = 0
    clockState = .waiting
    refreshOnResume = false
    nextPulse = .distantFuture
  }
  private func nextClockSequence() -> Int {
    clockSequence += 1
    return clockSequence
  }
  func startClock(id: String, question: String) {
    guard let e = exam, e.id == id, e.question.id == question, e.usesClock,
      clockState != .running, clockState != .starting, !localPractice
    else { return }
    let seq = nextClockSequence()
    let owner = clockID
    clockState = .starting
    Task {
      do {
        // A returning iPad may have a different question/answers from the web.
        // Never replace queued edits with a snapshot from a second device.
        if refreshOnResume && edits.isEmpty {
          let latest = try await session(id)
          guard owner == clockID, seq == clockSequence else { return }
          if edits.isEmpty {
            present(latest)
            guard !latest.finished else { return }
            if latest.question.id != question {
              refreshOnResume = false
              clockState = .waiting
              return
            }
          }
        }
        refreshOnResume = false
        if exam?.timing != .daily, exam?.deadline != nil {
          clockState = .running
        } else {
          try await sendClock("resume", id: id, owner: owner, seq: seq)
        }
        if !edits.isEmpty { schedule() }
      } catch {
        clockFailure(error, owner: owner, seq: seq)
      }
    }
  }
  func tickClock(now: Date) {
    guard let e = exam, e.usesClock, clockState == .running, !busy else { return }
    let expired = e.remaining(now: now, offset: offset) == 0
    guard expired || (e.timing == .daily && now >= nextPulse)
    else { return }
    if expired { clockState = .starting }
    nextPulse = .distantFuture
    let owner = clockID
    let seq = nextClockSequence()
    Task {
      do {
        // An out-of-date screen must never submit another device's paused
        // session. Only the server can decide that a timer has expired.
        if e.timing == .daily {
          try await sendClock("pulse", id: e.id, owner: owner, seq: seq)
        } else {
          let result = try await session(e.id)
          guard owner == clockID, seq == clockSequence else { return }
          present(result)
          if !result.finished { clockState = .running }
        }
      } catch {
        clockFailure(error, owner: owner, seq: seq)
      }
    }
  }
  func hideClock(id: String) {
    guard let e = exam, e.id == id, e.usesClock, clockState != .waiting else { return }
    let owner = clockID
    let seq = nextClockSequence()
    refreshOnResume = true
    clockState = .waiting
    guard e.timing == .daily else { return }
    // Invalidate late resume/pulse replies immediately. A suspended WebKit
    // request may not finish; the server also bounds time at the last pulse.
    Task { try? await sendClock("pause", id: id, owner: owner, seq: seq) }
  }
  private func sendClock(
    _ action: String, id: String, owner: String, seq: Int, leaving: Bool = false
  ) async throws {
    guard owner == clockID, seq == clockSequence else { return }
    let snapshot: ExamClock = try await api.request(
      "/api/clock",
      body: ["id": id, "action": action, "clockId": owner, "seq": seq, "leaving": leaving])
    guard owner == clockID, seq == clockSequence, var e = exam, e.id == id else { return }
    if snapshot.ended != nil {
      let result = try await session(id)
      guard owner == clockID, seq == clockSequence else { return }
      present(result)
      return
    }
    e.deadline = snapshot.deadline
    e.serverNow = snapshot.serverNow
    e.remainingMs = snapshot.remainingMs
    e.elapsedMs = snapshot.elapsedMs
    offset = snapshot.serverNow - Date().timeIntervalSince1970 * 1000
    exam = e
    if action != "pause" {
      guard e.deadline != nil else { throw CloudError(status: 409, message: "模考尚未开始计时") }
      nextPulse = Date().addingTimeInterval(10)
      clockState = .running
    }
  }
  private func clockFailure(_ error: Error, owner: String, seq: Int) {
    guard owner == clockID, seq == clockSequence else { return }
    if returnIfMissing(error) { return }
    refreshOnResume = true
    clockState = .failed(error.localizedDescription)
  }
  @discardableResult private func returnIfMissing(_ error: Error) -> Bool {
    guard let missing = error as? CloudError, [400, 404].contains(missing.status),
      missing.message == "没有这条练习记录"
    else { return false }
    // The other device explicitly abandoned/replaced this exam. Outstanding
    // journals stay on disk; repeating pause or upload can never restore it.
    closeExam()
    route = .history
    self.error = "这份答卷已在其他设备放弃或替换。"
    if site.connected {
      Task { do { try await refresh() } catch { self.error = error.localizedDescription } }
    }
    return true
  }

  // Only outstanding mutations are persisted. No question-bank or identity data is cached.
  private func file(_ id: String) -> URL {
    let key = SHA256.hash(data: Data((Service.origin + "/" + id).utf8)).map {
      String(format: "%02x", $0)
    }.joined()
    return directory.appending(path: key + ".json")
  }
  private func persistEdits(_ id: String) {
    let url = file(id)
    do {
      if edits.isEmpty {
        if FileManager.default.fileExists(atPath: url.path) {
          try FileManager.default.removeItem(at: url)
        }
      } else {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let data = try JSONEncoder().encode(edits)
        #if os(iOS)
          try data.write(
            to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        #else
          try data.write(to: url, options: .atomic)
        #endif
      }
      if cacheFailed { syncIssue = nil }
      cacheFailed = false
    } catch {
      cacheFailed = true
      syncIssue = "本机保存失败，请勿关闭应用"
    }
  }
  private func readEdits(for e: Exam) throws -> [AnswerEdit] {
    let url = file(e.id)
    guard FileManager.default.fileExists(atPath: url.path) else { return [] }
    let saved = try JSONDecoder().decode([AnswerEdit].self, from: Data(contentsOf: url))
    guard
      saved.allSatisfy({
        $0.id == e.id && e.questions.indices.contains($0.pos)
          && e.questions[$0.pos].id == $0.question
      })
    else {
      throw CloudError(status: 409, message: "本机答卷与云端题号不一致")
    }
    return saved
  }
  private func restore(_ saved: [AnswerEdit], into e: inout Exam) {
    if e.finished {
      var finalAnswers = [String: String]()
      for item in saved { if let choice = item.choice { finalAnswers[item.question] = choice } }
      if finalAnswers.contains(where: { $0.value != (e.answers[$0.key] ?? "") }) {
        error = "答卷已结束，部分本机答案未能在交卷前同步。成绩以云端为准。"
      }
      persistEdits(e.id)
      return
    }
    edits = saved
    for item in saved {
      e.pos = item.pos
      if let choice = item.choice, e.question.answer == nil { e.answers[item.question] = choice }
      if let mark = item.mark { e.marks[item.question] = mark }
    }
  }
  private func resetWrites() {
    generation = UUID()
    writer?.cancel()
    scheduled?.cancel()
    scheduled = nil
    writer = nil
    edits = []
    syncIssue = nil
    syncConflict = nil
    syncing = false
    cacheFailed = false
  }

  func isConfirming(_ questionID: String) -> Bool {
    edits.contains { $0.question == questionID && $0.lock }
  }
  private func editable(_ e: Exam) -> Bool {
    !busy && clockRunning && !e.finished && e.remaining(now: Date(), offset: offset) != 0
  }
  func choose(_ letter: String) {
    guard let e = exam, !e.question.essay else { return }
    edit(choice: e.question.next(letter, current: e.answers[e.question.id] ?? ""))
  }
  func editEssay(_ value: String) {
    guard let e = exam, e.question.essay else { return }
    // The server's JavaScript limit is counted in UTF-16 code units.
    let units = value.utf16.prefix(10000)
    let endsMidScalar = units.last.map { (0xD800...0xDBFF).contains($0) } ?? false
    let text = String(decoding: units.dropLast(endsMidScalar ? 1 : 0), as: UTF16.self)
    edit(choice: text)
  }
  func confirm() {
    guard let e = exam, !e.timed,
      !(e.answers[e.question.id] ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    else { return }
    edit(lock: true)
  }
  func flag() {
    guard let e = exam else { return }
    edit(mark: e.marks[e.question.id] != true)
  }
  private func edit(choice: String? = nil, mark: Bool? = nil, lock: Bool = false) {
    guard var e = exam, editable(e) else { return }
    let q = e.question
    if choice != nil || lock {
      guard q.answer == nil, !isConfirming(q.id), syncConflict?.question.id != q.id else { return }
    }
    let item = AnswerEdit(e, choice: choice, mark: mark, lock: lock)
    if let choice {
      guard item.base != choice else { return }
      e.answers[q.id] = choice
      if q.essay { essayText = choice }
    }
    if let mark { e.marks[q.id] = mark }
    if lock && localPractice { e.questions[e.pos] = Sample.solved[e.pos] }
    exam = e
    if !localPractice { enqueue(item, delay: q.essay && choice != nil ? 480 : 0) }
  }
  func move(_ destination: Int) {
    guard !busy, clockRunning, var e = exam, e.questions.indices.contains(destination) else { return }
    e.pos = destination
    exam = e
    reporting = false
    essayText = e.answers[e.question.id] ?? ""
    if !localPractice && !e.finished { enqueue(AnswerEdit(e), delay: 120) }
  }
  func star() {
    guard let e = exam, !localPractice, !busy else { return }
    let key = e.question.id
    guard starRequests.insert(key).inserted else { return }
    let enabled = !favorites.contains(key)
    if enabled { favorites.insert(key) } else { favorites.remove(key) }
    Task {
      defer { starRequests.remove(key) }
      do {
        let _: [String] = try await api.request("/api/star", body: ["id": key, "enabled": enabled])
      } catch {
        guard exam?.id == e.id else { return }
        if enabled { favorites.remove(key) } else { favorites.insert(key) }
        self.error = error.localizedDescription
      }
    }
  }

  private func enqueue(_ item: AnswerEdit, delay: Int) {
    revision &+= 1
    // A write always moves the server cursor. Skip cursor-only entries superseded by
    // later writes, but never mutate the head of the queue while it is in flight.
    let protected = (writer != nil || syncIssue != nil) ? 1 : 0
    if edits.count > protected && edits.last?.cursorOnly == true { edits.removeLast() }
    if edits.count > protected, let last = edits.last, last.question == item.question, !last.lock {
      if let value = item.choice { edits[edits.count - 1].choice = value }
      if let mark = item.mark { edits[edits.count - 1].mark = mark }
      if item.lock { edits[edits.count - 1].lock = true }
    } else {
      edits.append(item)
    }
    persistEdits(item.id)
    if syncConflict == nil { schedule(delay: delay) }
  }
  private func schedule(delay: Int = 0) {
    guard writer == nil, !edits.isEmpty, syncConflict == nil else { return }
    scheduled?.cancel()
    scheduled = nil
    syncing = true
    if delay > 0 {
      scheduled = Task { [weak self] in
        do { try await Task.sleep(for: .milliseconds(delay)) } catch { return }
        self?.schedule()
      }
      return
    }
    let token = generation
    writer = Task { [weak self] in await self?.drain(token) }
  }
  private func drain(_ token: UUID) async {
    defer {
      if token == generation {
        writer = nil
        syncing = false
      }
    }
    while generation == token, let item = edits.first, !Task.isCancelled {
      do {
        let response: Change = try await api.request("/api/update", body: item.body)
        guard token == generation, var current = exam, current.id == item.id else { return }
        if let q = response.question, q.id == item.question {
          current.questions[item.pos] = q
          exam = current
        }
        // The final method confirmation grades the attempt but may return only
        // the explanation. Keep the reader on the selected page until they tap Report.
        let lastMethodAnswer = current.isMethodPractice && item.lock
          && current.questions.allSatisfy { $0.answer != nil }
        if response.ended != nil || lastMethodAnswer {
          var ended = try await session(item.id)
          guard token == generation else { return }
          if ended.finished {
            let review = current.isMethodPractice
            if review, let pos = exam?.pos, ended.questions.indices.contains(pos) { ended.pos = pos }
            present(ended)
            if review { reporting = false }
            return
          }
        }
        edits.removeFirst()
        syncIssue = nil
        persistEdits(item.id)
      } catch let conflict as CloudError where conflict.status == 409 {
        guard token == generation else { return }
        do {
          let remote = try await session(item.id)
          guard token == generation, let current = exam else { return }
          if remote.finished {
            present(remote)
            return
          }
          guard remote.questions.indices.contains(item.pos),
            remote.questions[item.pos].id == item.question
          else {
            syncIssue = "题号有变化，请核对答卷"
            return
          }
          let q = remote.questions[item.pos]
          let local =
            edits.last(where: { $0.question == item.question && $0.choice != nil })?.choice
            ?? current.answers[item.question] ?? ""
          syncConflict = AnswerConflict(
            number: item.pos + 1, local: local,
            remote: remote.answers[item.question] ?? "", canKeepLocal: q.answer == nil, question: q)
          syncIssue = "第 \(item.pos + 1) 题在其他设备有改动，点按核对"
        } catch {
          if token == generation { syncIssue = "读取冲突失败，点按重试" }
        }
        return
      } catch {
        if token == generation && !returnIfMissing(error) {
          syncIssue = cacheFailed ? "本机保存失败，请勿关闭应用" : "作答未同步，点按重试"
        }
        return
      }
    }
  }
  func retrySync() {
    guard syncConflict == nil, !localPractice else { return }
    if edits.isEmpty {
      sync()
      return
    }
    schedule()
  }
  func resolveConflict(keepLocal: Bool) {
    guard let conflict = syncConflict, var e = exam, !keepLocal || conflict.canKeepLocal else {
      return
    }
    let key = conflict.question.id
    let position = conflict.number - 1
    let same = edits.filter { $0.question == key }
    edits.removeAll { $0.question == key }
    var copy = e
    copy.pos = position
    copy.answers[key] = conflict.remote
    let resolved = AnswerEdit(
      copy, choice: keepLocal ? conflict.local : nil,
      mark: same.last(where: { $0.mark != nil })?.mark,
      lock: keepLocal && same.contains(where: \.lock))
    if !resolved.cursorOnly { edits.append(resolved) }
    e.questions[position] = conflict.question
    e.answers[key] = keepLocal ? conflict.local : conflict.remote
    if e.pos == position { essayText = e.answers[key] ?? "" }
    if edits.last?.pos != e.pos { edits.append(AnswerEdit(e)) }
    exam = e
    syncConflict = nil
    syncIssue = nil
    persistEdits(e.id)
    schedule()
  }
  private func flush() async throws {
    if !edits.isEmpty {
      schedule()
      await writer?.value
    }
    if !edits.isEmpty || cacheFailed {
      throw CloudError(status: 409, message: syncIssue ?? "作答尚未同步，请重试。")
    }
  }
  private func saveNotebooks(_ e: Exam) async throws {
    let books = notes.values.filter { $0.id == e.id }
    for book in books { await book.save() }
    guard let unsaved = books.first(where: { $0.hasUnsavedInk || ($0.localOnly && $0.failed) }) else { return }
    if let index = e.questions.firstIndex(where: { $0.id == unsaved.question }) {
      exam?.pos = index
      essayText = e.answers[unsaved.question] ?? ""
      reporting = false
    }
    throw CloudError(status: 409, message: "本题笔迹尚未保存完成，请点按顶部同步图标核对后重试。")
  }
  func finish() {
    perform("正在批阅答卷…") { [self] in
      try await flush()
      guard let e = exam, !e.finished else { return }
      try await saveNotebooks(e)
      if localPractice {
        present(Sample.finished(e))
        return
      }
      let result: Exam = try await api.request("/api/finish", body: ["id": e.id])
      present(result)
    }
  }
  func leave(to destination: Route? = nil) {
    perform("正在保存学习进度…") { [self] in
      try await flush()
      if let e = exam { try await saveNotebooks(e) }
      if let e = exam, e.usesClock {
        if e.timing != nil {
          let seq = nextClockSequence()
          let owner = clockID
          do {
            try await sendClock("pause", id: e.id, owner: owner, seq: seq, leaving: true)
          } catch {
            clockFailure(error, owner: owner, seq: seq)
            if exam == nil { return }
            throw error
          }
        }
      }
      closeExam()
      if let destination { route = destination }
      if site.connected { try await refresh() }
    }
  }
  private func closeExam() {
    resetClock()
    exam = nil
    localPractice = false
    reporting = false
    resetWrites()
    notes.removeAll()
  }
  func persist() {
    guard exam != nil else { return }
    schedule()
    let books = Array(notes.values)
    Task { for book in books { await book.save() } }
  }
  func loadMethods() async throws -> [MethodLesson] {
    if let methodCatalogue, Date().timeIntervalSince(methodsUpdatedAt) < 30 * 60 { return methodCatalogue }
    if let methodsRequest { return try await methodsRequest.value }
    let request = Task {
      defer { if !Task.isCancelled { methodsRequest = nil } }
      let items: [MethodLesson] = try await api.request("/api/methods", body: nil)
      try Task.checkCancellation()
      methodCatalogue = items
      methodsUpdatedAt = Date()
      return items
    }
    methodsRequest = request
    return try await request.value
  }

  func clearLibrary() {
    inkReview = nil
    deferredRefresh?.cancel()
    homeRequest?.cancel()
    homeRequest = nil
    reads = LibraryReads()
    home = nil
    papers = []
    favorites = []

    methodsRequest?.cancel()
    methodsRequest = nil
    methodCatalogue = nil
    methodToOpen = nil
  }

  func signIn() {
    guard !busy, exam == nil else { return }
    clearLibrary()
    resetClock()
    resetWrites()
    notes.removeAll()
    site.authenticate(signIn: true)
  }
  func signOut() {
    clearLibrary()
    resetClock()
    resetWrites()
    notes.removeAll()
    exam = nil
    site.signOut()
  }
  func sample() {
    localPractice = true
    present(Sample.fresh())
  }
}

// A small, original, offline writing exercise keeps setup independent of sign-in.
// It is explicitly separated from real papers and never updates cloud statistics.
enum Sample {
  static let solved: [Question] = [
    Question(
      id: "sample-logic", title: "手写试练 · 条件推理", topic: "判断推理", kind: "single",
      stem: "学习小组规定，交了读书报告的同学都能领取书签。小渝领到了书签。只根据这条规定，下面哪项一定成立？",
      options: ["小渝一定交了读书报告", "小渝一定没交读书报告", "不能确定小渝是否交了读书报告", "领到书签的同学都交了读书报告"],
      originalNum: 1, material: nil, subtopic: "逻辑判断", answer: "C",
      analysis: "规定只说交报告的人能领书签，没有说别人不能领。例如，负责签到的同学也可能领到书签。看到结果就想倒推唯一原因，这一步叫“肯后”，线索还不够。",
      guide: Guide(
        conditional: true, steps: ["圈出规则的方向。交报告 → 能领书签。", "现在只知道小渝领到了书签。还有其他领取途径吗？题目没有排除。"],
        mistake: nil, terms: [])),
    Question(
      id: "sample-growth", title: "手写试练 · 资料分析", topic: "资料分析", kind: "single",
      stem: "去年春季，图书馆借出了 800 本书。今年春季借出 1,000 本。今年春季的借阅量同比增长了多少？",
      options: ["15%", "20%", "25%", "30%"], originalNum: 2, material: nil, subtopic: "增长率",
      answer: "C",
      analysis: "同比就是与上年同一时期比较。先减出多借了 200 本，再用 200 除以去年的 800，得到 25%。", guide: nil),
  ].map { item in
    var question = item
    let phrase = item.id == "sample-growth" ? "再用 200 除以去年的 800，得到 25%" : "看到结果就想倒推唯一原因"
    if let html = item.analysis {
      let range = (html as NSString).range(of: phrase)
      if range.location != NSNotFound {
        question.focus = Question.Focus(analysis: [[range.location, NSMaxRange(range)]], reference: [])
      }
    }
    return question
  }
  static func fresh() -> Exam {
    let hidden = solved.map { item in
      var q = item
      q.answer = nil
      q.analysis = nil
      q.guide = nil
      q.focus = nil
      return q
    }
    let now = Date().timeIntervalSince1970 * 1000
    return Exam(
      id: "pencil-practice", title: "手写体验 · 原创练习", mode: "sample", started: now, deadline: nil,
      ended: nil, serverNow: now,
      pos: 0, questions: hidden, answers: [:], marks: [:], correct: nil)
  }
  static func finished(_ e: Exam) -> Exam {
    let now = Date().timeIntervalSince1970 * 1000
    return Exam(
      id: e.id, title: e.title, mode: e.mode, started: e.started, deadline: nil, ended: now,
      serverNow: now, pos: e.pos,
      questions: solved, answers: e.answers, marks: e.marks,
      correct: solved.filter { e.answers[$0.id] == $0.answer }.count)
  }
}
