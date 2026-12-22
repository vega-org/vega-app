import Foundation
import UIKit
import WebKit
import UniformTypeIdentifiers
import React
import AVKit
import Network
import CryptoKit
import Security

private final class VegaPinnedSessionDelegate: NSObject, URLSessionDelegate, URLSessionTaskDelegate {
  private let expectedPin: String
  init(expectedPin: String) {
    self.expectedPin = expectedPin.lowercased()
    super.init()
  }
  func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge, completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
    guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
          let trust = challenge.protectionSpace.serverTrust else {
      completionHandler(.cancelAuthenticationChallenge, nil)
      return
    }
    let leaf: SecCertificate?
    if #available(iOS 15.0, *) {
      let chain = SecTrustCopyCertificateChain(trust) as? [SecCertificate]
      leaf = chain?.first
    } else {
      leaf = SecTrustGetCertificateAtIndex(trust, 0)
    }
    guard let cert = leaf else {
      completionHandler(.cancelAuthenticationChallenge, nil)
      return
    }
    let certData = SecCertificateCopyData(cert) as Data
    let actualPin = SHA256.hash(data: certData).map { String(format: "%02x", $0) }.joined()
    guard VegaIOS.constantTimeEquals(actualPin, expectedPin) else {
      completionHandler(.cancelAuthenticationChallenge, nil)
      return
    }
    SecTrustSetAnchorCertificates(trust, [cert] as CFArray)
    SecTrustSetAnchorCertificatesOnly(trust, true)
    SecTrustSetPolicies(trust, SecPolicyCreateBasicX509())
    var trustError: CFError?
    guard SecTrustEvaluateWithError(trust, &trustError) else {
      completionHandler(.cancelAuthenticationChallenge, nil)
      return
    }
    completionHandler(.useCredential, URLCredential(trust: trust))
  }
  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    completionHandler(nil)
  }
}

@objc(VegaIOS)
final class VegaIOS: NSObject, UIDocumentPickerDelegate {
  private var pickerResolve: RCTPromiseResolveBlock?
  private var pickerReject: RCTPromiseRejectBlock?
  private var exporting = false
  private var exportURL: URL?
  private var scopes: [String: URL] = [:]
  private var toast: UILabel?
  private let bookmarkKey = "vega.ios.folderBookmarks"
  private let pathQueue = DispatchQueue(label: "com.vega.ios.pathMonitor")
  private var pathMonitor: NWPathMonitor?
  private var latestPath: NWPath?
  private let transferLock = NSLock()
  private var pinnedSessions: [String: URLSession] = [:]
  private var activeTransferTasks: [String: URLSessionDataTask] = [:]
  private let maxChunkBytes = 4 * 1024 * 1024
  private let maxJsonResponseBytes = 2 * 1024 * 1024
  @objc static func requiresMainQueueSetup() -> Bool { true }
  override init() {
    super.init()
    restoreBookmarks()
    let monitor = NWPathMonitor()
    monitor.pathUpdateHandler = { [weak self] path in
      self?.latestPath = path
    }
    monitor.start(queue: pathQueue)
    pathMonitor = monitor
  }
  deinit {
    pathMonitor?.cancel()
    transferLock.lock()
    for task in activeTransferTasks.values { task.cancel() }
    activeTransferTasks.removeAll()
    for session in pinnedSessions.values { session.invalidateAndCancel() }
    pinnedSessions.removeAll()
    transferLock.unlock()
    for url in scopes.values { url.stopAccessingSecurityScopedResource() }
  }

  private func restoreBookmarks() {
    let saved = UserDefaults.standard.dictionary(forKey: bookmarkKey) as? [String: Data] ?? [:]
    for (path, data) in saved {
      var stale = false
      if let url = try? URL(resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale), url.startAccessingSecurityScopedResource() {
        scopes[path] = url
        if stale, let refreshed = try? url.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil) {
          var next = UserDefaults.standard.dictionary(forKey: bookmarkKey) as? [String: Data] ?? [:]
          next[path] = refreshed; UserDefaults.standard.set(next, forKey: bookmarkKey)
        }
      }
    }
  }
  static func presenter() -> UIViewController? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let windows = scenes.filter { $0.activationState == .foregroundActive }.flatMap { $0.windows }
    var vc = windows.first(where: { $0.isKeyWindow })?.rootViewController
    while let presented = vc?.presentedViewController { vc = presented }
    return vc
  }
  @objc func pickFolder(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      guard self.pickerResolve == nil, let presenter = Self.presenter() else { reject("PICKER_BUSY", "Another file picker is open", nil); return }
      self.pickerResolve = resolve; self.pickerReject = reject; self.exporting = false
      let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder], asCopy: false)
      picker.delegate = self; picker.allowsMultipleSelection = false
      presenter.present(picker, animated: true)
    }
  }
  @objc func pickVideo(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      guard self.pickerResolve == nil, let presenter = Self.presenter() else { reject("PICKER_BUSY", "Another file picker is open", nil); return }
      self.pickerResolve = resolve; self.pickerReject = reject; self.exporting = false
      // Open in place: retaining the security scope and bookmark avoids copying
      // multi-gigabyte files into temporary app storage just to play them.
      let types: [UTType] = [.movie, .video, .audio, UTType(filenameExtension: "mkv") ?? .data, UTType(filenameExtension: "webm") ?? .data]
      let picker = UIDocumentPickerViewController(forOpeningContentTypes: types, asCopy: false)
      picker.delegate = self; picker.allowsMultipleSelection = false
      presenter.present(picker, animated: true)
    }
  }
  @objc func restoreAccess(_ path: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      let raw = path.hasPrefix("file://") ? URL(string: path)?.path ?? path : path
      if let entry = self.scopes.sorted(by: { $0.key.count > $1.key.count }).first(where: { raw == $0.key || raw.hasPrefix($0.key + "/") }) {
        resolve(entry.value.path + raw.dropFirst(entry.key.count)); return
      }
      // App-container paths are re-rooted when iOS moves the sandbox after an update/restore.
      for directory in ["Documents", "Library"] {
        if let range = raw.range(of: "/" + directory + "/"), raw.contains("/Containers/Data/Application/") {
          resolve(NSHomeDirectory() + raw[range.lowerBound...]); return
        }
      }
      resolve(raw)
    }
  }
  @objc func exportText(_ name: String, text: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      guard self.pickerResolve == nil, let presenter = Self.presenter() else { reject("PICKER_BUSY", "Another file picker is open", nil); return }
      do {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appendingPathComponent(URL(fileURLWithPath: name).lastPathComponent)
        try text.write(to: url, atomically: true, encoding: .utf8)
        self.pickerResolve = resolve; self.pickerReject = reject; self.exporting = true; self.exportURL = url
        let picker = UIDocumentPickerViewController(forExporting: [url], asCopy: true)
        picker.delegate = self; presenter.present(picker, animated: true)
      } catch { reject("EXPORT_FAILED", error.localizedDescription, error) }
    }
  }
  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    if exporting { finishPicker(true); return }
    guard let url = urls.first else { finishPicker(NSNull()); return }
    let granted = url.startAccessingSecurityScopedResource()
    let ownFile = url.standardizedFileURL.path.hasPrefix(NSHomeDirectory() + "/") && FileManager.default.isReadableFile(atPath: url.path)
    guard granted || ownFile else { pickerReject?("FILE_ACCESS", "Cannot access this item. Select it again in Files.", nil); finishPicker(nil); return }
    do {
      let data = try url.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil)
      var saved = UserDefaults.standard.dictionary(forKey: bookmarkKey) as? [String: Data] ?? [:]
      saved[url.path] = data; UserDefaults.standard.set(saved, forKey: bookmarkKey)
      if granted {
        if let prior = scopes[url.path] { prior.stopAccessingSecurityScopedResource() }
        scopes[url.path] = url
      }
      finishPicker(["path": url.path, "uri": url.absoluteString, "name": url.lastPathComponent])
    } catch {
      if granted { url.stopAccessingSecurityScopedResource() }
      pickerReject?("BOOKMARK_FAILED", error.localizedDescription, error); finishPicker(nil)
    }
  }
  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { if exporting { finishPicker(false) } else { finishPicker(NSNull()) } }
  private func finishPicker(_ value: Any?) {
    let resolve = pickerResolve
    pickerResolve = nil; pickerReject = nil; exporting = false
    if let url = exportURL { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }; exportURL = nil
    if let value = value { resolve?(value) }
  }
  @objc func shareFile(_ path: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      guard let presenter = Self.presenter() else { reject("NO_WINDOW", "No active window", nil); return }
      let url = path.hasPrefix("file://") ? URL(string: path) : URL(fileURLWithPath: path)
      guard let url = url, FileManager.default.fileExists(atPath: url.path) else { reject("FILE_MISSING", "File is unavailable", nil); return }
      let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
      sheet.popoverPresentationController?.sourceView = presenter.view
      sheet.popoverPresentationController?.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
      sheet.completionWithItemsHandler = { _, completed, _, error in
        if let error = error { reject("SHARE_FAILED", error.localizedDescription, error) } else { resolve(completed) }
      }
      presenter.present(sheet, animated: true)
    }
  }
  @objc func writeText(_ path: String, text: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.global(qos: .utility).async {
      let url = URL(fileURLWithPath: path)
      let coordinator = NSFileCoordinator(filePresenter: nil)
      var coordinationError: NSError?
      var writeError: Error?
      coordinator.coordinate(writingItemAt: url, options: .forReplacing, error: &coordinationError) { destination in
        do { try text.write(to: destination, atomically: true, encoding: .utf8) }
        catch { writeError = error }
      }
      if let error = writeError ?? coordinationError { reject("WRITE_FAILED", error.localizedDescription, error) }
      else { resolve(true) }
    }
  }
  @objc func showToast(_ message: String, duration: Double) {
    DispatchQueue.main.async {
      guard let window = Self.presenter()?.view.window else { return }
      self.toast?.removeFromSuperview()
      let label = UILabel(); label.text = "  " + message + "  "; label.numberOfLines = 0; label.textAlignment = .center
      label.font = .preferredFont(forTextStyle: .subheadline); label.textColor = .white; label.backgroundColor = UIColor(white: 0.15, alpha: 0.96)
      label.layer.cornerRadius = 12; label.clipsToBounds = true; label.translatesAutoresizingMaskIntoConstraints = false
      window.addSubview(label); self.toast = label
      NSLayoutConstraint.activate([label.centerXAnchor.constraint(equalTo: window.centerXAnchor), label.bottomAnchor.constraint(equalTo: window.safeAreaLayoutGuide.bottomAnchor, constant: -80), label.widthAnchor.constraint(lessThanOrEqualTo: window.widthAnchor, constant: -40), label.heightAnchor.constraint(greaterThanOrEqualToConstant: 44)])
      UIAccessibility.post(notification: .announcement, argument: message)
      DispatchQueue.main.asyncAfter(deadline: .now() + min(max(duration, 1), 8)) { [weak label] in label?.removeFromSuperview() }
    }
  }
  @objc func importFile(_ value: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.global(qos: .userInitiated).async {
      guard let url = URL(string: value), url.isFileURL else { reject("FILE_URL", "Invalid file URL", nil); return }
      let granted = url.startAccessingSecurityScopedResource()
      defer { if granted { url.stopAccessingSecurityScopedResource() } }
      do {
        let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("Imports/" + UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let destination = folder.appendingPathComponent(url.lastPathComponent)
        try FileManager.default.copyItem(at: url, to: destination)
        resolve(destination.absoluteString)
      } catch { reject("IMPORT_FAILED", error.localizedDescription, error) }
    }
  }
  @objc func discoverLanSyncPeers(_ timeoutMs: Double, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    let clampedMs = max(250, min(5000, timeoutMs))
    DispatchQueue.global(qos: .utility).async {
      let fd = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP)
      if fd < 0 {
        resolve([])
        return
      }
      defer { close(fd) }
      var broadcast: Int32 = 1
      setsockopt(fd, SOL_SOCKET, SO_BROADCAST, &broadcast, socklen_t(MemoryLayout<Int32>.size))
      var tv = timeval(tv_sec: 0, tv_usec: 250_000)
      setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, socklen_t(MemoryLayout<timeval>.size))

      var addr = sockaddr_in()
      addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
      addr.sin_family = sa_family_t(AF_INET)
      addr.sin_port = UInt16(47833).bigEndian
      addr.sin_addr = in_addr(s_addr: INADDR_BROADCAST.bigEndian)
      let magic = Array("VEGA_SYNC_DISCOVER_V2".utf8)
      withUnsafePointer(to: &addr) {
        $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { ptr in
          _ = sendto(fd, magic, magic.count, 0, ptr, socklen_t(MemoryLayout<sockaddr_in>.size))
        }
      }

      let deadline = Date().addingTimeInterval(clampedMs / 1000.0)
      var endpoints = Set<String>()
      var buffer = [UInt8](repeating: 0, count: 1024)
      while Date() < deadline {
        var sender = sockaddr_in()
        var senderLen = socklen_t(MemoryLayout<sockaddr_in>.size)
        let n = withUnsafeMutablePointer(to: &sender) {
          $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { ptr in
            recvfrom(fd, &buffer, buffer.count, 0, ptr, &senderLen)
          }
        }
        if n <= 0 { continue }
        let data = Data(buffer[0..<n])
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              (obj["service"] as? String) == "vega-sync-v2",
              (obj["protocolVersion"] as? Int) == 2 else { continue }
        var ipBuf = [CChar](repeating: 0, count: Int(INET_ADDRSTRLEN))
        var sinAddr = sender.sin_addr
        if inet_ntop(AF_INET, &sinAddr, &ipBuf, socklen_t(INET_ADDRSTRLEN)) != nil {
          let ip = String(cString: ipBuf)
          endpoints.insert("https://\(ip):47832")
        }
      }
      let out = endpoints.sorted().map { ["endpoint": $0, "endpoints": [$0]] }
      resolve(out)
    }
  }
  @objc func showAirPlay() {
    DispatchQueue.main.async { Self.presenter()?.present(VegaRouteController(), animated: true) }
  }
  @objc func clearWebData(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) {
        HTTPCookieStorage.shared.removeCookies(since: .distantPast); resolve(true)
      }
    }
  }
  @objc func getNetworkTransportState(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    pathQueue.async {
      let path = self.latestPath ?? self.pathMonitor?.currentPath
      guard let active = path else {
        resolve(["connected": false, "interfaceKind": "none", "isMetered": true, "isRoaming": false, "hasInternet": false, "isVpn": false, "isRoamingUnknown": false])
        return
      }
      let isWifiOrWired = active.usesInterfaceType(.wifi) || active.usesInterfaceType(.wiredEthernet)
      let connected = active.status == .satisfied || isWifiOrWired
      if !connected {
        resolve(["connected": false, "interfaceKind": "none", "isMetered": true, "isRoaming": false, "hasInternet": false, "isVpn": false, "isRoamingUnknown": false])
        return
      }
      let interfaceKind: String
      if active.usesInterfaceType(.wifi) {
        interfaceKind = "wifi"
      } else if active.usesInterfaceType(.wiredEthernet) {
        interfaceKind = "ethernet"
      } else if active.usesInterfaceType(.cellular) {
        interfaceKind = "cellular"
      } else {
        interfaceKind = "other"
      }
      let isVpn = active.usesInterfaceType(.other)
      let isMetered = active.isExpensive || active.isConstrained
      let isRoamingUnknown = interfaceKind == "cellular"
      let hasInternet = active.status == .satisfied
      resolve([
        "connected": true,
        "interfaceKind": interfaceKind,
        "isMetered": isMetered,
        "isRoaming": false,
        "hasInternet": hasInternet,
        "isVpn": isVpn,
        "isRoamingUnknown": isRoamingUnknown,
      ])
    }
  }
  @objc func getAvailableStorageBytes(_ path: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.global(qos: .utility).async {
      let resolved = self.resolveReadablePath(path)
      let url = URL(fileURLWithPath: resolved)
      do {
        let values = try url.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey, .volumeAvailableCapacityKey])
        if let important = values.volumeAvailableCapacityForImportantUsage {
          resolve(Double(important))
        } else if let free = values.volumeAvailableCapacity {
          resolve(Double(free))
        } else {
          resolve(NSNull())
        }
      } catch {
        resolve(NSNull())
      }
    }
  }
  @objc func getBatteryState(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      UIDevice.current.isBatteryMonitoringEnabled = true
      let state = UIDevice.current.batteryState
      let level = UIDevice.current.batteryLevel
      let isCharging = state == .charging || state == .full
      let levelValue: Any = level >= 0 ? Double(level) : NSNull()
      let isPowerSaveMode = ProcessInfo.processInfo.isLowPowerModeEnabled
      resolve(["isCharging": isCharging, "batteryLevel": levelValue, "isPowerSaveMode": isPowerSaveMode])
    }
  }
  private func resolveReadablePath(_ path: String) -> String {
    let raw = path.hasPrefix("file://") ? URL(string: path)?.path ?? path : path
    if let entry = scopes.sorted(by: { $0.key.count > $1.key.count }).first(where: { raw == $0.key || raw.hasPrefix($0.key + "/") }) {
      return entry.value.path + raw.dropFirst(entry.key.count)
    }
    for directory in ["Documents", "Library"] {
      if let range = raw.range(of: "/" + directory + "/"), raw.contains("/Containers/Data/Application/") {
        return NSHomeDirectory() + raw[range.lowerBound...]
      }
    }
    return raw
  }
  @objc func sha256File(_ path: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.global(qos: .utility).async {
      do {
        let resolved = self.resolveReadablePath(path)
        let url = URL(fileURLWithPath: resolved)
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        var hasher = SHA256()
        var total: Int64 = 0
        while true {
          let chunk = handle.readData(ofLength: 128 * 1024)
          if chunk.isEmpty { break }
          hasher.update(data: chunk)
          total += Int64(chunk.count)
        }
        let digest = hasher.finalize().map { String(format: "%02x", $0) }.joined()
        resolve(["sha256": digest, "size": Double(total)])
      } catch {
        reject("SYNC_HASH_FAILED", error.localizedDescription, error)
      }
    }
  }
  static func constantTimeEquals(_ a: String, _ b: String) -> Bool {
    let ab = Array(a.utf8)
    let bb = Array(b.utf8)
    if ab.count != bb.count { return false }
    var diff: UInt8 = 0
    for i in 0..<ab.count { diff |= ab[i] ^ bb[i] }
    return diff == 0
  }
  private func isValidHex64(_ value: String) -> Bool {
    let clean = value.lowercased()
    return clean.count == 64 && clean.utf8.allSatisfy { ($0 >= 48 && $0 <= 57) || ($0 >= 97 && $0 <= 102) }
  }
  private func hexToData(_ hex: String) -> Data? {
    let clean = hex.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    guard clean.count % 2 == 0 else { return nil }
    var out = Data(capacity: clean.count / 2)
    var idx = clean.startIndex
    while idx < clean.endIndex {
      let next = clean.index(idx, offsetBy: 2)
      guard let byte = UInt8(clean[idx..<next], radix: 16) else { return nil }
      out.append(byte)
      idx = next
    }
    return out
  }
  private func isPrivateLanHost(_ rawHost: String) -> Bool {
    let host = rawHost.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
    if host.hasSuffix(".local") && host.range(of: #"^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.local$"#, options: .regularExpression) != nil {
      return true
    }
    let parts = host.split(separator: ".")
    if parts.count == 4, let a = Int(parts[0]), let b = Int(parts[1]), let c = Int(parts[2]), let d = Int(parts[3]),
       (0...255).contains(a), (0...255).contains(b), (0...255).contains(c), (0...255).contains(d) {
      return a == 127 || a == 10 || (a == 172 && (16...31).contains(b)) || (a == 192 && b == 168)
    }
    let bareV6 = host.split(separator: "%", maxSplits: 1).first.map(String.init) ?? host
    if bareV6 == "::1" { return true }
    if bareV6.contains(":") {
      if bareV6.range(of: #"^f[cd][0-9a-f]{2}:"#, options: .regularExpression) != nil { return true }
      if bareV6.range(of: #"^fe[89ab][0-9a-f]:"#, options: .regularExpression) != nil { return true }
    }
    return false
  }
  private func validatePrivateHttpsUrl(_ rawUrl: String) -> URL? {
    guard let url = URL(string: rawUrl.trimmingCharacters(in: .whitespacesAndNewlines)),
          url.scheme?.lowercased() == "https",
          url.user == nil,
          url.password == nil,
          url.query == nil,
          url.fragment == nil,
          let host = url.host,
          isPrivateLanHost(host),
          url.path.hasPrefix("/vega-sync/v2/") else {
      return nil
    }
    return url
  }
  private func stagingRootURL() -> URL {
    let base = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first
      ?? FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    let dir = base.appendingPathComponent("vega-sync-staging", isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir
  }
  private func validatedStagingURL(_ rawPath: String) -> URL? {
    let root = stagingRootURL().standardizedFileURL.resolvingSymlinksInPath()
    let clean = rawPath.hasPrefix("file://") ? (URL(string: rawPath)?.path ?? rawPath) : rawPath
    let target = URL(fileURLWithPath: clean).standardizedFileURL.resolvingSymlinksInPath()
    let prefix = root.path.hasSuffix("/") ? root.path : root.path + "/"
    return target.path.hasPrefix(prefix) ? target : nil
  }
  private func pinnedSession(for pinHex: String, wifiOnly: Bool = false) -> URLSession? {
    let normalized = pinHex.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    guard isValidHex64(normalized) else { return nil }
    let cacheKey = wifiOnly ? "\(normalized):wifi" : normalized
    transferLock.lock()
    defer { transferLock.unlock() }
    if let existing = pinnedSessions[cacheKey] { return existing }
    if pinnedSessions.count >= 8 {
      for old in pinnedSessions.values { old.invalidateAndCancel() }
      pinnedSessions.removeAll()
    }
    let cfg = URLSessionConfiguration.ephemeral
    cfg.tlsMinimumSupportedProtocolVersion = .TLSv12
    cfg.httpShouldSetCookies = false
    cfg.urlCache = nil
    cfg.requestCachePolicy = .reloadIgnoringLocalCacheData
    if wifiOnly {
      cfg.allowsCellularAccess = false
      cfg.allowsExpensiveNetworkAccess = false
    }
    let session = URLSession(configuration: cfg, delegate: VegaPinnedSessionDelegate(expectedPin: normalized), delegateQueue: nil)
    pinnedSessions[cacheKey] = session
    return session
  }
  @objc func pinnedHttpsRequest(_ url: String, pinnedCertSha256: String, method: String, headersJson: String, bodyText: String?, timeoutMs: Double, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    guard let safeUrl = validatePrivateHttpsUrl(url) else {
      reject("SYNC_TLS_URL_INVALID", "LAN sync requires a private https:// URL", nil); return
    }
    guard let session = pinnedSession(for: pinnedCertSha256) else {
      reject("SYNC_TLS_PIN_INVALID", "TLS certificate pin must be 64 hexadecimal characters", nil); return
    }
    var req = URLRequest(url: safeUrl, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: max(1, min(180, timeoutMs / 1000.0)))
    let upper = method.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
    guard upper == "GET" || upper == "POST" else {
      reject("SYNC_TLS_METHOD_INVALID", "Unsupported HTTP method", nil); return
    }
    req.httpMethod = upper
    if let hdrData = headersJson.data(using: .utf8),
       let hdrObj = try? JSONSerialization.jsonObject(with: hdrData) as? [String: Any] {
      for (key, value) in hdrObj {
        if let str = value as? String { req.setValue(str, forHTTPHeaderField: key) }
      }
    }
    if upper == "POST" {
      req.httpBody = (bodyText ?? "").data(using: .utf8)
      if req.value(forHTTPHeaderField: "Content-Type") == nil {
        req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
      }
    }
    let task = session.dataTask(with: req) { data, response, error in
      if let error = error {
        reject("SYNC_TLS_REQUEST_FAILED", error.localizedDescription, error); return
      }
      guard let http = response as? HTTPURLResponse else {
        reject("SYNC_TLS_REQUEST_FAILED", "Non-HTTP TLS response", nil); return
      }
      let payload = data ?? Data()
      if payload.count > self.maxJsonResponseBytes {
        reject("SYNC_TLS_TOO_LARGE", "Response exceeds maximum allowed size", nil); return
      }
      var headers: [String: String] = [:]
      for (k, v) in http.allHeaderFields {
        headers[String(describing: k).lowercased()] = String(describing: v)
      }
      resolve(["status": http.statusCode, "body": String(data: payload, encoding: .utf8) ?? "", "headers": headers])
    }
    task.resume()
  }
  @objc func downloadChunkToStaging(_ url: String, pinnedCertSha256: String, transferId: String, sessionId: String, seq: Double, sessionKeyHex: String, mediaKey: String, expectedDigestSha256: String, offset: Double, length: Double, requestEnvelopeJson: String, stagingPath: String, timeoutMs: Double, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    guard let safeUrl = validatePrivateHttpsUrl(url) else {
      reject("SYNC_CHUNK_DOWNLOAD_FAILED", "LAN sync requires a private https:// URL", nil); return
    }
    guard let targetUrl = validatedStagingURL(stagingPath) else {
      reject("SYNC_CHUNK_DOWNLOAD_FAILED", "Staging path escapes sync staging directory", nil); return
    }
    let seqNum = Int64(seq)
    let start = UInt64(max(0, offset))
    let len = Int(length)
    guard seqNum > 0, len > 0, len <= maxChunkBytes, let keyData = hexToData(sessionKeyHex), keyData.count == 32 else {
      reject("SYNC_CHUNK_DOWNLOAD_FAILED", "Invalid download chunk parameters", nil); return
    }
    guard let session = pinnedSession(for: pinnedCertSha256) else {
      reject("SYNC_CHUNK_DOWNLOAD_FAILED", "Invalid TLS certificate pin", nil); return
    }
    var req = URLRequest(url: safeUrl, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: max(5, min(180, timeoutMs / 1000.0)))
    req.httpMethod = "POST"
    req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
    req.httpBody = requestEnvelopeJson.data(using: .utf8)
    let task = session.dataTask(with: req) { data, response, error in
      self.transferLock.lock()
      self.activeTransferTasks.removeValue(forKey: transferId)
      self.transferLock.unlock()
      if let error = error {
        reject("SYNC_CHUNK_DOWNLOAD_FAILED", error.localizedDescription, error); return
      }
      guard let http = response as? HTTPURLResponse else {
        reject("SYNC_CHUNK_DOWNLOAD_FAILED", "Non-HTTP TLS response", nil); return
      }
      let body = data ?? Data()
      if !(200...299).contains(http.statusCode) {
        resolve(["ok": false, "status": http.statusCode, "bodyText": String(data: body, encoding: .utf8) ?? ""])
        return
      }
      let header = { (name: String) -> String in
        for (k, v) in http.allHeaderFields where String(describing: k).lowercased() == name {
          return String(describing: v)
        }
        return ""
      }
      let respSession = header("x-vega-session-id")
      let respSeq = Int64(header("x-vega-seq")) ?? -1
      let respOffset = UInt64(header("x-vega-offset")) ?? UInt64.max
      let respLen = Int(header("x-vega-length")) ?? -1
      let chunkSha = header("x-vega-chunk-sha256").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
      let rawKey = header("x-vega-media-key")
      let decodedMediaKey = rawKey.removingPercentEncoding ?? rawKey
      guard respSession == sessionId, respSeq == seqNum, respOffset == start, respLen == len, decodedMediaKey == mediaKey, self.isValidHex64(chunkSha) else {
        reject("SYNC_CHUNK_DOWNLOAD_FAILED", "Download chunk response metadata mismatch", nil); return
      }
      guard body.count == len + 28 else {
        reject("SYNC_CHUNK_DOWNLOAD_FAILED", "Download chunk frame size mismatch", nil); return
      }
      do {
        let iv = body.prefix(12)
        let inner = body.dropFirst(12)
        let ct = inner.dropLast(16)
        let tag = inner.suffix(16)
        let aad = Data("file:s2c:\(sessionId):\(seqNum):\(mediaKey):\(respOffset):\(respLen):\(chunkSha)".utf8)
        let sealed = try AES.GCM.SealedBox(nonce: AES.GCM.Nonce(data: iv), ciphertext: ct, tag: tag)
        let plaintext = try AES.GCM.open(sealed, using: SymmetricKey(data: keyData), authenticating: aad)
        guard plaintext.count == len else {
          reject("SYNC_CHUNK_DOWNLOAD_FAILED", "Decrypted chunk length mismatch", nil); return
        }
        let actualSha = SHA256.hash(data: plaintext).map { String(format: "%02x", $0) }.joined()
        guard VegaIOS.constantTimeEquals(actualSha, chunkSha) else {
          resolve(["ok": false, "status": 422, "bodyText": "{\"code\":\"checksum_mismatch\",\"error\":\"Downloaded chunk SHA-256 mismatch\"}"])
          return
        }
        let fm = FileManager.default
        try fm.createDirectory(at: targetUrl.deletingLastPathComponent(), withIntermediateDirectories: true)
        if !fm.fileExists(atPath: targetUrl.path) { fm.createFile(atPath: targetUrl.path, contents: nil) }
        let handle = try FileHandle(forUpdating: targetUrl)
        defer { try? handle.close() }
        try handle.seek(toOffset: start)
        try handle.write(contentsOf: plaintext)
        try handle.synchronize()
        resolve(["ok": true, "offset": Double(respOffset), "length": Double(respLen), "chunkSha256": chunkSha, "wireBytesReceived": Double(body.count)])
      } catch {
        reject("SYNC_CHUNK_DOWNLOAD_FAILED", error.localizedDescription, error)
      }
    }
    transferLock.lock()
    activeTransferTasks[transferId] = task
    transferLock.unlock()
    task.resume()
  }
  @objc func uploadChunkFromFile(_ url: String, pinnedCertSha256: String, transferId: String, sessionId: String, seq: Double, sessionKeyHex: String, sourceUriOrPath: String, offset: Double, length: Double, timeoutMs: Double, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.global(qos: .userInitiated).async {
      guard let safeUrl = self.validatePrivateHttpsUrl(url) else {
        reject("SYNC_CHUNK_UPLOAD_FAILED", "LAN sync requires a private https:// URL", nil); return
      }
      let seqNum = Int64(seq)
      let start = UInt64(max(0, offset))
      let len = Int(length)
      guard seqNum > 0, len > 0, len <= self.maxChunkBytes, let keyData = self.hexToData(sessionKeyHex), keyData.count == 32 else {
        reject("SYNC_CHUNK_UPLOAD_FAILED", "Invalid upload chunk parameters", nil); return
      }
      guard let session = self.pinnedSession(for: pinnedCertSha256) else {
        reject("SYNC_CHUNK_UPLOAD_FAILED", "Invalid TLS certificate pin", nil); return
      }
      do {
        let resolved = self.resolveReadablePath(sourceUriOrPath)
        let srcUrl = URL(fileURLWithPath: resolved)
        let handle = try FileHandle(forReadingFrom: srcUrl)
        defer { try? handle.close() }
        try handle.seek(toOffset: start)
        guard let plaintext = try handle.read(upToCount: len), plaintext.count == len else {
          reject("SYNC_CHUNK_UPLOAD_FAILED", "Unexpected end of file while reading chunk", nil); return
        }
        let chunkSha = SHA256.hash(data: plaintext).map { String(format: "%02x", $0) }.joined()
        let aad = Data("file:c2s:\(sessionId):\(seqNum):\(transferId):\(start):\(len):\(chunkSha)".utf8)
        let sealed = try AES.GCM.seal(plaintext, using: SymmetricKey(data: keyData), nonce: AES.GCM.Nonce(), authenticating: aad)
        var frame = Data(capacity: 12 + sealed.ciphertext.count + sealed.tag.count)
        frame.append(contentsOf: sealed.nonce)
        frame.append(sealed.ciphertext)
        frame.append(sealed.tag)
        var req = URLRequest(url: safeUrl, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: max(5, min(180, timeoutMs / 1000.0)))
        req.httpMethod = "POST"
        req.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        req.setValue(sessionId, forHTTPHeaderField: "x-vega-session-id")
        req.setValue(String(seqNum), forHTTPHeaderField: "x-vega-seq")
        req.setValue(transferId, forHTTPHeaderField: "x-vega-transfer-id")
        req.setValue(String(start), forHTTPHeaderField: "x-vega-offset")
        req.setValue(String(len), forHTTPHeaderField: "x-vega-length")
        req.setValue(chunkSha, forHTTPHeaderField: "x-vega-chunk-sha256")
        req.httpBody = frame
        let task = session.dataTask(with: req) { data, response, error in
          self.transferLock.lock()
          self.activeTransferTasks.removeValue(forKey: transferId)
          self.transferLock.unlock()
          if let error = error {
            reject("SYNC_CHUNK_UPLOAD_FAILED", error.localizedDescription, error); return
          }
          guard let http = response as? HTTPURLResponse else {
            reject("SYNC_CHUNK_UPLOAD_FAILED", "Non-HTTP TLS response", nil); return
          }
          let body = data ?? Data()
          resolve(["ok": (200...299).contains(http.statusCode), "status": http.statusCode, "bodyText": String(data: body, encoding: .utf8) ?? "", "chunkSha256": chunkSha, "wireBytesSent": Double(frame.count), "length": Double(len)])
        }
        self.transferLock.lock()
        self.activeTransferTasks[transferId] = task
        self.transferLock.unlock()
        task.resume()
      } catch {
        reject("SYNC_CHUNK_UPLOAD_FAILED", error.localizedDescription, error)
      }
    }
  }
  @objc func abortTransfer(_ transferId: String) {
    transferLock.lock()
    let task = activeTransferTasks.removeValue(forKey: transferId)
    transferLock.unlock()
    task?.cancel()
  }
}

private final class VegaRouteController: UIViewController {
  override func viewDidLoad() {
    super.viewDidLoad(); view.backgroundColor = .systemBackground
    let label = UILabel(); label.text = "Choose an AirPlay device"; label.textAlignment = .center
    let picker = AVRoutePickerView(); picker.prioritizesVideoDevices = true
    let done = UIButton(type: .system); done.setTitle("Done", for: .normal); done.addTarget(self, action: #selector(close), for: .touchUpInside)
    let stack = UIStackView(arrangedSubviews: [label, picker, done]); stack.axis = .vertical; stack.spacing = 20; stack.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(stack)
    NSLayoutConstraint.activate([stack.centerXAnchor.constraint(equalTo: view.centerXAnchor), stack.centerYAnchor.constraint(equalTo: view.centerYAnchor), stack.widthAnchor.constraint(equalToConstant: 280), picker.heightAnchor.constraint(equalToConstant: 60), done.heightAnchor.constraint(equalToConstant: 44)])
    if let sheet = sheetPresentationController { sheet.detents = [.medium()] }
  }
  @objc private func close() { dismiss(animated: true) }
}
