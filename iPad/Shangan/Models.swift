import Foundation

enum Route: String, CaseIterable, Identifiable {
  case home = "学习首页"
  case topics = "专项练习"
  case methods = "快速解题方法"
  case papers = "真题套卷"
  case mock = "模拟考试"
  case wrong = "错题本"
  case stars = "我的收藏"
  case history = "学习记录"
  var id: String { rawValue }
  var symbol: String {
    switch self {
    case .home: "sticker-home"
    case .topics: "sticker-topics"
    case .methods: "sticker-methods"
    case .papers: "sticker-answercard"
    case .mock: "sticker-strategy"
    case .wrong: "sticker-wrong"
    case .stars: "sticker-stars"
    case .history: "sticker-history"
    }
  }
}
struct Topic: Decodable, Identifiable {
  let topic: String
  let count, done: Int
  var id: String { topic }
}
enum Timing: String, Decodable {
  case daily, strict
  var title: String { self == .daily ? "日常模考" : "严格模考" }
  var hint: String {
    self == .daily
      ? "进入答题后计时，退出、切到后台或锁屏自动暂停。"
      : "进入答题后持续计时，退出、切到后台或锁屏都不会暂停。"
  }
  static func duration(_ seconds: Int) -> String {
    String(format: "%02d:%02d:%02d", seconds / 3600, seconds / 60 % 60, seconds % 60)
  }
}
struct ExamClock: Decodable {
  let serverNow: Double
  let deadline, remainingMs, elapsedMs, ended: Double?
}
struct Summary: Decodable, Identifiable {
  let id, title, mode: String
  let started: Double
  let ended: Double?
  let count, answered: Int
  let correct: Int?
  let timing: Timing?
  let minutes: Int?
  let paper: String?
  let remainingMs, deadline: Double?
  var timed: Bool { (minutes ?? 0) > 0 || deadline != nil }
  var progress: String { "已答 \(answered)/\(count) 题" }
  func clockText(now: Date, offset: Double) -> String {
    let ms = deadline.map { $0 - now.timeIntervalSince1970 * 1000 - offset } ?? remainingMs ?? 0
    let state = deadline == nil ? "已暂停" : "计时中"
    let time = Timing.duration(max(0, Int(ceil(ms / 1000))))
    return "\((timing ?? .strict).title) · \(state) · 剩余 \(time)"
  }
}
struct Home: Decodable {
  struct Offline: Decodable {
    let kind: String
    let count: Int
    let revision: String?
    var label: String {
      if kind == "pack" { return "本机题库 · " + count.formatted() + " 题次" + (revision.map { " · 版本 " + $0 } ?? "") }
      return "本机练习 · 已缓存 " + String(count) + " 题"
    }
  }
  var offline: Offline? = nil
  let serverNow: Double?
  struct Day: Decodable { let n, graded, right: Int }
  let today, region: String
  let total, goal, streak, graded, correct: Int
  let days: [String: Day]
  let recent: [Summary]
  var stars, wrong: [String]
  let topics: [Topic]
  var active: Summary? { recent.first { $0.ended == nil } }
}
struct Paper: Decodable, Identifiable {
  let id, title, subject, region: String
  let count, year, minutes: Int
}

enum ExamYear: Hashable {
  case all, lastThree, lastFive, specific(Set<Int>)

  var value: String {
    switch self {
    case .all: ""
    case .lastThree: "近三年"
    case .lastFive: "近五年"
    case .specific(let years): years.sorted(by: >).map(String.init).joined(separator: ",")
    }
  }

  var title: String {
    self == .all ? "全部年份" : value.replacingOccurrences(of: ",", with: "、")
  }

  var selected: Set<Int> {
    if case let .specific(years) = self { return years }
    return []
  }

  func toggling(_ year: Int) -> ExamYear {
    var years = selected
    if !years.insert(year).inserted { years.remove(year) }
    return years.isEmpty ? .all : .specific(years)
  }

  func contains(_ year: Int, latest: Int) -> Bool {
    switch self {
    case .all: true
    case .lastThree: (latest - 2...latest).contains(year)
    case .lastFive: (latest - 4...latest).contains(year)
    case .specific(let years): years.contains(year)
    }
  }
}

typealias FocusRanges = [[Int]]
struct Guide: Decodable {
  struct Focus: Decodable {
    let steps: [FocusRanges]
    let evidence, mistake: FocusRanges
  }
  var focus: Focus? = nil
  let conditional: Bool
  let steps: [String]?
  var evidence: String? = nil
  let mistake: String?
  let terms: [[String]]
}
struct Question: Decodable, Identifiable {
  let id, title, topic, kind, stem: String
  let options: [String]
  let originalNum: Int
  let material, subtopic: String?
  var skill: String? = nil
  var answer, analysis: String?
  var guide: Guide?
  struct Focus: Decodable { let analysis, reference: FocusRanges }
  var focus: Focus? = nil
  var essay: Bool { kind == "essay" }
  func next(_ choice: String, current: String) -> String {
    guard kind == "multi" else { return choice }
    var selected = Set(current)
    for value in choice {
      if selected.contains(value) { selected.remove(value) } else { selected.insert(value) }
    }
    return String(selected.sorted())
  }
}
struct InkAttempt: Decodable, Identifiable {
  let id, title: String
  let started: Double
  let number: Int
  let wrong: Bool
  var date: String {
    Date(timeIntervalSince1970: started / 1000).formatted(
      .dateTime.year().month().day().hour().minute().second().locale(Locale(identifier: "zh_CN")))
  }
}
struct InkReviewRequest: Identifiable {
  let id = UUID()
  let page: Exam
  let fromWorkspace: Bool
}
struct Exam: Decodable, Identifiable {
  let id, title, mode: String
  let started: Double
  var deadline: Double?
  let ended: Double?
  var serverNow: Double
  var pos: Int
  var questions: [Question]
  var answers: [String: String]
  var marks: [String: Bool]
  let correct: Int?
  var method: String? = nil
  var timing: Timing?
  var minutes: Int?
  var remainingMs, elapsedMs: Double?
  var reviewAttempt: InkAttempt?
  var reviewAttempts: [InkAttempt]?
  var timed: Bool { (minutes ?? 0) > 0 || deadline != nil }
  var isMethodPractice: Bool { mode == "method" && !timed && method != nil }
  var usesClock: Bool { timed && !finished }
  var question: Question { questions[pos] }
  var finished: Bool { ended != nil }
  var answered: Int {
    answers.values.filter { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }.count
  }
  func remaining(now: Date, offset: Double) -> Int? {
    let ms = deadline.map { $0 - offset - now.timeIntervalSince1970 * 1000 } ?? remainingMs
    return ms.map { max(0, Int(ceil($0 / 1000))) }
  }
}
struct Change: Decodable {
  let question: Question?
  let ended: Double?
}
struct SearchResult: Decodable {
  struct Hit: Decodable, Identifiable {
    let id, title, stem, topic: String
    let originalNum: Int
  }
  let rows: [Hit]
  let count: Int
}
struct CloudError: LocalizedError {
  var status: Int
  var message: String
  var errorDescription: String? { message }
}
enum Service {
  // Change this HTTPS origin to use your own compatible Sites deployment.
  static let origin = "https://shangan-chongqing-study.qinleilxl.chatgpt.site"
  static let connect = URL(string: origin + "/ipad-connect")!
  static func path(_ route: String, _ query: [String: String]) -> String {
    var parts = URLComponents()
    parts.path = route
    parts.queryItems = query.keys.sorted().map { URLQueryItem(name: $0, value: query[$0]) }
    return parts.string ?? route
  }
}
extension String {
  var plain: String {
    replacingOccurrences(of: "<br\\s*/?>|</p>|</tr>", with: "\n", options: .regularExpression)
      .replacingOccurrences(of: "<[^>]*>", with: "", options: .regularExpression)
      .replacingOccurrences(of: "&nbsp;", with: " ").replacingOccurrences(of: "&amp;", with: "&")
      .replacingOccurrences(of: "&lt;", with: "<").replacingOccurrences(of: "&gt;", with: ">")
      .replacingOccurrences(of: "&quot;", with: "\"").trimmingCharacters(
        in: .whitespacesAndNewlines)
  }
  var cleanTitle: String { replacingOccurrences(of: "（网友回忆版）", with: "") }
}

struct MethodLesson: Decodable, Identifiable, Hashable {
  static func == (lhs: Self, rhs: Self) -> Bool { lhs.id == rhs.id }
  func hash(into hasher: inout Hasher) { hasher.combine(id) }
  struct Reference: Decodable, Identifiable {
    let id, title: String
    let originalNum: Int
  }
  struct Source: Decodable {
    let series, name: String
    let number: Int
    var label: String { "\(series) \(number)" }
  }
  let refs: [Source]
  let aliases: [String]
  let priority: String?
  struct Essential: Decodable { let order: Int; let tip: String }
  let essential: Essential?
  let chapter: String
  let id, topic, title, cue: String
  let steps: [String]
  let questions: [Reference]
}
