import {webcrypto} from 'node:crypto';

jest.mock('../src/lib/downloadLocation', () => ({
  getSafEntryName: (uri: string) => uri.split('/').pop() || uri,
  isSafDownloadLocation: () => false,
}));

import {
  createMemoryCredentialStore,
  createLanSyncCoordinator,
  createMobileLanResponder,
  encodeP2pFrame,
  selectMobileP2pOfferer,
  splitPayloadIntoFrames,
  startMobileP2pHost,
  stopMobileP2pHost,
  P2P_CONTROL_CHANNEL_LABEL,
  type AesGcmProvider,
  type DataChannelLike,
  type PeerConnectionLike,
  type SignalingSocketLike,
  type SyncLibraryRepository,
  type WebRtcFactory,
} from '../src/lib/sync/v2';

function makeNodeCryptoProvider(): AesGcmProvider {
  const subtle = webcrypto.subtle;
  return {
    async randomBytes(length) {
      const buf = new Uint8Array(length);
      webcrypto.getRandomValues(buf);
      return buf;
    },
    async encrypt(key, iv, aad, plaintext) {
      const k = await subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
      const ct = await subtle.encrypt({name: 'AES-GCM', iv, additionalData: aad, tagLength: 128}, k, plaintext);
      return new Uint8Array(ct);
    },
    async decrypt(key, iv, aad, ct) {
      const k = await subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt']);
      const pt = await subtle.decrypt({name: 'AES-GCM', iv, additionalData: aad, tagLength: 128}, k, ct);
      return new Uint8Array(pt);
    },
  };
}

function makeFakeRepo(installationId: string): SyncLibraryRepository {
  const devices = new Map<string, any>();
  const peerStates = new Map<string, any>();
  const meta = {
    installationId,
    dbGeneration: `gen-${installationId}`,
    schemaVersion: 3,
    createdAtMs: 1000,
    updatedAtMs: 1000,
  };
  return {
    getMeta: async () => meta,
    upsertDevice: async input => {
      devices.set(input.deviceId, {...input});
    },
    getDevice: async id => devices.get(id) ?? null,
    listDevices: async () => [...devices.values()],
    removeDevice: async id => {
      devices.delete(id);
    },
    touchDeviceContact: async () => {},
    getPeerState: async (peerId, cat) => peerStates.get(`${peerId}|${cat}`) ?? null,
    setPeerReceiveState: async (peerId, cat, gen, cursor) => {
      peerStates.set(`${peerId}|${cat}`, {peerDeviceId: peerId, category: cat, dbGeneration: gen, receiveCursor: cursor, ackedSeq: 0});
    },
    readSnapshotPage: async (category, _afterKey, _limit, _maxBytes) => ({
      category,
      dbGeneration: meta.dbGeneration,
      watermarkSeq: 1,
      records: [],
      hasMore: false,
      nextCursor: null,
    }),
    readChangesSince: async (category, _afterSeq) => ({
      category,
      changes: [],
      hasMore: false,
      nextSeq: 0,
    }),
    readChangesSinceForPeer: async (_peerId, category, _afterSeq) => ({
      category,
      changes: [],
      hasMore: false,
      nextSeq: 0,
    }),
    applyRemoteChanges: async (_peerId, _cat, changes) => ({
      applied: changes.length,
      skippedDuplicate: 0,
      skippedStale: 0,
      rejected: [],
      latestSeq: changes.length,
    }),
    updatePeerAck: async () => {},
    compactChanges: async () => 0,
  } as unknown as SyncLibraryRepository;
}

describe('hubless mobile-to-mobile sync', () => {
  const cryptoProvider = makeNodeCryptoProvider();
  const tlsPin = 'a'.repeat(64);

  afterEach(() => {
    stopMobileP2pHost();
  });

  test('pairs Phone A and Phone B directly over LAN responder and authorizes native file streaming', async () => {
    const repoA = makeFakeRepo('phone-a');
    const credsA = createMemoryCredentialStore();
    const repoB = makeFakeRepo('phone-b');
    const credsB = createMemoryCredentialStore();
    const issuedSessions: string[] = [];
    const authorizedFiles: string[] = [];

    const responderA = createMobileLanResponder({
      repo: repoA,
      credentials: credsA,
      cryptoProvider,
      getEnabledCategories: () => ['history', 'watchlist', 'assets'],
      getDisplayName: () => 'Pixel A',
      fileProvider: {
        listAvailableFilesPage: async () => ({
          files: [
            {
              mediaKey: 'movie:1',
              assetId: 'asset-1',
              title: 'Demo Movie',
              showName: null,
              episodeName: null,
              seasonTitle: null,
              mediaType: 'movie',
              isSubtitle: false,
              subtitleParentKey: null,
              suggestedFileName: 'demo.mp4',
              digestSha256: 'b'.repeat(64),
              totalBytes: 2048,
              variant: null,
              updatedAtMs: 2000,
            },
          ],
          maxChunkBytes: 1024 * 1024,
          recommendedChunkBytes: 1024 * 1024,
        }),
        resolveDownloadFile: async mediaKey =>
          mediaKey === 'movie:1'
            ? {
                offer: {mediaKey: 'movie:1', assetId: 'asset-1', title: 'Demo Movie'},
                filePath: '/data/user/0/com.vega/files/demo.mp4',
                digestSha256: 'b'.repeat(64),
                totalBytes: 2048,
                relatedSubtitles: [],
                maxChunkBytes: 1024 * 1024,
                recommendedChunkBytes: 1024 * 1024,
              }
            : null,
      },
      onSessionKeyIssued: id => issuedSessions.push(id),
      onFileAuthorized: entry => authorizedFiles.push(entry.mediaKey),
    });

    const invite = await responderA.pairingHost.createInvite({
      endpoints: ['https://192.168.1.50:47832'],
      tlsFingerprint: tlsPin,
    });

    const fetchToA = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const path = url.replace(/^https:\/\/[^/]+/, '');
      const res = await responderA.dispatch({
        method: (init?.method ?? 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET',
        path,
        bodyText: typeof init?.body === 'string' ? init.body : '',
      });
      return {
        ok: res.status >= 200 && res.status < 300,
        status: res.status,
        headers: new Headers(res.headers),
        text: async () => res.bodyText,
        json: async () => JSON.parse(res.bodyText),
      } as unknown as Response;
    }) as typeof fetch;

    const coordB = createLanSyncCoordinator({
      repo: repoB,
      credentials: credsB,
      cryptoProvider,
      getDeviceName: () => 'Pixel B',
      getSettings: () =>
        ({
          mode: 'lan_only',
          syncWriterMode: 'builtin_lan',
          categories: {history: true, watchlist: true, assets: true, feed: false, providers: false},
          endpointHints: {},
        }) as any,
      saveEndpointHints: () => {},
      clearEndpointHints: () => {},
      fetchFn: fetchToA,
    });

    const attempt = await coordB.startPairing(invite.qrUri, ['history', 'assets']);
    const pending = responderA.pairingHost.listPendingPairings();
    expect(pending).toHaveLength(1);
    expect(pending[0].confirmationCode).toBe(attempt.confirmationCode);

    responderA.pairingHost.approvePairing(pending[0].requestId, ['history', 'assets']);
    const result = await attempt.waitForApproval({
      pollIntervalMs: 10,
      maxWaitMs: 5000,
      localConfirm: Promise.resolve(true),
    });
    expect(result.status).toBe('approved');
    expect(await credsA.getPairKey('phone-b')).toBe(await credsB.getPairKey('phone-a'));
    expect((await repoA.getDevice('phone-b'))?.pairingState).toBe('trusted');
    expect((await repoB.getDevice('phone-a'))?.pairingState).toBe('trusted');

    const {session} = await coordB.openSessionForPeer('phone-a', {
      endpoints: ['https://192.168.1.50:47832'],
      categories: ['history', 'assets'],
      forFileTransfer: true,
    });
    expect(issuedSessions).toHaveLength(1);

    const list = await session.listAvailableFiles();
    expect(list.files).toHaveLength(1);
    expect(list.files[0].mediaKey).toBe('movie:1');

    const prepared = await session.prepareDownload('movie:1');
    expect(prepared.offer.mediaKey).toBe('movie:1');
    expect(authorizedFiles).toEqual(['movie:1']);

    await session.close();
  });

  test('uses deterministic offerer tie-breaker and answers P2P control offer while blocking files', async () => {
    expect(selectMobileP2pOfferer('alpha-phone', 'zeta-phone')).toBe(true);
    expect(selectMobileP2pOfferer('zeta-phone', 'alpha-phone')).toBe(false);

    const repoA = makeFakeRepo('phone-a');
    const credsA = createMemoryCredentialStore();
    const sharedKey = 'c'.repeat(64);
    await credsA.setPairKey('phone-b', sharedKey);
    await repoA.upsertDevice({
      deviceId: 'phone-b',
      displayName: 'Phone B',
      publicIdentity: 'fp-b',
      pairingState: 'trusted',
      allowedCategories: ['history', 'watchlist'],
      lastContactMs: 1000,
      lastSyncMs: null,
      createdAtMs: 1000,
    });

    const sentSignals: any[] = [];
    const sentDcMessages: string[] = [];
    const wsListeners = new Map<string, Array<(ev: any) => void>>();
    const pcListeners = new Map<string, Array<(ev: any) => void>>();
    const dcListeners = new Map<string, Array<(ev: any) => void>>();

    const fakeWs: SignalingSocketLike = {
      readyState: 1,
      send: data => sentSignals.push(JSON.parse(data)),
      close: () => {},
      addEventListener: (type, cb) => {
        wsListeners.set(type, [...(wsListeners.get(type) ?? []), cb]);
      },
    };
    const fakeDc: DataChannelLike = {
      label: P2P_CONTROL_CHANNEL_LABEL,
      readyState: 'open',
      bufferedAmount: 0,
      send: data => sentDcMessages.push(data),
      close: () => {},
      addEventListener: (type, cb) => {
        dcListeners.set(type, [...(dcListeners.get(type) ?? []), cb]);
      },
    };
    const fakePc: PeerConnectionLike = {
      localDescription: null,
      remoteDescription: null,
      createDataChannel: () => fakeDc,
      createOffer: async () => ({type: 'offer', sdp: 'v=0 offer'}),
      createAnswer: async () => ({type: 'answer', sdp: 'v=0 answer'}),
      setLocalDescription: async desc => {
        fakePc.localDescription = desc;
      },
      setRemoteDescription: async desc => {
        fakePc.remoteDescription = desc;
      },
      addIceCandidate: async () => {},
      close: () => {},
      addEventListener: (type, cb) => {
        pcListeners.set(type, [...(pcListeners.get(type) ?? []), cb]);
      },
    };
    const webrtcFactory: WebRtcFactory = {
      createPeerConnection: () => fakePc,
      createWebSocket: () => fakeWs,
    };

    const handle = await startMobileP2pHost('phone-b', {
      repo: repoA,
      credentials: credsA,
      cryptoProvider,
      getSettings: () =>
        ({
          mode: 'lan_and_internet',
          syncWriterMode: 'builtin_lan',
          categories: {history: true, watchlist: true, assets: false, feed: false, providers: false},
          endpointHints: {},
          internet: {signalingUrl: 'wss://signal.example.test', stunUrls: [], relayPolicy: 'direct_only'},
        }) as any,
      webrtcFactory,
      turnIceServers: [],
      enableAutoReconnect: false,
    });
    expect(handle.isInitiator).toBe(true);

    for (const cb of wsListeners.get('open') ?? []) cb({});
    await new Promise(r => setTimeout(r, 15));
    expect(sentSignals.some(m => m.type === 'join')).toBe(true);

    for (const cb of wsListeners.get('message') ?? []) {
      cb({data: JSON.stringify({type: 'offer', channel: 'control', sdp: {type: 'offer', sdp: 'v=0 remote'}})});
    }
    await new Promise(r => setTimeout(r, 15));
    expect(sentSignals.some(m => m.type === 'answer' && m.channel === 'control')).toBe(true);

    for (const cb of pcListeners.get('datachannel') ?? []) cb({channel: fakeDc});

    const frames = splitPayloadIntoFrames(
      'req-file-1',
      'rpc',
      1,
      JSON.stringify({id: '1', method: 'POST', path: '/vega-sync/v2/files/download-chunk'}),
    );
    for (const frame of frames) {
      for (const cb of dcListeners.get('message') ?? []) cb({data: encodeP2pFrame(frame)});
    }
    await new Promise(r => setTimeout(r, 25));
    expect(sentDcMessages.length).toBeGreaterThan(0);
    const decodedPayload = JSON.parse(JSON.parse(sentDcMessages[0]).payload);
    expect(decodedPayload.status).toBe(403);

    handle.close();
  });
});
