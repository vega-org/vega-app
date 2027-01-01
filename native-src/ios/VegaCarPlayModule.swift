import Foundation
import React

@objc(VegaCarPlay)
final class VegaCarPlay: RCTEventEmitter {
  private let queue = DispatchQueue(label: "org.vega.carplay.bridge")
  private var hasListeners = false

  override static func requiresMainQueueSetup() -> Bool { true }

  override func constantsToExport() -> [AnyHashable: Any]! {
    let enabled =
      Bundle.main.object(forInfoDictionaryKey: "VegaCarPlayAudioEnabled") as? Bool ?? false
    return ["carPlayEnabled": enabled]
  }

  override init() {
    super.init()
    VegaCarPlayPlayer.shared.onRequestPausePhonePlayer = { [weak self] in
      guard let self = self, self.hasListeners else { return }
      self.sendEvent(withName: "onVegaCarPausePhonePlayer", body: "car_audio")
    }
  }

  deinit {
    VegaCarPlayPlayer.shared.onRequestPausePhonePlayer = nil
  }

  override func supportedEvents() -> [String]! {
    return ["onVegaCarPausePhonePlayer"]
  }

  override func startObserving() {
    hasListeners = true
  }

  override func stopObserving() {
    hasListeners = false
  }

  @objc func syncCatalog(_ json: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    queue.async {
      do {
        let count = try VegaCarPlayStore.shared.saveCatalog(json: json)
        resolve(count)
      } catch {
        reject("CAR_CATALOG_SYNC_FAILED", error.localizedDescription, error)
      }
    }
  }

  @objc func drainProgressUpdates(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    queue.async {
      resolve(VegaCarPlayStore.shared.drainProgressUpdates())
    }
  }

  @objc func setContinueAudioWhileDriving(_ enabled: Bool, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    VegaCarPlayStore.shared.setContinueAudioWhileDriving(enabled)
    resolve(nil)
  }

  @objc func isCarConnected(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    resolve(VegaCarPlayPlayer.shared.isCarPlayConnected)
  }

  @objc func notifyPhonePlaybackStarted(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    VegaCarPlayPlayer.shared.pauseFromPhonePlayback {
      resolve(nil)
    }
  }

  @objc func handoffActivePlayback(_ itemJson: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    guard let item = VegaCarPlayStore.shared.parseSingleItem(json: itemJson) else {
      resolve(false)
      return
    }
    VegaCarPlayPlayer.shared.handoffActivePlayback(item: item) { handled in
      resolve(handled)
    }
  }
}
