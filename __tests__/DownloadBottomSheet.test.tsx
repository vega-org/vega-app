jest.mock('../src/lib/downloadRangeProbe', () => ({probeDownload: async () => ({ranges: false})}));
jest.mock('@dr.pogodin/react-native-fs', () => ({}));
jest.mock('expo-file-system/legacy', () => ({}));
import {describe, expect, it, jest} from '@jest/globals';
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {ScrollView, SectionList, Text, TouchableOpacity} from 'react-native';
import type {TextTracks} from '../src/lib/providers/types';

const mockBottomSheetProps = jest.fn();

jest.mock('@gorhom/bottom-sheet', () => {
  const ReactModule = require('react');
  const ReactNative = require('react-native');
  const BottomSheet = ReactModule.forwardRef(
    (props: Record<string, unknown>, ref: React.Ref<unknown>) => {
      mockBottomSheetProps(props);
      // Reproduce the library lifecycle window where the ref is populated but
      // its imperative close/expand methods have not been attached yet.
      ReactModule.useImperativeHandle(ref, () => ({}));
      return ReactModule.createElement(ReactNative.View, null, props.children);
    },
  );
  return {
    __esModule: true,
    default: BottomSheet,
    BottomSheetScrollView: ReactNative.ScrollView,
    BottomSheetSectionList: ReactNative.SectionList,
    BottomSheetView: ReactNative.View,
    BottomSheetBackdrop: ReactNative.View,
  };
});

jest.mock('../src/components/SearchSubtitles', () => ({
  __esModule: true,
  default: ({renderTrigger}: any) => renderTrigger?.(() => {}) ?? null,
}));
jest.mock('../src/lib/tv', () => ({isTV: false}));
jest.mock('../src/components/tv', () => {
  const {View} = require('react-native');
  return {TVFocusable: View, TVFocusGuide: View};
});

jest.mock('react-native-gesture-handler', () => {
  const {View} = require('react-native');
  return {GestureHandlerRootView: View};
});

jest.mock('../src/components/Skeleton', () => {
  const {View} = require('react-native');
  return View;
});

jest.mock('react-native-haptic-feedback', () => ({trigger: jest.fn()}));

jest.mock('../src/lib/zustand/themeStore', () => ({
  __esModule: true,
  default: (selector: (state: {primary: string}) => unknown) =>
    selector({primary: '#ffffff'}),
}));

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    isHapticFeedbackEnabled: () => false,
    getBool: () => false,
  },
}));

jest.mock('react-native-video', () => ({
  TextTrackType: {VTT: 'text/vtt'},
}));

jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => {
  const {View} = require('react-native');
  return View;
});

jest.mock('../src/theme/M3PaletteContext', () => ({
  useM3Colors: () => ({
    primary: '#ffffff',
    surfaceContainerLow: '#1c1b1f',
    surfaceContainerHighest: '#2b2930',
    outline: '#79747e',
    outlineVariant: '#49454f',
    onSurface: '#e6e1e5',
    onSurfaceVariant: '#cac4d0',
    primaryContainer: '#4f378b',
    onPrimaryContainer: '#eaddff',
    secondaryContainer: '#4a4458',
    onSecondaryContainer: '#e8def8',
    errorContainer: '#8c1d18',
    onErrorContainer: '#f9dedc',
    error: '#f2b8b5',
  }),
}));

import DownloadBottomSheet from '../src/components/DownloadBottomSheet';

describe('DownloadBottomSheet', () => {
  it('asks only for available choices and skips single or absent options', () => {
    const {Platform} = require('react-native');
    const original = Object.getOwnPropertyDescriptor(Platform, 'OS')!;
    const onPressVideo = jest.fn();
    const options = [
      {id: 'hi-en', quality: '1080p', audio: 'English', link: 'https://cdn/hi-en'},
      {id: 'hi-es', quality: '1080p', audio: 'Spanish', link: 'https://cdn/hi-es'},
      {id: 'lo', quality: '720p', audio: 'English', link: 'https://cdn/lo'},
    ];
    const source = {server: 'CDN', type: 'm3u8', link: 'https://cdn/master'};
    let tree: renderer.ReactTestRenderer | undefined;
    const render = (downloadOptions?: typeof options) => {
      act(() => {
        tree?.unmount();
        tree = renderer.create(<DownloadBottomSheet data={[{...source, downloadOptions}]}
          loading={false} showModal setModal={jest.fn()} onPressVideo={onPressVideo}
          onPressSubs={jest.fn()} />);
      });
    };
    const press = (accessibilityLabel: string) => act(() => {
      tree!.root.findAllByProps({accessibilityLabel})[0].props.onPress();
    });
    try {
      Object.defineProperty(Platform, 'OS', {configurable: true, value: 'android'});
      render(options);
      press('Download CDN');
      press('1080p');
      expect(onPressVideo).not.toHaveBeenCalled();
      press('Spanish');
      expect(onPressVideo).toHaveBeenLastCalledWith(expect.objectContaining({link: 'https://cdn/hi-es'}));
      render(options);
      press('Download CDN');
      press('720p');
      expect(onPressVideo).toHaveBeenLastCalledWith(expect.objectContaining({link: 'https://cdn/lo'}));
      render([options[0]]);
      press('Download CDN');
      expect(onPressVideo).toHaveBeenLastCalledWith(expect.objectContaining({link: 'https://cdn/hi-en'}));
      render([
        {id: 'en', audio: 'English', audioLink: 'https://cdn/en.m3u8'},
        {id: 'hi', audio: 'Hindi', audioLink: 'https://cdn/hi.m3u8'},
      ] as any);
      press('Download CDN');
      press('Hindi');
      expect(onPressVideo).toHaveBeenLastCalledWith(
        expect.objectContaining({
          link: source.link,
          downloadOption: expect.objectContaining({id: 'hi', audioLink: 'https://cdn/hi.m3u8'}),
        }),
      );
      render([
        {id: 'q1080', quality: '1080', link: 'https://cdn/1080.m3u8'},
        {id: 'q720', quality: '720', link: 'https://cdn/720.m3u8'},
      ] as any);
      press('Download CDN');
      press('1080p');
      expect(onPressVideo).toHaveBeenLastCalledWith(expect.objectContaining({link: 'https://cdn/1080.m3u8'}));
      render();
      press('Download CDN');
      expect(onPressVideo).toHaveBeenLastCalledWith(expect.objectContaining({link: source.link}));
    } finally {
      act(() => tree?.unmount());
      Object.defineProperty(Platform, 'OS', original);
    }
  });

  it('keeps fixed snap points when no servers are found', () => {
    act(() => {
      renderer.create(
        <DownloadBottomSheet
          data={[]}
          loading={false}
          title="Streams"
          showModal={true}
          setModal={jest.fn()}
          onPressVideo={jest.fn()}
          onPressSubs={jest.fn()}
          error="No server found"
        />,
      );
    });

    expect(mockBottomSheetProps).toHaveBeenLastCalledWith(
      expect.objectContaining({
        enableDynamicSizing: false,
        snapPoints: ['50%', '85%'],
      }),
    );
  });

  it('reopens cached sources with a fresh animated sheet', () => {
    const props = {
      data: Array.from({length: 20}, (_, index) => ({
        server: `Server ${index}`,
        link: `https://example.com/${index}.mp4`,
        type: 'mp4',
      })),
      loading: false,
      setModal: jest.fn(),
      onPressVideo: jest.fn(),
      onPressSubs: jest.fn(),
    };
    let tree: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<DownloadBottomSheet {...props} showModal />);
    });
    const firstScrollView = tree!.root.findByType(ScrollView);
    act(() => {
      tree!.update(<DownloadBottomSheet {...props} showModal={false} />);
    });
    expect(tree!.toJSON()).toBeNull();
    act(() => {
      tree!.update(<DownloadBottomSheet {...props} showModal />);
    });
    expect(tree!.root.findByType(ScrollView)).not.toBe(firstScrollView);
    expect(mockBottomSheetProps).toHaveBeenLastCalledWith(
      expect.objectContaining({index: 0}),
    );
    expect(mockBottomSheetProps).toHaveBeenLastCalledWith(
      expect.not.objectContaining({animateOnMount: false}),
    );
    act(() => tree!.unmount());
  });

  it('mounts only a window of a long subtitle list when switching tabs', () => {
    const subtitles: TextTracks = Array.from({length: 300}, (_, index) => ({
      title: `Subtitle ${index}`,
      uri: `https://example.com/${index}.vtt`,
      language: 'en',
      type: 'text/vtt' as TextTracks[number]['type'],
    }));
    const onPressSubs = jest.fn();
    let tree: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <DownloadBottomSheet
          data={[{
            server: 'Server',
            link: 'https://example.com/video.mp4',
            type: 'mp4',
            subtitles: [
              ...subtitles,
              {...subtitles[0], title: 'Alias'},
              {...subtitles[0], title: 'Alias', uri: 'https://example.com/alias.vtt'},
            ],
          }]}
          loading={false}
          showModal
          setModal={jest.fn()}
          onPressVideo={jest.fn()}
          onPressSubs={onPressSubs}
          downloadedSubtitles={[{id: 'saved', title: 'Saved subtitle'}]}
        />,
      );
    });

    const pressTab = (tab: string) => {
      const button = tree!.root.findAllByType(TouchableOpacity).find(
        node => node.props.accessibilityLabel === `${tab} download sources`,
      );
      act(() => button!.props.onPress());
    };
    pressTab('Subtitle');

    expect(tree!.root.findByType(SectionList).props.sections).toEqual([
      expect.objectContaining({title: 'Downloaded', data: [expect.objectContaining({id: 'saved'})]}),
      expect.objectContaining({title: 'Available', data: subtitles}),
    ]);
    const downloadButtons = tree!.root.findAllByType(TouchableOpacity).filter(
      node => node.props.accessibilityLabel?.startsWith('Download subtitle '),
    );
    expect(downloadButtons.length).toBeGreaterThan(0);
    expect(downloadButtons.length).toBeLessThan(30);
    act(() => downloadButtons[0].props.onPress());
    expect(onPressSubs).toHaveBeenCalledWith({
      link: subtitles[0].uri,
      title: subtitles[0].title,
      type: 'text/vtt',
    });

    pressTab('Video');
    expect(tree!.root.findAllByType(SectionList)).toHaveLength(0);
    act(() => tree!.unmount());
  });

  it('does not call a missing close method while mounted hidden', () => {
    expect(() => {
      act(() => {
        renderer.create(
          <DownloadBottomSheet
            data={[]}
            loading={false}
            title="Streams"
            showModal={false}
            setModal={jest.fn()}
            onPressVideo={jest.fn()}
            onPressSubs={jest.fn()}
          />,
        );
      });
    }).not.toThrow();
  });

  it('filters unsupported torrent downloads on iOS and keeps them on Android', () => {
    const {Platform} = require('react-native');
    const originalDescriptor = Object.getOwnPropertyDescriptor(Platform, 'OS');
    const torrent = {
      server: 'Torrentio',
      link: 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567',
      type: 'torrent',
    };
    let tree: renderer.ReactTestRenderer | undefined;
    try {
      Object.defineProperty(Platform, 'OS', {configurable: true, value: 'ios'});
      act(() => {
        tree = renderer.create(
          <DownloadBottomSheet
            data={[torrent]}
            loading={false}
            title="Streams"
            showModal={true}
            setModal={jest.fn()}
            onPressVideo={jest.fn()}
            onPressSubs={jest.fn()}
          />,
        );
      });
      const texts = tree!.root.findAllByType(Text).map(node => node.props.children);
      expect(texts).toContain('Torrent downloads are not supported on iOS');
      act(() => tree!.unmount());

      Object.defineProperty(Platform, 'OS', {configurable: true, value: 'android'});
      act(() => {
        tree = renderer.create(
          <DownloadBottomSheet
            data={[torrent]}
            loading={false}
            title="Streams"
            showModal={true}
            setModal={jest.fn()}
            onPressVideo={jest.fn()}
            onPressSubs={jest.fn()}
          />,
        );
      });
      const androidTexts = tree!.root
        .findAllByType(Text)
        .map(node => node.props.children);
      expect(androidTexts).not.toContain(
        'Torrent downloads are not supported on iOS',
      );
      expect(androidTexts).toContain('Torrentio');
    } finally {
      act(() => tree?.unmount());
      if (originalDescriptor) {
        Object.defineProperty(Platform, 'OS', originalDescriptor);
      }
    }
  });
});
