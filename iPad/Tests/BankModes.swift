// Run only in the disposable simulator app created by tools/test-bank.py.
import SwiftUI
import WebKit

@main
struct BankModesApp: App {
  @StateObject private var site = Site()
  var body: some Scene {
    WindowGroup {
      LoginWebView(site: site).task {
        let result: String
        do {
          try await BankCheck(site: site).run()
          result = "PASS"
        } catch {
          result = "FAIL " + String(describing: error)
        }
        try? result.write(to: URL.documentsDirectory.appendingPathComponent("result.txt"),
                          atomically: true, encoding: .utf8)
      }
    }
  }
}

@MainActor
private struct BankCheck {
  let site: Site
  func check(_ ok: Bool, _ step: String) throws {
    if !ok { throw CloudError(status: 0, message: step + " " + (site.issue ?? "")) }
  }
  func ready() async throws {
    for _ in 0..<300 {
      if site.connected { return }
      if site.issue != nil { break }
      try await Task.sleep(for: .milliseconds(100))
    }
    try check(false, "Connect")
  }
  // No live login or service requests. Supply a distinct online catalogue and question.
  func network(_ mode: String) throws {
    let fixture = try String(contentsOf: URL.documentsDirectory.appendingPathComponent("fixture.json"), encoding: .utf8)
    let script = """
    const fixture = \(fixture);
    const mode = '\(mode)';
    // Exercise the 16.0 WebKit fallbacks during import. The cold restart then
    // verifies that the same records can be opened with the system APIs.
    if (mode === 'guest') {
      delete window.DecompressionStream;
      delete Response.json;
    }
    const json = value => new Response(JSON.stringify(value), {headers: {'Content-Type': 'application/json'}});
    window.requests = [];
    window.fetch = async (input, init) => {
      const path = new URL(input, location.href).pathname;
      requests.push(path);
      if (mode === 'blocked') return new Response('', {status:403});
      if (path === '/auth/me') return json(mode === 'cloud'
        ? {user:'test',account:'account-test',cloud:true} : {user:null,cloud:false});
      if (path === '/library/catalogue') return json(fixture.catalogue);
      if (path === '/library/questions') return json([fixture.question]);
      if (path === '/api/probe' && init.headers['X-Study-Account'] === 'account-test')
        return json({source:'cloud'});
      throw new Error('Unexpected network request');
    };
    """
    let controller = site.browser.configuration.userContentController
    controller.removeAllUserScripts()
    controller.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
  }
  func calls() async throws -> [String] {
    let value = try await site.browser.evaluateJavaScript("window.requests")
    return value as? [String] ?? ["missing request log"]
  }
  struct Edition: Decodable {
    let revision: String
    let count, papers: Int
  }
  struct Saved: Codable {
    let session, question, first, retry: String
    let original, earlier, latest: InkSnapshot
    let recent: Int
  }
  func verify(_ state: Saved, _ edition: Edition) async throws {
    let home: Home = try await site.request("/api/home")
    let papers: [Paper] = try await site.request("/api/papers")
    try check(home.offline?.revision == edition.revision && home.offline?.count == edition.count &&
              papers.count == edition.papers, "Wrong bank after update")
    let exam: Exam = try await site.request(Service.path("/api/session", ["id": state.session]))
    let q = state.question
    try check(home.recent.count == state.recent && home.stars.contains(q) && exam.question.id == q &&
              exam.answers[q] == "A" && exam.marks[q] == true, "Lost practice state")
    for (id, expected) in [(state.session, state.original), (state.first, state.earlier), (state.retry, state.latest)] {
      let actual: InkSnapshot = try await site.request(Service.path("/api/ink", ["id": id, "question": q]))
      try check(actual == expected && !actual.strokes.isEmpty, "Ink changed for attempt " + id)
    }
    let older = try await Study(site: site).historyPage(q, attempt: state.first)
    try check(older.id == state.first && older.reviewAttempts?.count == 2, "Lost wrong-answer history")
    try check(try await calls().isEmpty, "Unexpected network access while checking update")
  }
  func run() async throws {
    let editions = try JSONDecoder().decode([Edition].self, from: Data(contentsOf:
      URL.documentsDirectory.appendingPathComponent("editions.json")))
    let savedFile = URL.documentsDirectory.appendingPathComponent("saved.json")
    if FileManager.default.fileExists(atPath: savedFile.path) {
      let state = try JSONDecoder().decode(Saved.self, from: Data(contentsOf: savedFile))
      try network("blocked")
      site.start()
      try await ready()
      try await verify(state, editions[1])
      return
    }
    let file = URL.documentsDirectory.appendingPathComponent("Shangan.bank")
    let broken = URL.documentsDirectory.appendingPathComponent("bad.bank")
    try Data(repeating: 0, count: 16385).write(to: broken)
    try network("guest")
    site.start()
    try check(site.choosing && !site.hasBank, "Empty install")
    do { try await site.importBank(broken) } catch is CloudError {}
    try check(!site.hasBank, "Invalid first file")
    try await site.importBank(file)
    try await ready()
    let home: Home = try await site.request("/api/home")
    try check(home.offline?.kind == "pack" && home.offline?.revision != nil, "Import")
    let papers: [Paper] = try await site.request("/api/papers")
    try check(papers.count == editions[0].papers && home.offline?.count == editions[0].count &&
              home.offline?.revision == editions[0].revision, "Full bank size")
    let session: Exam = try await site.request("/api/start", body: ["mode": "review", "ids": ["47-515"]])
    let q = session.question.id
    let _: Change = try await site.request("/api/update", body: [
      "id": session.id, "pos": 0, "choice": "A", "mark": true
    ])
    let _: [String] = try await site.request("/api/star", body: ["id": q, "enabled": true])
    let stroke: [String: Any] = ["id": "p1", "tool": "fountainPen", "area": "stem", "width": 3,
                                "tip": 0.75, "sensitivity": 0.25,
                                "color": "#002244", "points": [[0.1, 0.2, 0.4], [0.4, 0.5, 0.6]]]
    let saved: InkSnapshot = try await site.request("/api/ink", body: [
      "id": session.id, "question": q, "revision": "", "strokes": [stroke]
    ])
    try check(saved.strokes.first?.tool == "fountainPen" && saved.strokes.first?.tip == 0.75 &&
              saved.strokes.first?.sensitivity == 0.25, "Lost pen settings")
    try check(try await calls().isEmpty, "Local mode made a request")
    let path = Service.path("/api/session", ["id": session.id])
    site.useOnline()
    try await ready()
    let online: Home = try await site.request("/api/home")
    let fresh: Exam = try await site.request(path)
    try check(online.offline == nil && fresh.question.stem == "Online fixture", "Online guest source")
    try check(fresh.answers[q] == "A" && fresh.marks[q] == true, "Online guest record")
    try check(try await calls().contains("/library/questions"), "No online question requested")
    try network("cloud")
    site.useOnline()
    try await ready()
    try check(site.cloud && site.offerMerge, "Cloud sign-in and merge prompt")
    let probe: [String: String] = try await site.request("/api/probe")
    try check(probe["source"] == "cloud", "Cloud route")
    try check(try await calls() == ["/auth/me", "/api/probe"], "Implicit upload")
    site.useLocal()
    try await ready()
    try check(!site.cloud && !site.offerMerge, "Stale cloud account")
    try check(try await calls().isEmpty, "Local switch made a request")
    do { try await site.importBank(broken) } catch is CloudError {}
    let retained: Home = try await site.request("/api/home")
    try check(retained.offline?.revision == home.offline?.revision, "Rollback")
    try await site.importBank(file)
    try await ready()
    try network("blocked")
    site.useOnline()
    try await ready()
    let after: Home = try await site.request("/api/home")
    let exam: Exam = try await site.request(path)
    let ink: InkSnapshot = try await site.request(Service.path("/api/ink", ["id": session.id, "question": q]))
    try check(after.offline?.revision == home.offline?.revision && after.stars.contains(q), "Offline fallback")
    try check(exam.question.stem == session.question.stem && exam.answers[q] == "A" &&
              exam.marks[q] == true && saved == ink && ink.strokes.count == 1, "Record and ink")
    let study = Study(site: site)
    func wrongAttempt() async throws -> Exam {
      let run: Exam = try await site.request("/api/start", body: ["mode": "review", "ids": [q]])
      let _: Change = try await site.request("/api/update", body: [
        "id": run.id, "pos": 0, "choice": "B", "lock": true
      ])
      return run
    }
    let first = try await wrongAttempt()
    let noInk = try await study.historyPage(q, attempt: nil)
    try check(noInk.id == first.id && noInk.reviewAttempt?.id == first.id &&
              noInk.reviewAttempts?.isEmpty == true && noInk.question.answer != nil,
              "Wrong answer remains readable without an ink version")
    let empty: InkSnapshot = try await site.request("/api/ink", body: [
      "id": first.id, "question": q, "revision": "", "strokes": []
    ])
    try check(empty == InkSnapshot(), "Unwritten sheet created a revision")
    do {
      _ = try await study.historyPage(q, attempt: first.id, allowFallback: true)
      try check(false, "Opened a blank drawing")
    } catch let issue as CloudError where issue.status == 400 && issue.message.contains("还没有保存的笔迹") {}
    let firstBook = study.notebook(first)
    await firstBook.open()
    firstBook.change(ink.strokes)
    await firstBook.save()
    let retry = try await wrongAttempt()
    let nextBook = study.notebook(retry)
    await nextBook.open()
    try check(nextBook.strokes.isEmpty && first.id != retry.id, "Hidden ink on new attempt")
    let older = try await study.historyPage(q, attempt: nil)
    try check(older.id == first.id && older.question.answer != nil && older.reviewAttempts?.count == 1,
              "Fallback to earlier ink")
    let fromRetry = try await study.historyPage(q, attempt: retry.id, allowFallback: true)
    try check(fromRetry.id == first.id && fromRetry.reviewAttempts?.count == 1, "Blank retry excluded")
    var different = ink.strokes[0]
    different.id = "second"
    nextBook.change([different])
    await nextBook.save()
    let latest = try await study.historyPage(q, attempt: nil)
    try check(latest.id == retry.id && latest.reviewAttempts?.count == 2, "Latest wrong attempt")
    nextBook.change([])
    await nextBook.save()
    let cleared = try await study.historyPage(q, attempt: retry.id, allowFallback: true)
    try check(cleared.id == first.id && cleared.reviewAttempts?.count == 1, "Erased retry excluded")
    nextBook.undo()
    await nextBook.save()
    let preview = try await study.historyPage(q, attempt: first.id)
    let reader = Notebook(site: site, id: preview.id, question: q, readOnly: true)
    await reader.open()
    reader.change([])
    try check(reader.strokes == ink.strokes && !reader.failed, "Original ink is read-only")
    let retainedInk: InkSnapshot = try await site.request(Service.path("/api/ink", ["id": retry.id, "question": q]))
    try check(retainedInk.strokes == [different], "Different retry ink retained")
    let summary: Home = try await site.request("/api/home")
    try check(summary.recent.count == after.recent.count + 2, "No phantom history entries")
    let earlier: InkSnapshot = try await site.request(Service.path("/api/ink", ["id": first.id, "question": q]))
    let state = Saved(session: session.id, question: q, first: first.id, retry: retry.id,
                      original: saved, earlier: earlier, latest: retainedInk, recent: summary.recent.count)
    let current = URL.documentsDirectory.appendingPathComponent("Current.bank")
    for _ in 0..<2 {
      try await site.importBank(current)
      try await ready()
      try await verify(state, editions[1])
    }
    try JSONEncoder().encode(state).write(to: savedFile, options: .atomic)
  }
}
