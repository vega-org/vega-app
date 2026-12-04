module.exports = {
  rootDir: '../..',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/__tests__/iosPlayback*.test.ts*'],
  moduleFileExtensions: ['ios.tsx', 'ios.ts', 'tsx', 'ts', 'js', 'json'],
  transform: {'^.+\\.[jt]sx?$': ['babel-jest', {
    babelrc: false, configFile: false,
    presets: ['@react-native/babel-preset'],
  }]},
};
