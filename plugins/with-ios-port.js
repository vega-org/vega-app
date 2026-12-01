const {withPodfile, withAppDelegate, withInfoPlist} = require('expo/config-plugins');

module.exports = config => {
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
`);
    }
    cfg.modResults.contents = source; return cfg;
  });
  config = withInfoPlist(config, cfg => {
    const p = cfg.modResults;
    p.UIFileSharingEnabled = true;
    p.LSSupportsOpeningDocumentsInPlace = true;
    p.NSLocalNetworkUsageDescription = 'Find and connect to media receivers on your Wi-Fi network.';
    p.NSBonjourServices = [...new Set([...(p.NSBonjourServices || []), '_googlecast._tcp', '_CC1AD845._googlecast._tcp'])];
    p.LSApplicationQueriesSchemes = [...new Set([...(p.LSApplicationQueriesSchemes || []), 'vlc-x-callback', 'infuse'])];
    p.UIBackgroundModes = [...new Set([...(p.UIBackgroundModes || []), 'audio'])];
    // User-configured providers and local receivers can serve plain HTTP streams
    // and downloads via URLSession/AVPlayer (matching Android's usesCleartextTraffic).
    // Note: keep NSAllowsArbitraryLoads alone without sub-keys so iOS honors it
    // for provider metadata fetches as well as media loads; TLS cert checks stay active.
    p.NSAppTransportSecurity = {...p.NSAppTransportSecurity, NSAllowsArbitraryLoads: true};
    p.CFBundleDocumentTypes = [{CFBundleTypeName: 'Video', CFBundleTypeRole: 'Viewer', LSHandlerRank: 'Alternate', LSItemContentTypes: ['public.movie', 'public.mpeg-4', 'com.apple.quicktime-movie']}];
    return cfg;
  });
  return config;
};
