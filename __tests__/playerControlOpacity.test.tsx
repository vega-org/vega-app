import React from 'react';
import renderer, {act} from 'react-test-renderer';
import * as RN from 'react-native';
import Svg from 'react-native-svg';
import PlayerControlBar, {
  type PlayerControl,
} from '../src/components/PlayerControlBar';
import HdrFormatIcon from '../src/components/media-console/components/HdrFormatIcon';
import HdrBadge from '../src/components/media-console/components/HdrBadge';
import {TopControls} from '../src/components/media-console/components/TopControls';
import {BottomControls} from '../src/components/media-console/components/BottomControls';
import {controlPillOutline} from '../src/lib/player/topControlPillStyle';
import {PlayPause} from '../src/components/media-console/components/PlayPause/PlayPause';
import {SeekControls} from '../src/components/media-console/components/PlayPause/SeekButton';
import {Seekbar} from '../src/components/media-console/components/Seekbar';
import {
  controlForegroundColor,
  defaultPlayerControlStyle,
} from '../src/lib/player/controlStyle';

jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'CommunityIcon');
jest.mock('@expo/vector-icons/MaterialIcons', () => 'MaterialIcon');
jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: () => '#fff',
}));
jest.mock('../src/components/tv', () => ({
  TVFocusable: 'FocusButton',
  TVFocusGuide: 'FocusGuide',
}));
jest.mock('react-native-reanimated', () => {
  const ReactModule = require('react');
  const RNModule = require('react-native');
  return {
    __esModule: true,
    default: {View: RNModule.View},
    Easing: {
      out: (fn: unknown) => fn,
      inOut: (fn: unknown) => fn,
      cubic: () => 0,
      quad: () => 0,
    },
    cancelAnimation: jest.fn(),
    withTiming: (v: unknown) => v,
    withSpring: (v: unknown) => v,
    withSequence: (...vals: unknown[]) => vals.at(-1),
    withDelay: (_ms: number, v: unknown) => v,
    useAnimatedStyle: (fn: () => object) => fn(),
    useSharedValue: (initial: unknown) =>
      ReactModule.useRef({value: initial}).current,
  };
});

const OPACITY = 0.55;
const EXPECTED_FG = controlForegroundColor(OPACITY);

const sampleControl: PlayerControl = {
  id: 'speed',
  title: 'Speed',
  label: '1.5x',
  icon: 'speedometer',
  visible: true,
  onPress: jest.fn(),
};

const mockAnimations = {
  AnimatedView: RN.View,
  topControl: {},
  bottomControl: {},
  controlsOpacity: {},
  showControlAnimation: jest.fn(),
  hideControlAnimation: jest.fn(),
} as any;

describe('player control opacity', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    delete RN.NativeModules.AmbientVideo;
  });

  it('applies controlOpacity to PlayerControlBar icons and labels independently of backgroundOpacity', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <PlayerControlBar
          ids={['speed']}
          controls={[sampleControl]}
          appearance={{
            ...defaultPlayerControlStyle(),
            controlOpacity: OPACITY,
            backgroundOpacity: 0.4,
          }}
          onEdit={jest.fn()}
          getTVFocusProps={() => ({})}
        />,
      );
    });

    const icon = tree.root.findByType('CommunityIcon' as any);
    expect(icon.props.color).toBe(EXPECTED_FG);

    const label = tree.root.findByType(RN.Text);
    expect(label.props.style.color).toBe(EXPECTED_FG);

    const bg = tree.root.findByProps({testID: 'player-control-row-background'});
    expect(RN.StyleSheet.flatten(bg.props.style).backgroundColor).toBe(
      'rgba(0,0,0,0.4)',
    );
    act(() => tree.unmount());
  });

  it.each([true, false])('keeps the optional row outline opaque and pixel-aligned (top=%s)', top => {
    const row = (outlineOpacity: number) => (
      <PlayerControlBar
        top={top}
        ids={['speed']}
        controls={[sampleControl]}
        appearance={{...defaultPlayerControlStyle(), outlineOpacity, controlOpacity: OPACITY}}
        onEdit={jest.fn()}
        getTVFocusProps={() => ({})}
      />
    );
    let tree!: renderer.ReactTestRenderer;
    act(() => {tree = renderer.create(row(1));});
    const style = () => RN.StyleSheet.flatten(tree.root.findByProps({
      testID: top ? 'player-top-control-row' : 'player-control-row-background',
    }).props.style);
    expect(style()).toMatchObject(controlPillOutline);
    expect(style().borderColor).toMatch(/^#[0-9a-f]{6}$/i);
    const pixels = style().borderWidth * RN.PixelRatio.get();
    expect(pixels).toBeCloseTo(Math.round(pixels));
    expect(pixels).toBeGreaterThanOrEqual(1);
    act(() => tree.update(row(0.4)));
    expect(style()).toMatchObject({
      borderWidth: controlPillOutline.borderWidth,
      borderColor: 'rgba(48,48,48,0.4)',
    });
    expect(tree.root.findByType('CommunityIcon' as any).props.color).toBe(EXPECTED_FG);
    act(() => tree.update(row(0)));
    expect(style().borderWidth).toBeUndefined();
    act(() => tree.unmount());
  });

  it.each(['Dolby Vision', 'HDR10 / PQ', 'HLG'])(
    'applies controlOpacity to HdrFormatIcon and HdrBadge for %s',
    async format => {
      jest.useFakeTimers();
      Object.defineProperty(RN.Platform, 'OS', {
        value: 'android',
        configurable: true,
      });
      RN.AppState.currentState = 'active';
      jest
        .spyOn(require('react-native'), 'findNodeHandle')
        .mockReturnValue(42);
      jest
        .spyOn(RN.AppState, 'addEventListener')
        .mockReturnValue({remove: jest.fn()});
      RN.NativeModules.AmbientVideo = {
        hdrStatus: jest.fn().mockResolvedValue({
          type: format,
          codec: 'video/hevc',
          resolution: '3840 × 2160',
          transfer: 'PQ',
          colorSpace: 'BT.2020',
          displayTypes: format,
        }),
      };

      let iconTree!: renderer.ReactTestRenderer;
      act(() => {
        iconTree = renderer.create(
          <HdrFormatIcon type={format} height={16} opacity={OPACITY} />,
        );
      });
      expect(iconTree.root.findByType(Svg).props.opacity).toBe(OPACITY);
      act(() => iconTree.unmount());

      let badgeTree!: renderer.ReactTestRenderer;
      await act(async () => {
        badgeTree = renderer.create(
          <HdrBadge
            videoView={{current: {} as RN.View}}
            source="hdr-movie"
            outlineOpacity={1}
            suspended={false}
            scale={1}
            controlOpacity={OPACITY}
            onInteract={jest.fn()}
          />,
        );
      });
      expect(badgeTree.root.findByType(Svg).props.opacity).toBe(OPACITY);
      const button = badgeTree.root.findByProps({accessibilityLabel: 'HDR playback details'});
      expect(button.parent!.props.style).toMatchObject({
        ...controlPillOutline,
        width: button.props.style.width,
        height: button.props.style.height,
      });
      act(() => badgeTree.unmount());
    },
  );

  it('applies controlOpacity to TopControls Back button and Title text', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <TopControls
          title={{primary: 'Movie Title', secondary: 'S1 E1'}}
          headerStatus="4K"
          headerRightInset={280}
          controlAppearance={{
            ...defaultPlayerControlStyle(),
            titleBackground: true,
            controlOpacity: OPACITY,
          }}
          showControls
          panHandlers={{}}
          animations={mockAnimations}
          disableBack={false}
          disableVolume
          volumeFillWidth={0}
          volumeTrackWidth={0}
          volumePosition={0}
          onBack={jest.fn()}
          resetControlTimeout={jest.fn()}
        />,
      );
    });

    const backButton = tree.root.findByProps({accessibilityLabel: 'Back'});
    const backStyle = RN.StyleSheet.flatten(backButton.props.style);
    expect(backStyle.backgroundColor).toBe(controlForegroundColor(OPACITY, 0.12));
    expect(backStyle).toMatchObject(controlPillOutline);
    const title = tree.root.findByProps({testID: 'player-title-background'});
    expect(RN.StyleSheet.flatten(title.props.style)).toMatchObject(controlPillOutline);
    expect(RN.StyleSheet.flatten(title.parent!.props.style).marginRight).toBe(268);
    expect(tree.root.findByType('MaterialIcon' as any).props.color).toBe(
      EXPECTED_FG,
    );

    const texts = tree.root.findAllByType(RN.Text);
    expect(
      RN.StyleSheet.flatten(
        texts.find(t => t.props.children === 'Movie Title')!.props.style,
      ).color,
    ).toBe(EXPECTED_FG);
    expect(
      RN.StyleSheet.flatten(
        texts.find(t => t.props.children === 'S1 E1')!.props.style,
      ).color,
    ).toBe(controlForegroundColor(OPACITY, 0.78));
    expect(
      RN.StyleSheet.flatten(
        texts.find(t => t.props.children === '4K')!.props.style,
      ).color,
    ).toBe(controlForegroundColor(OPACITY, 0.78));
    act(() => tree.unmount());
  });

  it('dims chapter content without blending the outline into the video', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <BottomControls
          showControls controlOpacity={OPACITY} animations={mockAnimations}
          chapters={[{start: 0, title: 'Intro'}]} onPressChapters={jest.fn()}
          panHandlers={{}} disableTimer={false} disableSeekbar={false}
          showDuration showHours={false} paused={false} showTimeRemaining={false}
          currentTime={5} duration={60} seekColor="#fff" toggleTimer={jest.fn()}
          resetControlTimeout={jest.fn()} seekerFillWidth={0} seekerPosition={0}
          setSeekerWidth={jest.fn()} isFullscreen disableFullscreen toggleFullscreen={jest.fn()}
          cachedPosition={0} seeking={false} seekPreviewTime={0}
          seekThumbnailUri={null} seekThumbnailLoading={false} seekSnapPosition={null}
        />,
      );
    });
    const chapter = tree.root.findByProps({accessibilityLabel: 'Chapters: Intro'});
    const style = RN.StyleSheet.flatten(chapter.props.style);
    expect(style).toMatchObject(controlPillOutline);
    expect(style.opacity).toBeUndefined();
    expect(RN.StyleSheet.flatten(chapter.findByType(RN.Text).props.style).color).toBe(EXPECTED_FG);
    act(() => tree.unmount());
  });

  it('applies controlOpacity to PlayPause, SeekControls, and Seekbar', () => {
    let playTree!: renderer.ReactTestRenderer;
    act(() => {
      playTree = renderer.create(
        <PlayPause
          animations={mockAnimations}
          disablePlayPause={false}
          paused
          buffering={false}
          togglePlayPause={jest.fn()}
          resetControlTimeout={jest.fn()}
          showControls
          primaryColor="#fff"
          controlOpacity={OPACITY}
        />,
      );
    });
    expect(playTree.root.findByType('MaterialIcon' as any).props.color).toBe(
      EXPECTED_FG,
    );
    act(() => playTree.unmount());

    let seekTree!: renderer.ReactTestRenderer;
    act(() => {
      seekTree = renderer.create(
        <SeekControls
          seekSeconds={10}
          onPressRewind={jest.fn()}
          onPressForward={jest.fn()}
          showControls
          controlOpacity={OPACITY}
        />,
      );
    });
    const rewindBtn = seekTree.root.findByProps({
      accessibilityLabel: 'Rewind 10 seconds',
    });
    expect(RN.StyleSheet.flatten(rewindBtn.props.style).opacity).toBe(OPACITY);
    act(() => seekTree.unmount());

    let barTree!: renderer.ReactTestRenderer;
    act(() => {
      barTree = renderer.create(
        <Seekbar
          controlOpacity={OPACITY}
          seekerFillWidth={100}
          seekerPosition={100}
          cachedPosition={140}
          seekColor="#abcdef"
          seekerPanHandlers={{}}
          setSeekerWidth={jest.fn()}
          time={30}
          duration={120}
          showDuration
          showHours={false}
          showTimeRemaining={false}
          toggleTimer={jest.fn()}
          resetControlTimeout={jest.fn()}
          seeking
          previewTime={30}
          thumbnailUri={null}
          thumbnailLoading={false}
          snapPosition={80}
        />,
      );
    });

    for (const text of barTree.root.findAllByType(RN.Text)) {
      if (text.props.children === '00:30' || text.props.children === '02:00') {
        expect(RN.StyleSheet.flatten(text.props.style).color).toBe(EXPECTED_FG);
      }
    }
    const viewStyles = barTree.root
      .findAllByType(RN.View)
      .map(v => RN.StyleSheet.flatten(v.props.style) || {});
    // Opacity is applied once to a shared layer, so the track never shows
    // through the knob. Track, knob and snap marker carry no opacity of their own.
    expect(
      viewStyles.filter(s => s.position === 'absolute' && s.opacity === OPACITY)
        .length,
    ).toBe(1);
    expect(
      viewStyles.find(s => s.backgroundColor === '#333')?.opacity,
    ).toBeUndefined();
    expect(
      viewStyles.find(s => s.marginLeft === -12)?.opacity,
    ).toBeUndefined();
    expect(
      viewStyles.find(s => s.backgroundColor === 'rgba(255,255,255,0.72)')
        ?.opacity,
    ).toBeUndefined();
    act(() => barTree.unmount());
  });

  it('shows a single close button in the HDR details modal and expands into two columns in landscape', async () => {
    jest.useFakeTimers();
    const rn = require('react-native');
    Object.defineProperty(RN.Platform, 'OS', {
      value: 'android',
      configurable: true,
    });
    RN.AppState.currentState = 'active';
    jest.spyOn(rn, 'findNodeHandle').mockReturnValue(42);
    jest
      .spyOn(rn, 'useWindowDimensions')
      .mockReturnValue({width: 900, height: 400, scale: 1, fontScale: 1});
    jest
      .spyOn(RN.AppState, 'addEventListener')
      .mockReturnValue({remove: jest.fn()});
    RN.NativeModules.AmbientVideo = {
      hdrStatus: jest.fn().mockResolvedValue({
        type: 'Dolby Vision',
        codec: 'video/dolby-vision',
        resolution: '3840 × 2160',
        transfer: 'Dolby Vision',
        colorSpace: 'BT.2020',
        headroom: 1.59,
        displayTypes: 'Dolby Vision, HDR10, HLG, HDR10+',
        maxCllNits: 1571,
      }),
    };

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <HdrBadge
          videoView={{current: {} as RN.View}}
          source="dv-movie"
          suspended={false}
          scale={1}
          onInteract={jest.fn()}
        />,
      );
    });

    act(() => {
      tree.root
        .findByProps({accessibilityLabel: 'HDR playback details'})
        .props.onPress();
    });

    expect(tree.root.findAllByType(RN.Modal)).toHaveLength(1);
    const closeButtons = tree.root.findAllByProps({
      accessibilityLabel: 'Close HDR details',
    });
    expect(closeButtons).toHaveLength(1);
    expect(closeButtons[0].props.hasTVPreferredFocus).toBe(true);

    const card = tree.root.findByType('FocusGuide' as any);
    expect(RN.StyleSheet.flatten(card.props.style)).toEqual(
      expect.objectContaining({maxWidth: 720, maxHeight: '94%'}),
    );

    const scroll = tree.root.findByType(RN.ScrollView);
    const rows = React.Children.toArray(scroll.props.children);
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(React.isValidElement(row)).toBe(true);
      const {style, children} = (row as React.ReactElement<RN.ViewProps>).props;
      expect(RN.StyleSheet.flatten(style)).toMatchObject({
        flexDirection: 'row',
        alignItems: 'stretch',
      });
      expect(React.Children.count(children)).toBe(2);
    }

    const json = JSON.stringify(tree.toJSON());
    for (const label of [
      'Format',
      'Resolution',
      'Codec',
      'Transfer',
      'Color space',
      'HDR/SDR ratio',
      'Display support',
      'Peak brightness',
    ]) {
      expect(json).toContain(label);
    }

    act(() => {
      closeButtons[0].props.onPress();
    });
    expect(tree.root.findAllByType(RN.Modal)).toHaveLength(0);
    act(() => tree.unmount());
  });
});
