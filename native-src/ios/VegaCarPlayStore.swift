import Foundation

/// Headless JSON storage for Apple CarPlay browsing and resume-progress sync.
/// Shares the exact schema used by `src/lib/car/carCatalog.ts` so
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
  public let watchedFraction: Double?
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
  public static let progressDidUpdateNotification = Notification.Name("VegaCarPlayProgressDidUpdate")

  private let queue = DispatchQueue(label: "org.vega.carplay.store")
  private let maxCatalogItems = 500
  private let maxProgressEntries = 200
  private let maxCatalogBytes = 2 * 1024 * 1024
  private let defaultWatchedFraction = 0.85
  private let minWatchedFraction = 0.5
  private let maxWatchedFraction = 0.95
  private let prefKeyContinueAudio = "vega.carplay.continueAudioWhileDriving"

  private var cachedItems: [VegaCarCatalogItem] = []
  private var cachedWatchedFraction: Double = 0.85
  private var cachedModifiedDate: Date?
  private var cachedFileSize: Int?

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

  /// Mirrors `needsContainerCompatibility` in `src/lib/player/iosPlaybackRoute.ts`.
  /// CarPlay audio-only playback uses AVPlayer directly (no AetherEngine in this pod),
  /// so container formats that require remuxing are omitted and rejected before handoff.
  public static func isDirectlyPlayable(uri: String?, mimeType: String? = nil) -> Bool {
    guard let normalized = normalizePlayableURL(uri), let trimmed = uri else {
      return false
    }
    let pathOnly = trimmed.split(whereSeparator: { $0 == "?" || $0 == "#" }).first.map(String.init) ?? normalized.path
    let ext = (pathOnly as NSString).pathExtension.lowercased()
    if ext == "torrent", let scheme = normalized.scheme?.lowercased(), ["http", "https"].contains(scheme) {
      return false
    }
    let type = mimeType?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
    if ["mkv", "matroska", "video/x-matroska", "webm", "video/webm", "avi", "flv", "mpd", "application/dash+xml"].contains(type) {
      return false
    }
    if ["m3u8", "mp4", "mov", "m4v"].contains(type) {
      return true
    }
    return !["mkv", "webm", "avi", "flv", "mpd"].contains(ext)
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
    let fraction = normalizeWatchedFraction(snapshot.watchedFraction)

    try queue.sync {
      try data.write(to: catalogURL, options: .atomic)
      cachedItems = valid
      cachedWatchedFraction = fraction
      let attrs = try? FileManager.default.attributesOfItem(atPath: catalogURL.path)
      cachedModifiedDate = attrs?[.modificationDate] as? Date
      cachedFileSize = attrs?[.size] as? Int
    }
    NotificationCenter.default.post(name: Self.catalogDidUpdateNotification, object: nil)
    return valid.count
  }

  public func getCatalogItems() -> [VegaCarCatalogItem] {
    return queue.sync {
      guard FileManager.default.fileExists(atPath: catalogURL.path) else {
        cachedItems = []
        cachedWatchedFraction = defaultWatchedFraction
        cachedModifiedDate = nil
        cachedFileSize = nil
        return []
      }
      let attrs = try? FileManager.default.attributesOfItem(atPath: catalogURL.path)
      let modified = attrs?[.modificationDate] as? Date
      let size = attrs?[.size] as? Int
      let baseItems: [VegaCarCatalogItem]
      let fraction: Double
      if let modified = modified, modified == cachedModifiedDate, size == cachedFileSize {
        baseItems = cachedItems
        fraction = cachedWatchedFraction
      } else if let data = try? Data(contentsOf: catalogURL),
                let snapshot = try? JSONDecoder().decode(VegaCarCatalogSnapshot.self, from: data) {
        let valid = filterValidItems(snapshot.items)
        fraction = normalizeWatchedFraction(snapshot.watchedFraction)
        cachedItems = valid
        cachedWatchedFraction = fraction
        cachedModifiedDate = modified
        cachedFileSize = size
        baseItems = valid
      } else {
        return []
      }
      return overlayProgressLocked(baseItems, watchedFraction: fraction)
    }
  }

  public func applyingLatestProgress(to item: VegaCarCatalogItem) -> VegaCarCatalogItem {
    return queue.sync {
      let fraction = currentWatchedFractionLocked()
      let progressById = readProgressByIdLocked()
      guard let entry = progressById[item.id] else {
        return item
      }
      return applyProgress(entry, to: item, watchedFraction: fraction)
    }
  }

  public func parseSingleItem(json: String) -> VegaCarCatalogItem? {
    guard let data = json.data(using: .utf8),
          let item = try? JSONDecoder().decode(VegaCarCatalogItem.self, from: data),
          Self.isDirectlyPlayable(uri: item.uri, mimeType: item.mimeType),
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

    var didWrite = false
    queue.sync {
      var list = readProgressLocked()
      list.removeAll { $0.itemId == sanitized.itemId }
      list.append(sanitized)
      if list.count > maxProgressEntries {
        list.removeFirst(list.count - maxProgressEntries)
      }
      if let encoded = try? JSONEncoder().encode(list) {
        try? encoded.write(to: progressURL, options: .atomic)
        didWrite = true
      }
    }
    if didWrite {
      NotificationCenter.default.post(name: Self.progressDidUpdateNotification, object: nil)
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

  private func readProgressByIdLocked() -> [String: VegaCarProgressEntry] {
    var map: [String: VegaCarProgressEntry] = [:]
    for entry in readProgressLocked() {
      map[entry.itemId] = entry
    }
    return map
  }

  private func normalizeWatchedFraction(_ raw: Double?) -> Double {
    guard let value = raw, value.isFinite, value > 0 else {
      return defaultWatchedFraction
    }
    return min(maxWatchedFraction, max(minWatchedFraction, value))
  }

  private func currentWatchedFractionLocked() -> Double {
    guard FileManager.default.fileExists(atPath: catalogURL.path) else {
      cachedItems = []
      cachedWatchedFraction = defaultWatchedFraction
      cachedModifiedDate = nil
      cachedFileSize = nil
      return defaultWatchedFraction
    }
    let attrs = try? FileManager.default.attributesOfItem(atPath: catalogURL.path)
    let modified = attrs?[.modificationDate] as? Date
    let size = attrs?[.size] as? Int
    if let modified = modified, modified == cachedModifiedDate, size == cachedFileSize {
      return cachedWatchedFraction
    }
    guard let data = try? Data(contentsOf: catalogURL),
          let snapshot = try? JSONDecoder().decode(VegaCarCatalogSnapshot.self, from: data) else {
      return defaultWatchedFraction
    }
    let fraction = normalizeWatchedFraction(snapshot.watchedFraction)
    cachedItems = filterValidItems(snapshot.items)
    cachedWatchedFraction = fraction
    cachedModifiedDate = modified
    cachedFileSize = size
    return fraction
  }

  private func overlayProgressLocked(_ items: [VegaCarCatalogItem], watchedFraction: Double) -> [VegaCarCatalogItem] {
    let progressById = readProgressByIdLocked()
    guard !progressById.isEmpty else {
      return items
    }
    return items.map { item in
      guard let entry = progressById[item.id] else {
        return item
      }
      return applyProgress(entry, to: item, watchedFraction: watchedFraction)
    }
  }

  private func applyProgress(_ entry: VegaCarProgressEntry, to item: VegaCarCatalogItem, watchedFraction: Double) -> VegaCarCatalogItem {
    guard Self.normalizePlayableURL(entry.uri) == Self.normalizePlayableURL(item.uri),
          entry.updatedAt >= item.updatedAt else {
      return item
    }
    let durationMs = entry.durationMs > 0 ? entry.durationMs : item.durationMs
    let isCompleted = durationMs > 0 && (entry.positionMs / durationMs) > watchedFraction
    let positionMs: Double
    if isCompleted {
      positionMs = 0
    } else if durationMs > 0 {
      positionMs = max(0, min(entry.positionMs, durationMs))
    } else {
      positionMs = max(0, entry.positionMs)
    }
    return VegaCarCatalogItem(
      id: item.id,
      groupId: item.groupId,
      groupTitle: item.groupTitle,
      title: item.title,
      subtitle: item.subtitle,
      uri: item.uri,
      mimeType: item.mimeType,
      headers: item.headers,
      poster: item.poster,
      type: item.type,
      source: item.source,
      positionMs: positionMs,
      durationMs: durationMs,
      updatedAt: entry.updatedAt,
      providerValue: item.providerValue,
      infoUrl: item.infoUrl,
      episodeIdentity: item.episodeIdentity,
      localTitleId: item.localTitleId
    )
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
            Self.isDirectlyPlayable(uri: item.uri, mimeType: item.mimeType),
            seen.insert(item.id).inserted else {
        continue
      }
      out.append(item)
    }
    return out
  }
}
