import {execFileSync} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, describe, expect, it, jest} from '@jest/globals';

jest.mock('expo-updates', () => ({
  __esModule: true,
  isEnabled: false,
  isEmbeddedLaunch: true,
  manifest: {},
  checkForUpdateAsync: jest.fn(),
  fetchUpdateAsync: jest.fn(),
  reloadAsync: jest.fn(),
  setExtraParamAsync: jest.fn(async () => {}),
  setUpdateRequestHeadersOverride: jest.fn(),
}));

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    isOtaUpdatesEnabled: jest.fn(() => true),
    getUpdateChannel: jest.fn(() => 'stable'),
    getOtaDismissedId: jest.fn(() => undefined),
    setOtaDismissedId: jest.fn(),
  },
}));

jest.mock('../src/platform/feedback', () => ({
  Toast: {show: jest.fn(), SHORT: 0, LONG: 1},
}));

import {
  getBuildCommitSha,
  getEmbeddedAppExtra,
  getStartupNoticeBuild,
  isPlayStoreBuild,
} from '../src/lib/appBuildConfig';
import {selectUpdate} from '../src/lib/services/appUpdateReleases';
import {
  checkForOtaUpdate,
  formatOtaProvenanceMarkdown,
} from '../src/lib/services/otaUpdateService';
import useAppDialogStore from '../src/lib/zustand/appDialogStore';

const tempDirs: string[] = [];

const makeTempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vega-ota-test-'));
  tempDirs.push(dir);
  return dir;
};

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

afterEach(() => {
  const Updates = require('expo-updates');
  const Constants = require('expo-constants').default;
  const Application = require('expo-application');
  const {NativeModules, Platform} = require('react-native');
  const {requireOptionalNativeModule} = require('expo-modules-core');

  Updates.isEnabled = false;
  Updates.isEmbeddedLaunch = true;
  Updates.manifest = {};
  Constants.expoConfig = {version: '5.5.2', extra: {}};
  Platform.OS = 'android';
  Application.applicationId = 'com.vega';
  delete (NativeModules as {VegaBuildConfig?: unknown}).VegaBuildConfig;
  requireOptionalNativeModule.mockReset();
  requireOptionalNativeModule.mockReturnValue(null);
  useAppDialogStore.getState().dismissDialog();
  jest.clearAllMocks();

  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, {recursive: true, force: true});
  }
});

describe('OTA release helpers', () => {
  it('skips ota-* and ota-latest-* tags in APK selectUpdate', () => {
    const releases = [
      {tag_name: 'ota-5.5.2-native.1-abc1234', html_url: 'https://example.com/ota'},
      {tag_name: 'ota-latest-stable-5.5.2-native.1', html_url: 'https://example.com/latest'},
      {tag_name: 'v5.6.0', html_url: 'https://example.com/apk'},
    ];

    const selected = selectUpdate(releases, '5.5.2', true, false);
    expect(selected?.tag_name).toBe('v5.6.0');
  });

  it('builds and RSA-signs Expo Updates manifests, atomic pointers, and deduplicates assets', () => {
    const codeSigning = require('@expo/code-signing-certificates');
    const buildScript = path.resolve(__dirname, '../scripts/ota/build-ota-release.mjs');

    const root = makeTempDir();
    const exportDir = path.join(root, 'dist-ota');
    const outDir = path.join(root, 'dist-ota-release');
    const privateKeyFile = path.join(root, 'private.pem');
    const publicCertFile = path.join(root, 'public.pem');
    fs.mkdirSync(path.join(exportDir, '_expo/static/js/android'), {recursive: true});
    fs.mkdirSync(path.join(exportDir, '_expo/static/js/ios'), {recursive: true});
    fs.mkdirSync(path.join(exportDir, 'assets'), {recursive: true});

    const androidBundle = Buffer.from('android-hermes-bytecode');
    const iosBundle = Buffer.from('ios-hermes-bytecode');
    const iconAsset = Buffer.from('png-asset-bytes');

    fs.writeFileSync(path.join(exportDir, '_expo/static/js/android/index.hbc'), androidBundle);
    fs.writeFileSync(path.join(exportDir, '_expo/static/js/ios/index.hbc'), iosBundle);
    fs.writeFileSync(path.join(exportDir, 'assets/iconhash'), iconAsset);
    fs.writeFileSync(path.join(exportDir, 'assets/iconhash-copy'), iconAsset);
    fs.writeFileSync(
      path.join(exportDir, 'metadata.json'),
      JSON.stringify({
        version: 0,
        bundler: 'metro',
        fileMetadata: {
          android: {
            bundle: '_expo/static/js/android/index.hbc',
            assets: [
              {path: 'assets/iconhash', ext: 'png'},
              {path: 'assets/iconhash-copy', ext: 'png'},
            ],
          },
          ios: {
            bundle: '_expo/static/js/ios/index.hbc',
            assets: [{path: 'assets/iconhash', ext: 'png'}],
          },
        },
      }),
    );

    const kp = codeSigning.generateKeyPair();
    const now = new Date();
    const cert = codeSigning.generateSelfSignedCodeSigningCertificate({
      keyPair: kp,
      validityNotBefore: now,
      validityNotAfter: new Date(now.getTime() + 86400000),
      commonName: 'vega-ota-main',
    });
    const {privateKeyPEM} = codeSigning.convertKeyPairToPEM(kp);
    const certPEM = codeSigning.convertCertificateToCertificatePEM(cert);
    fs.writeFileSync(privateKeyFile, privateKeyPEM, 'utf8');
    fs.writeFileSync(publicCertFile, certPEM, 'utf8');

    execFileSync(
      'node',
      [
        buildScript,
        '--export-dir',
        exportDir,
        '--out-dir',
        outDir,
        '--release-tag',
        'ota-stable-5.5.2-native.1-abcdef1-7',
        '--runtime-version',
        '5.5.2-native.1',
        '--channel',
        'stable',
        '--commit-sha',
        'abcdef1234567890abcdef1234567890abcdef12',
        '--run-id',
        '998877',
        '--release-notes',
        'UI polish and layout tweaks',
        '--private-key-file',
        privateKeyFile,
        '--public-cert',
        publicCertFile,
      ],
      {stdio: 'pipe'},
    );

    const summary = JSON.parse(fs.readFileSync(path.join(outDir, 'release-summary.json'), 'utf8'));

    expect(summary.platforms.android).toBeDefined();
    expect(summary.platforms.ios).toBeDefined();
    expect(summary.platforms.android.assetCount).toBe(1);
    expect(summary.platforms.android.manifestSha256).toMatch(/^[0-9a-f]{64}$/);

    const manifestRaw = fs.readFileSync(path.join(outDir, 'manifest-android.json'), 'utf8');
    const manifest = JSON.parse(manifestRaw);
    expect(manifest.runtimeVersion).toBe('5.5.2-native.1');
    expect(manifest.assets).toHaveLength(1);
    expect(manifest.launchAsset.url).toMatch(
      /^https:\/\/github\.com\/vega-org\/vega-ota\/releases\/download\/ota-stable-5\.5\.2-native\.1-abcdef1-7\/bundle-android-/,
    );
    expect(manifest.launchAsset.hash).toBe(
      crypto.createHash('sha256').update(androidBundle).digest().toString('base64url'),
    );
    expect(manifest.extra.expoClient.extra.vegaCastServiceUrl).toBe(
      'https://cast.vega-app.in/vega-cast/v1',
    );
    expect(manifest.extra.vegaOta.commitSha).toBe('abcdef1234567890abcdef1234567890abcdef12');
    expect(manifest.extra.vegaOta.commitUrl).toBe(
      'https://github.com/vega-org/vega-app/commit/abcdef1234567890abcdef1234567890abcdef12',
    );
    expect(manifest.extra.vegaOta.releaseUrl).toBe(
      'https://github.com/vega-org/vega-ota/releases/tag/ota-stable-5.5.2-native.1-abcdef1-7',
    );
    expect(manifest.extra.vegaOta.runUrl).toBe('https://github.com/vega-org/vega-app/actions/runs/998877');

    const sigFile = fs.readFileSync(path.join(outDir, 'manifest-android.sig'), 'utf8').trim();
    const sigMatch = sigFile.match(/^sig="([^"]+)", keyid="vega-ota-main", alg="rsa-v1_5-sha256"$/);
    expect(sigMatch).not.toBeNull();

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(manifestRaw, 'utf8');
    expect(verifier.verify(certPEM, sigMatch![1], 'base64')).toBe(true);

    for (const platform of ['android', 'ios']) {
      const pointer = JSON.parse(
        fs.readFileSync(path.join(outDir, `pointer-${platform}.json`), 'utf8'),
      );
      const platformManifestRaw = fs.readFileSync(
        path.join(outDir, `manifest-${platform}.json`),
        'utf8',
      );
      const platformSig = fs
        .readFileSync(path.join(outDir, `manifest-${platform}.sig`), 'utf8')
        .trim();
      expect(pointer.schema).toBe(1);
      expect(pointer.manifest).toBe(platformManifestRaw);
      expect(pointer.signature).toBe(platformSig);
      expect(pointer.manifestSha256).toBe(
        crypto.createHash('sha256').update(platformManifestRaw, 'utf8').digest('hex'),
      );
      expect(pointer.manifestSha256).toBe(summary.platforms[platform].manifestSha256);
    }
  });

  it('formats transparent GitHub provenance markdown in truncated and full-hash modes', () => {
    const fullHash = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const ota = {
      commitSha: '2222222222222222222222222222222222222222',
      shortSha: '2222222',
      commitUrl: 'https://github.com/vega-org/vega-app/commit/2222222222222222222222222222222222222222',
      runUrl: 'https://github.com/vega-org/vega-app/actions/runs/42',
      releaseTag: 'ota-stable-5.5.2-native.1-2222222-1',
      releaseUrl: 'https://github.com/vega-org/vega-ota/releases/tag/ota-stable-5.5.2-native.1-2222222-1',
      releaseNotes: 'Adjusted button spacing',
      bundleSha256: fullHash,
    };

    const promptMd = formatOtaProvenanceMarkdown(
      ota,
      '1111111111111111111111111111111111111111',
    );
    expect(promptMd).toContain('Adjusted button spacing');
    expect(promptMd).toContain('Compare changes');
    expect(promptMd).toContain('GitHub Actions run');
    expect(promptMd).toContain('`0123456789abcdef...`');
    expect(promptMd).not.toContain(fullHash);

    const detailsMd = formatOtaProvenanceMarkdown(ota, undefined, {fullHash: true});
    expect(detailsMd).toContain(`\`${fullHash}\``);
  });

  it('keeps account endpoints pinned to the binary across OTA updates', () => {
    const Constants = require('expo-constants').default;
    const {requireOptionalNativeModule} = require('expo-modules-core');
    Constants.expoConfig = {extra: {
      vegaAccountApiUrl: 'https://ota.example.org',
      vegaAccountWebUrl: 'https://login.ota.example.org',
    }};
    for (const manifest of [{}, {extra: {}}, {extra: {vegaAccountApiUrl: ''}}]) {
      requireOptionalNativeModule.mockReturnValue({manifest});
      expect(getEmbeddedAppExtra()).toMatchObject({vegaAccountApiUrl: '', vegaAccountWebUrl: ''});
    }
    const configured = {vegaAccountApiUrl: 'https://api.example.org', vegaAccountWebUrl: 'https://login.example.org'};
    requireOptionalNativeModule.mockReturnValue({manifest: JSON.stringify({extra: configured})});
    expect(getEmbeddedAppExtra()).toMatchObject(configured);
  });

  it('preserves native build config across minimal OTA expoClient manifests', () => {
    const Constants = require('expo-constants').default;
    const {requireOptionalNativeModule} = require('expo-modules-core');

    Constants.expoConfig = {
      name: 'Vega',
      slug: 'vega',
      version: '5.5.2',
      extra: {
        vegaCastServiceUrl: 'https://cast.vega-app.in/vega-cast/v1',
      },
    };
    requireOptionalNativeModule.mockReturnValue({
      manifest: JSON.stringify({
        version: '5.5.2',
        extra: {
          isPlayStore: true,
          hasFirebase: true,
          tmdbApiKey: 'secret-tmdb-key',
          proxyApiUrl: 'https://proxy.example.com',
          startupNoticeBuild: 'playstore',
          buildCommitSha: 'abcdef1234567890abcdef1234567890abcdef12',
        },
      }),
    });

    const extra = getEmbeddedAppExtra();
    expect(extra.isPlayStore).toBe(true);
    expect(extra.hasFirebase).toBe(true);
    expect(extra.tmdbApiKey).toBe('secret-tmdb-key');
    expect(extra.proxyApiUrl).toBe('https://proxy.example.com');
    expect(extra.startupNoticeBuild).toBe('playstore');
    expect(isPlayStoreBuild()).toBe(true);
    expect(getBuildCommitSha()).toBe('abcdef1234567890abcdef1234567890abcdef12');
  });

  it('determines isPlayStoreBuild and channel from native VegaBuildConfig even when applicationId is vega.app', () => {
    const Constants = require('expo-constants').default;
    const Application = require('expo-application');
    const {NativeModules} = require('react-native');

    Application.applicationId = 'vega.app';
    Constants.expoConfig = {
      name: 'Vega',
      slug: 'vega',
      version: '5.7.0',
      extra: {isPlayStore: false, distributionChannel: 'github', startupNoticeBuild: 'github'},
    };
    NativeModules.VegaBuildConfig = {
      isPlayStore: false,
      distributionChannel: 'github',
      packageName: 'vega.app',
    };
    expect(isPlayStoreBuild()).toBe(false);
    expect(getStartupNoticeBuild()).toBe('github');

    // OTA extra cannot flip a Play Store native build to standalone
    NativeModules.VegaBuildConfig = {
      isPlayStore: true,
      distributionChannel: 'playstore',
      packageName: 'vega.app',
    };
    expect(isPlayStoreBuild()).toBe(true);
    expect(getStartupNoticeBuild()).toBe('playstore');
  });

  it('uses Expo extra params without header override and dismisses downloading dialog when not new', async () => {
    const Updates = require('expo-updates');
    const {Toast} = require('../src/platform/feedback');
    const prevDev = (globalThis as {__DEV__?: boolean}).__DEV__;
    (globalThis as {__DEV__?: boolean}).__DEV__ = false;

    try {
      Updates.isEnabled = true;
      Updates.isEmbeddedLaunch = true;
      Updates.checkForUpdateAsync.mockResolvedValue({
        isAvailable: true,
        manifest: {
          id: 'update-123',
          extra: {
            vegaOta: {
              commitSha: '3333333333333333333333333333333333333333',
              shortSha: '3333333',
              commitUrl: 'https://github.com/vega-org/vega-app/commit/3333333333333333333333333333333333333333',
              releaseUrl: 'https://github.com/vega-org/vega-ota/releases/tag/ota-stable-1',
            },
          },
        },
      });
      Updates.fetchUpdateAsync.mockResolvedValue({isNew: false});

      const shown = await checkForOtaUpdate({manual: true});
      expect(shown).toBe(true);
      expect(Updates.setExtraParamAsync).toHaveBeenCalledWith('channel', 'stable');
      expect(Updates.setUpdateRequestHeadersOverride).not.toHaveBeenCalled();

      const dialog = useAppDialogStore.getState().dialog;
      expect(dialog?.title).toBe('OTA update available');
      expect(dialog?.actions?.map(a => a.label)).toEqual(['Skip', 'Cancel', 'Update']);
      const updateAction = dialog?.actions?.find(a => a.label === 'Update');
      expect(updateAction?.dismissOnPress).toBe(false);

      updateAction?.onPress?.();
      expect(useAppDialogStore.getState().dialog?.title).toBe('Downloading OTA update');

      await flushMicrotasks();
      expect(useAppDialogStore.getState().dialog).toBeUndefined();
      expect(Toast.show).toHaveBeenCalledWith('Already running the latest update', Toast.SHORT);
    } finally {
      (globalThis as {__DEV__?: boolean}).__DEV__ = prevDev;
    }
  });
});
