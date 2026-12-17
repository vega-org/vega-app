const fs = require('fs');
const path = require('path');

const DISTRIBUTION_MARKER_RELATIVE_PATH = path.join(
  'android',
  '.vega-distribution.json',
);

const UNIVERSAL_BLOCKED_PERMISSIONS = [
  'android.permission.RECORD_AUDIO',
  'android.permission.MANAGE_EXTERNAL_STORAGE',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.READ_MEDIA_VIDEO',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.QUERY_ALL_PACKAGES',
];

const PLAYSTORE_BLOCKED_PERMISSIONS = [
  'android.permission.REQUEST_INSTALL_PACKAGES',
  'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.WRITE_SETTINGS',
  'android.permission.SCHEDULE_EXACT_ALARM',
  'com.google.android.gms.permission.AD_ID',
  'android.permission.ACCESS_ADSERVICES_AD_ID',
  'android.permission.ACCESS_ADSERVICES_ATTRIBUTION',
];

const PLAYSTORE_FORBIDDEN_COMPONENTS = [
  'com.himanshu8443.apkinstaller.RNApkInstallerNFileProvider',
  'com.google.firebase.provider.FirebaseInitProvider',
  'io.invertase.firebase.app.ReactNativeFirebaseAppInitProvider',
  'io.invertase.firebase.crashlytics.ReactNativeFirebaseCrashlyticsInitProvider',
];

const PLAYSTORE_EXCLUDED_ANDROID_PACKAGES = [
  '@himanshu8443/react-native-apk-installer',
  '@react-native-firebase/app',
  '@react-native-firebase/analytics',
  '@react-native-firebase/crashlytics',
];

function resolveDistributionChannel(env = process.env) {
  const isPlayStore = env.APP_VARIANT === 'playstore';
  const channel = isPlayStore
    ? 'playstore'
    : env.GITHUB_ACTIONS === 'true'
      ? 'github'
      : 'standalone';
  return {isPlayStore, channel};
}

function readPersistedDistribution(projectRoot) {
  if (!projectRoot) return null;
  const markerPath = path.join(projectRoot, DISTRIBUTION_MARKER_RELATIVE_PATH);
  try {
    if (!fs.existsSync(markerPath)) return null;
    const raw = fs.readFileSync(markerPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    if (typeof parsed.isPlayStore !== 'boolean') {
      return null;
    }
    const channel =
      typeof parsed.channel === 'string' && parsed.channel.trim()
        ? parsed.channel.trim()
        : parsed.isPlayStore
          ? 'playstore'
          : 'standalone';
    return {
      isPlayStore: parsed.isPlayStore,
      channel,
    };
  } catch {
    return null;
  }
}

function resolveAutolinkIsPlayStore(projectRoot, env = process.env) {
  const variant = typeof env.APP_VARIANT === 'string' ? env.APP_VARIANT.trim() : '';
  if (variant.length > 0) {
    return variant === 'playstore';
  }
  return Boolean(readPersistedDistribution(projectRoot)?.isPlayStore);
}

module.exports = {
  DISTRIBUTION_MARKER_RELATIVE_PATH,
  PLAYSTORE_BLOCKED_PERMISSIONS,
  PLAYSTORE_EXCLUDED_ANDROID_PACKAGES,
  PLAYSTORE_FORBIDDEN_COMPONENTS,
  UNIVERSAL_BLOCKED_PERMISSIONS,
  readPersistedDistribution,
  resolveAutolinkIsPlayStore,
  resolveDistributionChannel,
};
