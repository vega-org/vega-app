import React from 'react';
import {NativeModules} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {useEmbeddedChapters} from '../src/lib/hooks/useEmbeddedChapters';
import type {Chapter} from '../src/lib/player/chapters';
import type {Stream} from '../src/lib/providers/types';

jest.mock('react-native', () => ({
  NativeModules: {
    VegaRemoteDelivery: {probeChapters: jest.fn(), cancelChapterProbe: jest.fn()},
  },
}));

const {probeChapters, cancelChapterProbe} = NativeModules.VegaRemoteDelivery;
const local = {server: 'Local file', link: 'content://videos/1', type: 'local'};
const online = {server: 'Server', link: 'https://example.test/1.mp4', type: 'mp4'};
const second = {...online, link: 'https://example.test/2.mp4'};
const playlist = {...online, link: 'https://example.test/playlist.m3u8', type: 'm3u8'};

let tree: renderer.ReactTestRenderer | undefined;
let chapters: Chapter[] | undefined;

function Probe({source, allowOnline}: {source: Stream; allowOnline: boolean}) {
  chapters = useEmbeddedChapters(source, allowOnline);
  return null;
}

async function show(source: Stream, allowOnline: boolean) {
  const element = React.createElement(Probe, {source, allowOnline});
  await act(async () => {
    if (tree) tree.update(element);
    else tree = renderer.create(element);
  });
}

async function waitForOnlineProbe() {
  await act(async () => jest.advanceTimersByTime(1000));
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});

afterEach(() => {
  if (tree) act(() => tree?.unmount());
  tree = undefined;
  jest.useRealTimers();
});

it('only inspects direct online video after opt-in', async () => {
  probeChapters.mockResolvedValue([]);
  await show(online, false);
  await waitForOnlineProbe();
  await show(playlist, true);
  await waitForOnlineProbe();
  expect(probeChapters).not.toHaveBeenCalled();

  await show(online, true);
  expect(probeChapters).not.toHaveBeenCalled();
  await waitForOnlineProbe();
  expect(probeChapters).toHaveBeenCalledTimes(1);
  expect(probeChapters).toHaveBeenCalledWith(expect.any(String), online.link, {});
  expect(cancelChapterProbe).not.toHaveBeenCalled();
});

it('cancels the previous online probe when switching servers and discards its result', async () => {
  let resolveOld!: (value: Chapter[]) => void;
  probeChapters.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
  const replacement = [{start: 10, title: 'New chapter'}];
  probeChapters.mockResolvedValueOnce(replacement);
  await show(online, true);
  await waitForOnlineProbe();
  const oldRequestId = probeChapters.mock.calls[0][0];

  await show(second, true);
  expect(cancelChapterProbe).toHaveBeenCalledWith(oldRequestId);
  await act(async () => resolveOld([{start: 0, title: 'Old chapter'}]));
  expect(chapters).toBeUndefined();

  await waitForOnlineProbe();
  expect(chapters).toEqual(replacement);
});

it('cancels an in-flight local probe when the player unmounts', async () => {
  probeChapters.mockImplementationOnce(() => new Promise(() => {}));
  await show(local, false);
  const requestId = probeChapters.mock.calls[0][0];
  expect(probeChapters).toHaveBeenCalledWith(requestId, local.link, {});

  act(() => tree?.unmount());
  tree = undefined;
  expect(cancelChapterProbe).toHaveBeenCalledWith(requestId);
});

it('drops an online probe that was scheduled but has not started', async () => {
  await show(online, true);
  act(() => tree?.unmount());
  tree = undefined;
  await waitForOnlineProbe();

  expect(probeChapters).not.toHaveBeenCalled();
  expect(cancelChapterProbe).not.toHaveBeenCalled();
});
