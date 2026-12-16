import SwiftUI
import WebKit
import CryptoKit

// Resources belong to one authenticated Study. Replacing an entry detaches any
// older request, which can no longer publish into the new account or membership.
@MainActor final class LibraryResource<Value>: ObservableObject {
  @Published private(set) var value: Value?
  @Published private(set) var loading = false
  @Published private(set) var error: String?
  private var updatedAt = Date.distantPast
  private var pending: Task<Value, Error>?

  func read(force: Bool = false, _ fetch: @escaping @MainActor (Value?) async throws -> Value) async throws -> Value {
    if let pending { return try await pending.value }
    if !force, let value, Date().timeIntervalSince(updatedAt) < 1800 { return value }
    loading = true
    error = nil
    let task = Task {
      defer { loading = false; pending = nil }
      do {
        let next = try await fetch(value)
        value = next
        updatedAt = Date()
        return next
      } catch {
        self.error = error.localizedDescription
        throw error
      }
    }
    pending = task
    return try await task.value
  }
}

@MainActor final class LibraryReads {
  private var entries: [String: AnyObject] = [:]
  private var order: [String] = []
  func entry<T>(_ key: String) -> LibraryResource<T> {
    if let found = entries[key] as? LibraryResource<T> {
      order.removeAll { $0 == key }
      order.append(key)
      return found
    }
    let fresh = LibraryResource<T>()
    entries[key] = fresh
    order.append(key)
    if order.count > 80 { entries.removeValue(forKey: order.removeFirst()) }
    return fresh
  }
  func invalidate(_ key: String) {
    entries.removeValue(forKey: key)
    order.removeAll { $0 == key }
  }
}

// Stream and verify a candidate in the destination directory. A failed read,
// checksum, or write leaves both the previous bank and the WebKit records intact.
enum BankInstaller {
  struct Section: Decodable {
    let offset: Int
    let length: Int
    let digest: String
    init(from decoder: Decoder) throws {
      var row = try decoder.unkeyedContainer()
      offset = try row.decode(Int.self)
      length = try row.decode(Int.self)
      digest = try row.decode(String.self)
      guard row.isAtEnd else { throw invalid }
    }
  }
  struct Header: Decodable {
    let format: String
    let size: Int
    let directory: [String: Section]
  }
  static var invalid: CloudError {
    CloudError(status: 400, message: "题库不完整或格式不支持。请重新选择 .bank 文件，原有题库和记录已保留。")
  }
  static func install(_ file: URL, to target: URL) throws {
    let scoped = file.startAccessingSecurityScopedResource()
    defer { if scoped { file.stopAccessingSecurityScopedResource() } }
    guard file.pathExtension.lowercased() == "bank" else { throw invalid }
    let input = try FileHandle(forReadingFrom: file)
    defer { try? input.close() }
    let size = try input.seekToEnd()
    try input.seek(toOffset: 0)
    guard size > 16384, size <= 2147483648, let bytes = try input.read(upToCount: 16384),
      bytes.count == 16384,
      let header = try? JSONDecoder().decode(Header.self, from: Data(bytes.prefix { $0 != 10 })),
      header.format == "shangan-1", header.size == size,
      header.directory["bank/index.gz"] != nil, header.directory["media/index.bin"] != nil
    else { throw invalid }
    let folder = target.deletingLastPathComponent()
    let temp = folder.appendingPathComponent(UUID().uuidString + ".tmp")
    let fm = FileManager.default
    try fm.createDirectory(at: folder, withIntermediateDirectories: true)
    try bytes.write(to: temp)
    defer { try? fm.removeItem(at: temp) }
    let output = try FileHandle(forWritingTo: temp)
    defer { try? output.close() }
    var position = try output.seekToEnd()
    for (key, entry) in header.directory.sorted(by: { $0.value.offset < $1.value.offset }) {
      guard key.range(of: #"^(bank/(index\.gz|papers-\d+\.bin|search-\d+\.gz)|media/(index|pack-[0-9a-f]{16})\.bin)$"#,
        options: .regularExpression) != nil, entry.offset == position,
        (1...8388608).contains(entry.length), let chunk = try input.read(upToCount: entry.length),
        chunk.count == entry.length,
        SHA256.hash(data: chunk).map({ String(format: "%02x", $0) }).joined() == entry.digest
      else { throw invalid }
      try output.write(contentsOf: chunk)
      position += UInt64(entry.length)
    }
    guard position == size else { throw invalid }
    try output.synchronize()
    try output.close()
    if fm.fileExists(atPath: target.path) {
      _ = try fm.replaceItemAt(target, withItemAt: temp)
    } else {
      try fm.moveItem(at: temp, to: target)
    }
  }
}

// Serve ranges only from the selected private bank. No arbitrary paths or
// credentials are exposed to the page. The handler is detached before sign-in.
@MainActor private final class LocalBook: NSObject, WKScriptMessageHandlerWithReply {
  static var imported: URL {
    URL.applicationSupportDirectory.appendingPathComponent("Shangan.bank")
  }
  static var url: URL? {
    if FileManager.default.fileExists(atPath: imported.path) { return imported }
    return nil
  }
  func userContentController(_ userContentController: WKUserContentController,
    didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void
  ) {
    guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == Service.connect.host,
      let pair = message.body as? [Int], pair.count == 2, let url = Self.url,
      (0...Int(Int32.max)).contains(pair[0]), (1...8388608).contains(pair[1])
    else { replyHandler(nil, "读取范围无效"); return }
    Task {
      let encoded = await Task.detached(priority: .userInitiated) { () -> String? in
        do {
          let handle = try FileHandle(forReadingFrom: url)
          defer { try? handle.close() }
          try handle.seek(toOffset: UInt64(pair[0]))
          guard let bytes = try handle.read(upToCount: pair[1]), bytes.count == pair[1] else { return nil }
          return bytes.base64EncodedString()
        } catch { return nil }
      }.value
      replyHandler(encoded, encoded == nil ? "题库文件不完整" : nil)
    }
  }
}

// Login stays inside the system WebKit data store. Calls execute on the signed-in
// origin, with no extraction of browser cookies or access to the sign-in pages.
@MainActor
final class Site: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
  var onStudyChange: (() -> Void)?
  @Published var connected = false
  @Published var choosing = false
  var hasBank: Bool { LocalBook.url != nil }
  private var online: Bool {
    get { UserDefaults.standard.bool(forKey: "shangan.online") }
    set { UserDefaults.standard.set(newValue, forKey: "shangan.online") }
  }
  func start() {
    if online || hasBank { connect() } else { choosing = true }
  }
  func useOnline() { online = true; connect() }
  func useLocal() {
    online = false
    if hasBank { connect(local: true) }
    else { connected = false; choosing = true }
  }
  @Published private(set) var account: String?
  @Published var offerMerge = false
  @Published var hasLocalRecords = false
  @Published var authenticating = false
  var cloud: Bool { account != nil }
  @Published var issue: String?
  @Published var waiting = true
  lazy var browser: WKWebView = {
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .default()
    let view = WKWebView(frame: .zero, configuration: config)
    view.navigationDelegate = self
    view.uiDelegate = self
    return view
  }()
  private var localNavigation: WKNavigation?
  private var localPage = false
  private func detachBank() {
    browser.configuration.userContentController.removeScriptMessageHandler(forName: "localBank", contentWorld: .page)
  }
  func connect(local: Bool = false) {
    choosing = false
    connected = false
    account = nil
    hasLocalRecords = false
    offerMerge = false
    authenticating = false
    waiting = true
    issue = nil
    detachBank()
    guard let url = Bundle.main.url(forResource: "Offline", withExtension: "txt"),
      let script = try? String(contentsOf: url, encoding: .utf8)
    else {
      issue = "缺少本机练习组件，请更新应用。"
      waiting = false
      return
    }
    var setup = "window.shanganNative=true; window.shanganLocal=" + (local || !online ? "true;" : "false;")
    if LocalBook.url != nil {
      browser.configuration.userContentController.addScriptMessageHandler(
        LocalBook(), contentWorld: .page, name: "localBank")
      setup += """
        window.shanganReadPack=async (offset,length)=>{
          const s=atob(await window.webkit.messageHandlers.localBank.postMessage([offset,length]));
          const bytes=new Uint8Array(s.length);
          for(let i=0;i<s.length;i++) bytes[i]=s.charCodeAt(i);
          return bytes.buffer;
        };
        """
    }
    let html = "<!doctype html><meta charset=utf-8><script>" + setup
      + script.replacingOccurrences(of: "</script", with: "<\\/script") + "</script>"
    localNavigation = browser.loadHTMLString(html, baseURL: Service.connect)
  }
  func importBank(_ file: URL) async throws {
    let target = LocalBook.imported
    try await Task.detached(priority: .userInitiated) {
      try BankInstaller.install(file, to: target)
    }.value
    useLocal()
  }
  func authenticate(signIn: Bool) {
    online = signIn
    detachBank()
    localNavigation = nil
    connected = false
    account = nil
    authenticating = true
    issue = nil
    waiting = true
    offerMerge = false
    hasLocalRecords = false
    let path = signIn ? "/signin-with-chatgpt" : "/signout-with-chatgpt"
    guard let url = URL(string: Service.origin + path + "?return_to=%2Fipad-connect") else { return }
    browser.load(URLRequest(url: url))
  }
  func signOut() { authenticate(signIn: false) }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    waiting = false
    localPage = navigation === localNavigation
    guard let url = webView.url, url.scheme == "https", url.host == Service.connect.host else { return }
    if url.path == "/" { connect(); return }
    guard url.path == "/ipad-connect" else { return }
    if !localPage { connect(); return }
    Task {
      do {
        struct Login: Decodable {
          let cloud: Bool?
          let user: String?
          let account: String?
        }
        let login: Login
        do {
          login = try await request("/auth/me")
        } catch {
          guard navigation === localNavigation else { return }
          _ = try await browser.callAsyncJavaScript(
            "window.shanganGuest.preferLocal(); return true", arguments: [:], in: nil, contentWorld: .page)
          login = Login(cloud: false, user: nil, account: nil)
        }
        guard navigation === localNavigation else { return }
        guard webView.url == url else { return }
        let loggedIn = login.cloud == true && login.user != nil
        account = loggedIn ? login.account : nil
        guard !loggedIn || account != nil else {
          issue = "请先将站点更新到支持本机记录的版本。"
          return
        }
        authenticating = false
        issue = nil
        if let account {
          let pending = try? await browser.callAsyncJavaScript(
            "if (location.origin !== origin) return false; return await window.shanganGuest.pending()",
            arguments: ["origin": Service.origin], in: nil, contentWorld: .page)
          guard self.account == account, webView.url == url else { return }
          hasLocalRecords = pending as? Bool == true
          offerMerge = hasLocalRecords
        }
        connected = true
      } catch { issue = error.localizedDescription }
    }
  }

  func mergeLocalRecords() async throws {
    guard let account else { throw CloudError(status: 401, message: "请先登录。") }
    let result = try await browser.callAsyncJavaScript(
      """
      if (location.origin !== origin || location.pathname !== "/ipad-connect") return false;
      await window.shanganGuest.merge(account);
      return true;
      """, arguments: ["origin": Service.origin, "account": account], in: nil, contentWorld: .page)
    guard self.account == account, result as? Bool == true else {
      throw CloudError(status: 409, message: "合并未完成，请重新打开。")
    }
    hasLocalRecords = false
  }
  func webView(
    _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: Error
  ) { failure(error) }
  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    failure(error)
  }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { connect() }
  private func failure(_ error: Error) {
    guard (error as NSError).code != NSURLErrorCancelled else { return }
    waiting = false
    issue = error.localizedDescription
  }
  func webView(
    _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
    for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    if navigationAction.targetFrame == nil, navigationAction.request.url?.scheme == "https" {
      webView.load(navigationAction.request)
    }
    return nil
  }

  func request<T: Decodable>(_ path: String, body: [String: Any]? = nil) async throws -> T {
    let data = try body.map { try JSONSerialization.data(withJSONObject: $0) }
    return try await send(path, data: data)
  }

  func send<T: Decodable>(_ path: String, data: Data?) async throws -> T {
    guard let url = browser.url, url.scheme == "https", url.host == Service.connect.host,
      path.hasPrefix("/api/") || path == "/auth/me"
    else {
      throw CloudError(status: 401, message: "请重新登录私人学习空间。")
    }
    guard path == "/auth/me" || connected else {
      throw CloudError(status: 401, message: "正在切换学习空间。")
    }
    let currentAccount = account
    let page = localNavigation
    let value = try await browser.callAsyncJavaScript(
      """
      if (location.origin !== origin) return {status:401, text:""};
      const target = new URL(route, location.href);
      if (target.origin !== origin) return {status:403, text:""};
      let res;
      if (route==="/auth/me" && (window.shanganLocal || navigator.onLine===false)) {
        window.shanganGuest.preferLocal()
        return {status:200,text:JSON.stringify({cloud:false,user:null})}
      }
      if (route !== "/auth/me" && !account) {
        if (!window.shanganGuest) return {status:503,text:""};
        res = await window.shanganGuest.localRequest(route, payload ? JSON.parse(payload) : null);
      } else {
        const headers = account && route !== "/auth/me" ? {"X-Study-Account":account} : {};
        if (payload) headers["Content-Type"] = "application/json";
        const controller=new AbortController();
        const timeout=setTimeout(()=>controller.abort(),route==="/auth/me"?2500:15000);
        try { res = await fetch(target, {signal:controller.signal,credentials:"same-origin",cache:"no-store",keepalive:route==="/api/clock",
            headers, ...(payload ? {method:"POST",body:payload} : {})});
        if (route==="/auth/me" && (!res.ok || res.redirected)) throw Error();
        } finally {clearTimeout(timeout)}
      }
      if (!res.headers.get("Content-Type")?.includes("application/json")) return {status:401,text:""};
      return {status:res.status,text:await res.text()};
      """,
      arguments: [
        "origin": Service.origin, "route": path, "account": currentAccount ?? "",
        "payload": data.map { String(decoding: $0, as: UTF8.self) } ?? "",
      ],
      in: nil, contentWorld: .page)
    guard currentAccount == account, page === localNavigation else {
      throw CloudError(status: 409, message: "账号已切换，请重新打开。")
    }
    guard let value = value as? [String: Any], let status = value["status"] as? Int,
      let text = value["text"] as? String
    else { throw CloudError(status: 0, message: "连接异常，请重试。") }
    let bytes = Data(text.utf8)
    if status != 200 {
      if status == 401 && path != "/auth/me" {
        connected = false
        issue = "登录状态已改变，点按重新连接即可继续。"
      }
      let note = (try? JSONDecoder().decode([String: String].self, from: bytes))?["error"]
      throw CloudError(status: status, message: note ?? "未能同步，请检查网络和登录状态。")
    }
    if data != nil && path.hasPrefix("/api/") && path != "/api/clock" { onStudyChange?() }
    if T.self == InkSnapshot.self {
      let snapshot = try await Task.detached(priority: .userInitiated) {
        try JSONDecoder().decode(InkSnapshot.self, from: bytes)
      }.value
      if let result = snapshot as? T { return result }
    }
    return try JSONDecoder().decode(T.self, from: bytes)
  }
}
#if os(iOS)
  struct LoginWebView: UIViewRepresentable {
    let site: Site
    func makeUIView(context: Context) -> WKWebView { site.browser }
    func updateUIView(_ view: WKWebView, context: Context) {}
  }
#else
  struct LoginWebView: NSViewRepresentable {
    let site: Site
    func makeNSView(context: Context) -> WKWebView { site.browser }
    func updateNSView(_ view: WKWebView, context: Context) {}
  }
#endif
