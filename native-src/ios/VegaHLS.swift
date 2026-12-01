import Foundation
import AVFoundation
import React

// AVFoundation owns HLS packages. Store relative locations, never move the
// downloaded .movpkg: absolute sandbox paths change after an app restore.
@objc(VegaAssetDownloads)
public final class VegaAssetDownloads: NSObject, AVAssetDownloadDelegate {
  @objc public static let shared = VegaAssetDownloads()
  @objc public static let sessionIdentifier = "vega.ios.hls.background"
  var onProgress: (([String: Any]) -> Void)?
  private let storageKey = "vega.ios.hls.jobs"
  private var records: [String: [String: Any]] = [:]
  private var pending: [String: (RCTPromiseResolveBlock, RCTPromiseRejectBlock)] = [:]
  private var completion: (() -> Void)?
  private var generations: [String: UUID] = [:]
  private lazy var session: AVAssetDownloadURLSession = {
    let configuration = URLSessionConfiguration.background(withIdentifier: Self.sessionIdentifier)
    configuration.isDiscretionary = false
    return AVAssetDownloadURLSession(configuration: configuration, assetDownloadDelegate: self, delegateQueue: .main)
  }()
  private override init() {
    super.init()
    records = UserDefaults.standard.dictionary(forKey: storageKey) as? [String: [String: Any]] ?? [:]
  }
  @objc public func handleBackgroundEvents(_ identifier: String, completionHandler: @escaping () -> Void) {
    guard identifier == Self.sessionIdentifier else { completionHandler(); return }
    completion = completionHandler; _ = session
  }
  private func persist() { UserDefaults.standard.set(records, forKey: storageKey) }
  private func location(_ identifier: String) -> URL? {
    guard let relative = records[identifier]?["relativePath"] as? String else { return nil }
    return URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent(relative)
  }
  private func size(_ url: URL) -> Int64 {
    let keys: [URLResourceKey] = [.fileSizeKey, .isRegularFileKey]
    guard let enumerator = FileManager.default.enumerator(at: url, includingPropertiesForKeys: keys) else { return 0 }
    var bytes: Int64 = 0
    for case let file as URL in enumerator {
      if let values = try? file.resourceValues(forKeys: Set(keys)), values.isRegularFile == true { bytes += Int64(values.fileSize ?? 0) }
    }
    return bytes
  }
  private func settle(_ identifier: String) {
    guard let callbacks = pending.removeValue(forKey: identifier), let url = location(identifier) else { return }
    callbacks.0(["uri": url.absoluteString, "size": size(url)])
  }
  func start(_ id: String, url: String, title: String, headers: [String: String], resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
    guard let source = URL(string: url), ["https", "http"].contains(source.scheme ?? "") else { reject("HLS_URL", "Invalid HLS URL", nil); return }
    if pending[id] != nil { reject("DOWNLOAD_ACTIVE", "This HLS download is already running", nil); return }
    let generation = UUID(); generations[id] = generation
    pending[id] = (resolve, reject)
    if records[id]?["source"] as? String == url, records[id]?["complete"] as? Bool == true, let saved = location(id), FileManager.default.fileExists(atPath: saved.path) {
      settle(id); return
    }
    session.getAllTasks { tasks in DispatchQueue.main.async {
      guard self.generations[id] == generation, self.pending[id] != nil else { return }
      if let task = tasks.first(where: { $0.taskDescription == id }) {
        if self.records[id]?["source"] as? String == url { task.resume(); return }
        self.pending.removeValue(forKey: id)?.1("SOURCE_CHANGED", "Cancel the previous HLS download before changing servers", nil)
        return
      }
      let asset = AVURLAsset(url: source, options: ["AVURLAssetHTTPHeaderFieldsKey": headers])
      guard let task = self.session.makeAssetDownloadTask(asset: asset, assetTitle: title, assetArtworkData: nil, options: nil) else {
        self.pending.removeValue(forKey: id)?.1("HLS_UNSUPPORTED", "This stream cannot be saved for offline playback", nil); return
      }
      self.records[id] = ["source": url, "complete": false, "taskIdentifier": task.taskIdentifier]
      self.persist(); task.taskDescription = id; task.resume()
    }}
  }
  func control(_ id: String, action: String, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
    session.getAllTasks { tasks in DispatchQueue.main.async {
      let task = tasks.first(where: { $0.taskDescription == id })
      if action == "cancel" {
        // Resolve the pending start exactly once; completion callback sees no owner.
        self.pending.removeValue(forKey: id)?.1("DOWNLOAD_CANCELLED", "Download cancelled", nil)
        self.generations.removeValue(forKey: id)
        task?.cancel()
        if let url = self.location(id) { try? FileManager.default.removeItem(at: url) }
        self.records.removeValue(forKey: id); self.persist(); resolve(true)
      } else if let task = task {
        if action == "pause" { task.suspend() } else { task.resume() }
        resolve(true)
      } else { reject("DOWNLOAD_MISSING", "Download is no longer active", nil) }
    }}
  }
  public func urlSession(_ session: URLSession, assetDownloadTask: AVAssetDownloadTask, didFinishDownloadingTo location: URL) {
    guard let id = assetDownloadTask.taskDescription, records[id]?["taskIdentifier"] as? Int == assetDownloadTask.taskIdentifier else { try? FileManager.default.removeItem(at: location); return }
    let home = NSHomeDirectory() + "/"
    guard location.path.hasPrefix(home) else { return }
    records[id]?["relativePath"] = String(location.path.dropFirst(home.count)); persist()
  }
  public func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard let id = task.taskDescription, records[id]?["taskIdentifier"] as? Int == task.taskIdentifier else { return }
    if let error = error {
      pending.removeValue(forKey: id)?.1("HLS_DOWNLOAD_FAILED", error.localizedDescription, error)
      if let url = location(id) { try? FileManager.default.removeItem(at: url) }
      records.removeValue(forKey: id); persist(); return
    }
    guard let url = location(id), FileManager.default.fileExists(atPath: url.path) else {
      pending.removeValue(forKey: id)?.1("HLS_FILE_MISSING", "The offline HLS package is missing", nil); return
    }
    records[id]?["complete"] = true; persist(); settle(id)
  }
  public func urlSession(_ session: URLSession, assetDownloadTask: AVAssetDownloadTask, didLoad timeRange: CMTimeRange, totalTimeRangesLoaded loadedTimeRanges: [NSValue], timeRangeExpectedToLoad: CMTimeRange) {
    guard let id = assetDownloadTask.taskDescription else { return }
    let total = CMTimeGetSeconds(timeRangeExpectedToLoad.duration)
    let loaded = loadedTimeRanges.reduce(0.0) { $0 + CMTimeGetSeconds($1.timeRangeValue.duration) }
    guard total.isFinite, loaded.isFinite, total > 0 else { return }
    onProgress?(["downloadId": id, "progress": min(1, max(0, loaded / total))])
  }
  public func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
    let handler = completion; completion = nil; handler?()
  }
}
@objc(VegaHLS)
final class VegaHLS: RCTEventEmitter {
  override static func requiresMainQueueSetup() -> Bool { true }
  override func supportedEvents() -> [String]! { ["VegaHLSProgress"] }
  override func startObserving() { VegaAssetDownloads.shared.onProgress = { [weak self] body in self?.sendEvent(withName: "VegaHLSProgress", body: body) } }
  override func stopObserving() { VegaAssetDownloads.shared.onProgress = nil }
  @objc func start(_ id: String, url: String, title: String, headers: NSDictionary, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async { VegaAssetDownloads.shared.start(id, url: url, title: title, headers: headers as? [String: String] ?? [:], resolve: resolve, reject: reject) }
  }
  @objc func pause(_ id: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) { DispatchQueue.main.async { VegaAssetDownloads.shared.control(id, action: "pause", resolve: resolve, reject: reject) } }
  @objc func resume(_ id: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) { DispatchQueue.main.async { VegaAssetDownloads.shared.control(id, action: "resume", resolve: resolve, reject: reject) } }
  @objc func cancel(_ id: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) { DispatchQueue.main.async { VegaAssetDownloads.shared.control(id, action: "cancel", resolve: resolve, reject: reject) } }
}
