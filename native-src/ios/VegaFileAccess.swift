import Foundation

/// Process-wide security-scoped bookmark and sandbox path resolver shared by
/// `VegaIOS` (React Native bridge) and `VegaCarPlayPlayer` (cold CarPlay
/// launches before React Native initializes).
public final class VegaFileAccess {
  public static let shared = VegaFileAccess()

  private let bookmarkKey = "vega.ios.folderBookmarks"
  private let lock = NSLock()
  private var scopes: [String: URL] = [:]
  private var restored = false

  private init() {}

  public func restoreBookmarksIfNeeded() {
    lock.lock()
    defer { lock.unlock() }
    restoreBookmarksLocked()
  }

  public func saveBookmark(for url: URL, startScopeAlreadyGranted: Bool) throws {
    let data = try url.bookmarkData(
      options: .minimalBookmark,
      includingResourceValuesForKeys: nil,
      relativeTo: nil
    )
    lock.lock()
    defer { lock.unlock() }
    var saved = UserDefaults.standard.dictionary(forKey: bookmarkKey) as? [String: Data] ?? [:]
    saved[url.path] = data
    UserDefaults.standard.set(saved, forKey: bookmarkKey)
    if startScopeAlreadyGranted {
      if let prior = scopes[url.path] {
        prior.stopAccessingSecurityScopedResource()
      }
      scopes[url.path] = url
    }
  }

  public func resolvePath(_ path: String) -> String {
    let raw = path.hasPrefix("file://") ? (URL(string: path)?.path ?? path) : path
    lock.lock()
    restoreBookmarksLocked()
    let match = scopes
      .sorted(by: { $0.key.count > $1.key.count })
      .first(where: { raw == $0.key || raw.hasPrefix($0.key + "/") })
    lock.unlock()

    if let entry = match {
      return entry.value.path + raw.dropFirst(entry.key.count)
    }

    // App-container paths are re-rooted when iOS moves the sandbox after an update/restore.
    for directory in ["Documents", "Library"] {
      if let range = raw.range(of: "/" + directory + "/"), raw.contains("/Containers/Data/Application/") {
        return NSHomeDirectory() + raw[range.lowerBound...]
      }
    }
    return raw
  }

  public func resolvePlayableURL(_ raw: String?) -> URL? {
    guard let url = VegaCarPlayStore.normalizePlayableURL(raw) else {
      return nil
    }
    if url.isFileURL {
      return URL(fileURLWithPath: resolvePath(url.path))
    }
    return url
  }

  private func restoreBookmarksLocked() {
    guard !restored else { return }
    restored = true
    let saved = UserDefaults.standard.dictionary(forKey: bookmarkKey) as? [String: Data] ?? [:]
    for (path, data) in saved {
      var stale = false
      if let url = try? URL(
        resolvingBookmarkData: data,
        options: [],
        relativeTo: nil,
        bookmarkDataIsStale: &stale
      ), url.startAccessingSecurityScopedResource() {
        scopes[path] = url
        if stale, let refreshed = try? url.bookmarkData(
          options: .minimalBookmark,
          includingResourceValuesForKeys: nil,
          relativeTo: nil
        ) {
          var next = UserDefaults.standard.dictionary(forKey: bookmarkKey) as? [String: Data] ?? [:]
          next[path] = refreshed
          UserDefaults.standard.set(next, forKey: bookmarkKey)
        }
      }
    }
  }
}
