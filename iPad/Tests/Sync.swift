// Run from iPad/ with the Xcode toolchain. The stub only receives original sample questions.
// swiftc -swift-version 5 -parse-as-library Shangan/{Study,Models,Notebook,Site}.swift Tests/Sync.swift -o /tmp/shangan-sync-test && /tmp/shangan-sync-test
import Foundation

@MainActor private final class FakeStudyServer: StudyRequests {
  var exam = Sample.fresh()
  var writes: [[String: Any]] = []
  var paused = false
  var unavailable = false
  var loseAcknowledgement = false
  var submissions = 0
  var simultaneous = 0
  var highWater = 0
  var clockWrites: [[String: Any]] = []
  var clockNow = Date().timeIntervalSince1970 * 1000
  var holdResume = false
  var lostClock = false
  var expireClock = false
  var clockOffline = false
  var removed = false
  var gate: CheckedContinuation<Void, Never>?
  func release() {
    paused = false
    gate?.resume()
    gate = nil
  }

  func request<T: Decodable>(_ path: String, body: [String: Any]?) async throws -> T {
    if removed { throw CloudError(status: 400, message: "没有这条练习记录") }
    if path.hasPrefix("/api/session?") { return exam as! T }
    guard let body, body["id"] as? String == exam.id else { fatalError("Wrong session") }
    if path == "/api/clock" {
      clockWrites.append(body)
      let action = body["action"] as! String
      if clockOffline { throw URLError(.notConnectedToInternet) }
      if action == "pulse", lostClock {
        throw CloudError(status: 409, message: "已在其他设备继续")
      }
      if action == "resume", exam.deadline == nil { exam.deadline = clockNow + exam.remainingMs! }
      if let deadline = exam.deadline { exam.remainingMs = max(0, deadline - clockNow) }
      if action == "pause", exam.timing == .daily { exam.deadline = nil }
      exam.serverNow = clockNow
      if expireClock { exam = Sample.finished(exam) }
      let result = ExamClock(
        serverNow: clockNow, deadline: exam.deadline, remainingMs: exam.remainingMs,
        elapsedMs: nil, ended: exam.ended)
      if action == "resume" && holdResume { await withCheckedContinuation { gate = $0 } }
      return result as! T
    }
    if path == "/api/finish" {
      submissions += 1
      exam = Sample.finished(exam)
      return exam as! T
    }
    precondition(path == "/api/update")
    writes.append(body)
    simultaneous += 1
    highWater = max(highWater, simultaneous)
    defer { simultaneous -= 1 }
    if paused { await withCheckedContinuation { gate = $0 } }
    if unavailable { throw URLError(.notConnectedToInternet) }
    if let ended = exam.ended { return Change(question: nil, ended: ended) as! T }
    let i = body["pos"] as! Int
    let key = exam.questions[i].id
    let answer = exam.answers[key] ?? ""
    let value = body["choice"] as? String
    let lock = body["lock"] as? Bool ?? false
    if (value != nil && value != answer
      && (exam.questions[i].answer != nil || body["base"] as? String != answer))
      || (lock && value == nil && body["base"] as? String != answer)
    {
      throw CloudError(status: 409, message: "conflict")
    }
    exam.pos = i
    if let value { exam.answers[key] = value }
    if let mark = body["mark"] as? Bool { exam.marks[key] = mark }
    if lock { exam.questions[i] = Sample.solved[i] }
    if lock && exam.isMethodPractice && exam.questions.allSatisfy({ $0.answer != nil }) {
      var finished = Sample.finished(exam)
      finished.method = exam.method
      exam = finished
    }
    if loseAcknowledgement {
      loseAcknowledgement = false
      throw URLError(.timedOut)
    }
    return Change(question: exam.question.answer == nil ? nil : exam.question, ended: nil) as! T
  }
}

@main struct StudySyncTests {
  @MainActor static func until(_ condition: () -> Bool, line: UInt = #line) async throws {
    for _ in 0..<500 {
      if condition() { return }
      try await Task.sleep(for: .milliseconds(5))
    }
    fatalError("Condition timed out at line \(line)")
  }
  @MainActor static func main() async throws {
    let root = FileManager.default.temporaryDirectory.appending(
      path: "shangan-sync-" + UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: root) }
    func app(_ api: FakeStudyServer) -> Study {
      let s = Study(site: Site(), api: api, directory: root)
      s.present(api.exam)
      return s
    }
    let first = Sample.solved[0].id
    let second = Sample.solved[1].id
    do {
      let api = FakeStudyServer()
      let original = api.exam
      api.exam = Exam(
        id: "method-test", title: "练习", mode: "method", started: original.started, deadline: nil,
        ended: nil, serverNow: original.serverNow, pos: 1, questions: original.questions,
        answers: [:], marks: [:], correct: nil, method: "example")
      let study = Study(site: Site(), api: api, directory: root)
      study.resume(api.exam.id)
      try await until { !study.busy }
      precondition(study.methodBackTitle == "返回解题方法" && study.route == .methods)
      precondition(study.methodToOpen == "example" && study.exam?.question.id == second)
      study.choose("A")
      try await until { !study.syncing }
      precondition(api.exam.question.answer == nil && api.exam.answers[second] == "A")
      study.choose("C")
      study.confirm()
      try await until { !study.syncing }
      precondition(study.exam?.question.answer == "C" && !api.exam.finished)
      study.leave()
      try await until { !study.busy }
      study.route = .history
      study.resume(api.exam.id)
      try await until { !study.busy }
      precondition(study.methodBackTitle == "返回学习记录" && study.methodToOpen == nil)
      study.move(0)
      study.choose("C")
      try await until { !study.syncing }
      api.paused = true
      study.confirm()
      try await until { api.gate != nil }
      study.move(1)
      api.release()
      try await until { !study.syncing }
      precondition(study.exam?.finished == true && !study.reporting && study.exam?.pos == 1)
      precondition(study.exam?.correct == 2 && api.submissions == 0 && study.syncIssue == nil)
      study.leave()
      try await until { !study.busy }
      precondition(study.exam == nil && study.route == .history && study.error == nil)
      print("Method confirmation, automatic grading, latest page and return destinations verified")
    }
    func timed(_ timing: Timing) -> FakeStudyServer {
      let api = FakeStudyServer()
      api.exam.timing = timing
      api.exam.minutes = 120
      api.exam.remainingMs = 7_200_000
      return api
    }
    do {
      let api = timed(.daily)
      let study = app(api)
      let id = api.exam.id
      study.choose("A")
      study.confirm()
      study.startClock(id: id, question: "not-the-current-question")
      precondition(api.clockWrites.isEmpty && study.exam?.answers.isEmpty == true)
      precondition(study.exam?.remaining(now: .distantFuture, offset: 0) == 7200)
      study.startClock(id: id, question: first)
      study.startClock(id: id, question: first)
      try await until { study.clockRunning }
      study.choose("B")
      study.confirm()
      study.flag()
      try await until { !study.syncing }
      precondition(api.exam.questions[0].answer == nil && api.exam.marks[first] == true)
      api.clockNow += 10_000
      study.tickClock(now: Date().addingTimeInterval(11))
      try await until { api.clockWrites.count == 2 }
      api.clockNow += 3_000
      study.hideClock(id: id)
      try await until { study.exam?.deadline == nil }
      precondition(study.exam?.remaining(now: .distantFuture, offset: 0) == 7187)
      api.clockNow += 86_400_000
      api.exam.pos = 1
      study.startClock(id: id, question: first)
      try await until { study.exam?.pos == 1 }
      precondition(study.clockState == .waiting && api.clockWrites.count == 3)
      study.startClock(id: id, question: second)
      try await until { study.clockRunning }
      precondition(api.exam.deadline == api.clockNow + 7_187_000)
      study.leave()
      try await until { !study.busy }
      precondition(study.exam == nil && api.clockWrites.last?["leaving"] as? Bool == true)
      precondition(api.clockWrites.compactMap { $0["action"] as? String } ==
        ["resume", "pulse", "pause", "resume", "pause"])
      precondition(api.clockWrites.compactMap { $0["seq"] as? Int } == [1, 2, 3, 5, 6])
      precondition(Set(api.clockWrites.compactMap { $0["clockId"] as? String }).count == 1)
      print("Daily test waits for question, freezes across a day and resumes the web cursor")
    }
    do {
      let api = timed(.strict)
      let study = app(api)
      study.startClock(id: api.exam.id, question: first)
      try await until { study.clockRunning }
      let deadline = api.exam.deadline
      study.hideClock(id: api.exam.id)
      api.clockNow += 10_000
      api.exam.serverNow = api.clockNow
      study.startClock(id: api.exam.id, question: first)
      try await until { study.clockRunning }
      study.tickClock(now: Date().addingTimeInterval(11))
      precondition(api.clockWrites.count == 1 && api.exam.deadline == deadline)
      study.leave()
      try await until { !study.busy }
      precondition(api.clockWrites.last?["leaving"] as? Bool == true)
      precondition(api.exam.deadline == deadline)
      print("Strict test starts once, without background pauses or daily pulses")
    }
    do {
      let api = timed(.daily)
      api.holdResume = true
      let study = app(api)
      study.startClock(id: api.exam.id, question: first)
      try await until { api.gate != nil }
      study.hideClock(id: api.exam.id)
      try await until { api.clockWrites.count == 2 }
      api.holdResume = false
      api.release()
      try await Task.sleep(for: .milliseconds(30))
      precondition(study.clockState == .waiting && study.exam?.deadline == nil)
      study.startClock(id: api.exam.id, question: first)
      try await until { study.clockRunning }
      api.lostClock = true
      study.tickClock(now: .distantFuture)
      try await until { study.clockState == .failed("已在其他设备继续") }
      study.choose("C")
      precondition(study.exam?.answers.isEmpty == true)
      api.lostClock = false
      api.expireClock = true
      study.startClock(id: api.exam.id, question: first)
      try await until { study.reporting }
      precondition(study.exam?.finished == true && api.submissions == 0)
      print("Late clock ACK ignored, device takeover guarded, expiry opens report once")
    }
    do {
      let api = timed(.daily)
      let study = app(api)
      study.startClock(id: api.exam.id, question: first)
      try await until { study.clockRunning }
      api.clockOffline = true
      study.tickClock(now: .distantFuture)
      try await until { if case .failed = study.clockState { true } else { false } }
      precondition(api.clockWrites.last?["action"] as? String == "pulse" && api.submissions == 0)
      api.clockOffline = false
      api.exam = Sample.finished(api.exam)
      study.startClock(id: api.exam.id, question: first)
      try await until { study.reporting }
      precondition(api.submissions == 0)
      print("Daily expiry while offline can retry and read the server's single report")
    }
    do {
      let api = timed(.daily)
      let study = app(api)
      study.startClock(id: api.exam.id, question: first)
      try await until { study.clockRunning }
      api.removed = true
      study.leave()
      try await until { !study.busy }
      precondition(study.exam == nil && study.route == .history && study.error != nil)
      print("A session abandoned on the web cannot trap the iPad in the answer view")
    }
    do {
      let api = FakeStudyServer()
      let study = app(api)
      api.paused = true
      study.choose("A")
      try await until { api.gate != nil }
      study.choose("B")
      study.choose("D")
      study.flag()
      study.move(1)
      study.choose("C")
      for i in 0..<40 { study.move(i % 2) }
      precondition(study.exam?.pos == 1 && study.exam?.answers == [first: "D", second: "C"])
      precondition(study.exam?.marks[first] == true && study.syncing && !study.busy)
      precondition(api.writes.count == 1 && api.exam.answers.isEmpty)
      study.finish()
      try await Task.sleep(for: .milliseconds(40))
      precondition(api.submissions == 0 && study.busy)
      api.release()
      try await until { !study.busy }
      precondition(api.submissions == 1 && api.highWater == 1 && api.writes.count <= 4)
      precondition(
        api.exam.pos == 1 && api.exam.marks[first] == true
          && api.exam.answers == [first: "D", second: "C"])
      precondition(study.reporting && study.exam?.finished == true)
      print(
        "Suspended server, rapid answers and 40 jumps, ordered finish:", api.writes.count, "writes")
    }
    do {
      let api = FakeStudyServer()
      let study = app(api)
      api.paused = true
      study.choose("A")
      study.confirm()
      study.choose("B")
      study.move(1)
      precondition(
        study.isConfirming(first) && study.exam?.answers[first] == "A" && study.exam?.pos == 1)
      try await until { api.gate != nil }
      api.release()
      try await until { !study.syncing }
      precondition(
        study.exam?.questions[0].answer == "C" && study.exam?.pos == 1
          && study.exam?.question.answer == nil)
      print("Late reveal applied only to its original page")
    }
    do {
      let api = FakeStudyServer()
      api.unavailable = true
      let study = app(api)
      study.choose("C")
      study.move(1)
      study.choose("B")
      try await until { study.syncIssue != nil }
      study.finish()
      try await until { !study.busy }
      precondition(api.submissions == 0 && !study.reporting && study.error != nil)
      study.leave()
      try await until { !study.busy }
      precondition(study.exam != nil)
      let recovered = app(api)
      precondition(recovered.exam?.answers[first] == "C" && recovered.exam?.answers[second] == "B")
      try await until { recovered.syncIssue != nil }
      api.unavailable = false
      api.loseAcknowledgement = true
      recovered.retrySync()
      try await until { !recovered.syncing }
      precondition(recovered.syncIssue != nil && api.exam.answers[first] == "C")
      recovered.retrySync()
      try await until { !recovered.syncing }
      precondition(recovered.syncIssue == nil && api.exam.answers == [first: "C", second: "B"])
      print("Offline finish/exit guarded, restart recovered, lost acknowledgment retried safely")
    }
    for keep in [false, true] {
      let api = FakeStudyServer()
      let study = app(api)
      api.exam.answers[first] = "D"
      study.choose("A")
      study.move(1)
      study.choose("C")
      try await until { study.syncConflict != nil }
      precondition(study.syncConflict?.local == "A" && study.syncConflict?.remote == "D")
      study.resolveConflict(keepLocal: keep)
      try await until { !study.syncing }
      precondition(study.syncIssue == nil && api.exam.pos == 1 && study.exam?.pos == 1)
      precondition(api.exam.answers == [first: keep ? "A" : "D", second: "C"])
      precondition(api.exam.answers == study.exam?.answers)
    }
    print("Explicit conflict resolution preserves edits on other pages")
    do {
      let api = FakeStudyServer()
      let study = app(api)
      api.exam.answers[first] = "B"
      api.exam.questions[0] = Sample.solved[0]
      study.choose("A")
      try await until { study.syncConflict != nil }
      precondition(study.syncConflict?.canKeepLocal == false)
      study.resolveConflict(keepLocal: true)
      precondition(study.syncConflict != nil)
      study.resolveConflict(keepLocal: false)
      try await until { !study.syncing }
      precondition(study.exam?.answers[first] == "B" && study.exam?.question.answer == "C")
      print("A remotely locked answer cannot be overwritten")
    }
    do {
      let api = FakeStudyServer()
      let study = app(api)
      api.paused = true
      study.choose("A")
      try await until { api.gate != nil }
      let old = api.exam
      let other = Exam(
        id: "different-session", title: old.title, mode: old.mode, started: old.started,
        deadline: nil, ended: nil, serverNow: old.serverNow, pos: 1, questions: old.questions,
        answers: [:], marks: [:], correct: nil)
      study.present(other)
      api.release()
      try await until { api.simultaneous == 0 }
      precondition(
        study.exam?.id == other.id && study.exam?.pos == 1 && study.exam?.answers.isEmpty == true)
      study.present(api.exam)
      try await until { !study.syncing }
      precondition(study.exam?.answers[first] == "A")
      print("Suspended writes stay isolated across sessions")
    }
    do {
      let api = FakeStudyServer()
      let original = api.exam
      let essay = Question(
        id: first, title: "", topic: "", kind: "essay", stem: "", options: [], originalNum: 1,
        material: nil, subtopic: nil, answer: nil, analysis: nil, guide: nil)
      api.exam.questions[0] = essay
      let study = app(api)
      study.editEssay(String(repeating: "文", count: 9999) + "🔵")
      precondition(study.essayText.utf16.count == 9999)
      study.editEssay("草稿")
      study.editEssay("最终文字")
      study.move(1)
      precondition(study.exam?.pos == 1 && study.exam?.answers[first] == "最终文字")
      study.move(0)
      precondition(study.essayText == "最终文字")
      try await until { !study.syncing }
      precondition(api.exam.answers[first] == "最终文字" && api.writes.count == 1)
      api.exam = Sample.finished(original)
      study.editEssay("到期后的修改")
      try await until { study.reporting }
      precondition(study.exam?.finished == true && study.error != nil)
      print("Essay coalescing and server-side expiry honored")
    }
  }
}
