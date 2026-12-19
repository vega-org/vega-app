import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {
  RemoteAccessory,
  useRemoteAccessory,
} from '../src/components/navigation/RemoteAccessory';
import {useRemoteStore} from '../src/lib/remote/remoteStore';
import {remotePlaybackManager as player} from '../src/lib/remote/remotePlaybackManager';

jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => ({
  __esModule: true,
  default: 'Icon',
}));
jest.mock('../src/components/ui/Text', () => require('react-native').Text);
jest.mock('../src/lib/remote/remotePlaybackManager', () => ({
  remotePlaybackManager: {
    getNowPlaying: () => ({title: 'Test movie'}),
    pause: jest.fn().mockResolvedValue(undefined),
    play: jest.fn().mockResolvedValue(undefined),
    seek: jest.fn().mockResolvedValue(undefined),
  },
}));
function Dock() {
  return useRemoteAccessory() ? (
    <RemoteAccessory light={false}>{null}</RemoteAccessory>
  ) : null;
}
it('only displays active playback and respects the remote seek limit', () => {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<Dock />);
  });
  expect(tree.toJSON()).toBeNull();
  act(() => {
    useRemoteStore.setState({
      connectedDevice: {id: 'a', type: 'dlna', name: 'TV'},
      status: 'playing',
      currentTime: 92,
      duration: 100,
    });
  });
  const button = (label: string) =>
    tree.root.findByProps({accessibilityLabel: label});
  act(() => {
    button('Pause').props.onPress();
    button('Forward 15 seconds').props.onPress();
  });
  expect(player.pause).toHaveBeenCalledTimes(1);
  expect(player.seek).toHaveBeenCalledWith(100);
  act(() => {
    useRemoteStore.getState().setStatus('paused');
    useRemoteStore.getState().setCapabilities({canSeek: false});
  });
  expect(
    tree.root.findAllByProps({accessibilityLabel: 'Forward 15 seconds'}),
  ).toHaveLength(0);
  act(() => {
    button('Play').props.onPress();
  });
  expect(player.play).toHaveBeenCalledTimes(1);
  act(() => {
    useRemoteStore.getState().resetSession();
  });
  expect(tree.toJSON()).toBeNull();
  act(() => {
    tree.unmount();
  });
});
