import Foundation
import UIKit
import WebKit
import UniformTypeIdentifiers
import React
import AVKit

@objc(VegaIOS)
final class VegaIOS: NSObject, UIDocumentPickerDelegate {
  private var pickerResolve: RCTPromiseResolveBlock?
  private var pickerReject: RCTPromiseRejectBlock?
  private var exporting = false
  private var exportURL: URL?
  private var scopes: [String: URL] = [:]
  private var toast: UILabel?
  private let bookmarkKey = "vega.ios.folderBookmarks"
  @objc static func requiresMainQueueSetup() -> Bool { true }
  override init() { super.init(); restoreBookmarks() }
  deinit { for url in scopes.values { url.stopAccessingSecurityScopedResource() } }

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
    writeCoordinated(path, data: Data(text.utf8), resolver: resolve, rejecter: reject)
  }
  @objc func writeSnapshot(_ path: String, base64: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    guard let data = Data(base64Encoded: base64) else {
      reject("WRITE_FAILED", "Invalid sync snapshot", nil)
      return
    }
    writeCoordinated(path, data: data, resolver: resolve, rejecter: reject)
  }
  private func writeCoordinated(_ path: String, data: Data, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.global(qos: .utility).async {
      let url = URL(fileURLWithPath: path)
      let coordinator = NSFileCoordinator(filePresenter: nil)
      var coordinationError: NSError?
      var writeError: Error?
      coordinator.coordinate(writingItemAt: url, options: .forReplacing, error: &coordinationError) { destination in
        do { try data.write(to: destination, options: .atomic) }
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
