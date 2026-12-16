import React from 'react';
import {Text} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import ProviderSourceManager from '../src/screens/settings/components/ProviderSourceManager';
import {SourcePickerModal} from '../src/screens/settings/components/SourcePickerModal';
import {AddSourceModal} from '../src/screens/settings/components/AddSourceModal';
import {TVFocusable} from '../src/components/tv';
import type {ProviderSource} from '../src/lib/storage/extensionStorage';

let mockSources: ProviderSource[] = [
  {author: 'existing', url: 'https://example.com/existing', isDefault: true},
];
let mockOpen: (() => void) | undefined;
const mockCancel = jest.fn();
jest.mock('../src/lib/performance/idleWork', () => ({scheduleWhenIdle: (run: () => void) => {mockOpen = run; return mockCancel;}}));
jest.mock('../src/lib/storage/extensionStorage', () => ({extensionStorage: {
  getProviderSources: () => mockSources,
  setDefaultProviderSource: jest.fn(),
  setSelectedProviderSources: jest.fn((authors: string[]) => {
    const selected = new Set(authors);
    mockSources = mockSources.map(source => ({
      ...source,
      selected: selected.has(source.author),
    }));
    return mockSources.filter(source => source.selected);
  }),
  getProviderSource: () => mockSources[0],
}}));
jest.mock('../src/lib/utils/helpers', () => ({createProviderSource: jest.fn()}));
jest.mock('../src/lib/storage/sourceTokenStorage', () => ({normalizeSourceToken: jest.fn(), sourceTokenStorage: {}}));
jest.mock('../src/lib/services/sourceIntent', () => ({clearPendingSourceToken: jest.fn(), getPendingSourceToken: jest.fn()}));
jest.mock('../src/theme/M3PaletteContext', () => ({useM3Colors: () => ({})}));
jest.mock('../src/components/AppDialog', () => 'AppDialog');
jest.mock('../src/components/ui/Text', () => 'Text');
jest.mock('../src/components/tv', () => ({TVFocusable: 'TVFocusable'}));
jest.mock('../src/lib/tv/constants', () => ({isTV: true}));
jest.mock('@expo/vector-icons', () => ({MaterialIcons: 'Icon', MaterialCommunityIcons: 'Icon'}));
jest.mock('../src/screens/settings/components/AddSourceModal', () => ({AddSourceModal: 'AddSourceModal'}));
jest.mock('../src/screens/settings/components/SourcePickerModal', () => ({SourcePickerModal: 'SourcePickerModal'}));

const collectText = (tree: renderer.ReactTestRenderer): string[] =>
  tree.root
    .findAll(node => node.type === 'Text' || node.type === Text)
    .map(node => node.children.filter(c => typeof c === 'string').join(''));

it('creates a fresh add dialog for every TV plus activation', () => {
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<ProviderSourceManager visible primary="#fff" onSourceChanged={jest.fn()} />); });
  const open = () => act(() => tree.root.findAllByType(TVFocusable).find(node => node.props.accessibilityLabel === 'Add provider source')!.props.onPress());
  expect(tree.root.findAllByType(AddSourceModal)).toHaveLength(0);
  open();
  expect(tree.root.findByType(AddSourceModal).props.visible).toBe(true);
  act(() => tree.root.findByType(AddSourceModal).props.onClose());
  expect(tree.root.findAllByType(AddSourceModal)).toHaveLength(0);
  open();
  expect(tree.root.findByType(AddSourceModal).props.visible).toBe(true);
  act(() => tree.unmount());
});

it('waits until after navigation to open the first source dialog on a clean install', () => {
  mockSources = [];
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<ProviderSourceManager visible primary="#fff" onSourceChanged={jest.fn()} />); });
  expect(tree.root.findAllByType(AddSourceModal)).toHaveLength(0);
  act(() => mockOpen!());
  expect(tree.root.findByType(AddSourceModal).props.visible).toBe(true);
  act(() => tree.root.findByType(AddSourceModal).props.onClose());
  act(() => tree.root.findAllByType(TVFocusable).find(node => node.props.accessibilityLabel === 'Add provider source')!.props.onPress());
  expect(tree.root.findByType(AddSourceModal).props.visible).toBe(true);
  act(() => tree.unmount());
  expect(mockCancel).toHaveBeenCalled();
});

it('opens a fresh picker after applying a provider source selection', async () => {
  mockSources = [{author: 'existing', url: 'https://example.com/existing', isDefault: true}];
  const changed = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<ProviderSourceManager visible primary="#fff" onSourceChanged={changed} />); });
  const open = () => act(() => tree.root.findAllByType(TVFocusable).find(node => node.props.accessibilityLabel === 'Select provider sources')!.props.onPress());
  open();
  await act(async () => { await tree.root.findByType(SourcePickerModal).props.onApplySelection(['existing']); });
  expect(changed).toHaveBeenCalledWith(
    [{author: 'existing', url: 'https://example.com/existing', isDefault: true, selected: true}],
    {refreshAuthors: [], forceRefresh: false},
  );
  expect(tree.root.findAllByType(SourcePickerModal)).toHaveLength(0);
  open();
  expect(tree.root.findByType(SourcePickerModal).props.visible).toBe(true);
  act(() => tree.unmount());
});

it('displays manifest name on the summary card and falls back to author', () => {
  mockSources = [{author: 'author-key', url: 'https://example.com', name: 'Friendly Name', isDefault: true}];
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<ProviderSourceManager visible primary="#fff" onSourceChanged={jest.fn()} />); });
  let texts = collectText(tree);
  expect(texts).toContain('Friendly Name');
  expect(texts).not.toContain('author-key');
  act(() => tree.unmount());

  mockSources = [{author: 'author-key', url: 'https://example.com', isDefault: true}];
  act(() => { tree = renderer.create(<ProviderSourceManager visible primary="#fff" onSourceChanged={jest.fn()} />); });
  texts = collectText(tree);
  expect(texts).toContain('author-key');
  act(() => tree.unmount());
});

it('displays multiple selected sources and No sources selected when empty', () => {
  mockSources = [
    {author: 'a', url: 'https://a.test', name: 'Source One', selected: true, isDefault: true},
    {author: 'b', url: 'https://b.test', selected: true},
  ];
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<ProviderSourceManager visible primary="#fff" onSourceChanged={jest.fn()} />); });
  let texts = collectText(tree);
  expect(texts).toContain('Active sources (2)');
  expect(texts).toContain('Source One, b');
  act(() => tree.unmount());

  mockSources = [
    {author: 'a', url: 'https://a.test', name: 'Source One', selected: false, isDefault: true},
    {author: 'b', url: 'https://b.test', selected: false},
  ];
  act(() => { tree = renderer.create(<ProviderSourceManager visible primary="#fff" onSourceChanged={jest.fn()} />); });
  texts = collectText(tree);
  expect(texts).toContain('No sources selected');
  act(() => tree.unmount());
});

it('refreshes displayed source names when sourcesRevision increments', () => {
  mockSources = [{author: 'repo-a', url: 'https://a.test', isDefault: true}];
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <ProviderSourceManager visible primary="#fff" sourcesRevision={0} onSourceChanged={jest.fn()} />,
    );
  });
  expect(collectText(tree)).toContain('repo-a');

  mockSources = [{author: 'repo-a', url: 'https://a.test', name: 'Fetched Repo Name', isDefault: true}];
  act(() => {
    tree.update(
      <ProviderSourceManager visible primary="#fff" sourcesRevision={1} onSourceChanged={jest.fn()} />,
    );
  });
  expect(collectText(tree)).toContain('Fetched Repo Name');
  act(() => tree.unmount());
});
