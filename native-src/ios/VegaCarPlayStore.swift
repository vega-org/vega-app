import Foundation

/// Headless JSON storage for Apple CarPlay browsing and resume-progress sync.
/// Shares the exact schema used by `src/lib/androidAuto/carCatalog.ts` so
/// CarPlay can browse and play cold before React Native initializes.
public struct VegaCarCatalogItem: Codable {
  public let id: String
  public let groupId: String?
  public let groupTitle: String?
  public let title: String
  public let subtitle: String?
  public let uri: String
  public let mimeType: String?
  public let headers: [String: String]?
  public let poster: String?
  public let type: String
  public let source: String
  public let positionMs: Double
  public let durationMs: Double
  public let updatedAt: Double
  public let providerValue: String?
  public let infoUrl: String?
  public let episodeIdentity: String?
  public let localTitleId: String?
}

public struct VegaCarCatalogSnapshot: Codable {
  public let version: Int
  public let generatedAt: Double
  public let items: [VegaCarCatalogItem]
}

public struct VegaCarProgressEntry: Codable {
  public let itemId: String
  public let source: String
  public let uri: String
  public let providerValue: String?
  public let infoUrl: String?
  public let episodeIdentity: String?
  public let localTitleId: String?
  public let positionMs: Double
  public let durationMs: Double
  public let updatedAt: Double
}

public final class VegaCarPlayStore {
  public static let shared = VegaCarPlayStore()
  public static let catalogDidUpdateNotification = Notification.Name("VegaCarPlayCatalogDidUpdate")

  private let queue = DispatchQueue(label: "org.vega.carplay.store")
  private let maxCatalogItems = 500
  private let maxProgressEntries = 200
  private let maxCatalogBytes = 2 * 1024 * 1024
  private let prefKeyContinueAudio = "vega.carplay.continueAudioWhileDriving"

  private var cachedItems: [VegaCarCatalogItem] = []
  private var cachedModifiedDate: Date?

  private init() {}

  private func storageDirectory() -> URL {
    let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
      ?? FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first!
    let dir = base.appendingPathComponent("VegaCarPlay", isDirectory: true)
    if !FileManager.default.fileExists(atPath: dir.path) {
      try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }
    return dir
  }

  private var catalogURL: URL {
    storageDirectory().appendingPathComponent("car_catalog.json")
  }

  private var progressURL: URL {
    storageDirectory().appendingPathComponent("car_progress.json")
  }

  public var isContinueAudioWhileDrivingEnabled: Bool {
    if UserDefaults.standard.object(forKey: prefKeyContinueAudio) == nil {
      return true
    }
    return UserDefaults.standard.bool(forKey: prefKeyContinueAudio)
  }

  public func setContinueAudioWhileDriving(_ enabled: Bool) {
    UserDefaults.standard.set(enabled, forKey: prefKeyContinueAudio)
  }

  public static func normalizePlayableURL(_ raw: String?) -> URL? {
    guard let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines),
          !trimmed.isEmpty,
          !trimmed.contains("\n"),
          !trimmed.contains("\r") else {
      return nil
    }
    if trimmed.hasPrefix("/") {
      return URL(fileURLWithPath: trimmed)
    }
    guard let url = URL(string: trimmed),
          let scheme = url.scheme?.lowercased(),
          ["file", "http", "https"].contains(scheme) else {
      return nil
    }
    return url
  }

  @discardableResult
  public func saveCatalog(json: String) throws -> Int {
    guard let data = json.data(using: .utf8) else {
      throw NSError(domain: "VegaCarPlayStore", code: 1, userInfo: [NSLocalizedDescriptionKey: "Invalid UTF-8 catalog JSON"])
    }
    guard data.count <= maxCatalogBytes else {
      throw NSError(domain: "VegaCarPlayStore", code: 2, userInfo: [NSLocalizedDescriptionKey: "Catalog exceeds maximum allowed size"])
    }
    let snapshot = try JSONDecoder().decode(VegaCarCatalogSnapshot.self, from: data)
    let valid = filterValidItems(snapshot.items)

    try queue.sync {
      try data.write(to: catalogURL, options: .atomic)
      cachedItems = valid
      cachedModifiedDate = (try? FileManager.default.attributesOfItem(atPath: catalogURL.path)[.modificationDate]) as? Date
    }
    NotificationCenter.default.post(name: Self.catalogDidUpdateNotification, object: nil)
    return valid.count
  }

  public func getCatalogItems() -> [VegaCarCatalogItem] {
    return queue.sync {
      guard FileManager.default.fileExists(atPath: catalogURL.path) else {
        cachedItems = []
        cachedModifiedDate = nil
        return []
      }
      let modified = (try? FileManager.default.attributesOfItem(atPath: catalogURL.path)[.modificationDate]) as? Date
      if let modified = modified, modified == cachedModifiedDate {
        return cachedItems
      }
      guard let data = try? Data(contentsOf: catalogURL),
            let snapshot = try? JSONDecoder().decode(VegaCarCatalogSnapshot.self, from: data) else {
        return []
      }
      let valid = filterValidItems(snapshot.items)
      cachedItems = valid
      cachedModifiedDate = modified
      return valid
    }
  }

  public func parseSingleItem(json: String) -> VegaCarCatalogItem? {
    guard let data = json.data(using: .utf8),
          let item = try? JSONDecoder().decode(VegaCarCatalogItem.self, from: data),
          Self.normalizePlayableURL(item.uri) != nil,
          !item.id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          !item.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
      return nil
    }
    return item
  }

  public func recordProgress(_ entry: VegaCarProgressEntry) {
    guard !entry.itemId.isEmpty, entry.durationMs.isFinite, entry.durationMs > 0 else { return }
    let clampedPos = max(0, min(entry.positionMs, entry.durationMs))
    let sanitized = VegaCarProgressEntry(
      itemId: entry.itemId,
      source: entry.source,
      uri: entry.uri,
      providerValue: entry.providerValue,
      infoUrl: entry.infoUrl,
      episodeIdentity: entry.episodeIdentity,
      localTitleId: entry.localTitleId,
      positionMs: clampedPos,
      durationMs: entry.durationMs,
      updatedAt: entry.updatedAt
    )

    queue.sync {
      var list = readProgressLocked()
      list.removeAll { $0.itemId == sanitized.itemId }
      list.append(sanitized)
      if list.count > maxProgressEntries {
        list.removeFirst(list.count - maxProgressEntries)
      }
      if let encoded = try? JSONEncoder().encode(list) {
        try? encoded.write(to: progressURL, options: .atomic)
      }
    }
  }

  public func drainProgressUpdates() -> String {
    return queue.sync {
      guard FileManager.default.fileExists(atPath: progressURL.path),
            let data = try? Data(contentsOf: progressURL),
            let text = String(data: data, encoding: .utf8) else {
        return "[]"
      }
      try? FileManager.default.removeItem(at: progressURL)
      guard (try? JSONDecoder().decode([VegaCarProgressEntry].self, from: data)) != nil else {
        return "[]"
      }
      return text
    }
  }

  private func readProgressLocked() -> [VegaCarProgressEntry] {
    guard FileManager.default.fileExists(atPath: progressURL.path),
          let data = try? Data(contentsOf: progressURL),
          let list = try? JSONDecoder().decode([VegaCarProgressEntry].self, from: data) else {
      return []
    }
    return list
  }

  private func filterValidItems(_ items: [VegaCarCatalogItem]) -> [VegaCarCatalogItem] {
    var seen = Set<String>()
    var out: [VegaCarCatalogItem] = []
    out.reserveCapacity(min(items.count, maxCatalogItems))
    for item in items {
      if out.count >= maxCatalogItems { break }
      guard !item.id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
            !item.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
            ["download", "local", "continueWatching"].contains(item.source),
            Self.normalizePlayableURL(item.uri) != nil,
            seen.insert(item.id).inserted else {
        continue
      }
      out.append(item)
    }
    return out
  }
}
