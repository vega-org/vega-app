const fs = require('fs');
const path = require('path');
const vm = require('vm');

function runIosPlugin(env = {}) {
  const mods = {};
  const ctx = {
    module: {exports: {}},
    process: {env: {...env}},
    require(name) {
      if (name !== 'expo/config-plugins') {
        throw new Error(`Unexpected require: ${name}`);
      }
      return Object.fromEntries(
        ['withPodfile', 'withAppDelegate', 'withInfoPlist', 'withEntitlementsPlist'].map(
          key => [
            key,
            (cfg, fn) => {
              mods[key] = fn;
              return cfg;
            },
          ],
        ),
      );
    },
  };
  const pluginPath = path.resolve(__dirname, '../plugins/with-ios-port.js');
  vm.runInNewContext(fs.readFileSync(pluginPath, 'utf8'), ctx);
  ctx.module.exports({});
  return mods;
}

describe('with-ios-port CarPlay configuration', () => {
  test('adds CarPlay scene role and AppDelegate routing without forcing entitlements', () => {
    const mods = runIosPlugin();
    const plist = mods.withInfoPlist({modResults: {}}).modResults;

    expect(plist.UIApplicationSceneManifest.UIApplicationSupportsMultipleScenes).toBe(true);
    expect(
      plist.UIApplicationSceneManifest.UISceneConfigurations
        .CPTemplateApplicationSceneSessionRoleApplication,
    ).toEqual([
      {
        UISceneConfigurationName: 'CarPlay Configuration',
        UISceneClassName: 'CPTemplateApplicationScene',
        UISceneDelegateClassName: 'VegaCarPlaySceneDelegate',
      },
    ]);

    const delegate = mods.withAppDelegate({
      modResults: {
        language: 'swift',
        contents: 'import Expo\npublic class AppDelegate: ExpoAppDelegate {\n}',
      },
    }).modResults.contents;
    expect(delegate).toContain('CPTemplateApplicationSceneSessionRoleApplication');
    expect(delegate).toContain('VegaCarPlaySceneDelegate.self');
    expect(plist.VegaCarPlayAudioEnabled).toBeUndefined();
    expect(mods.withEntitlementsPlist).toBeUndefined();
  });

  test('adds opt-in CarPlay audio entitlement when ENABLE_CARPLAY_ENTITLEMENTS=1', () => {
    const mods = runIosPlugin({ENABLE_CARPLAY_ENTITLEMENTS: '1'});
    const plist = mods.withInfoPlist({modResults: {}}).modResults;
    const entitlements = mods.withEntitlementsPlist({modResults: {}}).modResults;
    expect(plist.VegaCarPlayAudioEnabled).toBe(true);
    expect(entitlements).toEqual({'com.apple.developer.carplay-audio': true});
  });

  test('clears stale VegaCarPlayAudioEnabled flag when entitlements are disabled', () => {
    const mods = runIosPlugin();
    const plist = mods.withInfoPlist({
      modResults: {VegaCarPlayAudioEnabled: true},
    }).modResults;
    expect(plist.VegaCarPlayAudioEnabled).toBeUndefined();
  });

  test('adds parked CarPlay video entitlement only when explicitly opted in', () => {
    const mods = runIosPlugin({
      ENABLE_CARPLAY_ENTITLEMENTS: '1',
      ENABLE_CARPLAY_VIDEO_ENTITLEMENT: '1',
    });
    const entitlements = mods.withEntitlementsPlist({modResults: {}}).modResults;
    expect(entitlements).toEqual({
      'com.apple.developer.carplay-audio': true,
      'com.apple.developer.carplay-video': true,
    });
  });
});
