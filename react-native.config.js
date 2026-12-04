const fs = require('fs');
const hasIOSFirebase = fs.existsSync('./GoogleService-Info.plist');
module.exports = {
  dependencies: {
    '@himanshu8443/react-native-apk-installer': {platforms: {ios: null}},
    'react-native-fullscreen-chz': {platforms: {ios: null}},
    ...(!hasIOSFirebase ? Object.fromEntries(['app', 'analytics', 'crashlytics'].map(name => [`@react-native-firebase/${name}`, {platforms: {ios: null}}])) : {}),
  },
};
