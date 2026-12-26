const fs = require('fs');
const path = require('path');
const {version: appVersion} = require('./package.json');
const {
  PLAYSTORE_BLOCKED_PERMISSIONS,
  UNIVERSAL_BLOCKED_PERMISSIONS,
  resolveDistributionChannel,
} = require('./plugins/distributionChannel');

const androidGoogleServicesFile = './google-services.json';
const iosGoogleServicesFile = './GoogleService-Info.plist';
const hasAndroidGoogleServices = fs.existsSync(
  path.resolve(__dirname, androidGoogleServicesFile),
);
const hasIosGooglePlist = fs.existsSync(
  path.resolve(__dirname, iosGoogleServicesFile),
);
const tmdbApiKey =
  process.env.TMDB_API_KEY || process.env.EXPO_PUBLIC_TMDB_API_KEY || '';
const traktClientId =
  process.env.TRAKT_CLIENT_ID || process.env.EXPO_PUBLIC_TRAKT_CLIENT_ID || '';
const proxyApiUrl =
  process.env.PROXY_API_URL ||
  process.env.EXPO_PUBLIC_PROXY_API_URL ||
  process.env.META_PROXY_URL ||
  '';

module.exports = () => {
  // Always embed the choice, including an empty URL for local builds.
  const accountApiUrl = (
    process.env.EXPO_PUBLIC_ACCOUNT_API_URL || process.env.ACCOUNT_API_URL || ''
  ).trim().replace(/\/+$/, '');
  const accountWebUrl = (
    process.env.EXPO_PUBLIC_ACCOUNT_WEB_URL || process.env.ACCOUNT_WEB_URL || ''
  ).trim().replace(/\/+$/, '');
  const {isPlayStore: IS_PLAYSTORE, channel: DISTRIBUTION_CHANNEL} =
    resolveDistributionChannel();
  const IS_TV = process.env.EXPO_TV === '1' || process.env.APP_VARIANT === 'tv';
  const HAS_FIREBASE =
    !IS_PLAYSTORE && (hasAndroidGoogleServices || hasIosGooglePlist);
  const PACKAGE_NAME = IS_PLAYSTORE ? 'vega.app' : 'com.vega';
  const APP_SCHEME = IS_PLAYSTORE ? 'vegaapp' : 'com.vega';
  const plugins = [
    './plugins/with-custom-native-modules.js',
    './plugins/with-distribution-channel.js',
    './plugins/with-ios-port.js',
      [
        'expo-camera',
        {
          cameraPermission: accountApiUrl
            ? 'Allow Vega to scan QR codes for device sign-in and remote playback.'
            : 'Allow Vega to scan receiver QR codes.',
          recordAudioAndroid: false,
        },
      ],
    './plugins/android-native-config.js',
    './plugins/with-display-density.js',
    './plugins/with-saf-copy-module.js',
    './plugins/with-uri-permission-module.js',
    './plugins/with-proguard-rules.js',
    './plugins/with-jvm-args.js',
    './plugins/with-android-notification-icons.js',
    './plugins/with-notifee-service.js',
    './plugins/with-android-release-gradle.js',
    './plugins/with-native-scroll-performance.js',
    './plugins/with-android-signing.js',
    './plugins/with-android-okhttp.js',
    ...(HAS_FIREBASE ? ['@react-native-firebase/app'] : []),
    ...(HAS_FIREBASE ? ['@react-native-firebase/crashlytics'] : []),
    [
      'react-native-video',
      {
        enableNotificationControls: true,
        enableBackgroundAudio: true,
        enableAndroidPictureInPicture: true,
        androidExtensions: {
          useExoplayerRtsp: false,
          useExoplayerSmoothStreaming: true,
          useExoplayerHls: true,
          useExoplayerDash: true,
        },
      },
    ],
    [
      'react-native-google-cast',
      {
        // Avoid unreviewed SDK upgrades requiring a newer compileSdk/AGP/Kotlin.
        androidPlayServicesCastFrameworkVersion: '22.3.1',
        expandedController: true,
      },
    ],
    'react-native-edge-to-edge',
    // Manifest mods execute in reverse order: configure TV before moving its
    // launcher intent onto the color aliases.
    './plugins/with-dynamic-launcher-splash.js',
    [
      'react-native-bootsplash',
      {
        assetsDir: 'assets/bootsplash',
        android: {
          parentTheme: 'EdgeToEdge',
        },
      },
    ],
    [
      'expo-build-properties',
      {
        android: {
          // libtorrent4j's native library is built for API 28 and calls libc
          // functions (getentropy, aligned_alloc) missing before Android 9.
          minSdkVersion: 28,
          usePrecompiledHeaders: true,
          // ByeDPI and WARP run bundled binaries from nativeLibraryDir, so the
          // .so files must be extracted on install.
          useLegacyPackaging: true,
          extraMavenRepos: [
            '../../node_modules/@notifee/react-native/android/libs',
          ],
          enableMinifyInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
          splits: {
            abi: {
              enable: true,
              reset: false,
              include: ['armeabi-v7a', 'arm64-v8a'],
              universalApk: true,
            },
          },
          buildVariants: {
            release: {
              splits: {
                abi: {
                  enable: true,
                  reset: false,
                  include: ['armeabi-v7a', 'arm64-v8a'],
                },
              },
            },
            debug: {minifyEnabled: false, debuggable: true},
          },
        },
        ios: {deploymentTarget: '26.0', ...(hasIosGooglePlist ? {useFrameworks: 'static'} : {})},
      },
    ],

    [
      'expo-dev-client',
      {
        launchMode: 'most-recent',
      },
    ],
    'expo-font',
    'expo-status-bar',
    ...(IS_TV
      ? [
          [
            '@react-native-tvos/config-tv',
            {
              isTV: true,
              androidTVBanner: './assets/tv-banner.png',
            },
          ],
        ]
      : []),
  ];
  return {
    expo: {
      name: 'Vega',
      scheme: [APP_SCHEME, 'vega-cast', 'vega'],
      displayName: 'Vega',
      jsEngine: 'hermes',
      newArchEnabled: true,
      autolinking: {exclude: ['expo-splash-screen']},
      plugins,
      slug: 'vega',
      version: process.env.VEGA_NIGHTLY_DATE
        ? `${appVersion}-nightly.${process.env.VEGA_NIGHTLY_DATE}`
        : appVersion,
      runtimeVersion: '6.0.1-native.1',
      updates: {
        enabled: true,
        url: process.env.EXPO_PUBLIC_OTA_URL || 'https://ota.vega-app.in/api/ota/manifest',
        checkAutomatically: 'NEVER',
        fallbackToCacheTimeout: 0,
        codeSigningCertificate: './certs/ota-public.pem',
        codeSigningMetadata: {
          keyid: 'vega-ota-main',
          alg: 'rsa-v1_5-sha256',
        },
        requestHeaders: {
          'expo-channel-name': 'stable',
        },
      },
      userInterfaceStyle: 'automatic',
      experiments: {
        reactCompiler: true,
      },
      android: {
        ...(!IS_PLAYSTORE && hasAndroidGoogleServices
          ? {googleServicesFile: androidGoogleServicesFile}
          : {}),
        package: PACKAGE_NAME,
        versionCode: 229,
        permissions: [
          'FOREGROUND_SERVICE',
          'FOREGROUND_SERVICE_DATA_SYNC',
          'FOREGROUND_SERVICE_MEDIA_PLAYBACK',
          'ACCESS_NETWORK_STATE',
          'ACCESS_WIFI_STATE',
          'CHANGE_WIFI_MULTICAST_STATE',
          'INTERNET',
          'WAKE_LOCK',
          'POST_NOTIFICATIONS',
          ...(!IS_PLAYSTORE
            ? ['WRITE_SETTINGS', 'REQUEST_IGNORE_BATTERY_OPTIMIZATIONS']
            : ['com.android.vending.BILLING']),
        ],
        blockedPermissions: [
          ...UNIVERSAL_BLOCKED_PERMISSIONS,
          ...(IS_PLAYSTORE ? PLAYSTORE_BLOCKED_PERMISSIONS : []),
        ],
        queries: [
          {action: 'VIEW', data: {scheme: 'http'}},
          {action: 'VIEW', data: {scheme: 'https'}},
          {action: 'VIEW', data: {scheme: 'vlc'}},
        ],
        allowBackup: true,
        adaptiveIcon: {
          foregroundImage: './assets/adaptive_icon.png',
          backgroundColor: '#000000',
        },
        launchMode: 'singleTask',
        supportsPictureInPicture: true,
      },
      ios: {
        bundleIdentifier: process.env.IOS_BUNDLE_IDENTIFIER || 'org.vega.ios',
        buildNumber: process.env.IOS_BUILD_NUMBER || '1',
        supportsTablet: true,
        icon: './assets/ios/icon.png',
        ...(!IS_PLAYSTORE && hasIosGooglePlist
          ? {googleServicesFile: iosGoogleServicesFile}
          : {}),
      },
      platforms: ['ios', 'android'],
      extra: {
        vegaAccountApiUrl: accountApiUrl,
        vegaAccountWebUrl: accountApiUrl ? accountWebUrl : '',
        vegaCastServiceUrl:
          process.env.VEGA_CAST_SERVICE_URL ||
          'https://cast.vega-app.in/vega-cast/v1',
        // Optional STUN/TURN servers. Use short-lived TURN credentials in builds;
        // never commit a permanent relay secret. Empty means same-LAN ICE only.
        vegaCastIceServers: JSON.parse(
          process.env.VEGA_CAST_ICE_SERVERS || '[]',
        ),
        eas: {
          projectId:
            process.env.EAS_PROJECT_ID ||
            '40d98354-d3c8-4616-ab2e-70d9c297091f',
        },
        hasFirebase: HAS_FIREBASE,
        isPlayStore: IS_PLAYSTORE,
        distributionChannel: DISTRIBUTION_CHANNEL,
        startupNoticeBuild: DISTRIBUTION_CHANNEL,
        isTV: IS_TV,
        tmdbApiKey,
        malClientId: process.env.MAL_CLIENT_ID,
        anilistClientId: process.env.ANILIST_CLIENT_ID,
        traktClientId,
        proxyApiUrl,
        buildCommitSha: process.env.GITHUB_SHA || '',
      },
    },
  };
};
