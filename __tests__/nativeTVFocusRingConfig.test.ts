it('enables native focus ring with animateFocus=true on high-RAM Android TV', () => {
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({
      requireNativeComponent: () => 'VegaTvFocusRing',
      UIManager: {hasViewManagerConfig: (name: string) => name === 'VegaTvFocusRing'},
    }));
    jest.doMock('../src/lib/tv/constants', () => ({isAndroidTV: true}));
    jest.doMock('../src/lib/tv/performance', () => ({isLowMemoryTV: false}));
    const mod = require('../src/components/tv/NativeTVFocusRing');
    expect(mod.NativeTVFocusRing).toBe('VegaTvFocusRing');
    expect(mod.nativeFocusRingAnimated).toBe(true);
  });
});

it('disables native focus ring animation on low-memory Android TV and checks view manager config', () => {
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({
      requireNativeComponent: () => 'VegaTvFocusRing',
      UIManager: {hasViewManagerConfig: () => false},
    }));
    jest.doMock('../src/lib/tv/constants', () => ({isAndroidTV: true}));
    jest.doMock('../src/lib/tv/performance', () => ({isLowMemoryTV: true}));
    const mod = require('../src/components/tv/NativeTVFocusRing');
    expect(mod.NativeTVFocusRing).toBeNull();
    expect(mod.nativeFocusRingAnimated).toBe(false);
  });
});
