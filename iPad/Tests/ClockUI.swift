import UIKit
import XCTest

// The runner substitutes the disposable worker's address in its private build directory.
@MainActor final class ClockUI: XCTestCase {
  private let app = XCUIApplication()
  private struct Record: Decodable {
    let id: String
    let answered: Int
    let deadline: Double?
    let remainingMs: Double?
    let timing: String?
    let method: String?
  }
  private struct Home: Decodable { let recent: [Record] }

  private func recent() async throws -> [Record] {
    let url = try XCTUnwrap(URL(string: "__CLOCK_ORIGIN__/api/home"))
    let (data, response) = try await URLSession.shared.data(from: url)
    XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
    return try JSONDecoder().decode(Home.self, from: data).recent
  }

  private func button(_ name: String) -> XCUIElement { app.buttons[name].firstMatch }

  private func tap(_ name: String) {
    let item = button(name)
    XCTAssertTrue(item.exists || item.waitForExistence(timeout: 12), "Missing button \(name)\n\(app.debugDescription)")
    // These fixed toolbar controls can appear to accessibility during the workspace transition.
    if ["保存并退出", "标记", "交卷", "确认答案", "确认", "answer.option.A"].contains(name) {
      let ready = NSPredicate { _, _ in item.isHittable && item.isEnabled }
      let wait = XCTNSPredicateExpectation(predicate: ready, object: nil)
      XCTAssertEqual(XCTWaiter.wait(for: [wait], timeout: 12), .completed)
    }
    item.tap()
  }

  private func leave() {
    tap("保存并退出")
    XCTAssertTrue(button("学习记录").waitForExistence(timeout: 10), app.debugDescription)
  }

  private func checkTimer() {
    XCTAssertTrue(app.staticTexts["exam.clock"].firstMatch.waitForExistence(timeout: 15), app.debugDescription)
    XCTAssertFalse(button("确认答案").exists)
  }

  private func shot(_ name: String) {
    let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)
  }

  func testOfflineStorage() throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(button("导入离线题库").waitForExistence(timeout: 12))
    tap("在线练习")
    XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "暂时无法读取在线题库")).firstMatch.waitForExistence(timeout: 12), app.debugDescription)
    XCTAssertTrue(button("导入离线题库").exists)
    print("GUEST verified first-launch import and 403 recovery")
  }

  private func verifyPage(_ number: Int, strokes: Int) {
    let page = app.buttons.matching(
      NSPredicate(format: "label BEGINSWITH %@", "答题卡，第 \(number) 题，")).firstMatch
    XCTAssertTrue(page.waitForExistence(timeout: 10), app.debugDescription)
    let loaded = NSPredicate { _, _ in self.button("ink.undo").value as? String == String(strokes) }
    let wait = XCTNSPredicateExpectation(predicate: loaded, object: nil)
    XCTAssertEqual(XCTWaiter.wait(for: [wait], timeout: 5), .completed)
  }

  func testImportAndRefresh() throws {
    func drag(_ dx: CGFloat, hold: TimeInterval = 0) {
      let origin = app.coordinate(withNormalizedOffset: CGVector(dx: 0.73, dy: 0.53))
      origin.press(forDuration: 0.06, thenDragTo: origin.withOffset(CGVector(dx: dx, dy: 0)),
                   withVelocity: .fast, thenHoldForDuration: hold)
    }
    continueAfterFailure = false
    XCUIDevice.shared.orientation = .landscapeLeft
    app.launch()
    tap("导入离线题库")
    XCTAssertTrue(button("开始练习").waitForExistence(timeout: 90), app.debugDescription)
    XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "本机题库")).firstMatch.exists)
    let appearanceMenu = button("appearance.menu")
    XCTAssertFalse(button("appearance.system").exists)
    XCTAssertGreaterThan(appearanceMenu.frame.midX, button("同步").frame.midX)
    tap("appearance.menu")
    XCTAssertTrue(button("appearance.system").waitForExistence(timeout: 5))
    XCTAssertTrue(button("appearance.system").isSelected)
    shot("library-appearance")
    tap("appearance.dark")
    XCTAssertTrue(button("appearance.dark").waitForNonExistence(timeout: 5))
    XCTAssertEqual(appearanceMenu.value as? String, "深色")
    shot("dark-library")
    tap("开始练习")
    tap("浏览与点选")
    tap("answer.option.A")
    tap("标记")
    tap("浏览与点选")
    drag(-170)
    verifyPage(1, strokes: 1)
    tap("浏览与点选")
    drag(-74, hold: 1.5)
    verifyPage(1, strokes: 1)
    XCTAssertTrue(button("answer.option.A").isSelected)
    drag(-170)
    verifyPage(2, strokes: 0)
    XCTAssertFalse(button("answer.option.A").isSelected)
    tap("answer.option.B")
    drag(170)
    verifyPage(1, strokes: 1)
    XCTAssertTrue(button("answer.option.A").isSelected)
    leave()
    if !button("更新题库").isHittable { app.collectionViews.firstMatch.swipeUp() }
    tap("更新题库")
    tap("选择新题库")
    XCTAssertTrue(button("继续答题").waitForExistence(timeout: 90), app.debugDescription)
    app.terminate()
    app.launch()
    tap("继续答题")
    XCTAssertTrue(button("取消标记").waitForExistence(timeout: 10), app.debugDescription)
    verifyPage(1, strokes: 1)
    XCTAssertTrue(button("answer.option.A").isSelected)
    if !button("浏览与点选").isSelected { tap("浏览与点选") }
    drag(-170)
    verifyPage(2, strokes: 0)
    XCTAssertTrue(button("answer.option.B").isSelected)
    tap("纸张与手势")
    XCTAssertTrue(button("appearance.dark").waitForExistence(timeout: 5))
    XCTAssertTrue(button("appearance.dark").isSelected)
    tap("appearance.system")
    print("GUEST swipe, separate answers and handwriting survived bank refresh and restart")
    print("GUEST verified bank import, offline practice, replacement, mark and restart")
  }

  func testGuestStorageAndMerge() async throws {
    continueAfterFailure = false
    XCUIDevice.shared.orientation = .landscapeLeft
    app.launch()
    tap("在线练习")
    XCTAssertTrue(button("使用 ChatGPT 登录").waitForExistence(timeout: 25), app.debugDescription)
    tap("开始练习")
    tap("answer.option.A")
    tap("标记")
    leave()
    app.terminate()
    app.launch()
    tap("继续答题")
    XCTAssertTrue(button("取消标记").waitForExistence(timeout: 10), app.debugDescription)
    leave()
    tap("使用 ChatGPT 登录")
    tap("暂不合并")
    tap("合并本机记录")
    tap("合并到当前账号")
    XCTAssertTrue(button("继续答题").waitForExistence(timeout: 18), app.debugDescription)
    let records = try await recent()
    XCTAssertEqual(records.count, 1)
    XCTAssertEqual(records.first?.answered, 1)
    tap("继续答题")
    XCTAssertTrue(button("取消标记").waitForExistence(timeout: 10), app.debugDescription)
    print("GUEST verified local resume, mock sign-in, skip, explicit merge and synced answer")
  }

  func testPracticeMethods() async throws {
    continueAfterFailure = false
    let orientation = XCUIDevice.shared.orientation
    XCUIDevice.shared.orientation = .landscapeLeft
    defer { XCUIDevice.shared.orientation = orientation }
    app.launchEnvironment["METHOD_INK"] = "1"
    app.launch()
    tap("专项练习")
    tap("按解题方法练习")
    let first = app.buttons["method.card.growth-fraction"]
    let second = app.buttons["method.card.growth-threshold"]
    XCTAssertTrue(second.waitForExistence(timeout: 8))
    XCTAssertEqual(first.frame.minY, second.frame.minY, accuracy: 1)
    XCTAssertLessThanOrEqual(first.frame.maxX, second.frame.minX)
    XCTAssertFalse(app.links["查看分享原文与目录"].exists)
    tap("精华方法")
    tap("数量关系")
    let lesson = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "代入选项排除")).firstMatch
    XCTAssertTrue(lesson.waitForExistence(timeout: 8), app.debugDescription)
    lesson.tap()
    XCTAssertTrue(app.staticTexts["这题怎么解"].waitForExistence(timeout: 10))
    tap("配套真题")
    let originalRow = button("method.question.7525984-16070169")
    let originalY = originalRow.frame.midY
    tap("method.question.7525984-16070169")
    verifyPage(1, strokes: 0)
    XCTAssertTrue(button("纸张与手势").exists)
    XCTAssertTrue(button("交卷").exists)
    // The split view can stay in XCTest's tree while the full-screen sheet covers it.
    let sidebar = button("学习首页")
    XCTAssertFalse(sidebar.exists && sidebar.isHittable)
    let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.72, dy: 0.56))
    start.press(forDuration: 0.08, thenDragTo: start.withOffset(CGVector(dx: 140, dy: 40)))
    verifyPage(1, strokes: 1)
    tap("ink.undo")
    verifyPage(1, strokes: 0)
    tap("ink.redo")
    verifyPage(1, strokes: 1)
    tap("浏览与点选")
    tap("answer.option.C")
    XCTAssertTrue(button("answer.option.C").isSelected)
    tap("确认答案")
    let explanation = app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "本题用「代入选项排除」")).firstMatch
    XCTAssertTrue(explanation.waitForExistence(timeout: 8), app.debugDescription)
    shot("method-ink")
    tap("下一题")
    verifyPage(2, strokes: 0)
    tap("返回解题方法")
    XCTAssertTrue(button("返回解题方法").waitForNonExistence(timeout: 10))
    XCTAssertTrue(originalRow.waitForExistence(timeout: 10))
    XCTAssertEqual(originalRow.frame.midY, originalY, accuracy: 2)
    tap("method.question.7525984-16070169")
    verifyPage(1, strokes: 1)
    XCTAssertTrue(button("answer.option.C").isSelected)
    tap("下一题")
    tap("返回解题方法")
    tap("返回方法列表")
    XCTAssertTrue(lesson.waitForExistence(timeout: 8))
    XCTAssertTrue(app.staticTexts["精华方法 · 3 种方法"].exists)
    tap("学习记录")
    let history = try await recent()
    let id = try XCTUnwrap(history.first { $0.method == "option-check" }?.id)
    let activeRow = button("history.resume." + id)
    XCTAssertTrue(activeRow.waitForExistence(timeout: 8))
    XCTAssertTrue(activeRow.label.contains("未交卷") && activeRow.label.contains("继续答题"), activeRow.label)
    for _ in 0..<2 {
      tap("history.resume." + id)
      verifyPage(2, strokes: 0)
      tap("上一题")
      verifyPage(1, strokes: 1)
      tap("下一题")
      tap("返回学习记录")
      XCTAssertTrue(button("history.resume." + id).waitForExistence(timeout: 8))
      XCTAssertFalse(button("返回方法列表").exists)
    }
    print("METHOD shared workspace, undo, redo, per-question ink, confirmation, lesson and history verified")
  }

  func testMethodScrollLoadsNextPage() {
    continueAfterFailure = false
    let orientation = XCUIDevice.shared.orientation
    XCUIDevice.shared.orientation = .landscapeLeft
    defer { XCUIDevice.shared.orientation = orientation }
    app.launch()
    tap("快速解题方法")
    let first = button("method.card.growth-fraction")
    XCTAssertTrue(first.waitForExistence(timeout: 10))
    XCTAssertFalse(button("显示更多方法").exists)
    XCTAssertFalse(button("method.backToTop").exists)
    tap("精华方法")
    XCTAssertTrue(app.staticTexts["精华方法 · 15 种方法"].waitForExistence(timeout: 6))
    tap("数量关系")
    XCTAssertTrue(app.staticTexts["精华方法 · 3 种方法"].exists)
    tap("method.card.option-check")
    tap("返回方法列表")
    XCTAssertTrue(app.staticTexts["精华方法 · 3 种方法"].exists)
    tap("全部方法")
    let target = button("method.card.s29")
    for _ in 0..<20 {
      if target.isHittable { break }
      app.swipeUp(velocity: .slow)
    }
    XCTAssertTrue(target.isHittable)
    target.tap()
    tap("配套真题")
    XCTAssertTrue(button("method.question.7274724-16592990").waitForExistence(timeout: 5))
    tap("返回方法列表")
    tap("method.backToTop")
    let visible = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in first.isHittable && !self.button("method.backToTop").exists }, object: nil)
    XCTAssertEqual(XCTWaiter.wait(for: [visible], timeout: 6), .completed)
    XCTAssertTrue(button("精华方法").isHittable)
  }

  func testFigureMethodAndSidebar() {
    continueAfterFailure = false
    let orientation = XCUIDevice.shared.orientation
    XCUIDevice.shared.orientation = .landscapeLeft
    defer { XCUIDevice.shared.orientation = orientation }
    app.launch()
    tap("快速解题方法")
    tap("图形推理")
    XCTAssertTrue(app.staticTexts["图形推理 · 30 种方法"].waitForExistence(timeout: 12))
    let toggle = app.buttons.matching(NSPredicate(format:
      "identifier CONTAINS[c] 'sidebar' OR label CONTAINS[c] 'sidebar' OR label CONTAINS '边栏' OR label CONTAINS '側邊欄'")).firstMatch
    XCTAssertTrue(toggle.exists, app.debugDescription)
    toggle.tap()
    XCTAssertTrue(button("method.card.s130").waitForExistence(timeout: 8))
    func captureScreen(_ name: String) {
      let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
      attachment.name = name
      attachment.lifetime = .keepAlways
      add(attachment)
    }
    captureScreen("Figure library collapsed sidebar")
    tap("method.card.s130")
    XCTAssertTrue(app.staticTexts["这题怎么解"].waitForExistence(timeout: 12))
    let first = app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "沿第一列叠扇区")).firstMatch
    for _ in 0..<5 {
      if first.isHittable { break }
      app.swipeUp(velocity: .slow)
    }
    XCTAssertTrue(first.exists)
    let picture = app.images["method.figure.step.1"].firstMatch
    XCTAssertTrue(picture.waitForExistence(timeout: 15), app.debugDescription)
    captureScreen("Figure method annotated exam")
    tap("返回方法列表")
    XCTAssertTrue(button("图形推理").isSelected)
  }

  func testMethodCatalogueReentry() async throws {
    continueAfterFailure = false
    func requests() async throws -> Int {
      let url = try XCTUnwrap(URL(string: "__CLOCK_ORIGIN__/__test/method-requests"))
      let (data, _) = try await URLSession.shared.data(from: url)
      return try JSONDecoder().decode(Int.self, from: data)
    }
    let before = try await requests()
    app.launch()
    tap("快速解题方法")
    let first = button("method.card.growth-fraction")
    XCTAssertTrue(first.waitForExistence(timeout: 12))
    tap("学习首页")
    tap("快速解题方法")
    XCTAssertTrue(first.waitForExistence(timeout: 5))
    tap("资料分析")
    XCTAssertTrue(button("资料分析").isSelected)
    let after = try await requests()
    XCTAssertEqual(after - before, 1)
  }

  func testMethodSidebarDoesNotReopenPractice() async throws {
    continueAfterFailure = false
    let orientation = XCUIDevice.shared.orientation
    XCUIDevice.shared.orientation = .landscapeLeft
    defer { XCUIDevice.shared.orientation = orientation }

    func post(_ path: String, _ body: [String: Any]) async throws -> Data {
      var request = URLRequest(url: try XCTUnwrap(URL(string: "__CLOCK_ORIGIN__" + path)))
      request.httpMethod = "POST"
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.httpBody = try JSONSerialization.data(withJSONObject: body)
      let (data, response) = try await URLSession.shared.data(for: request)
      XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
      return data
    }

    let data = try await post("/api/start", [
      "mode": "method", "method": "growth-threshold", "quick": true, "question": "4777527-13504462",
    ])
    let session = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    let id = try XCTUnwrap(session["id"] as? String)
    _ = try await post("/api/update", ["id": id, "pos": 0, "choice": "C", "base": "", "lock": true])

    app.launch()
    tap("继续答题")
    XCTAssertTrue(button("返回解题方法").waitForExistence(timeout: 12), app.debugDescription)
    tap("返回解题方法")
    XCTAssertTrue(app.staticTexts["用门槛值筛增长率"].waitForExistence(timeout: 8), app.debugDescription)
    tap("学习首页")
    tap("快速解题方法")
    let first = button("method.card.growth-fraction")
    XCTAssertTrue(first.waitForExistence(timeout: 10), app.debugDescription)
    XCTAssertFalse(button("返回解题方法").exists)

    let cards = [("growth-fraction", "把增长率化成分数"), ("growth-threshold", "用门槛值筛增长率")]
    for (card, title) in cards + cards.prefix(1) {
      tap("method.card." + card)
      XCTAssertTrue(button("返回方法列表").waitForExistence(timeout: 8), app.debugDescription)
      XCTAssertTrue(app.staticTexts[title].exists)
      XCTAssertFalse(button("返回解题方法").exists)
      tap("返回方法列表")
      XCTAssertTrue(first.waitForExistence(timeout: 8), app.debugDescription)
    }
  }

  func testSavedLibraryCache() async throws {
    continueAfterFailure = false
    let orientation = XCUIDevice.shared.orientation
    XCUIDevice.shared.orientation = .landscapeLeft
    defer { XCUIDevice.shared.orientation = orientation }
    let first = "7525984-16070256", second = "7525984-16070169"
    func request(_ path: String, _ body: [String: Any]? = nil) async throws -> Data {
      var req = URLRequest(url: try XCTUnwrap(URL(string: "__CLOCK_ORIGIN__" + path)))
      if let body {
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
      }
      let (data, response) = try await URLSession.shared.data(for: req)
      XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
      return data
    }
    func grade(_ q: String, _ choice: String) async throws {
      struct Run: Decodable { let id: String }
      let data = try await request("/api/start", ["mode": "review", "ids": [q]])
      let run = try JSONDecoder().decode(Run.self, from: data)
      _ = try await request("/api/update", ["id": run.id, "pos": 0, "choice": choice, "lock": true])
    }
    func reads() async throws -> [String: Int] {
      let data = try await request("/__test/library-requests")
      return try JSONDecoder().decode([String: Int].self, from: data)
    }
    try await grade(first, "A")
    _ = try await request("/api/star", ["id": second, "enabled": true])
    let before = try await reads()
    _ = try await request("/__test/hold-wrong", [:])
    app.launch()
    for visit in 0..<2 {
      tap("我的收藏")
      XCTAssertTrue(button("saved.question." + second).waitForExistence(timeout: 8))
      tap("学习记录")
      tap("错题本")
      if visit == 0 {
        let status = app.descendants(matching: .any)["saved.loading"].firstMatch
        XCTAssertTrue(status.waitForExistence(timeout: 10))
        let action = button("重练错题（最多 150 题）")
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = "Wrong question loading"
        attachment.lifetime = .keepAlways
        add(attachment)
        // The detail column's content has equal insets on both sides.
        let expectedX = (action.frame.minX + app.frame.maxX - 22) / 2
        XCTAssertEqual(status.frame.midX, expectedX, accuracy: 8)
        XCTAssertEqual(status.frame.midY, (app.frame.maxY + action.frame.maxY) / 2, accuracy: 24)
        XCTAssertFalse(app.activityIndicators.firstMatch.exists)
        _ = try await request("/__test/release-wrong", [:])
      }
      XCTAssertTrue(button("saved.question." + first).waitForExistence(timeout: 8))
    }
    let after = try await reads()
    for list in ["wrong", "stars", "papers"] { XCTAssertEqual(after[list, default: 0] - before[list, default: 0], 1, list) }
    // Another client corrects the old question and misses a different one.
    try await grade(first, "B")
    try await grade(second, "A")
    XCTAssertTrue(button("saved.question." + second).waitForExistence(timeout: 42))
    XCTAssertFalse(button("saved.question." + first).exists)
    let synced = try await reads()
    XCTAssertEqual(synced["papers"], after["papers"])
    XCTAssertEqual(synced["stars"], after["stars"])
  }

  func testRegionPickerRemembersSelection() throws {
    continueAfterFailure = false
    let orientation = XCUIDevice.shared.orientation
    XCUIDevice.shared.orientation = .landscapeLeft
    defer { XCUIDevice.shared.orientation = orientation }
    app.launch()
    let picker = button("region.picker")
    XCTAssertTrue(picker.waitForExistence(timeout: 15))
    let original = try XCTUnwrap(picker.value as? String)
    let target = original == "黑龙江" ? "青海" : "黑龙江"
    func visibleSelection(_ name: String) {
      let row = button("region.option." + name)
      XCTAssertTrue(row.waitForExistence(timeout: 6))
      XCTAssertTrue(row.isSelected)
      XCTAssertTrue(row.isHittable)
      let viewport = app.scrollViews["region.options"].firstMatch.frame
      XCTAssertTrue(viewport.contains(CGPoint(x: row.frame.midX, y: row.frame.midY)))
    }
    func choose(_ name: String) {
      let row = button("region.option." + name)
      let list = app.scrollViews["region.options"].firstMatch
      for _ in 0..<12 {
        if row.isHittable { break }
        if row.frame.midY < list.frame.midY { list.swipeDown() } else { list.swipeUp() }
      }
      XCTAssertTrue(row.isHittable)
      row.tap()
      XCTAssertTrue(row.waitForNonExistence(timeout: 8))
      XCTAssertEqual(picker.value as? String, name)
    }
    picker.tap()
    visibleSelection(original)
    choose(target)
    picker.tap()
    visibleSelection(target)
    let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    attachment.name = "Region picker reopens at saved province"
    attachment.lifetime = .keepAlways
    add(attachment)
    tap("region.option." + target)
    app.terminate()
    app.launch()
    XCTAssertTrue(picker.waitForExistence(timeout: 15))
    XCTAssertEqual(picker.value as? String, target)
    picker.tap()
    visibleSelection(target)
    choose(original)
    // A popover anchor in the toolbar must leave split-view navigation working.
    tap("模拟考试")
    XCTAssertTrue(button("日常模考").waitForExistence(timeout: 8))
    XCTAssertTrue(button("日常模考").isSelected)
  }

  func testNotebookFilterControls() {
    continueAfterFailure = false
    app.launch()
    tap("快速解题方法")
    let scope = button("筛选范围")
    XCTAssertTrue(scope.waitForExistence(timeout: 12))
    scope.tap()
    let series = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "专项篇")).firstMatch
    XCTAssertTrue(series.waitForExistence(timeout: 4))
    series.tap()
    XCTAssertEqual(scope.value as? String, "专项篇")
    tap("精华方法")
    XCTAssertTrue(button("精华方法").isSelected)
    XCTAssertFalse(scope.exists)
    tap("全部方法")
    XCTAssertEqual(scope.value as? String, "全部范围")
    shot("Notebook filter controls")
  }

  func testNumberedMethodSearch() {
    continueAfterFailure = false
    app.launch()
    tap("快速解题方法")
    let search = app.textFields["method.search"]
    XCTAssertTrue(search.waitForExistence(timeout: 12))
    search.tap()
    search.typeText("415")
    let card = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "415份数法")).firstMatch
    XCTAssertTrue(card.waitForExistence(timeout: 8))
    card.tap()
    tap("配套真题")
    tap("method.question.7525984-16070256")
    tap("answer.option.B")
    tap(button("确认答案").exists ? "确认答案" : "确认")
    let guide = app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "本题用「415份数法」")).firstMatch
    XCTAssertTrue(guide.waitForExistence(timeout: 8), app.debugDescription)
    tap("交卷")
    tap("确认交卷")
    XCTAssertTrue(app.staticTexts["答题报告"].waitForExistence(timeout: 8))
    tap("返回解题方法")
    XCTAssertTrue(button("返回方法列表").waitForExistence(timeout: 8))
  }

  func testSelectedTopicQuestions() async throws {
    struct Item: Decodable { let topic, subtopic, paper: String }
    struct Session: Decodable { let title: String; let questions: [Item] }
    struct PaperScope: Decodable { let id, region: String; let year: Int }

    continueAfterFailure = false
    let existing = Set(try await recent().map(\.id))
    app.launch()
    for route in ["真题套卷", "模拟考试"] {
      tap(route)
      let years = button("年份")
      XCTAssertTrue(years.waitForExistence(timeout: 8))
      let initial = years.frame.size
      years.tap()
      for year in ["2024", "2022", "2026", "2020"] { tap(year) }
      tap("year.done")
      XCTAssertEqual(years.value as? String, "2026、2024、2022、2020")
      XCTAssertEqual(years.frame.size, initial)
      years.tap()
      tap("近三年")
      XCTAssertEqual(years.value as? String, "近三年")
      years.tap()
      tap("2024")
      tap("2024")
      XCTAssertTrue(button("全部年份").isSelected)
      tap("year.done")
      XCTAssertEqual(years.value as? String, "全部年份")
    }
    tap("专项练习")
    tap("topic.module.判断推理")
    let all = button("全部考点")
    XCTAssertTrue(all.waitForExistence(timeout: 10) && all.isSelected)
    let startFrame = button("开始练习").frame
    let filterFrame = button("年份").frame
    tap("topic.sub.类比推理")
    XCTAssertTrue(button("topic.sub.类比推理").isSelected)
    tap("年份")
    tap("2024")
    tap("year.done")
    XCTAssertTrue(all.waitForExistence(timeout: 10) && all.isSelected)
    XCTAssertEqual(button("年份").frame, filterFrame)
    XCTAssertEqual(button("开始练习").frame, startFrame)
    tap("topic.sub.逻辑判断")
    tap("5 题")
    shot("重庆 2024 判断推理考点选择")
    tap("开始练习")
    XCTAssertTrue(button("保存并退出").waitForExistence(timeout: 12))
    let history = try await recent()
    let id = try XCTUnwrap(history.first { !existing.contains($0.id) }?.id)
    let sessionURL = try XCTUnwrap(URL(string: "__CLOCK_ORIGIN__/api/session?id=" + id))
    let (data, _) = try await URLSession.shared.data(from: sessionURL)
    let session = try JSONDecoder().decode(Session.self, from: data)
    XCTAssertEqual(session.title, "逻辑判断专项练习")
    XCTAssertEqual(session.questions.count, 5)
    let papersURL = try XCTUnwrap(URL(string: "__CLOCK_ORIGIN__/api/papers"))
    let (catalogue, _) = try await URLSession.shared.data(from: papersURL)
    let validPapers = Set(try JSONDecoder().decode([PaperScope].self, from: catalogue)
      .filter { $0.region == "重庆" && $0.year == 2024 }.map(\.id))
    for question in session.questions {
      XCTAssertEqual(question.topic, "判断推理")
      XCTAssertEqual(question.subtopic, "逻辑判断")
      XCTAssertTrue(validPapers.contains(question.paper))
    }
  }

  func testSubskillPractice() async throws {
    struct Item: Decodable { let topic, material, paper: String; let skill: String?; let num: Int }
    struct Session: Decodable { let title: String; let questions: [Item] }
    continueAfterFailure = false
    app.launch()
    tap("专项练习")
    tap("topic.module.数量关系")
    tap("topic.sub.行程问题")
    XCTAssertTrue(button("topic.sub.行程问题").isSelected)
    XCTAssertFalse(button("topic.sub.数学运算").exists)
    shot("quantity-topics")
    tap("取消")
    tap("topic.module.言语理解与表达")
    tap("topic.sub.片段阅读")
    tap("topic.skill.标题选择")
    XCTAssertTrue(button("topic.skill.标题选择").isSelected)
    shot("reading-skills")
    tap("年份")
    tap("2026")
    tap("year.done")
    XCTAssertTrue(button("全部考点").isSelected)
    XCTAssertFalse(button("topic.skill.标题选择").exists)
    tap("取消")
    tap("topic.module.资料分析")
    tap("年份")
    tap("近五年")
    tap("年份")
    tap("近三年")
    tap("年份")
    tap("2024")
    tap("2026")
    XCTAssertFalse(button("近三年").isSelected)
    XCTAssertTrue(button("2024").isSelected && button("2026").isSelected)
    tap("year.done")
    XCTAssertEqual(button("年份").value as? String, "2026、2024")
    XCTAssertTrue(button("1 篇").waitForExistence(timeout: 8))
    XCTAssertTrue(button("1 篇").isSelected)
    XCTAssertEqual(button("全部考点").value as? String, "10 篇材料")
    tap("topic.sub.增长")
    XCTAssertTrue(button("10 题").isSelected)
    XCTAssertFalse(button("1 篇").exists)
    tap("topic.skill.增长量计算")
    XCTAssertEqual(button("topic.skill.增长量计算").value as? String, "3 道题")
    tap("5 题")
    shot("material-skill-years")
    let existing = Set(try await recent().map(\.id))
    tap("开始练习")
    XCTAssertTrue(button("保存并退出").waitForExistence(timeout: 12))
    let history = try await recent()
    let id = try XCTUnwrap(history.first { !existing.contains($0.id) }?.id)
    let url = try XCTUnwrap(URL(string: "__CLOCK_ORIGIN__/api/session?id=" + id))
    let (data, _) = try await URLSession.shared.data(from: url)
    let session = try JSONDecoder().decode(Session.self, from: data)
    XCTAssertEqual(session.title, "增长量计算专项练习")
    XCTAssertEqual(session.questions.count, 3)
    XCTAssertTrue(session.questions.allSatisfy {
      $0.topic == "资料分析" && $0.skill == "增长量计算" && !$0.material.isEmpty
    })
    let material = app.scrollViews["exam.material"].firstMatch
    let question = app.scrollViews["exam.question"].firstMatch
    XCTAssertTrue(material.waitForExistence(timeout: 8), app.debugDescription)
    XCTAssertTrue(question.exists)
    let orientation = XCUIDevice.shared.orientation
    defer { XCUIDevice.shared.orientation = orientation }
    XCUIDevice.shared.orientation = .portrait
    let stacked = NSPredicate { _, _ in material.frame.maxY <= question.frame.minY }
    await fulfillment(of: [XCTNSPredicateExpectation(predicate: stacked, object: nil)], timeout: 8)
    shot("material-portrait")
    XCUIDevice.shared.orientation = .landscapeLeft
    let sideBySide = NSPredicate { _, _ in material.frame.maxX <= question.frame.minX }
    await fulfillment(of: [XCTNSPredicateExpectation(predicate: sideBySide, object: nil)], timeout: 8)
    shot("material-landscape")
    leave()
    // Every passage on the Guangxi 2026 paper has six questions.
    tap("专项练习")
    tap("topic.module.资料分析")
    tap("地区")
    tap("广西")
    tap("年份")
    tap("2026")
    tap("year.done")
    tap("topic.sub.增长")
    XCTAssertTrue(button("10 题").isSelected)
    tap("全部考点")
    tap("2 篇")
    tap("开始练习")
    XCTAssertTrue(button("答题卡，第 1 题，共 12 题").waitForExistence(timeout: 12), app.debugDescription)
    XCTAssertTrue(app.staticTexts["本篇第 1 题，共 6 题"].exists)
    tap("下一题")
    XCTAssertTrue(app.staticTexts["本篇第 2 题，共 6 题"].waitForExistence(timeout: 8))
    leave()
  }

  func testTopicDeduplicatedCount() {
    continueAfterFailure = false
    app.launch()
    tap("专项练习")
    tap("topic.module.判断推理")
    tap("地区")
    tap("浙江")
    tap("年份")
    tap("2017")
    tap("year.done")
    let available = app.staticTexts["topic.available"].firstMatch
    let expected = NSPredicate(format: "label == %@", "可选 41 道题，随机抽取")
    XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: expected, object: available)],
      timeout: 10), .completed)
    tap("topic.sub.定义判断")
    XCTAssertEqual(available.label, "可选 10 道题，随机抽取")
  }

  func testTopicReportRoundTrip() async throws {
    continueAfterFailure = false
    let previousIDs = Set(try await recent().map(\.id))
    let orientation = XCUIDevice.shared.orientation
    XCUIDevice.shared.orientation = .landscapeLeft
    defer { XCUIDevice.shared.orientation = orientation }
    app.launch()
    tap("专项练习")
    let module = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "数量关系")).firstMatch
    XCTAssertTrue(module.waitForExistence(timeout: 10))
    module.tap()
    tap("5 题")
    let timed = app.switches.containing(NSPredicate(format: "label CONTAINS %@", "限时测试")).firstMatch
    timed.coordinate(withNormalizedOffset: CGVector(dx: 0.96, dy: 0.5)).tap()
    XCTAssertTrue(button("日常模考").waitForExistence(timeout: 5))
    tap("开始练习")
    checkTimer()
    tap("answer.option.A")
    tap("交卷")
    tap("确认交卷")
    tap("查看解析与笔迹")
    tap("报告")
    let title = app.staticTexts["答题报告"]
    XCTAssertTrue(title.waitForExistence(timeout: 5))
    XCTAssertTrue(app.staticTexts["未作答 4 题"].exists)
    XCTAssertTrue(app.staticTexts["考点表现"].exists)
    let unanswered = app.buttons.containing(NSPredicate(format: "label BEGINSWITH %@", "第 2 题，未作答")).firstMatch
    XCTAssertTrue(unanswered.exists)
    unanswered.tap()
    XCTAssertTrue(app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "答题卡，第 2 题")).firstMatch.exists)
    tap("报告")
    tap("返回首页")
    tap("学习记录")
    let saved = try await recent()
    let id = try XCTUnwrap(saved.first { !previousIDs.contains($0.id) }?.id)
    let submittedRow = button("history.resume." + id)
    XCTAssertTrue(submittedRow.waitForExistence(timeout: 8))
    XCTAssertTrue(submittedRow.label.contains("已交卷") && submittedRow.label.contains("查看复盘"), submittedRow.label)
    shot("history-groups")
    submittedRow.tap()
    XCTAssertTrue(title.waitForExistence(timeout: 5))
    XCTAssertTrue(app.staticTexts["未作答 4 题"].exists)
  }

  func testMockLayoutAdaptsToColumnWidth() {
    continueAfterFailure = false
    let orientation = XCUIDevice.shared.orientation
    defer { XCUIDevice.shared.orientation = orientation }
    XCUIDevice.shared.orientation = .landscapeLeft
    app.launch()
    tap("模拟考试")
    let start = button("mock.start")
    XCTAssertTrue(start.waitForExistence(timeout: 10))
    let picker = button("region.picker")
    let sync = button("同步")
    let papers = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH %@", "paper."))
    let first = papers.element(boundBy: 0)
    let second = papers.element(boundBy: 1)
    XCTAssertTrue(second.waitForExistence(timeout: 8))
    XCTAssertEqual(first.frame.minY, second.frame.minY, accuracy: 12)
    XCTAssertGreaterThan(second.frame.minX, first.frame.midX)
    XCTAssertGreaterThan(start.frame.midX, first.frame.maxX)
    XCTAssertEqual(picker.frame.height, sync.frame.height, accuracy: 2)
    XCTAssertGreaterThanOrEqual(sync.frame.height, 44)
    XCTAssertTrue(app.frame.contains(picker.frame) && app.frame.contains(sync.frame))
    func capture(_ name: String) {
      let image = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
      image.name = name
      image.lifetime = .keepAlways
      add(image)
    }
    capture("Mock layout landscape")
    tap("60 题")
    tap("严格模考")
    XCUIDevice.shared.orientation = .portrait
    XCTAssertTrue(button("60 题").isSelected && button("严格模考").isSelected)
    XCTAssertTrue(start.isHittable)
    XCTAssertTrue(start.label.contains("60 分钟"))
    XCTAssertTrue(app.frame.contains(start.frame))
    capture("Mock layout portrait")
    first.tap()
    XCTAssertTrue(button("开始模考").waitForExistence(timeout: 4))
  }

  func testStartShowsActivityInContent() async throws {
    continueAfterFailure = false
    let original = XCUIDevice.shared.orientation
    defer { XCUIDevice.shared.orientation = original }
    XCUIDevice.shared.orientation = .landscapeLeft
    func gate(_ command: String) async throws {
      var request = URLRequest(url: try XCTUnwrap(URL(string: "__CLOCK_ORIGIN__/__test/" + command + "-start")))
      request.httpMethod = "POST"
      let (_, response) = try await URLSession.shared.data(for: request)
      XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
    }
    app.launch()
    tap("模拟考试")
    try await gate("hold")
    tap("mock.start")
    let status = app.descendants(matching: .any)["study.activity"].firstMatch
    for orientation in [UIDeviceOrientation.landscapeLeft, .portrait] {
      XCUIDevice.shared.orientation = orientation
      XCTAssertTrue(status.waitForExistence(timeout: 8))
      XCTAssertTrue(status.label.contains("正在准备试卷"), status.label)
      XCTAssertTrue(app.frame.contains(status.frame))
      XCTAssertEqual(status.frame.midY, app.frame.midY, accuracy: app.frame.height * 0.15)
      let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
      shot.name = orientation.isLandscape ? "Starting landscape" : "Starting portrait"
      shot.lifetime = .keepAlways
      add(shot)
    }
    try await gate("release")
    checkTimer()
    XCTAssertFalse(status.exists)
    leave()
  }

  func testMockFlow() async throws {
    continueAfterFailure = false
    let orientation = XCUIDevice.shared.orientation
    XCUIDevice.shared.orientation = .landscapeLeft
    defer { XCUIDevice.shared.orientation = orientation }
    app.launch()
    tap("模拟考试")
    XCTAssertTrue(button("日常模考").isSelected)
    tap("mock.start")
    checkTimer()
    leave()
    tap("学习记录")
    let empty = try await recent()
    XCTAssertTrue(empty.isEmpty)
    XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "这里就会有学习记录")).firstMatch.exists)
    print("CLOCK blank exit left no learning record")

    tap("模拟考试")
    tap("paper.7525984")
    tap("开始模考")
    checkTimer()
    tap("answer.option.A")
    tap("标记")
    leave()
    tap("学习记录")
    let saved = try await recent()
    XCTAssertEqual(saved.count, 1)
    let record = try XCTUnwrap(saved.first)
    XCTAssertNil(record.deadline)
    XCTAssertEqual(record.answered, 1)
    XCTAssertEqual(record.timing, "daily")
    let remaining = try XCTUnwrap(record.remainingMs)
    XCTAssertLessThan(remaining, 7_200_000)
    let row = button("history.resume." + record.id)
    XCTAssertTrue(row.waitForExistence(timeout: 5))
    XCTAssertTrue(row.label.contains("已暂停"), row.label)
    shot("Daily exam paused")
    try await Task.sleep(for: .seconds(2))
    let later = try await recent()
    XCTAssertEqual(later.first?.remainingMs, record.remainingMs)
    print("CLOCK history frozen at \(remaining) ms")
    row.tap()
    checkTimer()
    XCTAssertTrue(button("取消标记").waitForExistence(timeout: 5))
    XCTAssertTrue(button("answer.option.A").isSelected)
    let resumed = try await recent()
    XCTAssertNotNil(resumed.first?.deadline)
    shot("Restored answer and mark")

    XCUIDevice.shared.press(.home)
    XCTAssertTrue(app.wait(for: .runningBackground, timeout: 5) || app.state == .runningBackgroundSuspended)
    let background = try await recent()
    XCTAssertNil(background.first?.deadline)
    try await Task.sleep(for: .seconds(2))
    let backgroundLater = try await recent()
    XCTAssertEqual(background.first?.remainingMs, backgroundLater.first?.remainingMs)
    app.activate()
    checkTimer()
    try await Task.sleep(for: .seconds(1))
    let foreground = try await recent()
    XCTAssertNotNil(foreground.first?.deadline)
    print("CLOCK background frozen at \(background.first?.remainingMs ?? -1) ms, foreground resumed")
    leave()
    tap("模拟考试")
    tap("paper.7525984")
    XCTAssertTrue(button("继续上次").waitForExistence(timeout: 4))
    tap("重新开始")
    tap("确认重新开始")
    checkTimer()
    leave()
    let afterRestart = try await recent()
    XCTAssertTrue(afterRestart.isEmpty)

    tap("严格模考")
    tap("mock.start")
    checkTimer()
    tap("标记")
    leave()
    tap("学习记录")
    let strict = try await recent()
    let running = try XCTUnwrap(strict.first)
    XCTAssertEqual(running.timing, "strict")
    XCTAssertNotNil(running.deadline)
    try await Task.sleep(for: .seconds(2))
    let strictLater = try await recent()
    XCTAssertEqual(strictLater.first?.deadline, running.deadline)
    XCTAssertLessThan(try XCTUnwrap(strictLater.first?.remainingMs), try XCTUnwrap(running.remainingMs))
    shot("Strict exam still running")
    tap("history.abandon." + running.id)
    tap("确认放弃")
    XCTAssertTrue(button("history.resume." + running.id).waitForNonExistence(timeout: 5))
    let final = try await recent()
    XCTAssertTrue(final.isEmpty)
    print("CLOCK restart, strict countdown, mark-only progress and abandonment passed")
  }
}
