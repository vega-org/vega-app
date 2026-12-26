import Foundation
import UIKit
#if canImport(CarPlay)
import CarPlay

/// Apple CarPlay template scene delegate.
///
/// Presents audio-only browsing tabs (`Continue`, `Downloads`, `Local`) and
/// pushes `CPNowPlayingTemplate.shared` when an item starts playing. Video is
/// never rendered while driving; parked-only video uses iOS 26+ AirPlay video
/// in car when the app is provisioned with `com.apple.developer.carplay-video`.
@objc(VegaCarPlaySceneDelegate)
public final class VegaCarPlaySceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate {
  private var interfaceController: CPInterfaceController?
  private var tabBarTemplate: CPTabBarTemplate?
  private var catalogObserver: NSObjectProtocol?
  private var progressObserver: NSObjectProtocol?

  private var continueListTemplate: CPListTemplate?
  private var downloadsListTemplate: CPListTemplate?
  private var localListTemplate: CPListTemplate?

  public func templateApplicationScene(
    _ templateApplicationScene: CPTemplateApplicationScene,
    didConnect interfaceController: CPInterfaceController
  ) {
    self.interfaceController = interfaceController
    VegaCarPlayPlayer.shared.setCarPlayConnected(true)

    let continueTemplate = CPListTemplate(title: "Continue", sections: [])
    continueTemplate.tabTitle = "Continue"
    continueTemplate.tabImage = UIImage(systemName: "clock.arrow.circlepath")

    let downloadsTemplate = CPListTemplate(title: "Downloads", sections: [])
    downloadsTemplate.tabTitle = "Downloads"
    downloadsTemplate.tabImage = UIImage(systemName: "arrow.down.circle")

    let localTemplate = CPListTemplate(title: "Local", sections: [])
    localTemplate.tabTitle = "Local"
    localTemplate.tabImage = UIImage(systemName: "folder")

    self.continueListTemplate = continueTemplate
    self.downloadsListTemplate = downloadsTemplate
    self.localListTemplate = localTemplate

    let tabBar = CPTabBarTemplate(templates: [continueTemplate, downloadsTemplate, localTemplate])
    self.tabBarTemplate = tabBar

    refreshTemplates()
    interfaceController.setRootTemplate(tabBar, animated: false, completion: nil)

    catalogObserver = NotificationCenter.default.addObserver(
      forName: VegaCarPlayStore.catalogDidUpdateNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      self?.refreshTemplates()
    }
    progressObserver = NotificationCenter.default.addObserver(
      forName: VegaCarPlayStore.progressDidUpdateNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      self?.refreshContinueTemplate(with: VegaCarPlayStore.shared.getCatalogItems())
    }
  }

  public func templateApplicationScene(
    _ templateApplicationScene: CPTemplateApplicationScene,
    didDisconnectInterfaceController interfaceController: CPInterfaceController
  ) {
    if let observer = catalogObserver {
      NotificationCenter.default.removeObserver(observer)
      catalogObserver = nil
    }
    if let observer = progressObserver {
      NotificationCenter.default.removeObserver(observer)
      progressObserver = nil
    }
    VegaCarPlayPlayer.shared.setCarPlayConnected(false)
    self.interfaceController = nil
    self.tabBarTemplate = nil
    self.continueListTemplate = nil
    self.downloadsListTemplate = nil
    self.localListTemplate = nil
  }

  private func refreshTemplates() {
    let items = VegaCarPlayStore.shared.getCatalogItems()
    let downloadItems = items.filter { $0.source == "download" }
    let localItems = items.filter { $0.source == "local" }

    refreshContinueTemplate(with: items)
    downloadsListTemplate?.updateSections(buildGroupedSections(downloadItems, emptyMessage: "No completed downloads"))
    localListTemplate?.updateSections(buildGroupedSections(localItems, emptyMessage: "No local files imported"))
  }

  private func refreshContinueTemplate(with items: [VegaCarCatalogItem]) {
    let continueItems = items
      .filter { $0.source == "continueWatching" || $0.positionMs > 0 }
      .sorted { $0.updatedAt > $1.updatedAt }
    continueListTemplate?.updateSections(buildPlayableSections(continueItems, emptyMessage: "No resumable items yet"))
  }

  private func buildPlayableSections(_ items: [VegaCarCatalogItem], emptyMessage: String) -> [CPListSection] {
    if items.isEmpty {
      let placeholder = CPListItem(text: emptyMessage, detailText: nil)
      placeholder.isEnabled = false
      return [CPListSection(items: [placeholder])]
    }
    let rows = items.map { item in makePlayableRow(item, siblings: [item]) }
    return [CPListSection(items: rows)]
  }

  private func buildGroupedSections(_ items: [VegaCarCatalogItem], emptyMessage: String) -> [CPListSection] {
    if items.isEmpty {
      let placeholder = CPListItem(text: emptyMessage, detailText: nil)
      placeholder.isEnabled = false
      return [CPListSection(items: [placeholder])]
    }
    var groupedOrder: [String] = []
    var groups: [String: [VegaCarCatalogItem]] = [:]
    var singles: [VegaCarCatalogItem] = []

    for item in items {
      if let groupId = item.groupId, !groupId.isEmpty {
        if groups[groupId] == nil {
          groupedOrder.append(groupId)
          groups[groupId] = []
        }
        groups[groupId]?.append(item)
      } else {
        singles.append(item)
      }
    }

    var rows: [CPListItem] = []
    for groupId in groupedOrder {
      guard let members = groups[groupId], let first = members.first else { continue }
      if members.count == 1 {
        rows.append(makePlayableRow(first, siblings: members))
      } else {
        let title = first.groupTitle ?? first.title
        let row = CPListItem(text: title, detailText: "\(members.count) episodes")
        row.handler = { [weak self] _, completion in
          self?.pushSeriesList(title: title, episodes: members)
          completion()
        }
        rows.append(row)
      }
    }
    for single in singles {
      rows.append(makePlayableRow(single, siblings: [single]))
    }
    return [CPListSection(items: rows)]
  }

  private func pushSeriesList(title: String, episodes: [VegaCarCatalogItem]) {
    guard let interfaceController = interfaceController else { return }
    let rows = episodes.map { item in makePlayableRow(item, siblings: episodes) }
    let list = CPListTemplate(title: title, sections: [CPListSection(items: rows)])
    interfaceController.pushTemplate(list, animated: true, completion: nil)
  }

  private func makePlayableRow(_ item: VegaCarCatalogItem, siblings: [VegaCarCatalogItem]) -> CPListItem {
    let detail = item.subtitle ?? item.groupTitle
    let row = CPListItem(text: item.title, detailText: detail)
    row.handler = { [weak self] _, completion in
      VegaCarPlayPlayer.shared.play(item: item, siblings: siblings)
      self?.presentNowPlaying()
      completion()
    }
    return row
  }

  private func presentNowPlaying() {
    guard let interfaceController = interfaceController else { return }
    // CPNowPlayingTemplate.shared is intentionally NOT a tab inside CPTabBarTemplate,
    // so pushing it avoids duplicate template hierarchy crashes.
    if interfaceController.topTemplate !== CPNowPlayingTemplate.shared {
      interfaceController.pushTemplate(CPNowPlayingTemplate.shared, animated: true, completion: nil)
    }
  }
}
#endif
