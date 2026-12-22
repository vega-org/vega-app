import {createMobileCredentialStore} from './credentials';
import {createExpoAesGcmProvider} from './lanCrypto';
import {getEnabledCategories, readLanSyncSettings, type SyncCategory} from './lanSettings';
import {createMobileLanResponder, type MobileLanFileProvider} from './mobileLanResponder';
import type {MobilePairingInviteView, MobilePendingPairingView} from './mobilePairingHost';
import {getMobileSyncRepository} from './sqliteRepository';

export interface MobileLanServerInfo {
  running: boolean;
  port: number;
  tlsFingerprint: string;
  endpoints: string[];
}

interface NativeLanServerModule {
  startLanSyncServer?: (preferredPort: number) => Promise<MobileLanServerInfo>;
  stopLanSyncServer?: () => Promise<boolean>;
  getLanSyncServerInfo?: () => Promise<MobileLanServerInfo>;
  respondLanSyncRequest?: (
    requestId: string,
    status: number,
    headersJson: string,
    bodyText: string,
  ) => void;
  registerLanServerSession?: (
    sessionId: string,
    sessionKeyHex: string,
    peerDeviceId: string,
  ) => void;
  unregisterLanServerSession?: (sessionId: string) => void;
  authorizeLanServerFile?: (
    sessionId: string,
    mediaKey: string,
    filePath: string,
    expectedDigestSha256: string,
    totalBytes: number,
  ) => void;
}

function getNativeLanServer(): NativeLanServerModule | null {
  try {
    const {NativeModules} = require('react-native') as typeof import('react-native');
    const mod = NativeModules?.VegaSyncStorage as NativeLanServerModule | undefined;
    if (
      typeof mod?.startLanSyncServer === 'function' &&
      typeof mod?.respondLanSyncRequest === 'function'
    ) {
      return mod;
    }
    return null;
  } catch {
    return null;
  }
}

export function isMobileLanHostSupported(): boolean {
  return getNativeLanServer() !== null;
}

let activeResponder: ReturnType<typeof createMobileLanResponder> | null = null;
let eventSubscription: {remove(): void} | null = null;

function createDefaultMobileFileProvider(): MobileLanFileProvider {
  return {
    async listAvailableFilesPage(afterKey, limit) {
      const repo = getMobileSyncRepository();
      const pageLimit = Math.min(200, Math.max(1, limit ?? 100));
      const page = await repo.readAssetsPage(afterKey, pageLimit);
      const files = page.items
        .filter(item => Boolean(item.localFile?.localUri && item.asset.digestSha256 && item.asset.totalBytes > 0))
        .map(item => ({
          mediaKey: item.asset.mediaKey,
          assetId: item.asset.assetId,
          title: item.asset.title,
          showName: item.asset.showName,
          episodeName: item.asset.episodeName,
          seasonTitle: item.asset.seasonTitle,
          mediaType: item.asset.mediaType,
          isSubtitle: item.asset.isSubtitle,
          subtitleParentKey: item.asset.subtitleParentKey,
          suggestedFileName: item.asset.suggestedFileName,
          digestSha256: item.asset.digestSha256!.toLowerCase(),
          totalBytes: item.asset.totalBytes,
          variant: item.asset.variant,
          updatedAtMs: item.asset.updatedAtMs,
        }));
      return {
        files,
        maxChunkBytes: 1024 * 1024,
        recommendedChunkBytes: 1024 * 1024,
        hasMore: page.hasMore,
        nextCursor:
          page.hasMore && page.items.length > 0
            ? page.items[page.items.length - 1].asset.mediaKey
            : null,
      };
    },
    async resolveDownloadFile(mediaKey) {
      const repo = getMobileSyncRepository();
      const found = repo.getAssetWithLocalFile
        ? await repo.getAssetWithLocalFile(mediaKey)
        : null;
      if (!found?.localFile?.localUri || !found.asset.digestSha256 || found.asset.totalBytes <= 0) {
        return null;
      }
      const subs = repo.listSubtitlesForAsset
        ? await repo.listSubtitlesForAsset(mediaKey)
        : [];
      const toOffer = (item: typeof found) => ({
        mediaKey: item.asset.mediaKey,
        assetId: item.asset.assetId,
        title: item.asset.title,
        showName: item.asset.showName,
        episodeName: item.asset.episodeName,
        seasonTitle: item.asset.seasonTitle,
        mediaType: item.asset.mediaType,
        isSubtitle: item.asset.isSubtitle,
        subtitleParentKey: item.asset.subtitleParentKey,
        suggestedFileName: item.asset.suggestedFileName,
        digestSha256: item.asset.digestSha256?.toLowerCase() ?? null,
        totalBytes: item.asset.totalBytes,
        variant: item.asset.variant,
        updatedAtMs: item.asset.updatedAtMs,
      });
      return {
        offer: toOffer(found),
        filePath: found.localFile.localUri,
        digestSha256: found.asset.digestSha256.toLowerCase(),
        totalBytes: found.asset.totalBytes,
        relatedSubtitles: subs
          .filter(s => Boolean(s.localFile?.localUri && s.asset.digestSha256 && s.asset.totalBytes > 0))
          .map(toOffer),
        maxChunkBytes: 1024 * 1024,
        recommendedChunkBytes: 1024 * 1024,
      };
    },
  };
}

function getOrCreateResponder() {
  if (!activeResponder) {
    const mod = getNativeLanServer();
    activeResponder = createMobileLanResponder({
      repo: getMobileSyncRepository(),
      credentials: createMobileCredentialStore(),
      cryptoProvider: createExpoAesGcmProvider(),
      getEnabledCategories: () => getEnabledCategories(readLanSyncSettings()),
      getDisplayName: () => {
        try {
          const {Platform} = require('react-native') as typeof import('react-native');
          return Platform.OS === 'ios' ? 'Vega iPhone' : 'Vega Android';
        } catch {
          return 'Vega Mobile';
        }
      },
      fileProvider: createDefaultMobileFileProvider(),
      onSessionKeyIssued: (sessionId, sessionKeyHex, peerDeviceId) => {
        mod?.registerLanServerSession?.(sessionId, sessionKeyHex, peerDeviceId);
      },
      onSessionClosed: sessionId => {
        mod?.unregisterLanServerSession?.(sessionId);
      },
      onFileAuthorized: entry => {
        mod?.authorizeLanServerFile?.(
          entry.sessionId,
          entry.mediaKey,
          entry.filePath,
          entry.expectedDigestSha256,
          entry.totalBytes,
        );
      },
    });
  }
  return activeResponder;
}

export async function startMobileLanHost(preferredPort = 47832): Promise<MobileLanServerInfo> {
  const mod = getNativeLanServer();
  if (!mod?.startLanSyncServer || !mod?.respondLanSyncRequest) {
    throw new Error('Direct phone-to-phone Wi-Fi host is currently supported on Android only');
  }
  const responder = getOrCreateResponder();
  if (!eventSubscription) {
    const {DeviceEventEmitter} = require('react-native') as typeof import('react-native');
    eventSubscription = DeviceEventEmitter.addListener(
      'vegaSyncLanServerRequest',
      (evt: {requestId: string; method: string; path: string; bodyText: string}) => {
        if (!evt?.requestId) return;
        const method = evt.method?.toUpperCase() === 'POST' ? 'POST' : 'GET';
        void responder
          .dispatch({method, path: evt.path, bodyText: evt.bodyText ?? ''})
          .then(res => {
            mod.respondLanSyncRequest?.(
              evt.requestId,
              res.status,
              JSON.stringify(res.headers),
              res.bodyText,
            );
          })
          .catch(() => {
            mod.respondLanSyncRequest?.(
              evt.requestId,
              500,
              '{"content-type":"application/json"}',
              '{"code":"host_error","error":"Mobile LAN host error"}',
            );
          });
      },
    );
  }
  return mod.startLanSyncServer(preferredPort);
}

export async function stopMobileLanHost(): Promise<void> {
  eventSubscription?.remove();
  eventSubscription = null;
  activeResponder?.clearAll();
  const mod = getNativeLanServer();
  await mod?.stopLanSyncServer?.();
}

export async function getMobileLanHostInfo(): Promise<MobileLanServerInfo> {
  const mod = getNativeLanServer();
  if (!mod?.getLanSyncServerInfo) {
    return {running: false, port: 0, tlsFingerprint: '', endpoints: []};
  }
  return mod.getLanSyncServerInfo();
}

export async function createMobileHostPairingInvite(): Promise<MobilePairingInviteView> {
  const info = await startMobileLanHost();
  if (!info.running || !info.endpoints.length || !info.tlsFingerprint) {
    throw new Error('Unable to start local Wi-Fi pairing server');
  }
  return getOrCreateResponder().pairingHost.createInvite({
    endpoints: info.endpoints,
    tlsFingerprint: info.tlsFingerprint,
  });
}

export function listPendingMobileHostPairings(): MobilePendingPairingView[] {
  return activeResponder ? activeResponder.pairingHost.listPendingPairings() : [];
}

export function approveMobileHostPairing(
  requestId: string,
  categories: SyncCategory[],
): MobilePendingPairingView {
  return getOrCreateResponder().pairingHost.approvePairing(requestId, categories);
}

export function rejectMobileHostPairing(requestId: string): void {
  activeResponder?.pairingHost.rejectPairing(requestId);
}
