import {dismissProviderToastForToken, providerToast} from '../src/platform/toastChannel';
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {Platform, ToastAndroid} from 'react-native';
import {Toast} from '../src/platform/feedback';
import AppToastHost from '../src/components/AppToastHost';

jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({top: 24, left: 0, bottom: 10, right: 0}),
}));

const originalOS = Platform.OS;
let tree: renderer.ReactTestRenderer;
const hosts = (modal = false) => (
  <>
    <AppToastHost />
    {modal && <AppToastHost modal />}
  </>
);
const labels = () =>
  tree.root
    .findAll(
      node =>
        node.props?.accessibilityLiveRegion === 'polite' &&
        typeof node.type === 'string',
    )
    .map(node => node.props.accessibilityLabel);
beforeEach(() => {
  jest.useFakeTimers();
  Object.defineProperty(Platform, 'OS', {configurable: true, value: 'android'});
  jest.spyOn(ToastAndroid, 'show').mockImplementation(() => {});
  act(() => {
    tree = renderer.create(hosts());
  });
});
afterEach(() => {
  act(() => {
    jest.advanceTimersByTime(5000);
    tree.unmount();
  });
  jest.restoreAllMocks();
  jest.useRealTimers();
  Object.defineProperty(Platform, 'OS', {
    configurable: true,
    value: originalOS,
  });
});

it('replaces older feedback without a stale timeout or a system toast', () => {
  act(() => Toast.show('First'));
  expect(labels()).toEqual(['First']);
  act(() => {
    jest.advanceTimersByTime(1800);
    Toast.show('Second', Toast.LONG);
  });
  act(() => {
    jest.advanceTimersByTime(1000);
  });
  expect(labels()).toEqual(['Second']);
  expect(ToastAndroid.show).not.toHaveBeenCalled();
  act(() => {
    jest.advanceTimersByTime(3000);
  });
  expect(labels()).toEqual([]);
});

it('moves a single toast from a closing modal to the main window without restarting it', () => {
  act(() => tree.update(hosts(true)));
  act(() => Toast.show('Saved'));
  expect(labels()).toEqual(['Saved']);
  act(() => {
    jest.advanceTimersByTime(1600);
    tree.update(hosts());
  });
  expect(labels()).toEqual(['Saved']);
  act(() => {
    jest.advanceTimersByTime(600);
  });
  expect(labels()).toEqual([]);
});

it('extends a single provider countdown and protects newer app feedback', () => {
  const send = (action: string, message: string, id?: unknown) =>
    providerToast('source', 'Demo', {action, message, id, durationMs: 1600});
  let id: unknown;
  act(() => {
    id = send('show', '2 seconds');
  });
  expect(labels()).toEqual(['Demo · 2 seconds']);
  act(() => {
    jest.advanceTimersByTime(1000);
    expect(send('update', '1 second', id)).toBe(true);
  });
  act(() => {
    jest.advanceTimersByTime(700);
  });
  expect(labels()).toEqual(['Demo · 1 second']);
  act(() => Toast.show('Saved'));
  expect(send('update', 'Done', id)).toBe(false);
  expect(labels()).toEqual(['Saved']);
});

it('immediately dismisses a provider toast when its invocation is cancelled without touching other notices', () => {
  act(() => {
    providerToast('source', 'Demo', {action: 'show', message: 'Wait 3s', durationMs: 5000}, 'tok-a');
  });
  expect(labels()).toEqual(['Demo · Wait 3s']);
  act(() => dismissProviderToastForToken('tok-other'));
  expect(labels()).toEqual(['Demo · Wait 3s']);
  act(() => dismissProviderToastForToken('tok-a'));
  expect(labels()).toEqual([]);

  act(() => {
    providerToast('source', 'Demo', {action: 'show', message: 'Wait 3s', durationMs: 5000}, 'tok-b');
    Toast.show('Saved');
    dismissProviderToastForToken('tok-b');
  });
  expect(labels()).toEqual(['Saved']);
});
