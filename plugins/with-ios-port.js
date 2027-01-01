const {withPodfile, withAppDelegate, withInfoPlist, withEntitlementsPlist} = require('expo/config-plugins');

const SCENE_MANIFEST = {
  UIApplicationSupportsMultipleScenes: true,
  UISceneConfigurations: {
    UIWindowSceneSessionRoleApplication: [
      {
        UISceneConfigurationName: 'Default Configuration',
        UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
      },
    ],
    CPTemplateApplicationSceneSessionRoleApplication: [
      {
        UISceneConfigurationName: 'CarPlay Configuration',
        UISceneClassName: 'CPTemplateApplicationScene',
        UISceneDelegateClassName: 'VegaCarPlaySceneDelegate',
      },
    ],
  },
};

module.exports = config => {
  const enableCarPlayEntitlements =
    typeof process !== 'undefined' &&
    process.env.ENABLE_CARPLAY_ENTITLEMENTS === '1';
  config = withPodfile(config, cfg => {
    const marker = "pod 'VegaIOS', :path => '../native-src/ios'";
    if (!cfg.modResults.contents.includes(marker)) {
      if (!cfg.modResults.contents.includes('use_expo_modules!')) throw new Error('Cannot locate the Expo Podfile target');
      cfg.modResults.contents = cfg.modResults.contents.replace('use_expo_modules!', `use_expo_modules!\n  ${marker}\n  pod 'react-native-orientation-locker', :path => '../node_modules/react-native-orientation-locker', :modular_headers => true`);
    }
    return cfg;
  });
  config = withAppDelegate(config, cfg => {
    let source = cfg.modResults.contents;
    if (cfg.modResults.language !== 'swift') throw new Error('The Vega iOS plugin expects the Expo Swift AppDelegate');
    if (!source.includes('import VegaIOS')) source = `import VegaIOS\n${source}`;
    if (!source.includes('// Vega iOS orientation')) {
      const declaration = /class AppDelegate[^\{]*\{/;
      if (!declaration.test(source)) throw new Error('Could not find AppDelegate class');
      source = source.replace(declaration, match => `${match}
  var launchOptionsStorage: [UIApplication.LaunchOptionsKey: Any]?

  // Vega iOS orientation: honour react-native-orientation-locker.
  public override func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
    return VegaOrientation.mask()
  }

  public override func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String, completionHandler: @escaping () -> Void) {
    if identifier == VegaAssetDownloads.sessionIdentifier {
      VegaAssetDownloads.shared.handleBackgroundEvents(identifier, completionHandler: completionHandler)
    } else {
      super.application(application, handleEventsForBackgroundURLSession: identifier, completionHandler: completionHandler)
    }
  }

  public func application(
    _ application: UIApplication,
    configurationForConnecting connectingSceneSession: UISceneSession,
    options: UIScene.ConnectionOptions
  ) -> UISceneConfiguration {
    #if canImport(CarPlay)
    if connectingSceneSession.role.rawValue == "CPTemplateApplicationSceneSessionRoleApplication" {
      let config = UISceneConfiguration(name: "CarPlay Configuration", sessionRole: connectingSceneSession.role)
      config.delegateClass = VegaCarPlaySceneDelegate.self
      return config
    }
    #endif
    let config = UISceneConfiguration(name: "Default Configuration", sessionRole: connectingSceneSession.role)
    config.delegateClass = SceneDelegate.self
    return config
  }
`);
    }

    // Move window creation & React Native startup from AppDelegate to SceneDelegate
    // so binaries linked against the iOS 27 SDK satisfy UIKit's mandatory UIScene lifecycle.
    if (!source.includes('class SceneDelegate: UIResponder, UIWindowSceneDelegate')) {
      source = source
        .replace(/^[ \t]*window = UIWindow\(frame: UIScreen\.main\.bounds\)\r?\n/m, '')
        .replace(
          /^[ \t]*factory\.startReactNative\([^)]*\)\r?\n/m,
          '    self.launchOptionsStorage = launchOptions\n',
        )
        .replace(/^[ \t]*#if os\(iOS\) \|\| os\(tvOS\)\r?\n[ \t]*#endif\r?\n/m, '');

      source += `
#if os(iOS) || os(tvOS)
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else { return }
    guard let appDelegate = UIApplication.shared.delegate as? AppDelegate,
      let factory = appDelegate.reactNativeFactory else {
      return
    }

    let window = UIWindow(windowScene: windowScene)
    self.window = window
    appDelegate.window = window

    var launchOptions = appDelegate.launchOptionsStorage ?? [:]
    if let url = connectionOptions.urlContexts.first?.url {
      launchOptions[UIApplication.LaunchOptionsKey(rawValue: "UIApplicationLaunchOptionsURLKey")] = url
    }
    if let userActivity = connectionOptions.userActivities.first(where: { $0.activityType == NSUserActivityTypeBrowsingWeb }) {
      launchOptions[UIApplication.LaunchOptionsKey(rawValue: "UIApplicationLaunchOptionsUserActivityDictionaryKey")] = [
        "UIApplicationLaunchOptionsUserActivityTypeKey": userActivity.activityType,
        "UIApplicationLaunchOptionsUserActivityKey": userActivity,
      ]
    }

    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: launchOptions.isEmpty ? nil : launchOptions
    )
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    for context in URLContexts {
      _ = RCTLinkingManager.application(
        UIApplication.shared,
        open: context.url,
        options: [:]
      )
    }
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    _ = RCTLinkingManager.application(
      UIApplication.shared,
      continue: userActivity,
      restorationHandler: { _ in }
    )
  }
}
#endif
`;
    }

    cfg.modResults.contents = source; return cfg;
  });
  config = withInfoPlist(config, cfg => {
    const p = cfg.modResults;
    p.UIFileSharingEnabled = true;
    p.LSSupportsOpeningDocumentsInPlace = true;
    p.NSLocalNetworkUsageDescription = 'Find and connect to media receivers on your Wi-Fi network.';
    p.NSBonjourServices = [...new Set([...(p.NSBonjourServices || []), '_googlecast._tcp', '_CC1AD845._googlecast._tcp'])];
    p.LSApplicationQueriesSchemes = [...new Set([...(p.LSApplicationQueriesSchemes || []), 'vlc-x-callback', 'infuse', 'movento'])];
    p.UIBackgroundModes = [...new Set([...(p.UIBackgroundModes || []), 'audio'])];
    // User-configured providers and local receivers can serve plain HTTP streams
    // and downloads via URLSession/AVPlayer (matching Android's usesCleartextTraffic).
    // Note: keep NSAllowsArbitraryLoads alone without sub-keys so iOS honors it
    // for provider metadata fetches as well as media loads; TLS cert checks stay active.
    p.NSAppTransportSecurity = {...p.NSAppTransportSecurity, NSAllowsArbitraryLoads: true};
    p.CFBundleDocumentTypes = [{CFBundleTypeName: 'Video', CFBundleTypeRole: 'Viewer', LSHandlerRank: 'Alternate', LSItemContentTypes: ['public.movie', 'public.mpeg-4', 'com.apple.quicktime-movie']}];
    p.UIApplicationSceneManifest = SCENE_MANIFEST;
    if (enableCarPlayEntitlements) {
      p.VegaCarPlayAudioEnabled = true;
    } else {
      delete p.VegaCarPlayAudioEnabled;
    }
    return cfg;
  });
  if (enableCarPlayEntitlements && typeof withEntitlementsPlist === 'function') {
    config = withEntitlementsPlist(config, cfg => {
      cfg.modResults['com.apple.developer.carplay-audio'] = true;
      if (process.env.ENABLE_CARPLAY_VIDEO_ENTITLEMENT === '1') {
        cfg.modResults['com.apple.developer.carplay-video'] = true;
      }
      return cfg;
    });
  }
  return config;
};
