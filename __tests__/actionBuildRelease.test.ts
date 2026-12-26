import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, describe, expect, it, jest} from '@jest/globals';

const updateActionBuildRelease = require('../scripts/update-action-build-release.cjs');
const COLLECT_SCRIPT = path.resolve(__dirname, '../scripts/collect-action-build.cjs');

const tempDirs: string[] = [];

const makeTempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vega-action-build-'));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, {recursive: true, force: true});
  }
});

const createContext = (sha = 'a'.repeat(40)) => ({
  repo: {owner: 'vega-org', repo: 'vega-app'},
  sha,
  serverUrl: 'https://github.com',
  runId: 12345,
});

const createMockGithub = ({
  mainSha = 'a'.repeat(40),
  releasePages = [[{id: 100, tag_name: 'action-build', draft: true}]],
  existingAssets = [],
  createdRelease = {id: 202, tag_name: 'action-build', draft: true},
}: {
  mainSha?: string;
  releasePages?: any[][];
  existingAssets?: Array<{id: number; name: string}>;
  createdRelease?: any;
} = {}) => {
  let listCalls = 0;
  const paginate = jest.fn(async (fn: any) => fn());
  const listReleases = jest.fn(async () => {
    const page = releasePages[Math.min(listCalls, releasePages.length - 1)];
    listCalls++;
    return page;
  });
  const createRelease = jest.fn(async () => ({data: createdRelease}));
  const deleteRelease = jest.fn(async () => ({}));
  const listReleaseAssets = jest.fn(async () => existingAssets);
  const deleteReleaseAsset = jest.fn(async () => ({}));
  const uploadReleaseAsset = jest.fn(async () => ({}));
  const updateRelease = jest.fn(async () => ({}));
  const getRef = jest.fn(async ({ref}: {ref: string}) => {
    if (ref === 'heads/main') return {data: {object: {sha: mainSha}}};
    return {data: {object: {sha: mainSha}}};
  });
  const updateRef = jest.fn(async () => ({}));

  return {
    github: {
      paginate,
      rest: {
        repos: {
          compareCommits: jest.fn(async () => ({
            data: {status: 'ahead', files: [{filename: 'src/App.tsx'}]},
          })),
          listReleases,
          createRelease,
          deleteRelease,
          listReleaseAssets,
          deleteReleaseAsset,
          uploadReleaseAsset,
          updateRelease,
        },
        git: {
          getRef,
          updateRef,
        },
      },
    },
    mocks: {
      createRelease,
      deleteRelease,
      deleteReleaseAsset,
      uploadReleaseAsset,
      updateRelease,
      updateRef,
    },
  };
};

describe('action build release helpers', () => {
  it('replaces Android APK and AAB while preserving an existing iOS IPA asset', async () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'apk-name.txt'), 'vega-v5.5.2.apk');
    fs.writeFileSync(path.join(dir, 'vega-tv.apk'), 'apk-binary');
    fs.writeFileSync(path.join(dir, 'vega-tv-playstore.aab'), 'aab-binary');

    const {github, mocks} = createMockGithub({
      existingAssets: [
        {id: 1, name: 'vega-v5.5.1.apk'},
        {id: 2, name: 'vega-tv-playstore.aab'},
        {id: 3, name: 'vega-v5.5.2-ios-unsigned.ipa'},
      ],
    });
    const core = {info: jest.fn()};

    await updateActionBuildRelease({
      github,
      context: createContext(),
      core,
      artifactDirectory: dir,
      platform: 'android',
    });

    expect(mocks.deleteReleaseAsset.mock.calls.map(([arg]: any) => arg.asset_id)).toEqual([1, 2]);
    expect(mocks.uploadReleaseAsset.mock.calls.map(([arg]: any) => [arg.name, arg.headers['content-type']])).toEqual([
      ['vega-v5.5.2.apk', 'application/vnd.android.package-archive'],
      ['vega-tv-playstore.aab', 'application/octet-stream'],
    ]);
  });

  it('replaces previous iOS IPAs while preserving Android APK and AAB assets', async () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'ipa-name.txt'), 'vega-v5.5.2-ios-unsigned.ipa');
    fs.writeFileSync(path.join(dir, 'vega-ios-unsigned.ipa'), 'ipa-binary');

    const {github, mocks} = createMockGithub({
      existingAssets: [
        {id: 10, name: 'vega-v5.5.2.apk'},
        {id: 11, name: 'vega-tv-playstore.aab'},
        {id: 12, name: 'Vega-iOS-unsigned.ipa'},
        {id: 13, name: 'vega-v5.5.1-ios-unsigned.ipa'},
      ],
    });
    const core = {info: jest.fn()};

    await updateActionBuildRelease({
      github,
      context: createContext(),
      core,
      artifactDirectory: dir,
      platform: 'ios',
    });

    expect(mocks.deleteReleaseAsset.mock.calls.map(([arg]: any) => arg.asset_id)).toEqual([12, 13]);
    expect(mocks.uploadReleaseAsset).toHaveBeenCalledTimes(1);
    expect(mocks.uploadReleaseAsset).toHaveBeenCalledWith(
      expect.objectContaining({
        release_id: 100,
        name: 'vega-v5.5.2-ios-unsigned.ipa',
        headers: {'content-type': 'application/octet-stream'},
      }),
    );
  });

  it('resolves concurrent draft creation races in favor of the lowest release ID', async () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'ipa-name.txt'), 'vega-v5.5.2-ios-unsigned.ipa');
    fs.writeFileSync(path.join(dir, 'vega-ios-unsigned.ipa'), 'ipa-binary');

    const {github, mocks} = createMockGithub({
      releasePages: [
        [],
        [
          {id: 202, tag_name: 'action-build', draft: true},
          {id: 101, tag_name: 'action-build', draft: true},
        ],
      ],
      createdRelease: {id: 202, tag_name: 'action-build', draft: true},
    });
    const core = {info: jest.fn()};

    await updateActionBuildRelease({
      github,
      context: createContext(),
      core,
      artifactDirectory: dir,
      platform: 'ios',
    });

    expect(mocks.deleteRelease).toHaveBeenCalledWith({
      owner: 'vega-org',
      repo: 'vega-app',
      release_id: 202,
    });
    expect(mocks.uploadReleaseAsset).toHaveBeenCalledWith(
      expect.objectContaining({release_id: 101, name: 'vega-v5.5.2-ios-unsigned.ipa'}),
    );
    expect(mocks.updateRelease).toHaveBeenCalledWith(expect.objectContaining({release_id: 101}));
  });

  it('rejects when action-build is already published', async () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'ipa-name.txt'), 'vega-v5.5.2-ios-unsigned.ipa');
    fs.writeFileSync(path.join(dir, 'vega-ios-unsigned.ipa'), 'ipa-binary');

    const {github} = createMockGithub({
      releasePages: [[{id: 100, tag_name: 'action-build', draft: false}]],
    });

    await expect(
      updateActionBuildRelease({
        github,
        context: createContext(),
        core: {info: jest.fn()},
        artifactDirectory: dir,
        platform: 'ios',
      }),
    ).rejects.toThrow('action-build is published');
  });

  it('rejects when heads/main has moved past context.sha', async () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'ipa-name.txt'), 'vega-v5.5.2-ios-unsigned.ipa');
    fs.writeFileSync(path.join(dir, 'vega-ios-unsigned.ipa'), 'ipa-binary');

    const {github} = createMockGithub({mainSha: 'b'.repeat(40)});

    await expect(
      updateActionBuildRelease({
        github,
        context: createContext('a'.repeat(40)),
        core: {info: jest.fn()},
        artifactDirectory: dir,
        platform: 'ios',
      }),
    ).rejects.toThrow('newer main commit exists');
  });

  it('collects an unsigned iOS IPA and records its versioned asset name', () => {
    const root = makeTempDir();
    const outDir = path.join(root, 'out');
    const ipaSourceDir = path.join(root, 'artifacts', 'ios');
    const destination = path.join(outDir, 'vega-ios-unsigned.ipa');

    fs.mkdirSync(ipaSourceDir, {recursive: true});
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({version: '5.5.2'}));
    fs.writeFileSync(path.join(ipaSourceDir, 'Vega-iOS-unsigned.ipa'), 'unsigned-ipa-bytes');

    execFileSync(process.execPath, [COLLECT_SCRIPT, 'ipa', destination], {cwd: root});

    expect(fs.readFileSync(destination, 'utf8')).toBe('unsigned-ipa-bytes');
    expect(fs.readFileSync(path.join(outDir, 'ipa-name.txt'), 'utf8')).toBe('vega-v5.5.2-ios-unsigned.ipa');
  });
});
