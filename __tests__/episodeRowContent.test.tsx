jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactMod = require('react');
  return (props: Record<string, unknown>) =>
    ReactMod.createElement('Ionicons', props);
});

let mockIsTV = false;
jest.mock('../src/lib/tv', () => ({
  get isTV() {
    return mockIsTV;
  },
}));

jest.mock('../src/components/ui/Text', () => {
  const {Text} = require('react-native');
  return {__esModule: true, default: Text};
});

import {afterEach, beforeEach, describe, expect, it, jest} from '@jest/globals';
import React from 'react';
import {Dimensions, Text, TouchableOpacity, View} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import EpisodeRowContent, {
  computeMorePlacement,
  computeTruncatedDescriptionFromLines,
  MeasuredTextLine,
} from '../src/components/EpisodeRowContent';
import {fallbackPalette, M3PaletteContext} from '../src/theme/M3PaletteContext';

const baseProps = {
  title: 'Episode 04',
  accentColor: '#8AB4F8',
  textColor: '#FFFFFF',
  mutedTextColor: '#AAAAAA',
};

const renderContent = (
  overrides: Partial<React.ComponentProps<typeof EpisodeRowContent>> = {},
) => {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <M3PaletteContext.Provider value={fallbackPalette}>
        <EpisodeRowContent {...baseProps} {...overrides} />
      </M3PaletteContext.Provider>,
    );
  });
  return tree;
};

const getDescriptionWrapper = (tree: renderer.ReactTestRenderer) =>
  tree.root.find(
    node =>
      (node.type as unknown) === View &&
      typeof node.props.onLayout === 'function',
  );

const getVisibleDescriptionText = (tree: renderer.ReactTestRenderer) =>
  tree.root.find(
    node => (node.type as unknown) === Text && node.props.numberOfLines === 2,
  );

const findMeasurementText = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAll(
    node =>
      (node.type as unknown) === Text &&
      node.props.accessible === false &&
      node.props.pointerEvents === 'none',
  );

const findMoreButton = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAll(node => (node.type as unknown) === TouchableOpacity);

const makeLine = (
  text: string,
  y: number,
  width: number,
  x = 0,
): MeasuredTextLine => ({text, x, y, width});

describe('EpisodeRowContent helpers', () => {
  it('trims Episode 4 Line 2 proportionally to leave room for ellipsis and more', () => {
    const result = computeTruncatedDescriptionFromLines({
      baseDescription:
        'As Lucky confronts betrayal, old grudges take center stage and threaten everyone around her.',
      sourceEndsWithEllipsis: false,
      lines: [
        makeLine('As Lucky confronts ', 0, 112),
        makeLine('betrayal, old grudges take ', 16, 158),
        makeLine('center stage and threaten ', 32, 150),
        makeLine('everyone around her.', 48, 120),
      ],
      descriptionWidth: 172,
      moreWidth: 38,
      ellipsisReserve: 14,
    });

    expect(result.truncated).toBe(true);
    expect(result.visibleDescription).toBe(
      'As Lucky confronts betrayal, old grud',
    );
  });

  it('trims 2-line descriptions ending with ellipsis when Line 2 fills container', () => {
    const baseDescription = 'Lucky confronts betrayal, old grudges take over';
    const result = computeTruncatedDescriptionFromLines({
      baseDescription,
      sourceEndsWithEllipsis: true,
      lines: [
        makeLine('Lucky confronts betrayal, ', 0, 154),
        makeLine('old grudges take over', 16, 156),
      ],
      descriptionWidth: 172,
      moreWidth: 38,
      ellipsisReserve: 14,
    });

    expect(result.truncated).toBe(true);
    expect(result.visibleDescription.length).toBeLessThan(
      baseDescription.length,
    );
    expect(result.visibleDescription).toBe(
      'Lucky confronts betrayal, old grudges ta',
    );
  });

  it('returns truncated false and keeps short 2-line descriptions without ellipsis intact', () => {
    const baseDescription = 'Lucky escapes Vegas safely.';
    const result = computeTruncatedDescriptionFromLines({
      baseDescription,
      sourceEndsWithEllipsis: false,
      lines: [makeLine('Lucky escapes ', 0, 88), makeLine('Vegas safely.', 16, 80)],
      descriptionWidth: 172,
      moreWidth: 38,
      ellipsisReserve: 14,
    });

    expect(result).toEqual({
      truncated: false,
      visibleDescription: baseDescription,
    });
  });

  it('preserves already-short Line 2 on a 3-line description without fixed -8 chopping', () => {
    const result = computeTruncatedDescriptionFromLines({
      baseDescription: 'Line one text ends here Short and line three continues',
      sourceEndsWithEllipsis: false,
      lines: [
        makeLine('Line one text ends here ', 0, 150),
        makeLine('Short ', 16, 35),
        makeLine('and line three continues', 32, 150),
      ],
      descriptionWidth: 172,
      moreWidth: 38,
      ellipsisReserve: 14,
    });

    expect(result).toEqual({
      truncated: true,
      visibleDescription: 'Line one text ends here Short',
    });
  });

  describe('computeMorePlacement', () => {
    it('places more inline when lastLine + gap + moreWidth fits within descriptionWidth', () => {
      const result = computeMorePlacement({
        lines: [makeLine('Line 1 ', 0, 140), makeLine('betrayal, old', 16, 96)],
        visibleDescription: 'Line 1 betrayal, old',
        descriptionWidth: 172,
        moreWidth: 38,
        canTrim: true,
      });

      expect(result).toEqual({status: 'fit', left: 100, top: 16});
    });

    it('requests trim when more exceeds descriptionWidth and canTrim is true', () => {
      const visibleDescription = 'As Lucky confronts betrayal, old grudges take';
      const result = computeMorePlacement({
        lines: [
          makeLine('As Lucky confronts ', 0, 112),
          makeLine('betrayal, old grudges take…', 16, 165),
        ],
        visibleDescription,
        descriptionWidth: 172,
        moreWidth: 38,
        canTrim: true,
      });

      expect(result.status).toBe('trim');
      if (result.status === 'trim') {
        expect(result.nextDescription.length).toBeLessThan(
          visibleDescription.length,
        );
      }
    });

    it('clamps left inside container when canTrim is false', () => {
      const result = computeMorePlacement({
        lines: [
          makeLine('As Lucky confronts ', 0, 112),
          makeLine('betrayal, old grudges take…', 16, 165),
        ],
        visibleDescription: 'As Lucky confronts betrayal, old grudges take',
        descriptionWidth: 172,
        moreWidth: 38,
        canTrim: false,
      });

      expect(result).toEqual({status: 'fit', left: 134, top: 16});
    });
  });
});

describe('EpisodeRowContent component', () => {
  beforeEach(() => {
    mockIsTV = false;
    Dimensions.set({
      window: {width: 390, height: 844, scale: 3, fontScale: 1},
    });
  });

  afterEach(() => {
    mockIsTV = false;
  });

  it('passes textBreakStrategy="simple" to visible and measurement Text', () => {
    const tree = renderContent({
      description: 'A long description that needs measurement.',
      onShowDetails: jest.fn(),
    });

    act(() => {
      getDescriptionWrapper(tree).props.onLayout({
        nativeEvent: {layout: {width: 172}},
      });
    });

    expect(getVisibleDescriptionText(tree).props.textBreakStrategy).toBe(
      'simple',
    );
    const measureNodes = findMeasurementText(tree);
    expect(measureNodes).toHaveLength(1);
    expect(measureNodes[0].props.textBreakStrategy).toBe('simple');

    act(() => tree.unmount());
  });

  it('places more inside descriptionWidth across full Episode 4 layout flow', () => {
    const description =
      'As Lucky confronts betrayal, old grudges take center stage and threaten everyone around her.';
    const tree = renderContent({
      description,
      onShowDetails: jest.fn(),
    });

    act(() => {
      getDescriptionWrapper(tree).props.onLayout({
        nativeEvent: {layout: {width: 172}},
      });
    });

    act(() => {
      findMeasurementText(tree)[0].props.onTextLayout({
        nativeEvent: {
          lines: [
            makeLine('As Lucky confronts ', 0, 112),
            makeLine('betrayal, old grudges take ', 16, 158),
            makeLine('center stage and threaten ', 32, 150),
            makeLine('everyone around her.', 48, 120),
          ],
        },
      });
    });

    expect(getVisibleDescriptionText(tree).props.children).toBe(
      'As Lucky confronts betrayal, old grud…',
    );

    act(() => {
      getVisibleDescriptionText(tree).props.onTextLayout({
        nativeEvent: {
          lines: [
            makeLine('As Lucky confronts ', 0, 112),
            makeLine('betrayal, old grud…', 16, 110),
          ],
        },
      });
    });

    const buttons = findMoreButton(tree);
    expect(buttons).toHaveLength(1);
    expect(buttons[0].props.style.left).toBe(114);
    expect(buttons[0].props.style.top).toBe(16);
    expect(buttons[0].props.style.left + 38).toBeLessThanOrEqual(172);

    act(() => tree.unmount());
  });

  it('self-corrects overflow by trimming visibleDescription before showing more', () => {
    const tree = renderContent({
      description:
        'As Lucky confronts betrayal, old grudges take center stage and threaten everyone.',
      onShowDetails: jest.fn(),
    });

    act(() => {
      getDescriptionWrapper(tree).props.onLayout({
        nativeEvent: {layout: {width: 172}},
      });
    });

    act(() => {
      findMeasurementText(tree)[0].props.onTextLayout({
        nativeEvent: {
          lines: [
            makeLine('As Lucky confronts ', 0, 112),
            makeLine('betrayal, old grudges take ', 16, 158),
            makeLine('center stage and threaten everyone.', 32, 160),
          ],
        },
      });
    });

    const initialVisible = getVisibleDescriptionText(tree).props
      .children as string;

    act(() => {
      getVisibleDescriptionText(tree).props.onTextLayout({
        nativeEvent: {
          lines: [
            makeLine('As Lucky confronts ', 0, 112),
            makeLine('betrayal, old grud…', 16, 155),
          ],
        },
      });
    });

    expect(findMoreButton(tree)).toHaveLength(0);
    const trimmedVisible = getVisibleDescriptionText(tree).props
      .children as string;
    expect(trimmedVisible.length).toBeLessThan(initialVisible.length);

    act(() => {
      getVisibleDescriptionText(tree).props.onTextLayout({
        nativeEvent: {
          lines: [
            makeLine('As Lucky confronts ', 0, 112),
            makeLine('betrayal, old…', 16, 118),
          ],
        },
      });
    });

    const buttons = findMoreButton(tree);
    expect(buttons).toHaveLength(1);
    expect(buttons[0].props.style.left).toBe(122);
    expect(buttons[0].props.style.left + 38).toBeLessThanOrEqual(172);

    act(() => tree.unmount());
  });

  it('triggers trim when actual measured more width overflows descriptionWidth', () => {
    const tree = renderContent({
      description:
        'As Lucky confronts betrayal, old grudges take center stage and threaten everyone.',
      onShowDetails: jest.fn(),
    });

    act(() => {
      getDescriptionWrapper(tree).props.onLayout({
        nativeEvent: {layout: {width: 172}},
      });
    });

    act(() => {
      findMeasurementText(tree)[0].props.onTextLayout({
        nativeEvent: {
          lines: [
            makeLine('As Lucky confronts ', 0, 112),
            makeLine('betrayal, old grudges take ', 16, 158),
            makeLine('center stage and threaten everyone.', 32, 160),
          ],
        },
      });
    });

    act(() => {
      getVisibleDescriptionText(tree).props.onTextLayout({
        nativeEvent: {
          lines: [
            makeLine('As Lucky confronts ', 0, 112),
            makeLine('betrayal, old grud…', 16, 128),
          ],
        },
      });
    });

    const initialButton = findMoreButton(tree)[0];
    expect(initialButton.props.style.left).toBe(132);
    const beforeTrimText = getVisibleDescriptionText(tree).props
      .children as string;

    act(() => {
      initialButton.props.onLayout({
        nativeEvent: {layout: {width: 46}},
      });
    });

    expect(findMoreButton(tree)).toHaveLength(0);
    expect(
      (getVisibleDescriptionText(tree).props.children as string).length,
    ).toBeLessThan(beforeTrimText.length);

    act(() => {
      getVisibleDescriptionText(tree).props.onTextLayout({
        nativeEvent: {
          lines: [
            makeLine('As Lucky confronts ', 0, 112),
            makeLine('betrayal, old…', 16, 116),
          ],
        },
      });
    });

    const adjustedButton = findMoreButton(tree)[0];
    expect(adjustedButton.props.style.left).toBe(120);
    expect(adjustedButton.props.style.left + 46).toBeLessThanOrEqual(172);

    act(() => tree.unmount());
  });

  it('renders more for short description ending in ellipsis even when text does not change', () => {
    const tree = renderContent({
      description: 'Short intro...',
      onShowDetails: jest.fn(),
    });

    act(() => {
      getDescriptionWrapper(tree).props.onLayout({
        nativeEvent: {layout: {width: 172}},
      });
    });

    act(() => {
      getVisibleDescriptionText(tree).props.onTextLayout({
        nativeEvent: {
          lines: [makeLine('Short intro…', 0, 76)],
        },
      });
    });

    expect(findMoreButton(tree)).toHaveLength(0);

    act(() => {
      findMeasurementText(tree)[0].props.onTextLayout({
        nativeEvent: {
          lines: [makeLine('Short intro', 0, 70)],
        },
      });
    });

    const buttons = findMoreButton(tree);
    expect(buttons).toHaveLength(1);
    expect(buttons[0].props.style.left).toBe(80);
    expect(buttons[0].props.style.top).toBe(0);

    act(() => tree.unmount());
  });

  it('scales reserved more width when fontScale is greater than 1', () => {
    Dimensions.set({
      window: {width: 390, height: 844, scale: 3, fontScale: 2},
    });
    const tree = renderContent({
      description:
        'As Lucky confronts betrayal, old grudges take center stage and threaten everyone.',
      onShowDetails: jest.fn(),
    });

    act(() => {
      getDescriptionWrapper(tree).props.onLayout({
        nativeEvent: {layout: {width: 200}},
      });
    });

    act(() => {
      findMeasurementText(tree)[0].props.onTextLayout({
        nativeEvent: {
          lines: [
            makeLine('As Lucky confronts ', 0, 140),
            makeLine('betrayal, old grudges take ', 24, 180),
            makeLine('center stage.', 48, 120),
          ],
        },
      });
    });

    act(() => {
      getVisibleDescriptionText(tree).props.onTextLayout({
        nativeEvent: {
          lines: [
            makeLine('As Lucky confronts ', 0, 140),
            makeLine('betrayal, old grud…', 24, 130),
          ],
        },
      });
    });

    // At fontScale=2, fallback moreWidth is ceil(38 * 2) = 76; 130 + 4 + 76 = 210 > 200 -> trims
    expect(findMoreButton(tree)).toHaveLength(0);

    act(() => {
      getVisibleDescriptionText(tree).props.onTextLayout({
        nativeEvent: {
          lines: [
            makeLine('As Lucky confronts ', 0, 140),
            makeLine('betrayal…', 24, 96),
          ],
        },
      });
    });

    const buttons = findMoreButton(tree);
    expect(buttons).toHaveLength(1);
    expect(buttons[0].props.style.left).toBe(100);
    expect(buttons[0].props.style.left + 76).toBeLessThanOrEqual(200);

    act(() => tree.unmount());
  });

  it('omits measurement Text and more button when onShowDetails is missing or on TV', () => {
    const withoutDetails = renderContent({
      description: 'Short intro...',
      onShowDetails: undefined,
    });
    expect(findMeasurementText(withoutDetails)).toHaveLength(0);
    expect(findMoreButton(withoutDetails)).toHaveLength(0);
    expect(getVisibleDescriptionText(withoutDetails).props.children).toBe(
      'Short intro...',
    );
    act(() => withoutDetails.unmount());

    mockIsTV = true;
    const tvTree = renderContent({
      description: 'Short intro...',
      onShowDetails: jest.fn(),
    });
    expect(findMeasurementText(tvTree)).toHaveLength(0);
    expect(findMoreButton(tvTree)).toHaveLength(0);
    expect(getVisibleDescriptionText(tvTree).props.children).toBe(
      'Short intro...',
    );
    act(() => tvTree.unmount());
  });
});
