import UIKit
import XCTest

@MainActor final class HistoryUI: XCTestCase {
  private let app = XCUIApplication()
  private var originalInkPixels: Int?
  private var undo: XCUIElement { app.buttons["ink.undo"].firstMatch }
  private var redo: XCUIElement { app.buttons["ink.redo"].firstMatch }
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
    app.buttons["ink.attempt.current"].firstMatch.tap()
    XCTAssertTrue(app.staticTexts["这次作答没有已保存的笔迹"].waitForExistence(timeout: 6))
    XCTAssertTrue(app.staticTexts["我的答案 A"].exists)
    app.buttons["返回"].firstMatch.tap()
    XCTAssertTrue(history.waitForExistence(timeout: 6))
    print("HISTORY read-only versions switched and returned")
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
