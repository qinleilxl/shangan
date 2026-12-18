// Standalone test with no site, WebKit, device or credentials.
// From repo root: swiftc -parse-as-library iPad/Shangan/Notebook.swift iPad/Tests/NotebookSync.swift -o /private/tmp/test-ink-sync && /private/tmp/test-ink-sync
import Foundation

enum Service {
  static let origin = "https://offline.invalid"
  static func path(_ route: String, _ query: [String: String]) -> String { route }
}

struct CloudError: Error {
  let status: Int
  let message: String
}

@MainActor final class Site {
  var account: String? = "account-A"
  var snapshot = InkSnapshot()
  var getCount = 0
  var putCount = 0
  var offline = false
  var blockRead = false
  var blockWrite = false
  private var pause: CheckedContinuation<Void, Never>?

  func waitUntilBlocked() async {
    while pause == nil { await Task.yield() }
  }

  func resume() {
    pause?.resume()
    pause = nil
  }

  func request(_ path: String) async throws -> InkSnapshot {
    precondition(path == "/api/ink")
    getCount += 1
    if blockRead {
      blockRead = false
      await withCheckedContinuation { pause = $0 }
    }
    if offline { throw URLError(.notConnectedToInternet) }
    return snapshot
  }

  func send(_ path: String, data: Data) async throws -> InkSnapshot {
    precondition(path == "/api/ink")
    putCount += 1
    if blockWrite {
      blockWrite = false
      await withCheckedContinuation { pause = $0 }
    }
    if offline { throw URLError(.notConnectedToInternet) }
    let payload = try JSONDecoder().decode(InkSnapshot.self, from: data)
    guard snapshot.revision == payload.revision else {
      throw CloudError(status: 409, message: "changed")
    }
    snapshot = InkSnapshot(revision: UUID().uuidString, strokes: payload.strokes)
    return snapshot
  }
}

@main struct NotebookSyncTests {
  @MainActor static func main() async throws {
    let root = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: root) }
    func newBook(_ site: Site, _ question: String) -> Notebook {
      Notebook(site: site, id: "fixture", question: question, directory: root)
    }
    func stroke(_ id: String) -> Stroke {
      Stroke(
        id: id, tool: "pen", color: "#1F5599", width: 3, area: "paper",
        points: [[0.1, 0.2, 0.5], [0.3, 0.4, 0.5]])
    }
    let old = stroke("old")
    let backup = stroke("backup")
    let first = stroke("first")
    let second = stroke("second")
    do {
      let site = Site()
      let book = newBook(site, "versions")
      await book.open()
      book.change([first])
      await book.save()
      let confirmed = site.snapshot
      site.offline = true
      let again = newBook(site, "versions")
      precondition(again.strokes == [first] && !again.hasUnsavedInk)
      await again.open()
      precondition(again.failed && again.strokes == [first])
      site.offline = false
      let preview = Notebook(site: site, id: "fixture", question: "versions", readOnly: true, directory: root)
      await preview.open()
      preview.change([])
      await preview.save()
      precondition(preview.strokes == [first] && site.putCount == 1)
      site.snapshot = InkSnapshot()
      await again.open()
      precondition(again.conflict != nil && again.strokes == [first])
      precondition(newBook(site, "versions").strokes == [first])
      await preview.open()
      precondition(preview.failed && preview.conflict == nil && preview.strokes == [first])
      site.snapshot = InkSnapshot(revision: "restored", strokes: [backup])
      await preview.open()
      precondition(!preview.failed && preview.strokes == [backup] && site.putCount == 1)
      precondition(newBook(site, "versions").strokes == [first])
      let next = Notebook(site: site, id: "different", question: "versions", directory: root)
      precondition(next.strokes.isEmpty)
      site.account = "another"
      precondition(newBook(site, "versions").strokes.isEmpty)
      site.account = nil
      precondition(newBook(site, "versions").strokes.isEmpty)
      site.account = "account-A"
      site.snapshot = InkSnapshot(revision: "cleared", strokes: [])
      let cleared = newBook(site, "versions")
      await cleared.open()
      await cleared.save()
      precondition(newBook(site, "versions").strokes.isEmpty && site.putCount == 1)
      precondition(confirmed.strokes == [first])
      print("Confirmed copy survives offline load and missing object, honors clear, separates accounts and attempts")
    }
    do {
      let site = Site()
      let book = newBook(site, "same-content-revision")
      await book.open()
      book.change([first])
      book.change([first, second])
      book.undo()
      await book.save()
      precondition(book.strokes == [first] && book.canRedo && book.canUndo)
      site.snapshot.revision = "same-lines-new-revision"
      await book.open()
      precondition(book.canRedo && book.canUndo, "Same-content refresh discarded redo")
      book.redo()
      precondition(book.strokes == [first, second] && !book.canRedo)
      book.undo()
      // Recovering an acknowledged edit via a matching 409 must also keep the stack.
      site.snapshot.revision = "already-saved"
      await book.save()
      precondition(book.canRedo && book.canUndo && book.conflict == nil)
      book.redo()
      precondition(book.strokes == [first, second])
      await book.save()
      precondition(site.snapshot.strokes == [first, second])
      book.undo()
      book.change([first, backup])
      book.redo()
      precondition(!book.canRedo && book.strokes == [first, backup])
      await book.save()
      site.snapshot = InkSnapshot(revision: "edited-elsewhere", strokes: [old])
      await book.open()
      precondition(!book.canRedo && !book.canUndo && book.strokes == [old])
      print(
        "Undo and redo survive identical cloud revisions and acknowledgements, reset after different work"
      )
    }
    do {
      let site = Site()
      let isolated = root.appending(path: "continuous")
      func local() -> Notebook {
        Notebook(
          site: site, id: "fixture", question: "continuous", localOnly: true, directory: isolated)
      }
      let book = local()
      var expected = [first]
      let samples = (0..<80).map { i in [Double(i) / 100, Double(i) / 100, 0.5] }
      let clock = ContinuousClock()
      let start = clock.now
      for i in 0..<200 {
        expected.append(
          Stroke(
            id: "stroke-\(i)", tool: "pen", color: "#215CE8", width: 2.5,
            area: "page", points: samples, aspect: 2, tip: 0.75, sensitivity: 0.25))
        book.change(expected)
      }
      let elapsed = start.duration(to: clock.now)
      // No synchronous file creation during the entire burst. Reopen in this
      // same run-loop turn and then edit again while a flush is in flight.
      precondition(!FileManager.default.fileExists(atPath: isolated.path))
      let reopened = local()
      precondition(reopened.strokes == expected && reopened.pageExtent == 1.58)
      await Task.yield()
      expected.append(second)
      reopened.change(expected)
      await reopened.save()
      let file = try FileManager.default.contentsOfDirectory(
        at: isolated, includingPropertiesForKeys: nil)[0]
      let saved = try JSONDecoder().decode(InkSnapshot.self, from: Data(contentsOf: file))
      precondition(saved.strokes == expected && local().strokes == expected)
      precondition(site.getCount == 0 && site.putCount == 0)
      print(
        "200 rapid edits (16,000 samples), immediate reopen and disk flush passed in \(elapsed) of editing"
      )
    }
    do {
      let site = Site()
      let blocked = root.appending(path: "blocked")
      try Data([1]).write(to: blocked)
      let book = Notebook(
        site: site, id: "fixture", question: "storage", localOnly: true, directory: blocked)
      book.change([first])
      await book.save()
      precondition(book.failed && book.strokes == [first])
      try FileManager.default.removeItem(at: blocked)
      await book.open()
      let saved = Notebook(
        site: site, id: "fixture", question: "storage", localOnly: true, directory: blocked)
      precondition(!book.failed && saved.strokes == [first])
      print("Local write failure keeps the latest draft available for retry")
    }
    do {
      let book = newBook(Site(), "extent")
      let low = Stroke(
        id: "low", tool: "pen", color: "#112233", width: 2,
        area: "page", points: [[0.1, 0.5, 1], [0.2, 0.25, 1]])
      let high = Stroke(
        id: "high", tool: "marker", color: "#FFFF00", width: 8,
        area: "page", points: [[0.1, 0.75, 1]], aspect: 3)
      book.change([first])
      precondition(book.pageExtent == 0)
      book.change([first, low])
      precondition(book.pageExtent == 0.5)
      book.change([first, low, high])
      precondition(book.pageExtent == 2.25)
      book.undo()
      precondition(book.pageExtent == 0.5)
      book.redo()
      precondition(book.pageExtent == 2.25)
      book.change([])
      precondition(book.pageExtent == 0)
      book.accept(InkSnapshot(revision: "cloud", strokes: [high, first]))
      precondition(book.pageExtent == 2.25)
      await book.save()
      print("Page extent follows appends, undo, redo, clear and remote replacement")
    }
    do {
      let site = Site()
      site.snapshot = InkSnapshot(revision: "remote", strokes: [old])
      site.blockRead = true
      let book = newBook(site, "late-read")
      book.change([first])
      let read = Task { await book.open() }
      await site.waitUntilBlocked()
      let reopened = newBook(site, "late-read")
      reopened.change([first, second])
      site.resume()
      await read.value
      precondition(site.putCount == 0)
      precondition(newBook(site, "late-read").strokes == [first, second])
      await reopened.save()
      precondition(site.snapshot.strokes == [old, first, second] && site.putCount == 1)
      print("Late initial GET cannot publish over a newer page's local edits")
    }
    do {
      let site = Site()
      site.snapshot = InkSnapshot(revision: "existing", strokes: [old])
      site.blockRead = true
      let book = newBook(site, "read")
      precondition(book.ready)
      let opened = Task { await book.open() }
      await site.waitUntilBlocked()
      book.change([first])
      book.change([first, second])
      book.undo()
      precondition(book.strokes == [first] && book.canRedo)
      opened.cancel()  // SwiftUI navigated away during the initial load.
      let save = Task { await book.save() }
      await Task.yield()
      precondition(site.putCount == 0)
      site.resume()
      await opened.value
      await save.value
      precondition(site.getCount == 1 && site.putCount == 1)
      precondition(site.snapshot.strokes == [old, first])
      book.undo()
      precondition(book.strokes == [old])
      book.redo()
      book.redo()
      precondition(book.strokes == [old, first, second])
      await book.save()
      precondition(site.snapshot.strokes == book.strokes)
      print("First stroke, joined GET, cancelled view, rebased undo/redo passed")
    }
    do {
      let site = Site()
      site.offline = true
      site.snapshot = InkSnapshot(revision: "before", strokes: [old])
      let book = newBook(site, "offline")
      book.change([first])
      await book.open()
      precondition(book.ready && book.failed && site.putCount == 0)
      let restored = newBook(site, "offline")
      precondition(restored.ready && restored.strokes == [first])
      site.offline = false
      await restored.open()
      precondition(!restored.failed && site.snapshot.strokes == [old, first])
      precondition(site.putCount == 1)
      print("Offline first stroke and cold-start retry passed")
    }
    do {
      let site = Site()
      let book = newBook(site, "write")
      await book.open()
      site.blockWrite = true
      book.change([first])
      let save = Task { await book.save() }
      await site.waitUntilBlocked()
      book.change([first, second])
      site.resume()
      await save.value
      precondition(site.putCount == 2 && site.snapshot.strokes == [first, second])
      site.snapshot = InkSnapshot(revision: "other-device", strokes: [backup])
      book.change([second])
      await book.save()
      precondition(book.failed && book.conflict == site.snapshot && book.strokes == [second])
      book.combine(site.snapshot)
      await book.save()
      precondition(site.snapshot.strokes == [backup, second] && !book.failed)
      print("Concurrent edits, version conflict and manual merge passed")
    }
    do {
      let site = Site()
      site.snapshot = InkSnapshot(revision: "first-read", strokes: [old])
      let book = newBook(site, "refresh")
      await book.open()
      site.blockRead = true
      let refresh = Task { await book.open() }
      await site.waitUntilBlocked()
      book.change([])
      site.snapshot = InkSnapshot(revision: "new-edit", strokes: [backup])
      site.resume()
      await refresh.value
      precondition(book.strokes.isEmpty && book.conflict == site.snapshot)
      precondition(site.putCount == 0 && book.failed)
      book.accept(site.snapshot)
      precondition(book.strokes == [backup] && !book.failed)
      print("Concurrent clear and refresh preserve remote work")
    }
    do {
      let site = Site()
      let book = newBook(site, "rapid-reopen")
      await book.open()
      site.blockWrite = true
      book.change([first])
      let save = Task { await book.save() }
      await site.waitUntilBlocked()
      let reopened = newBook(site, "rapid-reopen")
      reopened.change([first, second])
      site.resume()
      await save.value
      let recovered = newBook(site, "rapid-reopen")
      precondition(recovered.strokes == [first, second])
      await recovered.open()
      precondition(recovered.conflict == site.snapshot)
      recovered.combine(site.snapshot)
      await recovered.save()
      precondition(site.snapshot.strokes == [first, second])
      print("Late response cannot remove a reopened page's newer draft")
    }
    do {
      let site = Site()
      let isolated = root.appending(path: "legacy")
      func originalBook() -> Notebook {
        Notebook(site: site, id: "fixture", question: "legacy", directory: isolated)
      }
      let book = originalBook()
      await book.open()
      site.offline = true
      book.change([first])
      await book.save()
      let file = try FileManager.default.contentsOfDirectory(
        at: isolated, includingPropertiesForKeys: nil)[0]
      try JSONEncoder().encode(InkSnapshot(revision: "", strokes: [first])).write(to: file)
      site.offline = false
      site.snapshot = InkSnapshot(revision: "new-device", strokes: [backup])
      let restored = originalBook()
      precondition(restored.strokes == [first])
      await restored.open()
      precondition(restored.conflict == site.snapshot && site.snapshot.strokes == [backup])
      print("Legacy unsent draft honors its original CAS revision")
    }
  }
}
