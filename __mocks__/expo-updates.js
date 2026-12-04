module.exports = {
  __esModule: true,
  isEnabled: false,
  isEmbeddedLaunch: true,
  manifest: {},
  checkForUpdateAsync: jest.fn(async () => ({isAvailable: false})),
  fetchUpdateAsync: jest.fn(async () => ({isNew: false})),
  reloadAsync: jest.fn(async () => {}),
  setExtraParamAsync: jest.fn(async () => {}),
  setUpdateRequestHeadersOverride: jest.fn(),
};
