import {describe, expect, it, jest} from '@jest/globals';
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {Text} from 'react-native';

jest.mock('@expo/vector-icons', () => {
  const {View: MockView} = require('react-native');
  return {MaterialCommunityIcons: MockView};
});

jest.mock('../src/theme/M3PaletteContext', () => ({
  useM3Colors: () => ({
    primary: '#6750a4',
    onPrimary: '#ffffff',
    surfaceContainerHigh: '#2b2930',
    surfaceContainerHighest: '#36343b',
    outlineVariant: '#49454f',
    onSurface: '#e6e1e5',
    onSurfaceVariant: '#cac4d0',
    secondaryContainer: '#4a4458',
    onSecondaryContainer: '#e8def8',
    errorContainer: '#8c1d18',
    onErrorContainer: '#f9dedc',
    tertiaryContainer: '#633b48',
    onTertiaryContainer: '#ffd8e4',
  }),
}));

jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: () => '#ffffff',
}));

jest.mock('../src/lib/tv/constants', () => ({isTV: false}));

jest.mock('../src/components/tv', () => {
  const {View: MockView} = require('react-native');
  return {TVFocusable: MockView};
});

jest.mock('../src/screens/settings/components/ProviderCardActions', () => ({
  ProviderCardActions: () => null,
}));

import ProviderCard from '../src/screens/settings/components/ProviderCard';
import type {ProviderExtension} from '../src/lib/storage/extensionStorage';

const sampleProvider: ProviderExtension = {
  value: 'moviesdrive',
  display_name: 'MoviesDrive',
  type: 'global',
  version: '2.14',
  source: {
    author: 'Zenda-Cross',
    url: 'https://example.com/manifest.json',
  },
};

const collectText = (node: renderer.ReactTestInstance): string => {
  if (node.type === 'Text' || node.type === Text) {
    return node.children
      .map(child => (typeof child === 'string' ? child : collectText(child)))
      .join('');
  }
  return node.children
    .map(child => (typeof child === 'string' ? child : collectText(child)))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
};

const findHeaderContentColumn = (tree: renderer.ReactTestRenderer) =>
  tree.root.find(
    node =>
      typeof node.type === 'string' &&
      node.props.style?.marginLeft === 12 &&
      node.props.style?.flex === 1 &&
      node.props.style?.minWidth === 0,
  );

const findByTestId = (node: renderer.ReactTestInstance, testId: string) =>
  node.findAll(
    child => typeof child.type === 'string' && child.props.testID === testId,
  );

describe('ProviderCard layout', () => {
  const baseProps = {
    provider: sampleProvider,
    itemKey: 'Zenda-Cross:moviesdrive',
    installed: true,
    active: false,
    installing: false,
    updating: false,
    testStatus: 'untested' as const,
    hasUpdate: false,
    primary: '#6750a4',
    onActivate: jest.fn(),
    onInstall: jest.fn(),
    onUpdate: jest.fn(),
    onTest: jest.fn(),
    onUninstall: jest.fn(),
  };

  it('gives the title row full header width and places status badge beside metadata chips', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<ProviderCard {...baseProps} />);
    });

    const contentColumn = findHeaderContentColumn(tree);
    const [titleRow, metadataRow] = contentColumn.children.filter(
      (child): child is renderer.ReactTestInstance => typeof child !== 'string',
    );

    const titleText = collectText(titleRow);
    expect(titleText).toContain('MoviesDrive');
    expect(titleText).toContain('v2.14');
    expect(
      findByTestId(titleRow, 'provider-status-Zenda-Cross:moviesdrive-untested'),
    ).toHaveLength(0);
    expect(
      findByTestId(titleRow, 'update-provider-Zenda-Cross:moviesdrive'),
    ).toHaveLength(0);

    const metadataText = collectText(metadataRow);
    expect(metadataText).toContain('global');
    expect(metadataText).toContain('Zenda-Cross');
    expect(metadataText).toContain('Not tested');
    expect(
      findByTestId(
        metadataRow,
        'provider-status-Zenda-Cross:moviesdrive-untested',
      ),
    ).toHaveLength(1);

    act(() => tree.unmount());
  });

  it('keeps the update button in the title row and triggers onUpdate when pressed', () => {
    const onUpdate = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <ProviderCard {...baseProps} hasUpdate onUpdate={onUpdate} />,
      );
    });

    const contentColumn = findHeaderContentColumn(tree);
    const [titleRow, metadataRow] = contentColumn.children.filter(
      (child): child is renderer.ReactTestInstance => typeof child !== 'string',
    );

    const [updateButton] = findByTestId(
      titleRow,
      'update-provider-Zenda-Cross:moviesdrive',
    );
    expect(updateButton).toBeDefined();
    act(() => {
      updateButton.props.onPress();
    });
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(
      findByTestId(
        metadataRow,
        'provider-status-Zenda-Cross:moviesdrive-untested',
      ),
    ).toHaveLength(1);

    act(() => tree.unmount());
  });

  it('omits status badge and update button for uninstalled providers', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <ProviderCard {...baseProps} installed={false} hasUpdate />,
      );
    });

    expect(
      findByTestId(tree.root, 'update-provider-Zenda-Cross:moviesdrive'),
    ).toHaveLength(0);
    expect(
      findByTestId(
        tree.root,
        'provider-status-Zenda-Cross:moviesdrive-untested',
      ),
    ).toHaveLength(0);

    act(() => tree.unmount());
  });
});
