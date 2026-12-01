jest.mock(
  'react-native/Libraries/Components/ToastAndroid/NativeToastAndroid',
  () => ({
    __esModule: true,
    default: {
      getConstants: () => ({
        SHORT: 0,
        LONG: 1,
        TOP: 49,
        BOTTOM: 81,
        CENTER: 17,
      }),
      show: jest.fn(),
      showWithGravity: jest.fn(),
      showWithGravityAndOffset: jest.fn(),
    },
  }),
);
