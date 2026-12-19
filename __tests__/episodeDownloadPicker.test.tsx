import React from 'react';
import renderer, {act} from 'react-test-renderer';
import EpisodeDownloadPicker from '../src/components/season/EpisodeDownloadPicker';
import {useEpisodeSelection} from '../src/components/season/useEpisodeSelection';
jest.mock('../src/components/ui/Text', () => require('react-native').Text);
jest.mock('../src/theme/M3PaletteContext', () => ({useM3Colors: () => ({})}));
jest.mock('../src/platform/feedback', () => ({Toast: {show: jest.fn()}}));
jest.mock('../src/lib/torrentStream', () => ({
  TorrentDisabledError: class extends Error {},
}));
const items = [
  {title: 'One', link: 'a'},
  {title: 'Two', link: 'b'},
];
const low = {
  quality: '480p',
  language: 'Hindi',
  link: 'https://example.org/low',
};
const high = {
  quality: '720p',
  language: 'English',
  link: 'https://example.org/high',
};
const fetchStreams = jest
  .fn()
  .mockImplementation(async link => (link === 'a' ? [low, high] : [low]));
const downloadEpisode = jest.fn().mockResolvedValue(true);
function Sheet() {
  const selection = useEpisodeSelection({
    items,
    fetchStreams,
    resetKey: 'one',
    downloadEpisode,
  });
  return (
    <EpisodeDownloadPicker
      items={items}
      fetchStreams={fetchStreams}
      selection={selection}
    />
  );
}
it('samples once and only enqueues episodes matching the selected stream', async () => {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<Sheet />);
  });
  const press = async (label: string) => {
    await act(async () => {
      const button = tree.root
        .findAll(node => typeof node.props.onPress === 'function')
        .find(
          p =>
            p.props.accessibilityLabel === label ||
            p.props.children?.props?.children === label,
        );
      if (!button) throw Error('Missing button ' + label);
      button.props.onPress();
    });
  };
  await press('Download episodes');
  await press('Quality');
  await press('720p');
  await press('Language');
  await press('English');
  await press('Select all');
  expect(fetchStreams).toHaveBeenCalledTimes(1);
  await press('Queue selected episodes');
  expect(downloadEpisode).toHaveBeenCalledTimes(1);
  expect(downloadEpisode).toHaveBeenCalledWith(
    items[0],
    high,
    expect.anything(),
  );
  act(() => {
    tree.unmount();
  });
});
