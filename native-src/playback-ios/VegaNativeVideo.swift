import UIKit
import AVKit
import Combine
import React
import AetherEngine
import VegaIOS

// This bridge is compiled in the application target, which links the pinned SPM product.
// Aether opens Matroska and remuxes compatible tracks to Apple's native AVPlayer path.
@objc(VegaNativeVideoManager)
final class VegaNativeVideoManager: RCTViewManager {
  override static func requiresMainQueueSetup() -> Bool { true }
  override func view() -> UIView! { VegaNativeVideoView() }
  @objc func command(_ tag: NSNumber, action: String, value: Double) {
    DispatchQueue.main.async { [weak self] in
      (self?.bridge.uiManager.view(forReactTag: tag) as? VegaNativeVideoView)?.command(action, value: value)
    }
  }
}

final class VegaNativeVideoView: UIView, AVPictureInPictureControllerDelegate {
  @objc var source: NSDictionary = [:] { didSet { scheduleLoad() } }
  @objc var paused = false { didSet { applyTransport() } }
  @objc var muted = false { didSet { applyVolume() } }
  @objc var volume: Float = 1 { didSet { applyVolume() } }
  @objc var rate: Float = 1 { didSet { engine?.setRate(rate) } }
  @objc var resizeMode = "contain" { didSet { applyGravity() } }
  @objc var selectedAudioTrack: NSDictionary = [:] { didSet { applyAudioTrack() } }
  @objc var selectedTextTrack: NSDictionary = [:] { didSet { applyTextTrack() } }
  @objc var subtitleDelayMs: Double = 0 { didSet { engine?.setSoftwareSubtitleDelay(subtitleDelayMs / 1000) } }
  @objc var audioDelayMs: Double = 0 { didSet { engine?.setAudioDelay(audioDelayMs / 1000) } }
  @objc var onVegaEvent: RCTDirectEventBlock?

  // Attach to real engine requests; never persist either URL or header values.
  private static let installNetworkDiagnostics: Void = {
    SourceNetworkDiagnostics.handler = { event in
      guard let context = event.context,
            event.phase == .redirect || (event.phase == .response && (event.status ?? 0) >= 400)
      else { return }
      let urlChanged = event.originalURL?.absoluteString != event.url?.absoluteString
      let fields = "attempt=\(context.attemptID) role=\(event.role.rawValue) phase=\(event.phase.rawValue) status=\(event.status ?? 0) urlChanged=\(urlChanged)"
      VegaLog.playback(fields)
    }
  }()

  private var engine: AetherEngine?
  private var initializationError: String?
  private let surface = AetherPlayerView(frame: .zero)
  private let captions = UILabel()
  private var captionImages: [UIImageView] = []
  private var subscriptions = Set<AnyCancellable>()
  private var loadTask: Task<Void, Never>?
  private var generation = 0
  private var loadedSource: NSDictionary?
  private var loadSent = false
  private var lastError: String?
  private var lastProgress: CFTimeInterval = 0
  private var pip: AVPictureInPictureController?
  private var restoringForeground = false

  override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .black
    addSubview(surface)
    captions.numberOfLines = 0
    captions.textAlignment = .center
    captions.textColor = .white
    captions.font = .systemFont(ofSize: 20, weight: .semibold)
    captions.layer.shadowColor = UIColor.black.cgColor
    captions.layer.shadowOpacity = 1
    captions.layer.shadowRadius = 2
    captions.layer.shadowOffset = CGSize(width: 1, height: 1)
    captions.isUserInteractionEnabled = false
    addSubview(captions)
    do {
      let player = try AetherEngine()
      engine = player
      player.nativeAudioSessionActivationEnabled = true
      player.backgroundPlaybackEnabled = true
      player.bind(view: surface)
      player.$state.receive(on: DispatchQueue.main).sink { [weak self] state in
        guard let self, state == player.state else { return }
        switch state {
        case .error(let message): self.fail(message, info: player.errorInfo)
        case .ended: self.emit("end", [:])
        case .playing, .paused:
          if self.loadSent && !self.restoringForeground {
            self.emit("playbackRateChange", ["playbackRate": state == .paused ? 0 : self.rate])
          }
        default: break
        }
      }.store(in: &subscriptions)
      player.$isSessionReady.receive(on: DispatchQueue.main).sink { [weak self] ready in
        if ready && player.isSessionReady { self?.sendLoad() }
      }.store(in: &subscriptions)
      player.$isBuffering.receive(on: DispatchQueue.main).sink { [weak self] value in
        self?.emit("buffer", ["isBuffering": value])
      }.store(in: &subscriptions)
      player.clock.$currentTime.receive(on: DispatchQueue.main).sink { [weak self] _ in
        self?.tick()
      }.store(in: &subscriptions)
      player.$audioTracks.receive(on: DispatchQueue.main).sink { [weak self] _ in
        self?.sendTracks(); self?.applyAudioTrack()
      }.store(in: &subscriptions)
      player.$subtitleTracks.receive(on: DispatchQueue.main).sink { [weak self] _ in
        self?.sendTracks(); self?.applyTextTrack()
      }.store(in: &subscriptions)
      player.$videoFormat.receive(on: DispatchQueue.main).sink { [weak self] _ in self?.sendInfo() }.store(in: &subscriptions)
      player.$videoRoute.receive(on: DispatchQueue.main).sink { [weak self] _ in self?.sendInfo(); self?.updatePiP() }.store(in: &subscriptions)
      player.$currentAVPlayer.receive(on: DispatchQueue.main).sink { [weak self] _ in self?.updatePiP() }.store(in: &subscriptions)
      NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)
        .receive(on: DispatchQueue.main).sink { [weak self] _ in
          self?.restoreForegroundIfNeeded()
        }.store(in: &subscriptions)
    } catch { initializationError = error.localizedDescription }
  }
  required init?(coder: NSCoder) { fatalError("init(coder:) is unavailable") }
  override func layoutSubviews() {
    super.layoutSubviews()
    surface.frame = bounds
    captions.frame = CGRect(x: 20, y: max(0, bounds.height - 145), width: max(0, bounds.width - 40), height: 115)
  }
  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      generation += 1; loadTask?.cancel(); loadTask = nil
      restoringForeground = false
      pip?.stopPictureInPicture(); pip = nil
      engine?.stop(); loadedSource = nil; loadSent = false
    } else { scheduleLoad() }
  }
  private func emit(_ event: String, _ payload: [String: Any]) {
    onVegaEvent?(["event": event, "payload": payload])
  }
  private func fail(_ message: String, info: PlaybackErrorInfo? = nil) {
    guard message != lastError else { return }
    lastError = message
    var error: [String: Any] = ["domain": info?.underlyingDomain ?? "VegaPlayback", "localizedDescription": message]
    if let code = info?.underlyingCode { error["code"] = code }
    if let kind = info?.kind { error["kind"] = kind.rawValue }
    emit("error", ["error": error])
  }
  private func scheduleLoad() {
    // RN applies source, headers and transport in the same transaction. Wait for all props.
    DispatchQueue.main.async { [weak self] in self?.loadIfNeeded() }
  }
  private func loadIfNeeded() {
    guard window != nil else { return }
    guard let player = engine else { fail(initializationError ?? "The compatibility player could not initialize."); return }
    guard let uri = source["uri"] as? String, !uri.isEmpty else {
      generation += 1; loadTask?.cancel(); loadTask = nil
      pip?.stopPictureInPicture(); pip = nil
      player.stop(); loadedSource = nil; loadSent = false
      return
    }
    let sameMedia = VegaPlaybackPolicy.sameMedia(source, loadedSource)
    if sameMedia && VegaPlaybackPolicy.sameSubtitles(source, loadedSource) {
      loadedSource = source.copy() as? NSDictionary
      return
    }
    // Adding/removing subtitles may recreate a session, but must retain its time.
    let start = sameMedia ? player.currentTime * 1000 : (source["startPosition"] as? NSNumber)?.doubleValue ?? 0
    guard let url = uri.hasPrefix("/") ? URL(fileURLWithPath: uri) : URL(string: uri),
      ["http", "https", "file"].contains(url.scheme?.lowercased() ?? "") else {
      fail("The video URL is invalid."); return
    }
    generation += 1
    restoringForeground = false
    let current = generation
    loadTask?.cancel()
    pip?.stopPictureInPicture(); pip = nil
    player.stop()
    loadedSource = source.copy() as? NSDictionary
    loadSent = false; lastError = nil
    captions.text = nil; captionImages.forEach { $0.removeFromSuperview() }; captionImages = []
    emit("loadStart", ["src": ["uri": uri], "isNetwork": url.scheme != "file", "type": source["type"] ?? ""])
    _ = Self.installNetworkDiagnostics
    let attempt = UUID()
    var options = LoadOptions()
    options.sourceDiagnosticsContext = .init(playbackID: UUID(), attemptID: attempt)
    if url.scheme == "https" {
      let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
      let formatter = DateFormatter()
      formatter.locale = Locale(identifier: "en_US_POSIX")
      formatter.timeZone = TimeZone(secondsFromGMT: 0)
      formatter.dateFormat = "yyyyMMdd'T'HHmmss'Z'"
      let issued = items.first { $0.name == "X-Amz-Date" }?.value.flatMap { formatter.date(from: $0) }
      let ttl = items.first { $0.name == "X-Amz-Expires" }?.value.flatMap { Int32($0) }
      let remaining = issued.flatMap { date in ttl.map { Int(date.timeIntervalSinceNow) + Int($0) } }
      let seconds = remaining.map { String($0) } ?? "unknown"
      VegaLog.playback("attempt=\(attempt) urlPreserved=\(url.absoluteString == uri) expirySeconds=\(seconds)")
    }
    options.httpHeaders = source["headers"] as? [String: String] ?? [:]
    options.autoplay = !paused
    options.audioDelaySeconds = audioDelayMs / 1000
    options.dolbyVisionHandling = .automatic
    options.nativeRemoteHLS = (source["type"] as? String == "m3u8") || url.pathExtension.lowercased() == "m3u8"
    options.prepareNativeSubtitles = true
    options.generatesBackgroundScrubPreviews = false
    options.sessionCacheHardLimitBytes = 512 * 1024 * 1024
    options.sessionCacheFreeReserveBytes = 256 * 1024 * 1024
    if let tracks = source["textTracks"] as? [[String: Any]] {
      options.externalSubtitles = tracks.compactMap { track in
        guard let text = track["uri"] as? String, let u = URL(string: text) else { return nil }
        return ExternalSubtitleTrack(url: u, name: track["title"] as? String ?? "Subtitles", language: track["language"] as? String)
      }
    }
    applyVolume(); applyGravity()
    loadTask = Task { @MainActor [weak self] in
      do {
        try await player.load(url: url, startPosition: max(0, start / 1000), options: options)
        guard let self, self.generation == current, !Task.isCancelled else { return }
        self.applyVolume(); self.applyGravity(); self.applyTransport()
        player.setRate(self.rate)
        self.applyAudioTrack(); self.applyTextTrack()
        if player.isSessionReady { self.sendLoad() }
        self.updatePiP(); self.sendInfo()
      } catch is CancellationError { /* A new source or navigation owns the player now. */ }
      catch {
        guard let self, self.generation == current, !Task.isCancelled else { return }
        let status = player.errorInfo?.underlyingCode
        self.fail(error.localizedDescription, info: player.errorInfo)
        if status == 403, url.scheme == "https",
           url.host?.lowercased().hasSuffix(".r2.cloudflarestorage.com") == true {
          await Self.compareSignedDownload(url, attempt: attempt)
        }
      }
    }
  }
  // After a refusal, compare the engine with a plain signed GET on the same phone.
  private static func compareSignedDownload(_ url: URL, attempt: UUID) async {
    let session = URLSession(configuration: .ephemeral)
    defer { session.invalidateAndCancel() }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 8)
    request.setValue("bytes=0-1", forHTTPHeaderField: "Range")
    do {
      let (bytes, response) = try await session.bytes(for: request)
      guard let http = response as? HTTPURLResponse else { return }
      var reason = "unknown"
      if http.statusCode >= 400 {
        var prefix = Data()
        for try await byte in bytes {
          prefix.append(byte)
          if prefix.count >= 4096 || prefix.suffix(7).elementsEqual("</Code>".utf8) { break }
        }
        let xml = String(decoding: prefix, as: UTF8.self)
        for code in ["SignatureDoesNotMatch", "AccessDenied", "ExpiredToken", "RequestExpired",
                     "InvalidAccessKeyId", "AuthorizationQueryParametersError", "RequestTimeTooSkewed"]
          where xml.contains("<Code>\(code)</Code>") { reason = code }
      }
      VegaLog.playback("attempt=\(attempt) comparison=GET range=0-1 status=\(http.statusCode) reason=\(reason)")
    } catch {
      if !Task.isCancelled { VegaLog.playback("attempt=\(attempt) comparisonError=\((error as NSError).code)") }
    }
  }

  private func applyTransport() {
    guard let e = engine else { return }
    if e.needsForegroundVideoRestore || restoringForeground {
      restoreForegroundIfNeeded()
      return
    }
    if paused { e.pause() } else { e.play() }
  }
  private func restoreForegroundIfNeeded() {
    guard window != nil, UIApplication.shared.applicationState == .active,
      let e = engine, e.needsForegroundVideoRestore, !restoringForeground else { return }
    restoringForeground = true
    let current = generation
    loadTask = Task { @MainActor [weak self] in
      do {
        try await e.reloadAtCurrentPosition()
        guard let self, self.generation == current, !Task.isCancelled else { return }
        self.restoringForeground = false
        self.applyTransport(); self.updatePiP(); self.sendInfo()
      } catch {
        guard let self, self.generation == current, !Task.isCancelled else { return }
        self.restoringForeground = false
        self.fail(error.localizedDescription, info: e.errorInfo)
      }
    }
  }
  private func applyVolume() { engine?.volume = muted ? 0 : min(1, max(0, volume)) }
  private func applyGravity() {
    engine?.videoGravity = resizeMode == "cover" ? .resizeAspectFill : resizeMode == "stretch" ? .resize : .resizeAspect
  }
  private func selectedID(_ selection: NSDictionary, tracks: [TrackInfo]) -> Int? {
    let kind = selection["type"] as? String ?? "system"
    if kind == "index", let index = VegaPlaybackPolicy.trackOrdinal(selection["value"], count: tracks.count) { return tracks[index].id }
    if kind == "language", let language = selection["value"] as? String { return tracks.first { $0.language == language }?.id }
    if kind == "title", let title = selection["value"] as? String { return tracks.first { $0.name == title }?.id }
    return nil
  }
  private func applyAudioTrack() {
    guard let e = engine, let id = selectedID(selectedAudioTrack, tracks: e.audioTracks), id != e.activeAudioTrackIndex else { return }
    e.selectAudioTrack(index: id)
  }
  private func applyTextTrack() {
    guard let e = engine else { return }
    if selectedTextTrack["type"] as? String == "disabled" {
      e.clearSubtitle(); captions.text = nil
      captionImages.forEach { $0.removeFromSuperview() }; captionImages = []
      return
    }
    if let id = selectedID(selectedTextTrack, tracks: e.subtitleTracks), id != e.activeSubtitleTrackIndex { e.selectSubtitleTrack(index: id) }
  }
  private func tracks(_ list: [TrackInfo], selected: Int?) -> [[String: Any]] {
    list.enumerated().map { index, track in ["index": index, "title": track.name, "language": track.language ?? "und", "type": track.codec, "selected": track.id == selected] }
  }
  private func sendTracks() {
    guard let e = engine else { return }
    emit("audioTracks", ["audioTracks": tracks(e.audioTracks, selected: e.activeAudioTrackIndex)])
    emit("textTracks", ["textTracks": tracks(e.subtitleTracks, selected: e.activeSubtitleTrackIndex)])
  }
  private func sendLoad() {
    guard !loadSent, let e = engine, loadedSource != nil else { return }
    loadSent = true
    emit("load", ["duration": e.duration, "currentTime": e.currentTime,
      "naturalSize": ["width": e.sourceVideoWidth, "height": e.sourceVideoHeight, "orientation": "landscape"],
      "audioTracks": tracks(e.audioTracks, selected: e.activeAudioTrackIndex),
      "textTracks": tracks(e.subtitleTracks, selected: e.activeSubtitleTrackIndex), "videoTracks": [],
      "canPlayFastForward": true, "canPlaySlowForward": true, "canPlayReverse": false,
      "canPlaySlowReverse": false, "canPlayFastReverse": false])
    sendInfo()
  }
  private func sendInfo() {
    guard let e = engine, loadSent else { return }
    emit("info", ["route": e.videoRoute.rawValue, "format": String(describing: e.videoFormat),
      "sourceFormat": String(describing: e.sourceVideoFormat), "dvProfile": e.sourceDVProfile ?? 0,
      "conversion": e.dolbyVisionConversion.map { String(describing: $0) } ?? "none",
      "hdrEligible": AVPlayer.eligibleForHDRPlayback,
      "codec": e.sourceVideoCodecName ?? "", "width": e.sourceVideoWidth, "height": e.sourceVideoHeight])
  }
  private func tick() {
    guard let e = engine else { return }
    drawCaptions()
    let now = CACurrentMediaTime()
    guard loadSent, now - lastProgress >= 0.25 else { return }
    lastProgress = now
    emit("progress", ["currentTime": e.currentTime, "playableDuration": e.bufferedPosition,
      "seekableDuration": e.duration, "isLive": e.isLive])
  }
  private func drawCaptions() {
    guard let e = engine else { return }
    captionImages.forEach { $0.removeFromSuperview() }; captionImages = []
    guard e.videoRoute != .remoteBypass, !e.pictureInPictureActive else { captions.text = nil; return }
    let time = e.sourceTime - subtitleDelayMs / 1000
    var lines: [String] = []
    for cue in e.subtitleCues where cue.startTime <= time && time < cue.endTime {
      switch cue.body {
      case .text(let text): lines.append(text)
      case .richText(let runs): lines.append(runs.map { $0.text }.joined())
      case .image(let image):
        let view = UIImageView(image: UIImage(cgImage: image.cgImage))
        let videoSize = CGSize(width: CGFloat(e.sourceVideoWidth), height: CGFloat(e.sourceVideoHeight))
        let rect = videoSize.width > 0 && videoSize.height > 0 ? AVMakeRect(aspectRatio: videoSize, insideRect: bounds) : bounds
        view.frame = CGRect(x: rect.minX + image.position.minX * rect.width,
          y: rect.minY + image.position.minY * rect.height,
          width: image.position.width * rect.width, height: image.position.height * rect.height)
        view.isUserInteractionEnabled = false; addSubview(view); captionImages.append(view)
      }
    }
    captions.text = lines.joined(separator: "\n")
  }
  func command(_ action: String, value: Double) {
    guard let e = engine else { return }
    switch action {
    case "seek":
      let current = generation
      Task { @MainActor [weak self] in
        await e.seek(to: max(0, value))
        guard let self, self.generation == current else { return }
        self.emit("seek", ["currentTime": e.currentTime, "seekTime": value])
      }
    case "pause": paused = true
    case "resume": paused = false
    case "volume": volume = Float(value)
    case "pip":
      updatePiP()
      if let pip, pip.isPictureInPicturePossible { pip.startPictureInPicture() }
      else { emit("notice", ["message": "Picture in Picture is unavailable for this playback route."]) }
    case "exitPip": pip?.stopPictureInPicture()
    default: break
    }
  }
  private func updatePiP() {
    guard AVPictureInPictureController.isPictureInPictureSupported(), let layer = engine?.nativePlayerLayer else {
      pip?.stopPictureInPicture(); pip = nil
      return
    }
    if pip?.playerLayer === layer { return }
    pip?.stopPictureInPicture()
    pip = AVPictureInPictureController(playerLayer: layer)
    pip?.delegate = self
    pip?.canStartPictureInPictureAutomaticallyFromInline = true
  }
  func pictureInPictureControllerDidStartPictureInPicture(_ controller: AVPictureInPictureController) {
    engine?.pictureInPictureActive = true
    engine?.setNativeSubtitleRendering(true)
    emit("pip", ["isActive": true])
  }
  func pictureInPictureControllerDidStopPictureInPicture(_ controller: AVPictureInPictureController) {
    engine?.pictureInPictureActive = false
    engine?.setNativeSubtitleRendering(false)
    emit("pip", ["isActive": false])
  }
  func pictureInPictureController(_ controller: AVPictureInPictureController, restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completionHandler: @escaping (Bool) -> Void) {
    completionHandler(window != nil)
  }
}
