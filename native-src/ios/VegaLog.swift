import Foundation
import React

@objc(VegaLog)
public final class VegaLog: NSObject {
  private static let queue = DispatchQueue(label: "vega.ios.logs")
  private let limit = 2 * 1024 * 1024
  private var path: URL {
    FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("vega-js.log")
  }
  @objc static func requiresMainQueueSetup() -> Bool { false }
  @objc func setDetailed(_ enabled: Bool) { /* JS selects detailed entries. */ }
  public static func playback(_ message: String) {
    VegaLog().writeBatch([[5, "VegaNetwork", message]])
  }
  @objc func writeBatch(_ entries: [[Any]]) {
    Self.queue.async {
      let timestamp = ISO8601DateFormatter().string(from: Date())
      let lines = entries.filter { $0.count >= 3 }.map { "\(timestamp) [\($0[0])] \($0[1]): \($0[2])" }.joined(separator: "\n") + "\n"
      var data = (try? Data(contentsOf: self.path)) ?? Data()
      data.append(Data(lines.utf8))
      if data.count > self.limit { data = Data(data.suffix(self.limit)) }
      try? data.write(to: self.path, options: .atomic)
    }
  }
  @objc func clear(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    Self.queue.async {
      do { try Data().write(to: self.path, options: .atomic); resolve(true) }
      catch { reject("LOG_CLEAR", error.localizedDescription, error) }
    }
  }
  @objc func share(_ header: String?, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    Self.queue.async {
      do {
        var data = Data(((header ?? "Vega iOS JavaScript logs") + "\n").utf8)
        data.append((try? Data(contentsOf: self.path)) ?? Data())
        let output = FileManager.default.temporaryDirectory.appendingPathComponent("vega-logs-" + UUID().uuidString + ".txt")
        try data.write(to: output, options: .atomic)
        DispatchQueue.main.async {
          VegaIOS().shareFile(output.path, resolver: { result in
            try? FileManager.default.removeItem(at: output); resolve(result)
          }, rejecter: { code, message, error in
            try? FileManager.default.removeItem(at: output); reject(code, message, error)
          })
        }
      } catch { reject("LOG_SHARE", error.localizedDescription, error) }
    }
  }
}
