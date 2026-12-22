import {createMobileCredentialStore} from './credentials';
import {
  createDefaultMobileHydrationDeps,
  hydrateMobileLibraryFromSyncV2,
  type MobileHydrationReport,
} from './hydrator';
import {
  createLanSyncCoordinator,
  type LanSyncCoordinator,
  type PeerSyncReport,
} from './lanCoordinator';
import {createExpoAesGcmProvider} from './lanCrypto';
import {readLanSyncSettings, resolveInternetSyncSettings, type SyncCategory} from './lanSettings';
import {captureFeedSnapshotToV2, captureProvidersSnapshotToV2} from './localBridge';
import {getMobileRouteCoordinator, openMobileP2pSession} from './p2pRuntime';
import {getMobileSyncRepository} from './sqliteRepository';

let sharedCoordinator: LanSyncCoordinator | null = null;
let lastProviderMetadata: Array<{sourceAuthor: string; providerValue: string; installed: boolean}> = [];

export function getLastMobileProviderMetadata() {
  return lastProviderMetadata;
}

export async function hydrateDirtyMobileCategories(): Promise<MobileHydrationReport> {
  const repo = getMobileSyncRepository();
  const settings = readLanSyncSettings();
  const syncService = require('../syncService') as typeof import('../syncService');
  const report: MobileHydrationReport = {
    hydratedCategories: [],
    installedProviders: [],
    uninstalledProviders: [],
    skippedProviders: [],
  };
  const dirty = repo.readDirtyHydrationCategories
    ? await repo.readDirtyHydrationCategories()
    : [];
  const toHydrate = dirty.filter(d => d.category !== 'assets');
  if (toHydrate.length === 0) return report;

  const baseDeps = createDefaultMobileHydrationDeps();
  const syncApplyDeps = {
    applyHistory: (...args: Parameters<typeof baseDeps.applyHistory>) =>
      syncService.runWithoutSyncV2EchoSync(() => baseDeps.applyHistory(...args)),
    applyWatchlist: (...args: Parameters<typeof baseDeps.applyWatchlist>) =>
      syncService.runWithoutSyncV2EchoSync(() => baseDeps.applyWatchlist(...args)),
    applyFeed: (...args: Parameters<typeof baseDeps.applyFeed>) =>
      syncService.runWithoutSyncV2EchoSync(() => baseDeps.applyFeed(...args)),
  };

  for (const entry of toHydrate) {
    const cat = entry.category as SyncCategory;
    const catReport = await hydrateMobileLibraryFromSyncV2(repo, [cat], syncApplyDeps, {
      allowProviderSync: settings.categories.providers,
    });
    report.hydratedCategories.push(...catReport.hydratedCategories);
    if (catReport.providerMetadata) {
      lastProviderMetadata = catReport.providerMetadata;
      report.providerMetadata = catReport.providerMetadata;
    }
    await repo.markCategoryHydrated?.(entry.category, entry.viewRevision);
  }
  return report;
}

export function getMobileLanCoordinator(): LanSyncCoordinator {
  if (!sharedCoordinator) {
    sharedCoordinator = createLanSyncCoordinator({
      repo: getMobileSyncRepository(),
      credentials: createMobileCredentialStore(),
      cryptoProvider: createExpoAesGcmProvider(),
      getDeviceName: () => {
        try {
          const {Platform} = require('react-native') as typeof import('react-native');
          return Platform.OS === 'ios' ? 'Vega iPhone' : 'Vega Android';
        } catch {
          return 'Vega Mobile';
        }
      },
      onBeforeUnpair: async peerDeviceId => {
        try {
          const {getMobileTransferEngine} = require('./transferRuntime') as typeof import('./transferRuntime');
          await getMobileTransferEngine().cancelAllForPeer?.(peerDeviceId);
        } catch {
          // Transfer engine may not be initialized yet.
        }
      },
      discoverPeerEndpoints: async () => {
        try {
          const {NativeModules} = require('react-native') as typeof import('react-native');
          const androidMod = NativeModules?.VegaSyncStorage;
          const iosMod = NativeModules?.VegaIOS;
          const mod =
            typeof androidMod?.discoverLanSyncPeers === 'function'
              ? androidMod
              : typeof iosMod?.discoverLanSyncPeers === 'function'
                ? iosMod
                : null;
          if (!mod) return [];
          const peers = (await mod.discoverLanSyncPeers(2000)) as Array<{
            endpoint?: string;
            endpoints?: string[];
          }>;
          if (!Array.isArray(peers)) return [];
          const out: string[] = [];
          for (const p of peers) {
            if (typeof p?.endpoint === 'string' && p.endpoint) out.push(p.endpoint);
            if (Array.isArray(p?.endpoints)) {
              for (const ep of p.endpoints) {
                if (typeof ep === 'string' && ep) out.push(ep);
              }
            }
          }
          return [...new Set(out)];
        } catch {
          return [];
        }
      },
    });
  }
  return sharedCoordinator;
}

export async function openMobileSyncSessionWithFallback(
  peerDeviceId: string,
  options?: {endpoints?: string[]; categories?: SyncCategory[]; forFileTransfer?: boolean},
): Promise<{
  session: import('./lanClient').LanSyncSession;
  endpoint: string;
  route: 'lan' | 'p2p_direct' | 'p2p_relayed';
}> {
  const settings = readLanSyncSettings();
  const internet = resolveInternetSyncSettings(settings.internet);
  // File transfers stay strictly on local Wi-Fi/LAN; never fall back to internet P2P.
  const internetEnabled =
    !options?.forFileTransfer &&
    settings.mode === 'lan_and_internet' &&
    Boolean(internet.signalingUrl);
  let resolvedEndpoint = '';
  const selected = await getMobileRouteCoordinator().selectSession({
    peerDeviceId,
    internetEnabled,
    tryLan: async () => {
      const res = await getMobileLanCoordinator().openSessionForPeer(peerDeviceId, options);
      resolvedEndpoint = res.endpoint;
      return res.session;
    },
    tryP2p: internetEnabled
      ? async () => {
          const p2p = await openMobileP2pSession(peerDeviceId, options);
          resolvedEndpoint = p2p.endpoint;
          return {session: p2p.session, route: p2p.route};
        }
      : undefined,
  });
  return {
    session: selected.session as import('./lanClient').LanSyncSession,
    endpoint: resolvedEndpoint,
    route: selected.route === 'p2p_direct' || selected.route === 'p2p_relayed' ? selected.route : 'lan',
  };
}

export async function runMobileLanSyncWithPeer(peerDeviceId: string): Promise<{
  syncReport: PeerSyncReport;
  hydrationReport: MobileHydrationReport;
}> {
  const repo = getMobileSyncRepository();
  const settings = readLanSyncSettings();
  const syncService = require('../syncService') as typeof import('../syncService');
  await syncService.flushSyncV2BridgeForTests();

  if (settings.categories.feed) {
    const useFeedStore = (
      require('../../zustand/feedStore') as typeof import('../../zustand/feedStore')
    ).default;
    const feedState = useFeedStore.getState();
    await captureFeedSnapshotToV2(repo, feedState.catalogs, {
      showHero: feedState.showHero,
      showSearch: feedState.showSearch,
    });
  }

  if (settings.categories.providers) {
    const {extensionStorage} = require('../../storage/extensionStorage') as typeof import('../../storage/extensionStorage');
    await captureProvidersSnapshotToV2(
      repo,
      extensionStorage.getProviderSources(),
      extensionStorage.getInstalledProviders(),
    );
  }

  let syncReport: PeerSyncReport | undefined;
  let hydrationReport: MobileHydrationReport = {
    hydratedCategories: [],
    installedProviders: [],
    uninstalledProviders: [],
    skippedProviders: [],
  };
  try {
    syncReport = await getMobileLanCoordinator().syncWithPeer(peerDeviceId, {
      openSessionOverride: () => openMobileSyncSessionWithFallback(peerDeviceId),
    });
  } finally {
    try {
      hydrationReport = await hydrateDirtyMobileCategories();
    } catch (err) {
      console.warn('[VegaSyncV2] Dirty category hydration failed:', err);
    }
  }
  return {syncReport: syncReport!, hydrationReport};
}
