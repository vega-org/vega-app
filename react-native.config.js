const fs = require('fs');
const {
  PLAYSTORE_EXCLUDED_ANDROID_PACKAGES,
  resolveAutolinkIsPlayStore,
} = require('./plugins/distributionChannel');

const hasIOSFirebase = fs.existsSync('./GoogleService-Info.plist');
const isAndroidPlayStore = resolveAutolinkIsPlayStore(__dirname);

const dependencies = {
  '@himanshu8443/react-native-apk-installer': {
    platforms: {
      ios: null,
      ...(isAndroidPlayStore ? {android: null} : {}),
    },
  },
  'react-native-fullscreen-chz': {platforms: {ios: null}},
};

for (const name of ['app', 'analytics', 'crashlytics']) {
  const pkg = `@react-native-firebase/${name}`;
  const platforms = {
    ...(!hasIOSFirebase ? {ios: null} : {}),
    ...(isAndroidPlayStore ? {android: null} : {}),
  };
  if (Object.keys(platforms).length > 0) {
    dependencies[pkg] = {platforms};
  }
}

if (isAndroidPlayStore) {
  for (const pkg of PLAYSTORE_EXCLUDED_ANDROID_PACKAGES) {
    dependencies[pkg] = {
      platforms: {
        ...(dependencies[pkg]?.platforms || {}),
        android: null,
      },
    };
  }
}

module.exports = {dependencies};
