import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {defaultPlayerControlStyle} from '../src/lib/player/controlStyle';
import {playbackTimeline} from '../src/lib/player/liveTimeline';
import {createPlaybackClock, TVPlayerTimeline} from '../src/components/tv/TVPlayerTimeline';

jest.mock('../src/components/tv/TVFocusPressable', () => 'FocusButton');

it('updates just the timeline and reads the latest sample when shown again', () => {
  const clock = createPlaybackClock();
  const renderPlayer = jest.fn();
  const onTopInset = jest.fn();
  const subscribe = clock.subscribe;
  const unsubscribe = jest.fn();
  clock.subscribe = notify => {
    const remove = subscribe(notify);
    return () => { unsubscribe(); remove(); };
  };
  function Player({visible = true, scrub = null}: {visible?: boolean; scrub?: number | null}) {
    renderPlayer();
    return visible ? (
      <TVPlayerTimeline
        clock={clock}
        window={playbackTimeline({}, 3600)}
        scrubPosition={scrub}
        showTimeRemaining
        appearance={defaultPlayerControlStyle()}
        primary="#ffffff"
        handle={3}
        onHandle={jest.fn()}
        onTopInset={onTopInset}
        nextUp={2}
        nextDown={4}
        focusProps={{focusable: true}}
        onPress={jest.fn()}
      />
    ) : null;
  }
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<Player />); });
  const value = () => tree.root.findByType('FocusButton' as any).props.accessibilityValue.text;
  try {
    const initial = renderPlayer.mock.calls.length;
    const layout = tree.root.findByType('FocusButton' as any).props.onLayout;
    act(() => layout({nativeEvent: {layout: {height: 68}}}));
    expect(onTopInset).toHaveBeenCalledWith(62 * defaultPlayerControlStyle().scale + 68);
    act(() => clock.set(61));
    expect(value()).toBe('01:01 of -58:59 remaining');
    expect(renderPlayer).toHaveBeenCalledTimes(initial);
    act(() => tree.update(<Player scrub={120} />));
    expect(unsubscribe).toHaveBeenCalled();
    act(() => clock.set(62));
    expect(value()).toBe('02:00 of -58:00 remaining');
    act(() => tree.update(<Player />));
    act(() => clock.set(63));
    expect(value()).toBe('01:03 of -58:57 remaining');
    act(() => tree.update(<Player visible={false} />));
    act(() => clock.set(90));
    act(() => tree.update(<Player />));
    expect(value()).toBe('01:30 of -58:30 remaining');
  } finally {
    act(() => tree.unmount());
  }
});

it('stops sending ticks after unmount and ignores identical progress samples', () => {
  const clock = createPlaybackClock();
  const notify = jest.fn();
  const unsubscribe = clock.subscribe(notify);
  clock.set(7);
  clock.set(7);
  unsubscribe();
  clock.set(8);
  expect(notify).toHaveBeenCalledTimes(1);
  expect(clock.getSnapshot()).toBe(8);
});

it('stays mounted without subscribing when hidden and catches up when shown', () => {
  const clock = createPlaybackClock();
  const renderTimeline = jest.fn();
  function Wrapped({visible}: {visible: boolean}) {
    const props = {
      visible,
      clock,
      window: playbackTimeline({}, 3600),
      scrubPosition: null,
      showTimeRemaining: false,
      appearance: defaultPlayerControlStyle(),
      primary: '#ffffff',
      handle: 3,
      onHandle: jest.fn(),
      nextUp: 2,
      nextDown: 4,
      focusProps: {focusable: true, isTVSelectable: true},
      onPress: jest.fn(),
    };
    const element = TVPlayerTimeline(props);
    renderTimeline(element);
    return element;
  }
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<Wrapped visible={false} />); });
  const btn = () => tree.root.findByType('FocusButton' as any);
  try {
    expect(btn().props.focusable).toBe(false);
    expect(btn().props.isTVSelectable).toBe(false);
    const rendersWhileHidden = renderTimeline.mock.calls.length;
    act(() => {
      clock.set(12);
      clock.set(45);
      clock.set(75);
    });
    expect(renderTimeline).toHaveBeenCalledTimes(rendersWhileHidden);
    act(() => tree.update(<Wrapped visible />));
    expect(btn().props.focusable).toBe(true);
    expect(btn().props.accessibilityValue.text).toBe('01:15 of 1:00:00 total');
  } finally {
    act(() => tree.unmount());
  }
});
