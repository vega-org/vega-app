import React from 'react';
import {Button, Text} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import GlobalErrorBoundary from '../src/components/GlobalErrorBoundary';
import {hideBootSplash} from '../src/lib/utils/bootSplash';

jest.mock('../src/lib/utils/bootSplash', () => ({hideBootSplash: jest.fn(async () => {})}));
jest.mock('../src/lib/zustand/themeStore', () => () => { throw new Error('Theme unavailable'); });
jest.mock('../src/components/tv/TVTouchable', () => 'TVTouchable');
jest.mock('../src/lib/utils/firebaseSafe', () => ({isFirebaseNativeReady: () => false}));
jest.mock('../src/lib/zustand/appDialogStore', () => ({}));
jest.mock('@expo/vector-icons/Ionicons', () => 'Ionicons');
jest.mock('expo-updates', () => ({}));
jest.mock('expo-application', () => ({}));
jest.mock('expo-constants', () => ({}));

it('shows recovery without the app theme and remounts the app on retry', async () => {
  let fails = true;
  function Startup() {
    if (fails) throw new Error('Startup failed');
    return <Text>Ready</Text>;
  }
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<GlobalErrorBoundary startup><Startup /></GlobalErrorBoundary>);
  });
  expect(hideBootSplash).toHaveBeenCalled();
  fails = false;
  await act(async () => tree.root.findByType(Button).props.onPress());
  expect(tree.root.findByType(Text).props.children).toBe('Ready');
  await act(async () => tree.unmount());
});
