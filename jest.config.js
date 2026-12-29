module.exports = {
  preset: '@react-native/jest-preset',
  haste: {
    defaultPlatform: 'android',
    platforms: ['android', 'ios', 'native'],
  },
  setupFilesAfterEnv: ['<rootDir>/__mocks__/toastAndroidSetup.js'],
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community|-tvos)?)/)',
  ],
  moduleNameMapper: {
    '^expo-blur$': '<rootDir>/__mocks__/expo-blur.js',
    '^react-native-linear-gradient$':
      '<rootDir>/__mocks__/react-native-linear-gradient.js',
    '^expo-updates$': '<rootDir>/__mocks__/expo-updates.js',
    '^expo-modules-core$': '<rootDir>/__mocks__/expo-modules-core.js',
    '^expo-constants$': '<rootDir>/__mocks__/expo-constants.js',
    '^expo-application$': '<rootDir>/__mocks__/expo-application.js',
    '^@expo/ui/jetpack-compose$':
      '<rootDir>/__mocks__/expo-ui-jetpack-compose.js',
    '^@expo/ui/jetpack-compose/modifiers$':
      '<rootDir>/__mocks__/expo-ui-jetpack-compose-modifiers.js',
  },
};
