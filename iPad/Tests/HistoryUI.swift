import UIKit
import XCTest

@MainActor final class HistoryUI: XCTestCase {
  private let app = XCUIApplication()
  private var originalInkPixels: Int?
  private var undo: XCUIElement { app.buttons["ink.undo"].firstMatch }
  private var redo: XCUIElement { app.buttons["ink.redo"].firstMatch }
  private var clear: XCUIElement { app.buttons["ink.clear"].firstMatch }
  private var optionD: XCUIElement { app.buttons["answer.option.D"].firstMatch }
  private var browse: XCUIElement { app.buttons["浏览与点选"].firstMatch }
  func testReviewVersions() throws {
    continueAfterFailure = false
    app.launchEnvironment["HISTORY_VERSIONS"] = "1"
    app.launch()
    let history = app.buttons["ink.history"].firstMatch
    XCTAssertTrue(history.waitForExistence(timeout: 12))
    history.tap()
    let previous = app.buttons["ink.attempt.previous"].firstMatch
    XCTAssertTrue(previous.waitForExistence(timeout: 6), app.debugDescription)
    XCTAssertFalse(app.buttons["ink.attempt.current"].exists)
    previous.tap()
    XCTAssertTrue(app.staticTexts["已保存 1 笔"].waitForExistence(timeout: 6))
    XCTAssertTrue(app.staticTexts["我的答案 B"].exists)
    // SwiftUI can leave the covered workspace in the accessibility tree.
    // Try drawing on the sheet and verify the preview is still immutable.
    let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.28, dy: 0.65))
    start.press(forDuration: 0.12, thenDragTo: start.withOffset(CGVector(dx: 170, dy: 0)))
    XCTAssertTrue(app.staticTexts["已保存 1 笔"].exists)
    XCTAssertFalse(undo.exists && undo.isHittable)
    app.buttons["ink.versions"].firstMatch.tap()
    app.buttons["ink.attempt.earliest"].firstMatch.tap()
    XCTAssertTrue(app.staticTexts["我的答案 C"].waitForExistence(timeout: 6))
    XCTAssertTrue(app.staticTexts["已保存 1 笔"].waitForExistence(timeout: 6))
    app.buttons["返回"].firstMatch.tap()
    XCTAssertTrue(history.waitForExistence(timeout: 6))
    print("HISTORY empty retry excluded, read-only versions switched and returned")
  }

  func testNoInkStaysOnQuestion() {
    continueAfterFailure = false
    app.launchEnvironment["HISTORY_VERSIONS"] = "1"
    app.launchEnvironment["HISTORY_EMPTY"] = "1"
    app.launch()
    let history = app.buttons["ink.history"].firstMatch
    XCTAssertTrue(history.waitForExistence(timeout: 12))
    history.tap()
    XCTAssertTrue(app.staticTexts["这道题还没有保存的笔迹。"].waitForExistence(timeout: 6), app.debugDescription)
    app.buttons["知道了"].firstMatch.tap()
    XCTAssertTrue(history.waitForExistence(timeout: 6))
    XCTAssertFalse(app.buttons["ink.versions"].exists)
    print("HISTORY no versions, remained in original workspace")
  }
  private var confirm: XCUIElement {
    app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "确认")).firstMatch
  }

  private func start(fingerDrawing: Bool, pencilProxy: Bool = false) throws {
    app.launchEnvironment["HISTORY_FINGER_DRAWING"] = fingerDrawing ? "1" : "0"
    app.launchEnvironment["HISTORY_PENCIL_PROXY"] = pencilProxy ? "1" : "0"
    app.launch()
    XCTAssertTrue(undo.waitForExistence(timeout: 15), "No handwriting toolbar")
    XCTAssertTrue(optionD.waitForExistence(timeout: 5), "Missing sample option D")
    XCTAssertEqual(browse.exists, fingerDrawing)
    XCTAssertTrue(confirm.exists)
    XCTAssertFalse(undo.isEnabled)
    XCTAssertFalse(redo.isEnabled)
    XCTAssertFalse(clear.isEnabled)
    XCTAssertFalse(confirm.isEnabled)
    XCTAssertFalse(optionD.isSelected)
  }

  private func countInk(_ name: String, onOption: Bool = false) throws -> Int {
    // In landscape, the application snapshot can be placed in a clipped
    // portrait bitmap. Use the oriented screen for full-page pixel checks.
    let shot = onOption ? optionD.screenshot() : XCUIScreen.main.screenshot()
    let attachment = XCTAttachment(screenshot: shot)
    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)
    // cgImage alone discards UIImage's landscape orientation; normalize it
    // before cropping so the palette cannot enter the writing-area sample.
    let bitmap = shot.image
    let formatOptions = UIGraphicsImageRendererFormat()
    formatOptions.scale = bitmap.scale
    let upright = UIGraphicsImageRenderer(size: bitmap.size, format: formatOptions)
      .image { _ in bitmap.draw(at: .zero) }
    let image = try XCTUnwrap(upright.cgImage)
    // Count only the row under test or the writing area, excluding the toolbar.
    let crop = try XCTUnwrap(
      onOption
        ? image
        : image.cropping(
          to: CGRect(
            x: 0, y: Double(image.height) * 0.55,
            width: Double(image.width), height: Double(image.height) * 0.38)))
    let format = CGImageAlphaInfo.premultipliedLast.rawValue
    let ctx = try XCTUnwrap(
      CGContext(
        data: nil, width: crop.width, height: crop.height, bitsPerComponent: 8,
        bytesPerRow: crop.width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
        bitmapInfo: format))
    ctx.draw(crop, in: CGRect(x: 0, y: 0, width: crop.width, height: crop.height))
    let bytes = try XCTUnwrap(ctx.data).assumingMemoryBound(to: UInt8.self)
    var pixels = 0
    for p in stride(from: 0, to: crop.width * crop.height * 4, by: 4) {
      if bytes[p] > 190 && bytes[p + 1] < 70 && bytes[p + 2] > 45 && bytes[p + 2] < 145 {
        pixels += 1
      }
    }
    return pixels
  }

  private func check(_ name: String, visible: Bool) throws {
    let pixels = try countInk(name)
    let canUndo = undo.isEnabled
    let canRedo = redo.isEnabled
    print("HISTORY \(name) pink=\(pixels) undo=\(canUndo) redo=\(canRedo)")
    XCTAssertEqual(canUndo, visible, name)
    XCTAssertEqual(canRedo, !visible, name)
    if visible {
      XCTAssertGreaterThan(pixels, 500, name)
      if let originalInkPixels {
        XCTAssertEqual(pixels, originalInkPixels, "Restored ink must match the original in \(name)")
      } else {
        originalInkPixels = pixels
      }
    } else {
      XCTAssertEqual(pixels, 0, name)
    }
  }

  func testPenSettingsReopen() throws {
    continueAfterFailure = false
    try start(fingerDrawing: true)
    let tool = app.buttons["书写笔"].firstMatch
    let close = app.buttons["关闭设置"].firstMatch
    let fountain = app.buttons["钢笔"].firstMatch
    tool.tap()
    XCTAssertTrue(fountain.waitForExistence(timeout: 5))
    fountain.tap()
    XCTAssertTrue(fountain.isSelected)
    close.tap()
    XCTAssertTrue(close.waitForNonExistence(timeout: 4))
    tool.tap()
    XCTAssertTrue(fountain.waitForExistence(timeout: 5))
    XCTAssertTrue(fountain.isSelected)
    close.tap()
    XCTAssertTrue(close.waitForNonExistence(timeout: 4))
    print("HISTORY pen settings preserved selection across dismissal and reopening")
  }

  func testAppearancePreservesPaperAndInk() throws {
    continueAfterFailure = false
    try start(fingerDrawing: true)
    let menu = app.buttons["纸张与手势"].firstMatch
    let green = app.buttons["豆绿"].firstMatch
    let dark = app.buttons["appearance.dark"].firstMatch
    let light = app.buttons["appearance.light"].firstMatch
    func open() {
      menu.tap()
      XCTAssertTrue(dark.waitForExistence(timeout: 6))
    }
    func close() {
      if dark.exists {
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.12, dy: 0.82)).tap()
        XCTAssertTrue(dark.waitForNonExistence(timeout: 5))
      }
    }
    func pixels(_ item: XCUIElement) throws -> Data {
      let image = try XCTUnwrap(item.screenshot().image.cgImage)
      let ctx = try XCTUnwrap(CGContext(data: nil, width: image.width, height: image.height,
        bitsPerComponent: 8, bytesPerRow: image.width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
      ctx.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
      return Data(bytes: try XCTUnwrap(ctx.data), count: image.width * image.height * 4)
    }
    func capture(_ name: String) {
      let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
      attachment.name = name
      attachment.lifetime = .keepAlways
      add(attachment)
    }
    open()
    green.tap()
    app.buttons["方格"].firstMatch.tap()
    light.tap()
    close()
    let from = optionD.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.7))
    from.press(forDuration: 0.1, thenDragTo: from.withOffset(CGVector(dx: 170, dy: 0)))
    XCTAssertTrue(undo.isEnabled)
    let printed = try pixels(optionD)
    let toolbar = try pixels(menu)
    capture("light-paper")
    open()
    dark.tap()
    close()
    capture("dark-paper")
    XCTAssertLessThan(try pixels(menu)[0], 90)
    XCTAssertGreaterThan(toolbar[0], 200)
    XCTAssertTrue(try pixels(optionD) == printed, "Switching appearance recolored text, paper, grid or ink")
    XCTAssertTrue(undo.isEnabled)
    open()
    XCTAssertTrue(dark.isSelected && green.isSelected && app.buttons["方格"].firstMatch.isSelected)
    capture("dark-settings")
    app.buttons["米黄"].firstMatch.tap()
    close()
    XCTAssertFalse(try pixels(optionD) == printed)
    XCTAssertLessThan(try pixels(menu)[0], 90)
    app.terminate()
    try start(fingerDrawing: false)
    open()
    XCTAssertTrue(dark.isSelected && app.buttons["米黄"].firstMatch.isSelected)
    app.buttons["纯白"].firstMatch.tap()
    app.buttons["点阵"].firstMatch.tap()
    app.buttons["appearance.system"].firstMatch.tap()
    close()
    print("HISTORY toolbar changes independently of paper, lettering, grid and handwriting")
  }

  func testQuestionFormatAndPaperColor() throws {
    continueAfterFailure = false
    let device = XCUIDevice.shared
    let initial = device.orientation
    defer { device.orientation = initial }
    device.orientation = .landscapeLeft
    try start(fingerDrawing: false)

    let menu = app.buttons["纸张与手势"].firstMatch
    let green = app.buttons["豆绿"].firstMatch
    func openSettings() {
      menu.tap()
      XCTAssertTrue(green.waitForExistence(timeout: 4))
    }
    func closeSettings() {
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.12, dy: 0.82)).tap()
      XCTAssertTrue(green.waitForNonExistence(timeout: 4))
    }
    func capture(_ name: String) {
      let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
      attachment.name = name
      attachment.lifetime = .keepAlways
      add(attachment)
    }

    openSettings()
    app.buttons["原版"].firstMatch.tap()
    app.buttons["空白"].firstMatch.tap()
    closeSettings()
    let original = optionD.frame
    openSettings()
    app.buttons["舒适"].firstMatch.tap()
    green.tap()
    XCTAssertTrue(app.buttons["空白"].firstMatch.isSelected)
    XCTAssertTrue(green.isSelected)
    capture("paper-settings")
    closeSettings()
    let comfortable = optionD.frame
    if app.frame.width >= 960 { XCTAssertGreaterThan(comfortable.width, original.width) }
    XCTAssertGreaterThan(comfortable.height, original.height)
    capture("comfortable-landscape")
    optionD.tap()
    XCTAssertTrue(optionD.isSelected)
    openSettings()
    app.buttons["大字"].firstMatch.tap()
    app.buttons["方格"].firstMatch.tap()
    closeSettings()
    XCTAssertGreaterThan(optionD.frame.height, comfortable.height)
    XCTAssertTrue(optionD.isSelected)
    let portraitWidth = min(app.frame.width, app.frame.height)
    device.orientation = .portrait
    // The orientation notification can arrive while the row is still rotating.
    let settled = NSPredicate { _, _ in
      abs(self.optionD.frame.width - (portraitWidth - 64)) < 1
    }
    wait(for: [XCTNSPredicateExpectation(predicate: settled, object: nil)], timeout: 5)
    capture("large-portrait")
    app.terminate()
    try start(fingerDrawing: false)
    openSettings()
    XCTAssertTrue(app.buttons["大字"].firstMatch.isSelected)
    XCTAssertTrue(app.buttons["方格"].firstMatch.isSelected)
    XCTAssertTrue(green.isSelected)
    app.buttons["舒适"].firstMatch.tap()
    app.buttons["点阵"].firstMatch.tap()
    app.buttons["纯白"].firstMatch.tap()
    closeSettings()
    print("HISTORY question layout, rotation and paper preferences passed")
  }

  func testHistory() throws {
    continueAfterFailure = true
    try start(fingerDrawing: true)
    let origin = app.coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.72))
    let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.76, dy: 0.78))
    origin.press(forDuration: 0.12, thenDragTo: end)
    try check("draw", visible: true)
    undo.tap()
    try check("toolbar-undo", visible: false)
    redo.tap()
    try check("toolbar-redo", visible: true)
    let area = optionD
    area.tap(withNumberOfTaps: 2, numberOfTouches: 2)
    try check("two-touch-undo", visible: false)
    area.tap(withNumberOfTaps: 2, numberOfTouches: 3)
    try check("three-touch-redo", visible: true)
    // Switching out of finger browsing must restore Pencil input as well.
    browse.tap()
    XCTAssertTrue(browse.isSelected)
    XCTAssertTrue(optionD.isEnabled)
    app.buttons["纸张与手势"].firstMatch.tap()
    let finger = app.switches["允许手指书写"].firstMatch
    XCTAssertTrue(finger.waitForExistence(timeout: 3))
    finger.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap()
    XCTAssertEqual(finger.value as? String, "0")
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.16, dy: 0.72)).tap()
    XCTAssertFalse(browse.exists)
    XCTAssertTrue(app.buttons["书写笔"].firstMatch.isSelected)
    area.tap(withNumberOfTaps: 2, numberOfTouches: 2)
    try check("pencil-mode-undo", visible: false)
    area.tap(withNumberOfTaps: 2, numberOfTouches: 3)
    try check("pencil-mode-redo", visible: true)
    XCTAssertTrue(confirm.exists)
    XCTAssertFalse(confirm.isEnabled, "Multi-touch gestures should not select an answer")
    undo.tap()
    area.tap(withNumberOfTaps: 2, numberOfTouches: 3)
    try check("mixed-redo", visible: true)
    area.tap(withNumberOfTaps: 2, numberOfTouches: 2)
    redo.tap()
    try check("mixed-toolbar-redo", visible: true)
    XCTAssertFalse(confirm.isEnabled)
    optionD.tap()
    XCTAssertTrue(clear.isEnabled)
    clear.tap()
    XCTAssertFalse(clear.isEnabled)
    XCTAssertTrue(optionD.isSelected)
    XCTAssertEqual(try countInk("single-tap-clear"), 0)
    undo.tap()
    XCTAssertTrue(clear.isEnabled)
    XCTAssertEqual(try countInk("clear-undo"), originalInkPixels)
    redo.tap()
    XCTAssertEqual(try countInk("clear-redo"), 0)
    XCTAssertTrue(optionD.isSelected)
  }

  func testSwipeBoundsAndInk() throws {
    try start(fingerDrawing: false)
    let first = app.buttons["答题卡，第 1 题，共 2 题"].firstMatch
    let last = app.buttons["答题卡，第 2 题，共 2 题"].firstMatch
    optionD.tap()
    let pull = optionD.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.5))
    pull.press(forDuration: 0.06, thenDragTo: pull.withOffset(CGVector(dx: -74, dy: 0)),
               withVelocity: .slow, thenHoldForDuration: 0.4)
    XCTAssertTrue(first.exists)
    XCTAssertTrue(optionD.isSelected)
    optionD.swipeRight()
    XCTAssertTrue(first.exists)
    optionD.swipeLeft()
    XCTAssertTrue(last.waitForExistence(timeout: 3))
    XCTAssertFalse(optionD.isSelected)
    optionD.swipeLeft()
    XCTAssertTrue(last.exists)
    optionD.swipeRight()
    XCTAssertTrue(first.waitForExistence(timeout: 3))
    XCTAssertTrue(optionD.isSelected)
    XCTAssertFalse(undo.isEnabled)
  }

  func testFingerBrowseToggle() throws {
    try start(fingerDrawing: true)
    XCTAssertFalse(optionD.isEnabled)
    browse.tap()
    XCTAssertTrue(browse.isSelected)
    XCTAssertTrue(optionD.isEnabled)
    optionD.tap()
    XCTAssertTrue(optionD.isSelected)
    XCTAssertFalse(undo.isEnabled)
    browse.tap()
    XCTAssertFalse(browse.isSelected)
    XCTAssertFalse(optionD.isEnabled)
    XCTAssertTrue(app.buttons["书写笔"].firstMatch.isSelected)
    XCTAssertTrue(optionD.isSelected)
  }

  // XCUITest generates direct contacts. Exercise the shared ink path over the
  // option while finger drawing is enabled, without pretending it is a stylus.
  func testOptionWriting() throws {
    try verifyOptionWriting(pencilProxy: false)
  }

  // In a separate launch only, the disposable simulator copy translates
  // direct input into Pencil input at the app's input boundary. This exercises
  // the Pencil branch and keeps the answer tap active, without claiming to
  // simulate hardware pressure, palm rejection or UIKit stylus dispatch.
  func testPencilProxyOverEnabledOption() throws {
    try verifyOptionWriting(pencilProxy: true)
  }

  private func verifyOptionWriting(pencilProxy: Bool) throws {
    continueAfterFailure = false
    try start(fingerDrawing: !pencilProxy, pencilProxy: pencilProxy)
    if pencilProxy { XCTAssertTrue(optionD.isEnabled) }
    let origin = optionD.coordinate(withNormalizedOffset: CGVector(dx: 0.13, dy: 0.42))
    let end = optionD.coordinate(withNormalizedOffset: CGVector(dx: 0.88, dy: 0.58))
    XCTAssertEqual(try countInk("option-blank", onOption: true), 0)
    origin.tap()
    let dot = try countInk("option-dot", onOption: true)
    XCTAssertGreaterThan(dot, 10)
    XCTAssertFalse(confirm.isEnabled)
    undo.tap()
    XCTAssertEqual(try countInk("option-dot-undo", onOption: true), 0)
    end.press(forDuration: 0.08, thenDragTo: origin, withVelocity: .fast, thenHoldForDuration: 0)
    XCTAssertTrue(app.buttons["答题卡，第 1 题，共 2 题"].firstMatch.exists)
    let line = try countInk("option-stroke", onOption: true)
    XCTAssertGreaterThan(line, 500)
    XCTAssertFalse(confirm.isEnabled)
    XCTAssertFalse(optionD.isSelected)
    undo.tap()
    XCTAssertEqual(try countInk("option-stroke-undo", onOption: true), 0)
    redo.tap()
    XCTAssertEqual(try countInk("option-stroke-redo", onOption: true), line)
    XCTAssertFalse(confirm.isEnabled)
    print(
      "HISTORY option pencilProxy=\(pencilProxy) dot=\(dot) line=\(line) restored, no selection")
  }

  func testFingerScrollAndSelect() throws {
    continueAfterFailure = false
    try start(fingerDrawing: false)
    let before = optionD.frame.midY
    let origin = optionD.coordinate(withNormalizedOffset: CGVector(dx: 0.55, dy: 0.5))
    let end = origin.withOffset(CGVector(dx: 0, dy: -155))
    origin.press(forDuration: 0.06, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.15)
    let moved = before - optionD.frame.midY
    XCTAssertGreaterThan(moved, 30, "The sheet must actually scroll")
    XCTAssertFalse(confirm.isEnabled)
    XCTAssertFalse(optionD.isSelected)
    XCTAssertFalse(undo.isEnabled)
    // Use a physical hit point, so a VoiceOver action cannot mask a broken tap.
    optionD.coordinate(withNormalizedOffset: CGVector(dx: 0.28, dy: 0.5)).tap()
    let enabled = confirm.wait(for: \.isEnabled, toEqual: true, timeout: 2)
    let ink = try countInk("option-finger-selected", onOption: true)
    XCTAssertTrue(enabled)
    XCTAssertTrue(optionD.isSelected)
    XCTAssertFalse(undo.isEnabled)
    XCTAssertEqual(ink, 0)
    print("HISTORY option scroll=\(moved), no selection on drag, selected D by finger without ink")
  }
}
