import Foundation
import AVFoundation
import MediaPlayer
import UIKit

/// Audio-only AVPlayer controller for Apple CarPlay while driving, with
/// Now Playing metadata, steering-wheel/remote commands, sibling queueing,
/// resume-progress persistence, and Park-to-Drive audio handoff.
public final class VegaCarPlayPlayer {
  public static let shared = VegaCarPlayPlayer()

  private var player: AVPlayer?
  private var timeObserver: Any?
  private var endObserver: NSObjectProtocol?
  private var statusObservation: NSKeyValueObservation?
  private var remoteTargetsConfigured = false

  private var queue: [VegaCarCatalogItem] = []
  private var currentIndex: Int = 0
  private var lastKnownPositionMs: Double = 0
  private var lastKnownDurationMs: Double = 0
  private var artworkTask: URLSessionDataTask?
  private var currentArtwork: MPMediaItemArtwork?
  private var currentArtworkURL: String?

  public private(set) var isCarPlayConnected: Bool = false
  public var onRequestPausePhonePlayer: (() -> Void)?

  private init() {}

  public var isPlaying: Bool {
    guard let player = player else { return false }
    return player.rate > 0
  }

  public func setCarPlayConnected(_ connected: Bool) {
    isCarPlayConnected = connected
    if !connected {
      persistCurrentProgress()
    }
  }

  public func pauseFromPhonePlayback() {
    DispatchQueue.main.async { [weak self] in
      guard let self = self, self.isPlaying else { return }
      self.player?.pause()
      self.persistCurrentProgress()
      self.updateNowPlayingInfo()
    }
  }

  public func play(item: VegaCarCatalogItem, siblings: [VegaCarCatalogItem]? = nil, useLatestProgress: Bool = true) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return }
      guard VegaCarPlayStore.isDirectlyPlayable(uri: item.uri, mimeType: item.mimeType) else { return }
      self.persistCurrentProgress()
      let resolvedItem = useLatestProgress
        ? VegaCarPlayStore.shared.applyingLatestProgress(to: item)
        : item
      var resolvedQueue: [VegaCarCatalogItem]
      if let siblings = siblings, siblings.count > 1 {
        resolvedQueue = useLatestProgress
          ? siblings.map { VegaCarPlayStore.shared.applyingLatestProgress(to: $0) }
          : siblings
      } else {
        resolvedQueue = self.expandSeriesQueue(for: resolvedItem)
      }
      let index = resolvedQueue.firstIndex(where: { $0.id == resolvedItem.id }) ?? 0
      if resolvedQueue.indices.contains(index) {
        resolvedQueue[index] = resolvedItem
      }
      self.queue = resolvedQueue
      self.currentIndex = index
      self.startCurrentItem(seekToMs: max(0, resolvedItem.positionMs))
    }
  }

  @discardableResult
  public func handoffActivePlayback(item: VegaCarCatalogItem) -> Bool {
    guard VegaCarPlayStore.shared.isContinueAudioWhileDrivingEnabled,
          isCarPlayConnected,
          VegaCarPlayStore.isDirectlyPlayable(uri: item.uri, mimeType: item.mimeType) else {
      return false
    }
    play(item: item, useLatestProgress: false)
    return true
  }

  private func expandSeriesQueue(for item: VegaCarCatalogItem) -> [VegaCarCatalogItem] {
    guard let groupId = item.groupId,
          !groupId.isEmpty,
          item.source != "continueWatching" else {
      return [item]
    }
    let siblings = VegaCarPlayStore.shared.getCatalogItems().filter {
      $0.source == item.source && $0.groupId == groupId
    }
    return siblings.count > 1 ? siblings : [item]
  }

  private func startCurrentItem(seekToMs: Double) {
    guard currentIndex >= 0, currentIndex < queue.count else { return }
    let item = queue[currentIndex]
    guard VegaCarPlayStore.isDirectlyPlayable(uri: item.uri, mimeType: item.mimeType),
          let url = VegaFileAccess.shared.resolvePlayableURL(item.uri) else {
      return
    }

    configureAudioSession()
    configureRemoteCommandsIfNeeded()
    onRequestPausePhonePlayer?()

    var options: [String: Any] = [:]
    if let scheme = url.scheme?.lowercased(), ["http", "https"].contains(scheme),
       let rawHeaders = item.headers {
      let cleanHeaders = rawHeaders.filter {
        !$0.key.isEmpty && !$0.value.isEmpty &&
          !$0.key.contains("\n") && !$0.key.contains("\r") &&
          !$0.value.contains("\n") && !$0.value.contains("\r")
      }
      if !cleanHeaders.isEmpty {
        options["AVURLAssetHTTPHeaderFieldsKey"] = cleanHeaders
      }
    }

    let asset = AVURLAsset(url: url, options: options.isEmpty ? nil : options)
    let playerItem = AVPlayerItem(asset: asset)

    // Disable video tracks while in CarPlay audio-only playback to save power and bandwidth.
    statusObservation?.invalidate()
    statusObservation = playerItem.observe(\.status, options: [.new]) { [weak self] observed, _ in
      guard observed.status == .readyToPlay else { return }
      for track in observed.tracks where track.assetTrack?.mediaType == .video {
        track.isEnabled = false
      }
      self?.updateNowPlayingInfo()
    }

    if let endObserver = endObserver {
      NotificationCenter.default.removeObserver(endObserver)
    }
    endObserver = NotificationCenter.default.addObserver(
      forName: .AVPlayerItemDidPlayToEndTime,
      object: playerItem,
      queue: .main
    ) { [weak self] _ in
      self?.handleItemEnded()
    }

    if player == nil {
      player = AVPlayer(playerItem: playerItem)
      attachPeriodicObserver()
    } else {
      player?.replaceCurrentItem(with: playerItem)
    }

    lastKnownPositionMs = seekToMs
    lastKnownDurationMs = max(0, item.durationMs)
    if seekToMs > 0 {
      player?.seek(to: CMTime(seconds: seekToMs / 1000.0, preferredTimescale: 600))
    }
    player?.play()

    loadArtworkIfNeeded(for: item)
    updateNowPlayingInfo()
  }

  private func handleItemEnded() {
    guard currentIndex >= 0, currentIndex < queue.count else { return }
    let finished = queue[currentIndex]
    let dur = max(currentDurationMs(), finished.durationMs)
    if dur > 0 {
      persistProgress(item: finished, positionMs: dur, durationMs: dur)
    }
    if currentIndex + 1 < queue.count {
      currentIndex += 1
      let next = VegaCarPlayStore.shared.applyingLatestProgress(to: queue[currentIndex])
      queue[currentIndex] = next
      startCurrentItem(seekToMs: max(0, next.positionMs))
    } else {
      player?.pause()
      updateNowPlayingInfo()
    }
  }

  private func skip(by seconds: Double) {
    guard let player = player else { return }
    let current = CMTimeGetSeconds(player.currentTime())
    guard current.isFinite else { return }
    let dur = currentDurationMs() / 1000.0
    var target = max(0, current + seconds)
    if dur > 0 {
      target = min(target, dur)
    }
    player.seek(to: CMTime(seconds: target, preferredTimescale: 600)) { [weak self] _ in
      self?.persistCurrentProgress()
      self?.updateNowPlayingInfo()
    }
  }

  private func currentPositionMs() -> Double {
    guard let player = player else { return lastKnownPositionMs }
    let seconds = CMTimeGetSeconds(player.currentTime())
    return seconds.isFinite && seconds >= 0 ? seconds * 1000.0 : lastKnownPositionMs
  }

  private func currentDurationMs() -> Double {
    guard let item = player?.currentItem else { return lastKnownDurationMs }
    let seconds = CMTimeGetSeconds(item.duration)
    return seconds.isFinite && seconds > 0 ? seconds * 1000.0 : lastKnownDurationMs
  }

  private func persistCurrentProgress() {
    guard currentIndex >= 0, currentIndex < queue.count else { return }
    let item = queue[currentIndex]
    let duration = max(currentDurationMs(), item.durationMs)
    guard duration > 0 else { return }
    let pos = currentPositionMs()
    guard pos > 0 else { return }
    persistProgress(item: item, positionMs: pos, durationMs: duration)
  }

  private func persistProgress(item: VegaCarCatalogItem, positionMs: Double, durationMs: Double) {
    let clamped = max(0, min(positionMs, durationMs))
    lastKnownPositionMs = clamped
    lastKnownDurationMs = durationMs
    VegaCarPlayStore.shared.recordProgress(
      VegaCarProgressEntry(
        itemId: item.id,
        source: item.source,
        uri: item.uri,
        providerValue: item.providerValue,
        infoUrl: item.infoUrl,
        episodeIdentity: item.episodeIdentity,
        localTitleId: item.localTitleId,
        positionMs: clamped,
        durationMs: durationMs,
        updatedAt: Date().timeIntervalSince1970 * 1000.0
      )
    )
  }

  private func attachPeriodicObserver() {
    guard let player = player, timeObserver == nil else { return }
    let interval = CMTime(seconds: 15, preferredTimescale: 1)
    timeObserver = player.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] _ in
      guard let self = self, self.isPlaying else { return }
      self.persistCurrentProgress()
      self.updateNowPlayingInfo()
    }
  }

  private func configureAudioSession() {
    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(.playback, mode: .moviePlayback)
      try session.setActive(true)
    } catch {
      // Keep playback best-effort if the audio session cannot be activated right now.
    }
  }

  private func configureRemoteCommandsIfNeeded() {
    guard !remoteTargetsConfigured else { return }
    remoteTargetsConfigured = true
    let center = MPRemoteCommandCenter.shared()

    center.playCommand.isEnabled = true
    center.playCommand.addTarget { [weak self] _ in
      guard let self = self, let player = self.player else { return .noActionableNowPlayingItem }
      self.onRequestPausePhonePlayer?()
      player.play()
      self.updateNowPlayingInfo()
      return .success
    }

    center.pauseCommand.isEnabled = true
    center.pauseCommand.addTarget { [weak self] _ in
      guard let self = self, let player = self.player else { return .noActionableNowPlayingItem }
      player.pause()
      self.persistCurrentProgress()
      self.updateNowPlayingInfo()
      return .success
    }

    center.togglePlayPauseCommand.isEnabled = true
    center.togglePlayPauseCommand.addTarget { [weak self] _ in
      guard let self = self, let player = self.player else { return .noActionableNowPlayingItem }
      if self.isPlaying {
        player.pause()
        self.persistCurrentProgress()
      } else {
        self.onRequestPausePhonePlayer?()
        player.play()
      }
      self.updateNowPlayingInfo()
      return .success
    }

    center.skipBackwardCommand.isEnabled = true
    center.skipBackwardCommand.preferredIntervals = [10]
    center.skipBackwardCommand.addTarget { [weak self] _ in
      self?.skip(by: -10)
      return .success
    }

    center.skipForwardCommand.isEnabled = true
    center.skipForwardCommand.preferredIntervals = [10]
    center.skipForwardCommand.addTarget { [weak self] _ in
      self?.skip(by: 10)
      return .success
    }

    center.nextTrackCommand.isEnabled = true
    center.nextTrackCommand.addTarget { [weak self] _ in
      guard let self = self, self.currentIndex + 1 < self.queue.count else { return .noSuchContent }
      self.persistCurrentProgress()
      self.currentIndex += 1
      let next = VegaCarPlayStore.shared.applyingLatestProgress(to: self.queue[self.currentIndex])
      self.queue[self.currentIndex] = next
      self.startCurrentItem(seekToMs: max(0, next.positionMs))
      return .success
    }

    center.previousTrackCommand.isEnabled = true
    center.previousTrackCommand.addTarget { [weak self] _ in
      guard let self = self else { return .noActionableNowPlayingItem }
      self.persistCurrentProgress()
      if self.currentPositionMs() > 5000 || self.currentIndex == 0 {
        self.player?.seek(to: .zero)
        self.updateNowPlayingInfo()
      } else {
        self.currentIndex -= 1
        let previous = VegaCarPlayStore.shared.applyingLatestProgress(to: self.queue[self.currentIndex])
        self.queue[self.currentIndex] = previous
        self.startCurrentItem(seekToMs: max(0, previous.positionMs))
      }
      return .success
    }

    center.changePlaybackPositionCommand.isEnabled = true
    center.changePlaybackPositionCommand.addTarget { [weak self] event in
      guard let self = self, let posEvent = event as? MPChangePlaybackPositionCommandEvent else {
        return .commandFailed
      }
      let target = max(0, posEvent.positionTime)
      self.player?.seek(to: CMTime(seconds: target, preferredTimescale: 600)) { [weak self] _ in
        self?.persistCurrentProgress()
        self?.updateNowPlayingInfo()
      }
      return .success
    }
  }

  private func loadArtworkIfNeeded(for item: VegaCarCatalogItem) {
    guard let poster = item.poster, poster != currentArtworkURL else { return }
    currentArtworkURL = poster
    currentArtwork = nil
    artworkTask?.cancel()
    guard let url = VegaFileAccess.shared.resolvePlayableURL(poster) else { return }
    if url.isFileURL {
      if let data = try? Data(contentsOf: url), let image = UIImage(data: data) {
        currentArtwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
        updateNowPlayingInfo()
      }
      return
    }
    artworkTask = URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
      guard let self = self, let data = data, let image = UIImage(data: data) else { return }
      DispatchQueue.main.async {
        guard self.currentArtworkURL == poster else { return }
        self.currentArtwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
        self.updateNowPlayingInfo()
      }
    }
    artworkTask?.resume()
  }

  private func updateNowPlayingInfo() {
    guard currentIndex >= 0, currentIndex < queue.count else { return }
    let item = queue[currentIndex]
    var info: [String: Any] = [
      MPMediaItemPropertyTitle: item.title,
      MPMediaItemPropertyArtist: item.groupTitle ?? (item.source == "local" ? "Local Library" : "Downloads"),
      MPNowPlayingInfoPropertyElapsedPlaybackTime: currentPositionMs() / 1000.0,
      MPNowPlayingInfoPropertyPlaybackRate: isPlaying ? 1.0 : 0.0,
    ]
    if let album = item.subtitle ?? item.groupTitle {
      info[MPMediaItemPropertyAlbumTitle] = album
    }
    let duration = max(currentDurationMs(), item.durationMs)
    if duration > 0 {
      info[MPMediaItemPropertyPlaybackDuration] = duration / 1000.0
    }
    if let artwork = currentArtwork {
      info[MPMediaItemPropertyArtwork] = artwork
    }
    MPNowPlayingInfoCenter.default().nowPlayingInfo = info
  }
}
