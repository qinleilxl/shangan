import CryptoKit
import SwiftUI

struct Stroke: Codable, Identifiable, Equatable {
  var id: String
  let tool, color: String
  let width: Double
  let area: String
  var points: [[Double]]
  var pattern: String? = nil
  var aspect: Double? = nil
  var tip: Double? = nil
  var sensitivity: Double? = nil
}
struct InkSnapshot: Codable, Equatable {
  var revision = ""
  var strokes: [Stroke] = []
}
struct InkWrite: Encodable {
  let id, question, revision: String
  let strokes: [Stroke]
}
@MainActor final class Notebook: ObservableObject {
  let site: Site
  let id, question: String
  let localOnly: Bool
  let readOnly: Bool
  private let account: String?
  private(set) var pageExtent: CGFloat = 0
  @Published private(set) var strokes: [Stroke] = [] {
    didSet {
      // Appended strokes share the previous point arrays. Only inspect the
      // new samples, and recompute on edits that can shrink the page.
      if strokes.count == oldValue.count + 1, strokes.dropLast().elementsEqual(oldValue),
        let last = strokes.last
      {
        pageExtent = max(pageExtent, Self.extent(last))
      } else {
        pageExtent = strokes.reduce(0) { max($0, Self.extent($1)) }
      }
    }
  }
  private static func extent(_ stroke: Stroke) -> CGFloat {
    guard stroke.area == "page" else { return 0 }
    let bottom = stroke.points.reduce(0.0) { $1.count > 1 ? max($0, $1[1]) : $0 }
    return bottom * (stroke.aspect ?? 1)
  }
  @Published private(set) var ready = false
  @Published private(set) var status = "正在同步草稿…"
  @Published var conflict: InkSnapshot?
  @Published private(set) var failed = false
  private var history: [[Stroke]] = []
  private var future: [[Stroke]] = []
  private var revision = ""
  private var hasBaseline = false
  private var dirty = false
  var hasUnsavedInk: Bool { dirty || conflict != nil }
  private var scheduled: Task<Void, Never>?
  private var transfer: Task<Void, Never>?
  var canUndo: Bool { !history.isEmpty }
  var canRedo: Bool { !future.isEmpty }
  private let file: DraftFile
  private var ownedVersion: UUID?
  private let legacyURL: URL?

  // A blank revision can mean either “not downloaded yet” or “known empty”.
  // Older pending files were always created after the first read.
  private struct Draft: Codable {
    let revision: String
    let strokes: [Stroke]
    let hasBaseline: Bool?
    // Old files were all pending. A confirmed copy is for display, never a
    // reason to post a snapshot back on the next launch.
    let synced: Bool?
  }

  // Keep JSON traversal and atomic replacements off the pencil's main thread.
  // Immutable snapshots share their point buffers with the undo stack.
  private actor Storage {
    static let shared = Storage()

    func encode(_ write: InkWrite) throws -> Data { try JSONEncoder().encode(write) }

    func replace(_ draft: Draft?, at file: URL) throws {
      guard let draft else {
        if FileManager.default.fileExists(atPath: file.path) {
          try FileManager.default.removeItem(at: file)
        }
        return
      }
      try FileManager.default.createDirectory(
        at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
      let data = try JSONEncoder().encode(draft)
      #if os(iOS)
        try data.write(to: file, options: [.atomic, .completeFileProtection])
      #else
        try data.write(to: file, options: .atomic)
      #endif
    }
  }

  // One mailbox per question, shared even when the same page is reopened
  // before an earlier save finishes. A tombstone is also a pending snapshot.
  @MainActor private final class DraftFile {
    private static let opened = NSMapTable<NSURL, DraftFile>.strongToWeakObjects()
    static func open(_ url: URL) -> DraftFile {
      if let found = opened.object(forKey: url as NSURL) { return found }
      let file = DraftFile(url)
      opened.setObject(file, forKey: url as NSURL)
      return file
    }

    let url: URL
    private(set) var version = UUID()
    private var latest: Draft?
    private weak var owner: Notebook?
    private var writer: Task<Void, Never>?
    private var needsRetry = false
    private init(_ url: URL) { self.url = url }

    func read() throws -> Draft? {
      if writer != nil || needsRetry { return latest }
      guard FileManager.default.fileExists(atPath: url.path) else { return nil }
      return try JSONDecoder().decode(Draft.self, from: Data(contentsOf: url))
    }

    func enqueue(_ draft: Draft?, from owner: Notebook) {
      self.owner = owner
      version = UUID()
      latest = draft
      start()
    }

    private func start() {
      guard writer == nil else { return }
      writer = Task { [self] in
        defer { writer = nil }
        while true {
          let writing = version
          do {
            try await Storage.shared.replace(latest, at: url)
            // Skip every superseded snapshot, leaving at most one queued.
            guard writing == version else { continue }
            latest = nil
            if needsRetry, let owner, owner.localOnly {
              owner.failed = false
              owner.status = "保存在本机"
            }
            needsRetry = false
          } catch {
            guard writing == version else { continue }
            needsRetry = true
            if latest != nil {
              owner?.failed = true
              owner?.status = "本机保存失败，请勿退出"
            }
          }
          return
        }
      }
    }

    func flush() async {
      if needsRetry { start() }
      await writer?.value
    }
  }

  init(
    site: Site, id: String, question: String, localOnly: Bool = false, readOnly: Bool = false,
    directory: URL = URL.applicationSupportDirectory.appending(path: "ShanganPencil")
  ) {
    self.site = site
    self.id = id
    self.question = question
    self.localOnly = localOnly
    self.readOnly = readOnly
    self.account = site.account
    func url(_ prefix: String) -> URL {
      let key = SHA256.hash(data: Data((Service.origin + "/" + prefix + id + "/" + question).utf8)).map {
        String(format: "%02x", $0)
      }.joined()
      return directory.appending(path: key + ".json")
    }
    legacyURL = localOnly ? nil : url("")
    file = DraftFile.open(url(localOnly ? "" : (site.account ?? "guest") + "/"))
    restore()
  }

  // The canvas is interactive before SwiftUI starts its .task or any network work.
  private func restore() {
    do {
      ownedVersion = file.version
      let legacy = legacyURL.map { DraftFile.open($0) }
      if let draft = try file.read() ?? legacy?.read() {
        revision = draft.revision
        strokes = draft.strokes
        hasBaseline = draft.hasBaseline ?? true
        dirty = !localOnly && draft.synced != true
      }
      ready = true
      failed = false
      status = localOnly ? "保存在本机" : (dirty ? "草稿待同步" : "正在同步草稿…")
    } catch {
      // Never overwrite a protected or damaged local draft with a fresh blank page.
      failed = true
      status = "本机草稿未能读取，点按重试"
    }
  }

  private func cache(updatingRevision: Bool = false) {
    guard !readOnly else { return }
    if updatingRevision && ownedVersion != file.version { return }
    let draft = Draft(revision: revision, strokes: strokes, hasBaseline: hasBaseline, synced: !dirty)
    file.enqueue(draft, from: self)
    ownedVersion = file.version
  }

  private func keepConfirmedCopy() {
    guard !dirty, !readOnly else { return }
    cache(updatingRevision: true)
  }

  private func read() async throws -> InkSnapshot {
    try await site.request(Service.path("/api/ink", ["id": id, "question": question]))
  }

  func open() async {
    if !ready { restore() }
    guard ready, conflict == nil else { return }
    if readOnly && dirty {
      status = "本机待同步笔迹"
      return
    }
    if readOnly { status = "正在读取笔迹…" }
    if localOnly {
      await file.flush()
      return
    }
    await synchronize()
  }

  func replace(_ area: String, with selected: [Stroke]) {
    let original = strokes.filter { $0.area == area }
    guard original != selected, ready else { return }
    change(strokes.filter { $0.area != area } + selected)
  }

  func change(_ new: [Stroke]) {
    guard !readOnly, ready, new != strokes else { return }
    history.append(strokes)
    if history.count > 24 { history.removeFirst() }
    future = []
    apply(new)
  }

  func undo() {
    if let previous = history.popLast() {
      future.append(strokes)
      apply(previous)
    }
  }

  func redo() {
    if let next = future.popLast() {
      history.append(strokes)
      apply(next)
    }
  }

  private func apply(_ value: [Stroke]) {
    strokes = value
    dirty = !localOnly
    if failed != (conflict != nil) { failed = conflict != nil }
    let nextStatus = localOnly ? "保存在本机" : (failed ? "草稿有冲突，点按核对" : "草稿待同步")
    if status != nextStatus { status = nextStatus }
    cache()
    guard dirty, conflict == nil else { return }
    scheduled?.cancel()
    scheduled = Task { [self] in
      do { try await Task.sleep(for: .milliseconds(550)) } catch { return }
      scheduled = nil
      await save()
    }
  }

  func save() async {
    guard !readOnly else { return }
    if dirty, !localOnly, conflict == nil { await synchronize() }
    await file.flush()
  }

  // One writer per page. A slow GET and a debounced save join the same task.
  // Its lifetime is independent of the SwiftUI view that started it.
  private func synchronize() async {
    scheduled?.cancel()
    scheduled = nil
    if let transfer {
      await transfer.value
      return
    }
    let work = Task { [self] in
      defer { transfer = nil }
      await exchange()
    }
    transfer = work
    await work.value
  }

  private func receive(_ remote: InkSnapshot) -> Bool {
    // No object is different from an explicit clear (a new revision with
    // zero strokes). Never erase a known drawing on an unversioned miss.
    if remote.revision.isEmpty && !revision.isEmpty && !strokes.isEmpty {
      // A preview can retry the read, but cannot resolve a write conflict.
      if readOnly { failed = true } else { showConflict(remote) }
      status = "未找到原笔迹文件，已保留本机副本"
      return false
    }
    if !hasBaseline {
      // Nothing drawn before this GET could have intentionally deleted an unseen
      // remote stroke. Rebase undo and redo too, so undo never erases old work.
      let ids = Set(remote.strokes.map(\.id))
      func merged(_ local: [Stroke]) -> [Stroke] {
        remote.strokes + local.filter { !ids.contains($0.id) }
      }
      history = history.map(merged)
      future = future.map(merged)
      strokes = merged(strokes)
      revision = remote.revision
      hasBaseline = true
      dirty = strokes != remote.strokes
      if dirty { cache(updatingRevision: true) }
    } else if dirty {
      // A refresh started while clean, but the user edited before it finished.
      if remote.revision != revision {
        if strokes == remote.strokes { accept(remote) } else { showConflict(remote) }
      }
    } else if remote.revision != revision {
      accept(remote)
    }
    return conflict == nil
  }

  private func showConflict(_ remote: InkSnapshot) {
    conflict = remote
    failed = true
    status = "草稿有冲突，点按核对"
  }

  private func exchange() async {
    do {
      guard site.account == account else { throw CloudError(status: 401, message: "账号已切换") }
      let firstRead = !hasBaseline
      var uploaded = false
      if !hasBaseline || !dirty {
        guard receive(try await read()) else { return }
      }
      while dirty {
        guard !readOnly, ownedVersion == file.version, site.account == account else { return }
        let sent = strokes
        let write = InkWrite(id: id, question: question, revision: revision, strokes: sent)
        let bytes = try await Storage.shared.encode(write)
        guard ownedVersion == file.version, site.account == account else { return }
        guard bytes.count <= 2 * 1024 * 1024 else {
          throw CloudError(status: 413, message: "笔迹超过单题上限，请擦除部分笔画。")
        }
        let response: InkSnapshot = try await site.send("/api/ink", data: bytes)
        uploaded = true
        revision = response.revision
        dirty = strokes != sent
        if dirty { cache(updatingRevision: true) }
      }
      if uploaded || (firstRead && !revision.isEmpty) { keepConfirmedCopy() }
      failed = false
      status = "草稿已同步"
    } catch let error as CloudError where error.status == 409 {
      if site.account == account, let latest = try? await read() {
        if latest.strokes == strokes { accept(latest) } else { showConflict(latest) }
      } else {
        failed = true
        status = "草稿未同步，点按重试"
      }
    } catch {
      failed = true
      status = (error as? CloudError)?.status == 413 ? "草稿过大，请减少笔迹" :
        (!dirty && !strokes.isEmpty ? "读取失败，正在显示本机副本" : "笔迹未同步，点按重试")
    }
  }

  func accept(_ snapshot: InkSnapshot) {
    hasBaseline = true
    revision = snapshot.revision
    // A new revision can simply acknowledge our last undo. Only replacing
    // the actual ink should invalidate the local timeline.
    if strokes != snapshot.strokes {
      history.removeAll()
      future.removeAll()
      strokes = snapshot.strokes
    }
    dirty = false
    failed = false
    conflict = nil
    keepConfirmedCopy()
    status = "草稿已同步"
  }

  func combine(_ remote: InkSnapshot) {
    let ids = Set(remote.strokes.map(\.id))
    let all = remote.strokes + strokes.filter { !ids.contains($0.id) }
    hasBaseline = true
    revision = remote.revision
    conflict = nil
    history = []
    future = []
    apply(all)
  }
}
