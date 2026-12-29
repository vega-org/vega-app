import Foundation
import AVFoundation
import MediaPlayer
import UIKit

/// Audio-only AVPlayer controller for Apple CarPlay while driving, with
/// Now Playing metadata, steering-wheel/remote commands, sibling queueing,
/// resume-progress persistence, and Park-to-Drive audio handoff.
public final class VegaCarPlayPlayer {
  public static let shared = VegaCarPlayPlayer()

  private struct PendingHandoff {
    let attemptId: UInt64
    let item: AVPlayerItem
    let timeoutWorkItem: DispatchWorkItem
    let completion: (Bool) -> Void
  }

  private let handoffReadyTimeoutSeconds: TimeInterval = 10.0

  private var player: AVPlayer?
  private var timeObserver: Any?
  private var endObserver: NSObjectProtocol?
  private var failedToEndObserver: NSObjectProtocol?
  private var statusObservation: NSKeyValueObservation?
  private var remoteTargetsConfigured = false
  private var remoteCommandTargets: [(command: MPRemoteCommand, target: Any)] = []
  private var ownsNowPlaying = false
  private var pendingSeekMs: Double?
  private var shouldPlayWhenReady = true
  private var hasUnpersistedProgress = false
  private var nextHandoffAttemptId: UInt64 = 0
  private var pendingHandoff: PendingHandoff?

  private let stateLock = NSLock()
  private var _isCarPlayConnected: Bool = false

  private var queue: [VegaCarCatalogItem] = []
  private var currentIndex: Int = 0
  private var lastKnownPositionMs: Double = 0
  private var lastKnownDurationMs: Double = 0
  private var artworkTask: URLSessionDataTask?
  private var currentArtwork: MPMediaItemArtwork?
  private var currentArtworkURL: String?

  public var isCarPlayConnected: Bool {
    stateLock.lock()
    defer { stateLock.unlock() }
    return _isCarPlayConnected
  }
  public var onRequestPausePhonePlayer: (() -> Void)?

  private init() {}

  public var isPlaying: Bool {
    guard let player = player else { return false }
    return player.rate > 0
  }

  public func setCarPlayConnected(_ connected: Bool) {
    stateLock.lock()
    _isCarPlayConnected = connected
    stateLock.unlock()
    if !connected {
      pauseAndTeardown(clearNowPlaying: true)
    }
  }

  public func pauseFromPhonePlayback(completion: (() -> Void)? = nil) {
    pauseAndTeardown(clearNowPlaying: false, completion: completion)
  }

  private func completePendingHandoff(
    succeeded: Bool,
    stopPlayback: Bool = false,
    expectedAttemptId: UInt64? = nil,
    for expectedItem: AVPlayerItem? = nil
  ) {
    guard let current = pendingHandoff else { return }
    if let expectedAttemptId = expectedAttemptId, current.attemptId != expectedAttemptId {
      return
    }
    if let expectedItem = expectedItem, current.item !== expectedItem {
      return
    }
    pendingHandoff = nil
    current.timeoutWorkItem.cancel()
    if !succeeded && stopPlayback && player?.currentItem === current.item {
      shouldPlayWhenReady = false
      pendingSeekMs = nil
      hasUnpersistedProgress = false
      statusObservation?.invalidate()
      statusObservation = nil
      removePlaybackObservers()
      player?.pause()
      player?.replaceCurrentItem(with: nil)
      queue = []
      currentIndex = 0
      lastKnownPositionMs = 0
      lastKnownDurationMs = 0
    }
    current.completion(succeeded)
  }

  private func removePlaybackObservers() {
    if let endObserver = endObserver {
      NotificationCenter.default.removeObserver(endObserver)
      self.endObserver = nil
    }
    if let failedToEndObserver = failedToEndObserver {
      NotificationCenter.default.removeObserver(failedToEndObserver)
      self.failedToEndObserver = nil
    }
  }

  private func pauseAndTeardown(clearNowPlaying: Bool, completion: (() -> Void)? = nil) {
    let work = { [weak self] in
      if let self = self {
        self.completePendingHandoff(succeeded: false, stopPlayback: true)
        let wasPlaying = self.isPlaying
        self.shouldPlayWhenReady = false
        self.player?.pause()
        if wasPlaying || self.hasUnpersistedProgress {
          self.persistCurrentProgress()
        }
        if clearNowPlaying {
          self.pendingSeekMs = nil
          self.statusObservation?.invalidate()
          self.statusObservation = nil
          self.removePlaybackObservers()
          self.artworkTask?.cancel()
          self.artworkTask = nil
        }
        self.teardownRemoteCommands()
        if clearNowPlaying && self.ownsNowPlaying {
          MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        }
        self.ownsNowPlaying = false
      }
      completion?()
    }
    if Thread.isMainThread {
      work()
    } else {
      DispatchQueue.main.async(execute: work)
    }
  }

  public func play(item: VegaCarCatalogItem, siblings: [VegaCarCatalogItem]? = nil, useLatestProgress: Bool = true) {
    DispatchQueue.main.async { [weak self] in
      self?.playOnMain(item: item, siblings: siblings, useLatestProgress: useLatestProgress, handoffCompletion: nil)
    }
  }

  public func handoffActivePlayback(item: VegaCarCatalogItem, completion: @escaping (Bool) -> Void) {
    let resolveLock = NSLock()
    var resolved = false
    let finishOnce: (Bool) -> Void = { handled in
      resolveLock.lock()
      if resolved {
        resolveLock.unlock()
        return
      }
      resolved = true
      resolveLock.unlock()
      completion(handled)
    }
    guard VegaCarPlayStore.shared.isContinueAudioWhileDrivingEnabled,
          isCarPlayConnected,
          VegaCarPlayStore.isDirectlyPlayable(uri: item.uri, mimeType: item.mimeType) else {
      finishOnce(false)
      return
    }
    let work = { [weak self] in
      guard let self = self,
            VegaCarPlayStore.shared.isContinueAudioWhileDrivingEnabled,
            self.isCarPlayConnected else {
        finishOnce(false)
        return
      }
      self.playOnMain(item: item, siblings: nil, useLatestProgress: false, handoffCompletion: finishOnce)
    }
    if Thread.isMainThread {
      work()
    } else {
      DispatchQueue.main.async(execute: work)
    }
  }

  private func playOnMain(
    item: VegaCarCatalogItem,
    siblings: [VegaCarCatalogItem]?,
    useLatestProgress: Bool,
    handoffCompletion: ((Bool) -> Void)?
  ) {
    completePendingHandoff(succeeded: false, stopPlayback: false)
    guard VegaCarPlayStore.isDirectlyPlayable(uri: item.uri, mimeType: item.mimeType) else {
      handoffCompletion?(false)
      return
    }
    if isPlaying || hasUnpersistedProgress {
      persistCurrentProgress()
    }
    let resolvedItem = useLatestProgress
      ? VegaCarPlayStore.shared.applyingLatestProgress(to: item)
      : item
    var resolvedQueue: [VegaCarCatalogItem]
    if let siblings = siblings, siblings.count > 1 {
      resolvedQueue = useLatestProgress
        ? siblings.map { VegaCarPlayStore.shared.applyingLatestProgress(to: $0) }
        : siblings
    } else {
      resolvedQueue = expandSeriesQueue(for: resolvedItem)
    }
    let index: Int
    if let foundIndex = resolvedQueue.firstIndex(where: { $0.id == resolvedItem.id }) {
      index = foundIndex
      resolvedQueue[foundIndex] = resolvedItem
    } else {
      resolvedQueue = [resolvedItem]
      index = 0
    }
    queue = resolvedQueue
    currentIndex = index
    startCurrentItem(seekToMs: max(0, resolvedItem.positionMs), handoffCompletion: handoffCompletion)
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

  private func startPlaybackWhenReady(for observed: AVPlayerItem, item: VegaCarCatalogItem) {
    guard isCarPlayConnected, shouldPlayWhenReady, player?.currentItem === observed else {
      if pendingHandoff?.item === observed {
        completePendingHandoff(succeeded: false, stopPlayback: true, for: observed)
      }
      return
    }
    statusObservation?.invalidate()
    statusObservation = nil
    for track in observed.tracks where track.assetTrack?.mediaType == .video {
      track.isEnabled = false
    }
    let finishStart = { [weak self] in
      guard let self = self,
            self.isCarPlayConnected,
            self.shouldPlayWhenReady,
            self.player?.currentItem === observed else {
        if self?.pendingHandoff?.item === observed {
          self?.completePendingHandoff(succeeded: false, stopPlayback: true, for: observed)
        }
        return
      }
      let isHandoff = self.pendingHandoff?.item === observed
      self.configureAudioSession()
      self.configureRemoteCommandsIfNeeded()
      if !isHandoff {
        self.onRequestPausePhonePlayer?()
      }
      self.player?.play()
      self.hasUnpersistedProgress = true
      self.loadArtworkIfNeeded(for: item)
      self.updateNowPlayingInfo()
      if isHandoff {
        self.completePendingHandoff(succeeded: true, for: observed)
      }
    }
    if let targetMs = pendingSeekMs {
      pendingSeekMs = nil
      player?.seek(
        to: CMTime(seconds: targetMs / 1000.0, preferredTimescale: 600),
        toleranceBefore: .zero,
        toleranceAfter: .zero
      ) { [weak self] finished in
        DispatchQueue.main.async {
          guard let self = self,
                self.player?.currentItem === observed else { return }
          if finished && self.isCarPlayConnected && self.shouldPlayWhenReady {
            finishStart()
          } else if self.pendingHandoff?.item === observed {
            self.completePendingHandoff(succeeded: false, stopPlayback: true, for: observed)
          }
        }
      }
    } else {
      finishStart()
    }
  }

  private func startCurrentItem(seekToMs: Double, handoffCompletion: ((Bool) -> Void)? = nil) {
    guard currentIndex >= 0, currentIndex < queue.count else {
      handoffCompletion?(false)
      return
    }
    let item = queue[currentIndex]
    guard VegaCarPlayStore.isDirectlyPlayable(uri: item.uri, mimeType: item.mimeType),
          let url = VegaFileAccess.shared.resolvePlayableURL(item.uri) else {
      handoffCompletion?(false)
      return
    }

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

    // Disable video tracks, wait for readyToPlay, and avoid hijacking audio/remote/phone until ready.
    shouldPlayWhenReady = true
    pendingSeekMs = seekToMs > 0 ? seekToMs : nil
    hasUnpersistedProgress = false
    statusObservation?.invalidate()
    statusObservation = nil
    removePlaybackObservers()

    if let handoffCompletion = handoffCompletion {
      nextHandoffAttemptId &+= 1
      let attemptId = nextHandoffAttemptId
      let timeoutWorkItem = DispatchWorkItem { [weak self] in
        self?.completePendingHandoff(succeeded: false, stopPlayback: true, expectedAttemptId: attemptId)
      }
      pendingHandoff = PendingHandoff(
        attemptId: attemptId,
        item: playerItem,
        timeoutWorkItem: timeoutWorkItem,
        completion: handoffCompletion
      )
      DispatchQueue.main.asyncAfter(deadline: .now() + handoffReadyTimeoutSeconds, execute: timeoutWorkItem)
    }

    endObserver = NotificationCenter.default.addObserver(
      forName: .AVPlayerItemDidPlayToEndTime,
      object: playerItem,
      queue: .main
    ) { [weak self] _ in
      self?.handleItemEnded(for: playerItem)
    }
    failedToEndObserver = NotificationCenter.default.addObserver(
      forName: .AVPlayerItemFailedToPlayToEndTime,
      object: playerItem,
      queue: .main
    ) { [weak self] _ in
      guard let self = self else { return }
      if self.pendingHandoff?.item === playerItem {
        self.completePendingHandoff(succeeded: false, stopPlayback: true, for: playerItem)
      }
    }

    if player == nil {
      player = AVPlayer(playerItem: playerItem)
      attachPeriodicObserver()
    } else {
      player?.replaceCurrentItem(with: playerItem)
    }

    lastKnownPositionMs = max(0, seekToMs)
    lastKnownDurationMs = max(0, item.durationMs)

    let observation = playerItem.observe(\.status, options: [.initial, .new]) { [weak self] observed, _ in
      let handleStatus = { [weak self] in
        guard let self = self, self.player?.currentItem === observed else { return }
        switch observed.status {
        case .readyToPlay:
          self.startPlaybackWhenReady(for: observed, item: item)
        case .failed:
          if self.pendingHandoff?.item === observed {
            self.completePendingHandoff(succeeded: false, stopPlayback: true, for: observed)
          } else {
            self.shouldPlayWhenReady = false
            self.pendingSeekMs = nil
            self.statusObservation?.invalidate()
            self.statusObservation = nil
          }
        default:
          break
        }
      }
      if Thread.isMainThread {
        handleStatus()
      } else {
        DispatchQueue.main.async(execute: handleStatus)
      }
    }
    if player?.currentItem === playerItem && playerItem.status == .unknown {
      statusObservation = observation
    } else {
      observation.invalidate()
    }
  }

  private func handleItemEnded(for finishedItem: AVPlayerItem) {
    if pendingHandoff?.item === finishedItem {
      completePendingHandoff(succeeded: false, stopPlayback: true, for: finishedItem)
      return
    }
    guard isCarPlayConnected, shouldPlayWhenReady, currentIndex >= 0, currentIndex < queue.count else { return }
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
      shouldPlayWhenReady = false
      player?.pause()
      updateNowPlayingInfo()
    }
  }

  private func skip(by seconds: Double) {
    guard let player = player else { return }
    let current = CMTimeGetSeconds(player.currentTime())
    guard current.isFinite else { return }
    pendingSeekMs = nil
    hasUnpersistedProgress = true
    let dur = currentDurationMs() / 1000.0
    var target = max(0, current + seconds)
    if dur > 0 {
      target = min(target, dur)
    }
    player.seek(to: CMTime(seconds: target, preferredTimescale: 600)) { [weak self] _ in
      DispatchQueue.main.async {
        guard let self = self, self.isCarPlayConnected && self.ownsNowPlaying else { return }
        self.persistCurrentProgress()
        self.updateNowPlayingInfo()
      }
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
    if currentIndex >= 0, currentIndex < queue.count, queue[currentIndex].id == item.id {
      hasUnpersistedProgress = isPlaying
    }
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

    func register(_ command: MPRemoteCommand, _ handler: @escaping (MPRemoteCommandEvent) -> MPRemoteCommandHandlerStatus) {
      command.isEnabled = true
      let token = command.addTarget(handler: handler)
      remoteCommandTargets.append((command: command, target: token))
    }

    register(center.playCommand) { [weak self] _ in
      guard let self = self, let player = self.player else { return .noActionableNowPlayingItem }
      self.onRequestPausePhonePlayer?()
      self.shouldPlayWhenReady = true
      if self.pendingSeekMs != nil {
        if let observed = player.currentItem, observed.status == .readyToPlay,
           self.currentIndex >= 0, self.currentIndex < self.queue.count {
          self.startPlaybackWhenReady(for: observed, item: self.queue[self.currentIndex])
          return .success
        }
      } else {
        self.hasUnpersistedProgress = true
        player.play()
      }
      self.updateNowPlayingInfo()
      return .success
    }

    register(center.pauseCommand) { [weak self] _ in
      guard let self = self, let player = self.player else { return .noActionableNowPlayingItem }
      let wasPlaying = self.isPlaying
      self.shouldPlayWhenReady = false
      player.pause()
      if wasPlaying || self.hasUnpersistedProgress {
        self.persistCurrentProgress()
      }
      self.updateNowPlayingInfo()
      return .success
    }

    register(center.togglePlayPauseCommand) { [weak self] _ in
      guard let self = self, let player = self.player else { return .noActionableNowPlayingItem }
      if self.isPlaying {
        self.shouldPlayWhenReady = false
        player.pause()
        self.persistCurrentProgress()
      } else {
        self.onRequestPausePhonePlayer?()
        self.shouldPlayWhenReady = true
        if self.pendingSeekMs != nil {
          if let observed = player.currentItem, observed.status == .readyToPlay,
             self.currentIndex >= 0, self.currentIndex < self.queue.count {
            self.startPlaybackWhenReady(for: observed, item: self.queue[self.currentIndex])
            return .success
          }
        } else {
          self.hasUnpersistedProgress = true
          player.play()
        }
      }
      self.updateNowPlayingInfo()
      return .success
    }

    center.skipBackwardCommand.preferredIntervals = [10]
    register(center.skipBackwardCommand) { [weak self] _ in
      self?.skip(by: -10)
      return .success
    }

    center.skipForwardCommand.preferredIntervals = [10]
    register(center.skipForwardCommand) { [weak self] _ in
      self?.skip(by: 10)
      return .success
    }

    register(center.nextTrackCommand) { [weak self] _ in
      guard let self = self, self.currentIndex + 1 < self.queue.count else { return .noSuchContent }
      if self.isPlaying || self.hasUnpersistedProgress {
        self.persistCurrentProgress()
      }
      self.currentIndex += 1
      let next = VegaCarPlayStore.shared.applyingLatestProgress(to: self.queue[self.currentIndex])
      self.queue[self.currentIndex] = next
      self.startCurrentItem(seekToMs: max(0, next.positionMs))
      return .success
    }

    register(center.previousTrackCommand) { [weak self] _ in
      guard let self = self else { return .noActionableNowPlayingItem }
      if self.isPlaying || self.hasUnpersistedProgress {
        self.persistCurrentProgress()
      }
      if self.currentPositionMs() > 5000 || self.currentIndex == 0 {
        self.pendingSeekMs = nil
        self.hasUnpersistedProgress = true
        self.player?.seek(to: .zero) { [weak self] _ in
          DispatchQueue.main.async {
            guard let self = self, self.isCarPlayConnected && self.ownsNowPlaying else { return }
            self.lastKnownPositionMs = 0
            self.hasUnpersistedProgress = self.isPlaying
            self.updateNowPlayingInfo()
          }
        }
      } else {
        self.currentIndex -= 1
        let previous = VegaCarPlayStore.shared.applyingLatestProgress(to: self.queue[self.currentIndex])
        self.queue[self.currentIndex] = previous
        self.startCurrentItem(seekToMs: max(0, previous.positionMs))
      }
      return .success
    }

    register(center.changePlaybackPositionCommand) { [weak self] event in
      guard let self = self, let posEvent = event as? MPChangePlaybackPositionCommandEvent else {
        return .commandFailed
      }
      self.pendingSeekMs = nil
      self.hasUnpersistedProgress = true
      let target = max(0, posEvent.positionTime)
      self.player?.seek(to: CMTime(seconds: target, preferredTimescale: 600)) { [weak self] _ in
        DispatchQueue.main.async {
          guard let self = self, self.isCarPlayConnected && self.ownsNowPlaying else { return }
          self.persistCurrentProgress()
          self.updateNowPlayingInfo()
        }
      }
      return .success
    }
  }

  private func teardownRemoteCommands() {
    guard remoteTargetsConfigured else { return }
    for entry in remoteCommandTargets {
      entry.command.removeTarget(entry.target)
    }
    remoteCommandTargets.removeAll()
    remoteTargetsConfigured = false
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
        guard self.isCarPlayConnected && self.ownsNowPlaying && self.currentArtworkURL == poster else { return }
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
    ownsNowPlaying = true
    MPNowPlayingInfoCenter.default().nowPlayingInfo = info
  }
}
