import {afterEach, beforeEach, describe, expect, it, jest} from '@jest/globals';
import {Linking} from 'react-native';

const RN = require('react-native');
const mockPlayModule = {
  getUpdateInfo: jest.fn<() => Promise<any>>(),
  startImmediateUpdate: jest.fn<() => Promise<any>>(),
};
const mockBuildState = {
  isPlayStore: false,
  channel: 'standalone',
  configVersion: '5.8.0',
  nativeVersion: '5.8.0',
};

jest.mock('expo-application', () => ({
  get nativeApplicationVersion() {
    return mockBuildState.nativeVersion;
  },
}));

jest.mock('../src/lib/appBuildConfig', () => ({
  isPlayStoreBuild: () => mockBuildState.isPlayStore,
  getStartupNoticeBuild: () => mockBuildState.channel,
  getAppConfigVersion: () => mockBuildState.configVersion,
}));

import useAppDialogStore from '../src/lib/zustand/appDialogStore';
import {
  checkAndEnforceMandatoryUpdate,
  DEFAULT_PLAY_STORE_URL,
  getMatchingMandatoryUpdate,
  PLAY_MANDATORY_PRIORITY,
  resetMandatoryUpdateStateForTests,
} from '../src/lib/services/mandatoryUpdate';

const originalFetch = global.fetch;

describe('mandatoryUpdate', () => {
  beforeEach(() => {
    RN.Platform.OS = 'android';
    RN.NativeModules.VegaPlayUpdate = mockPlayModule;
    mockBuildState.isPlayStore = false;
    mockBuildState.channel = 'standalone';
    mockBuildState.configVersion = '5.8.0';
    mockBuildState.nativeVersion = '5.8.0';
    mockPlayModule.getUpdateInfo.mockReset();
    mockPlayModule.startImmediateUpdate.mockReset();
    useAppDialogStore.getState().dismissDialog(true);
    resetMandatoryUpdateStateForTests();
    jest.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    useAppDialogStore.getState().dismissDialog(true);
  });

  describe('getMatchingMandatoryUpdate', () => {
    it('matches strictly older versions and filters by build channel', () => {
      const feed = {
        mandatoryUpdate: {
          minVersion: '5.9.0',
          title: '  Required update  ',
          message: '  Please update Vega.  ',
          builds: ['playstore', 'github'],
          playStoreUrl: 'https://play.google.com/store/apps/details?id=vega.app',
          githubUrl: 'https://github.com/vega-org/vega-app/releases/tag/v5.9.0',
          iosUrl: 'https://example.com/ios',
        },
      };

      expect(getMatchingMandatoryUpdate(feed, '5.8.0', 'playstore')).toEqual({
        minVersion: '5.9.0',
        title: 'Required update',
        message: 'Please update Vega.',
        playStoreUrl: 'https://play.google.com/store/apps/details?id=vega.app',
        githubUrl: 'https://github.com/vega-org/vega-app/releases/tag/v5.9.0',
        iosUrl: 'https://example.com/ios',
      });
      expect(getMatchingMandatoryUpdate(feed, '5.8.0', 'github')?.minVersion).toBe('5.9.0');
      expect(getMatchingMandatoryUpdate(feed, '5.8.0', 'standalone')).toBeUndefined();
      expect(getMatchingMandatoryUpdate(feed, '5.8.0', 'ios')).toBeUndefined();
      expect(getMatchingMandatoryUpdate(feed, '5.9.0', 'playstore')).toBeUndefined();
      expect(getMatchingMandatoryUpdate(feed, '5.10.0', 'github')).toBeUndefined();
    });

    it('rejects malformed policies and unsafe URLs', () => {
      expect(
        getMatchingMandatoryUpdate(
          {mandatoryUpdate: {minVersion: '5.9.0', githubUrl: 'javascript:alert(1)'}},
          '5.8.0',
          'github',
        ),
      ).toBeUndefined();
      expect(
        getMatchingMandatoryUpdate(
          {mandatoryUpdate: {minVersion: '5.9.0', iosUrl: 'https://user@example.com'}},
          '5.8.0',
          'ios',
        ),
      ).toBeUndefined();
      expect(
        getMatchingMandatoryUpdate(
          {mandatoryUpdate: {minVersion: '5.9.0', builds: ['playstore', 'playstore']}},
          '5.8.0',
          'playstore',
        ),
      ).toBeUndefined();
      expect(
        getMatchingMandatoryUpdate(
          {mandatoryUpdate: {minVersion: '5.9.0', title: '   '}},
          '5.8.0',
          'playstore',
        ),
      ).toBeUndefined();
      expect(
        getMatchingMandatoryUpdate({mandatoryUpdate: null}, '5.8.0', 'playstore'),
      ).toBeUndefined();
    });
  });

  describe('Play Store Android', () => {
    beforeEach(() => {
      mockBuildState.isPlayStore = true;
      mockBuildState.channel = 'playstore';
    });

    it('resumes an in-progress update immediately on resumeOnly and shows blocking dialog if cancelled', async () => {
      mockPlayModule.getUpdateInfo.mockResolvedValue({
        supported: true,
        updateAvailable: false,
        inProgress: true,
        immediateAllowed: true,
        flexibleAllowed: false,
        updatePriority: 0,
        availableVersionCode: 228,
        stalenessDays: 0,
      });
      mockPlayModule.startImmediateUpdate.mockResolvedValue('cancelled');

      expect(await checkAndEnforceMandatoryUpdate({resumeOnly: true})).toBe(true);
      expect(mockPlayModule.startImmediateUpdate).toHaveBeenCalledTimes(1);
      const dialog = useAppDialogStore.getState().dialog;
      expect(dialog?.dismissible).toBe(false);
      expect(dialog?.title).toBe('Update required');
    });

    it('launches Play immediate update when updatePriority >= 4 even without remote policy', async () => {
      global.fetch = jest.fn(async () => ({
        ok: true,
        text: async () => JSON.stringify({mandatoryUpdate: null}),
      })) as any;
      mockPlayModule.getUpdateInfo.mockResolvedValue({
        supported: true,
        updateAvailable: true,
        inProgress: false,
        immediateAllowed: true,
        flexibleAllowed: true,
        updatePriority: PLAY_MANDATORY_PRIORITY,
        availableVersionCode: 228,
        stalenessDays: 1,
      });
      mockPlayModule.startImmediateUpdate.mockResolvedValue('ok');

      expect(await checkAndEnforceMandatoryUpdate()).toBe(true);
      expect(mockPlayModule.startImmediateUpdate).toHaveBeenCalledTimes(1);
      expect(useAppDialogStore.getState().dialog).toBeUndefined();
    });

    it('triggers on remote minVersion even when Play priority is 0 and opens Play Store when unavailable', async () => {
      const openURL = jest
        .spyOn(Linking, 'openURL')
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('no market'))
        .mockResolvedValueOnce(undefined);

      global.fetch = jest.fn(async () => ({
        ok: true,
        text: async () =>
          JSON.stringify({
            mandatoryUpdate: {minVersion: '5.9.0', title: 'Update Vega now'},
          }),
      })) as any;
      mockPlayModule.getUpdateInfo.mockResolvedValue({
        supported: true,
        updateAvailable: true,
        inProgress: false,
        immediateAllowed: true,
        flexibleAllowed: false,
        updatePriority: 0,
        availableVersionCode: 228,
        stalenessDays: 0,
      });
      mockPlayModule.startImmediateUpdate
        .mockResolvedValueOnce('cancelled')
        .mockResolvedValueOnce('not_available');

      expect(await checkAndEnforceMandatoryUpdate()).toBe(true);
      expect(mockPlayModule.startImmediateUpdate).toHaveBeenCalledTimes(1);
      const dialog = useAppDialogStore.getState().dialog;
      expect(dialog?.dismissible).toBe(false);
      expect(dialog?.title).toBe('Update Vega now');

      // Tapping Update now retries immediate update; on not_available falls back to market/web URL.
      dialog?.actions?.[0].onPress?.();
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
      expect(mockPlayModule.startImmediateUpdate).toHaveBeenCalledTimes(2);
      expect(openURL).toHaveBeenCalledWith('market://details?id=vega.app');

      // If market:// fails, it falls back to the HTTPS Play Store URL.
      mockPlayModule.startImmediateUpdate.mockResolvedValueOnce('unavailable');
      dialog?.actions?.[0].onPress?.();
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
      expect(openURL).toHaveBeenCalledWith(DEFAULT_PLAY_STORE_URL);
    });

    it('uses the store for high priority updates when immediate launch fails', async () => {
      const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
      mockPlayModule.getUpdateInfo.mockResolvedValue({
        supported: true,
        updateAvailable: true,
        immediateAllowed: false,
        updatePriority: PLAY_MANDATORY_PRIORITY,
      });
      mockPlayModule.startImmediateUpdate.mockResolvedValue('failed');
      expect(await checkAndEnforceMandatoryUpdate({resumeOnly: true})).toBe(true);
      const dialog = useAppDialogStore.getState().dialog;
      expect(dialog?.dismissible).toBe(false);
      dialog?.actions?.[0].onPress?.();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      expect(openURL).toHaveBeenCalledWith('market://details?id=vega.app');
    });

    it('stays non-blocking when update is optional and fails open offline', async () => {
      global.fetch = jest.fn(async () => {
        throw new Error('offline');
      }) as any;
      mockPlayModule.getUpdateInfo.mockResolvedValue({
        supported: true,
        updateAvailable: true,
        inProgress: false,
        immediateAllowed: true,
        flexibleAllowed: true,
        updatePriority: 2,
        availableVersionCode: 228,
        stalenessDays: 0,
      });

      expect(await checkAndEnforceMandatoryUpdate()).toBe(false);
      expect(mockPlayModule.startImmediateUpdate).not.toHaveBeenCalled();
      expect(useAppDialogStore.getState().dialog).toBeUndefined();
    });
  });

  describe('GitHub / Standalone and iOS', () => {
    it('shows a blocking GitHub update dialog on standalone/github builds', async () => {
      mockBuildState.channel = 'github';
      const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
      const onStartGithubUpdate = jest.fn(async () => {});
      const githubUrl = 'https://github.com/vega-org/vega-app/releases/tag/v5.9.0';

      global.fetch = jest.fn(async () => ({
        ok: true,
        text: async () =>
          JSON.stringify({
            mandatoryUpdate: {
              minVersion: '5.9.0',
              githubUrl,
            },
          }),
      })) as any;

      expect(
        await checkAndEnforceMandatoryUpdate({onStartGithubUpdate}),
      ).toBe(true);
      const dialog = useAppDialogStore.getState().dialog;
      expect(dialog?.dismissible).toBe(false);
      expect(dialog?.actions?.map(a => a.label)).toEqual([
        'Open GitHub',
        'Update now',
      ]);

      dialog?.actions?.[0].onPress?.();
      expect(openURL).toHaveBeenCalledWith(githubUrl);

      dialog?.actions?.[1].onPress?.();
      expect(onStartGithubUpdate).toHaveBeenCalledWith(githubUrl, '5.9.0');
    });

    it('shows a blocking iOS dialog opening iosUrl', async () => {
      RN.Platform.OS = 'ios';
      const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
      const iosUrl = 'https://testflight.apple.com/join/vega';

      global.fetch = jest.fn(async () => ({
        ok: true,
        text: async () =>
          JSON.stringify({
            mandatoryUpdate: {minVersion: '5.9.0', iosUrl},
          }),
      })) as any;

      expect(await checkAndEnforceMandatoryUpdate()).toBe(true);
      const dialog = useAppDialogStore.getState().dialog;
      expect(dialog?.dismissible).toBe(false);
      expect(dialog?.actions?.map(a => a.label)).toEqual(['Update now']);

      dialog?.actions?.[0].onPress?.();
      expect(openURL).toHaveBeenCalledWith(iosUrl);

      // Android releases must not lock iOS users out.
      expect(
        getMatchingMandatoryUpdate(
          {mandatoryUpdate: {minVersion: '5.9.0'}},
          '5.8.0',
          'ios',
        ),
      ).toBeUndefined();
    });
  });

  describe('appDialogStore dismissible lock', () => {
    it('prevents non-blocking dialogs and normal dismissals from replacing a mandatory dialog', () => {
      const store = useAppDialogStore.getState();
      store.showDialog({
        title: 'Mandatory Update',
        message: 'Required',
        dismissible: false,
      });

      store.showDialog({
        title: 'Lower priority notice',
        message: 'Hello',
      });
      expect(useAppDialogStore.getState().dialog?.title).toBe(
        'Mandatory Update',
      );

      store.dismissDialog();
      expect(useAppDialogStore.getState().dialog?.title).toBe(
        'Mandatory Update',
      );

      // Another mandatory dialog (e.g. download progress) CAN replace it.
      store.showDialog({
        title: 'Downloading update',
        message: '50%',
        dismissible: false,
      });
      expect(useAppDialogStore.getState().dialog?.title).toBe(
        'Downloading update',
      );

      store.dismissDialog(true);
      expect(useAppDialogStore.getState().dialog).toBeUndefined();
    });
  });
});
