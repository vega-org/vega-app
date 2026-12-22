import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

jest.mock('../src/lib/downloadLocation', () => ({
  getSafEntryName: (uri: string) => uri.split('/').pop() || uri,
  isSafDownloadLocation: () => false,
}));

import {
  bytesToHex,
  createLanTransferEngine,
  createMobileP2pMetadataResponder,
  createP2pFetch,
  DEFAULT_LAN_SYNC_SETTINGS,
  deriveHelloKey,
  deriveRoomId,
  deriveSessionKey,
  deriveSignalKey,
  deriveSignalToken,
  encodeP2pFrame,
  evaluateLibraryCategoryPolicy,
  evaluateTransferPolicy,
  formatResetDateUtc,
  formatUsagePeriodKey,
  LanFirstRouteCoordinator,
  MobileDataBudgetTracker,
  openJson,
  P2P_CONTROL_CHANNEL_LABEL,
  P2pDualChannelConnection,
  sealJson,
  sha256,
  SqliteSyncLibraryRepository,
  summarizeMonthlyUsage,
  utf8ToBytes,
  type AesGcmProvider,
  type DataChannelLike,
  type LanSyncSession,
  type LanSyncSettings,
  type PeerConnectionLike,
  type RemoteFileOffer,
  type SignalingSocketLike,
  type SqliteDriver,
  type SyncFileIO,
  type WebRtcFactory,
} from '../src/lib/sync/v2';

type CryptoModule = {
  randomBytes(size: number): Uint8Array;
  createCipheriv(algo: string, key: Uint8Array, iv: Uint8Array): any;
  createDecipheriv(algo: string, key: Uint8Array, iv: Uint8Array): any;
};
type SqliteModule = {DatabaseSync: new (p: string) => any};

const getBuiltin = <T>(name: string): T =>
  (process as unknown as {getBuiltinModule: (m: string) => T}).getBuiltinModule(name);
const nodeCrypto = getBuiltin<CryptoModule>('node:crypto');
const nodeSqlite = getBuiltin<SqliteModule>('node:sqlite');

function makeCrypto(): AesGcmProvider {
  return {
    randomBytes: async n => new Uint8Array(nodeCrypto.randomBytes(n)),
    async encrypt(key, iv, aad, plaintext) {
      const c = nodeCrypto.createCipheriv('aes-256-gcm', key, iv);
      c.setAAD(aad);
      const a = c.update(plaintext);
      const b = c.final();
      const t = c.getAuthTag();
      return new Uint8Array(Buffer.concat([a, b, t]));
    },
    async decrypt(key, iv, aad, ctWithTag) {
      const ct = ctWithTag.slice(0, ctWithTag.length - 16);
      const tag = ctWithTag.slice(ctWithTag.length - 16);
      const d = nodeCrypto.createDecipheriv('aes-256-gcm', key, iv);
      d.setAAD(aad);
      d.setAuthTag(tag);
      return new Uint8Array(Buffer.concat([d.update(ct), d.final()]));
    },
  };
}

function makeFakeWebRtc(options?: {statsMap?: () => any[]}) {
  const configs: Array<{iceServers: any[]}> = [];
  const addedCandidates: Array<{channel: string; candidate: string}> = [];
  const sockets: Array<{sent: string[]; closed: boolean}> = [];
  const channels = new Map<string, DataChannelLike & {emitMessage(d: string): void; sent: string[]}>();
  const pcs: Array<PeerConnectionLike & {emitCandidate(c: string): void}> = [];

  const factory: WebRtcFactory = {
    createWebSocket() {
      const listeners = new Map<string, Array<(ev: any) => void>>();
      const sent: string[] = [];
      const rec = {sent, closed: false};
      sockets.push(rec);
      const sock: SignalingSocketLike = {
        readyState: 1,
        send: data => {
          sent.push(data);
          try {
            const parsed = JSON.parse(data);
            if (parsed.type === 'join') {
              queueMicrotask(() => {
                for (const fn of listeners.get('message') ?? []) {
                  fn({data: JSON.stringify({type: 'joined', peerCount: 1})});
                }
              });
            }
          } catch {
            // Ignore non-JSON test payloads.
          }
        },
        close: () => { rec.closed = true; },
        addEventListener(type, fn) {
          const list = listeners.get(type) ?? [];
          list.push(fn);
          listeners.set(type, list);
        },
      };
      return sock;
    },
    createPeerConnection(config) {
      configs.push(config);
      const pcIdx = pcs.length;
      const listeners = new Map<string, Array<(ev: any) => void>>();
      const pc: PeerConnectionLike & {emitCandidate(c: string): void} = {
        localDescription: null,
        remoteDescription: null,
        createDataChannel(label) {
          const dcListeners = new Map<string, Array<(ev: any) => void>>();
          const sent: string[] = [];
          const dc = {
            label,
            readyState: 'open',
            bufferedAmount: 0,
            sent,
            send: (d: string) => sent.push(d),
            close: () => { dc.readyState = 'closed'; },
            addEventListener(type: string, fn: (ev: any) => void) {
              const list = dcListeners.get(type) ?? [];
              list.push(fn);
              dcListeners.set(type, list);
            },
            emitMessage(d: string) {
              for (const fn of dcListeners.get('message') ?? []) fn({data: d});
            },
          };
          channels.set(label, dc);
          return dc;
        },
        createOffer: async () => ({
          type: 'offer',
          sdp: 'v=0\r\na=candidate:1 1 UDP 1 198.51.100.1 9000 typ relay raddr 0.0.0.0 rport 0\r\nm=application 9 UDP/DTLS/SCTP',
        }),
        createAnswer: async () => ({type: 'answer', sdp: 'v=0\r\nm=application 9 UDP/DTLS/SCTP'}),
        async setLocalDescription(desc) { pc.localDescription = desc; },
        async setRemoteDescription(desc) { pc.remoteDescription = desc; },
        async addIceCandidate(cand) {
          addedCandidates.push({channel: pcIdx === 0 ? 'control' : 'files', candidate: cand.candidate});
        },
        getStats: async () => options?.statsMap ? options.statsMap() : [],
        close: () => undefined,
        addEventListener(type, fn) {
          const list = listeners.get(type) ?? [];
          list.push(fn);
          listeners.set(type, list);
        },
        emitCandidate(candidate: string) {
          for (const fn of listeners.get('icecandidate') ?? []) {
            fn({candidate: {candidate, sdpMid: '0', sdpMLineIndex: 0}});
          }
        },
      };
      pcs.push(pc);
      return pc;
    },
  };
  return {factory, configs, addedCandidates, sockets, channels, pcs};
}

function makeMemoryRepo(clock: {now: number}): SqliteSyncLibraryRepository {
  const db = new nodeSqlite.DatabaseSync(':memory:');
  const driver: SqliteDriver = {
    exec: sql => db.exec(sql),
    getFirst: (sql, params) => (db.prepare(sql).get(...(params ?? [])) as any) ?? null,
    getAll: (sql, params) => db.prepare(sql).all(...(params ?? [])) as any[],
    run: (sql, params) => {
      const r = db.prepare(sql).run(...(params ?? []));
      return {changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid)};
    },
    withTransaction: fn => {
      db.exec('BEGIN IMMEDIATE');
      return Promise.resolve()
        .then(fn)
        .then(
          val => { db.exec('COMMIT'); return val; },
          err => { db.exec('ROLLBACK'); throw err; },
        );
    },
    close: () => db.close(),
  };
  return new SqliteSyncLibraryRepository({openDriver: async () => driver, now: () => clock.now});
}

describe('Phase 5 Internet P2P sync', () => {
  it('guarantees file peer connection never receives TURN servers or relay candidates, and compromised signaling fails auth', async () => {
    const pairKey = new Uint8Array(32).fill(0x2a);
    const wrongKey = new Uint8Array(32).fill(0x99);
    const cryptoProvider = makeCrypto();
    const rtc = makeFakeWebRtc({
      statsMap: () => [
        {id: 'pair1', type: 'candidate-pair', selected: true, localCandidateId: 'loc1', remoteCandidateId: 'rem1'},
        {id: 'loc1', candidateType: 'relay'},
        {id: 'rem1', candidateType: 'host'},
      ],
    });

    const conn = new P2pDualChannelConnection({
      localDeviceId: 'phone-1',
      peerDeviceId: 'desk-1',
      pairKey,
      signalingUrl: 'wss://sig.vega.example',
      stunUrls: ['stun:stun.vega.example:3478'],
      relayPolicy: 'library_only',
      turnIceServers: [{urls: 'turn:relay.vega.example:3478', username: 'u', credential: 'c'}],
      cryptoProvider,
      webrtcFactory: rtc.factory,
      now: () => 1_700_000_000_000,
    });

    const sigKey = deriveSignalKey(pairKey, 'desk-1', 'phone-1');
    expect(conn.roomId).toBe(deriveRoomId(sigKey));
    expect(conn.signalToken).toBe(deriveSignalToken(sigKey));
    expect(conn.controlIceServers).toHaveLength(2);
    expect(conn.fileIceServers).toEqual([{urls: 'stun:stun.vega.example:3478'}]);

    await conn.connectSignaling();
    conn.initPeerConnections('offerer');
    expect(rtc.configs[1].iceServers).toEqual([{urls: 'stun:stun.vega.example:3478'}]);

    // Offer SDP strips relay candidate on files channel.
    await conn.sendOffer('files');
    const sentOffer = JSON.parse(rtc.sockets[0].sent.at(-1)!);
    expect(sentOffer.channel).toBe('files');
    expect(sentOffer.sdp.sdp).not.toMatch(/typ\s+relay/i);

    // Local and remote relay candidates are dropped on files channel.
    rtc.pcs[1].emitCandidate('candidate:1 1 UDP 1 198.51.100.2 9000 typ relay raddr 0.0.0.0 rport 0');
    await conn.handleSignalRaw(JSON.stringify({
      type: 'ice',
      channel: 'files',
      deviceId: 'desk-1',
      candidate: {candidate: 'candidate:2 1 UDP 1 198.51.100.3 9001 typ relay', sdpMid: '0', sdpMLineIndex: 0},
      tsMs: 1_700_000_000_000,
      nonce: 'n_remote_relay',
    }));
    expect(conn.getDroppedRelayCandidateCount()).toBe(2);
    expect(rtc.addedCandidates.filter(c => c.channel === 'files')).toHaveLength(0);

    // Relay-only selected route allows control messages, blocks file payload!
    expect(await conn.refreshSelectedRoute()).toBe('p2p_relayed');
    expect(() => conn.assertFileChannelIsDirect()).toThrow('waiting_direct_connection');
    await expect(conn.sendFilePayload(1, 'secret-file-bytes')).rejects.toThrow('waiting_direct_connection');

    // Compromised signaling injecting an impostor fails HKDF ServerHello verification.
    const {clientNonce, helloKey} = await conn.sealAuthenticatedHello(['history']);
    const forgedEnv = await sealJson(
      cryptoProvider,
      wrongKey,
      utf8ToBytes(`hello:s2c:phone-1:${clientNonce}:sn-1`),
      {protocolVersion: 2, sessionId: 's1', categories: ['history'], dbGeneration: 'g1'},
    );
    await expect(
      conn.verifyAuthenticatedServerHello(helloKey, clientNonce, 'sn-1', forgedEnv),
    ).rejects.toThrow();
    conn.close();
  });

  it('enforces relay-only library rules, waiting_direct_connection, monthly data budget reservations, and LAN-first checkpoint switching', async () => {
    const clock = {now: Date.UTC(2026, 11, 22, 10, 0, 0)};
    const repo = makeMemoryRepo(clock);
    const periodKey = formatUsagePeriodKey(clock.now);
    expect(formatResetDateUtc(clock.now)).toBe('2027-01-01');

    // Relay disabled blocks relayed library sync; library_only permits it.
    const relayOff = evaluateLibraryCategoryPolicy(
      {relayPolicy: 'off', historyNetwork: 'wifi_and_mobile'},
      'history',
      {connected: true, interfaceKind: 'cellular', isMetered: true, isRoaming: false},
      'p2p_relayed',
    );
    expect(relayOff).toMatchObject({allowed: false, pauseReason: 'relay_disabled'});

    const relayLibOk = evaluateLibraryCategoryPolicy(
      {relayPolicy: 'library_only', historyNetwork: 'wifi_and_mobile', mobileDataBudgetMb: 5},
      'history',
      {connected: true, interfaceKind: 'cellular', isMetered: true, isRoaming: false},
      'p2p_relayed',
      {budgetBytesUsed: 1024, incomingBytes: 512},
    );
    expect(relayLibOk).toEqual({allowed: true, usageInterfaceKind: 'cellular'});

    // Concurrent job reservation prevents overshooting monthly budget.
    const tracker = new MobileDataBudgetTracker();
    expect(tracker.reserve('job1', 600, 300, 1000)).toBe(true);
    expect(tracker.reserve('job2', 200, 300, 1000)).toBe(false);
    tracker.release('job1');
    expect(tracker.reserve('job2', 200, 300, 1000)).toBe(true);

    // Cellular and internet P2P routes both pause file transfers with waiting_wifi (even manually).
    const relayedFile = evaluateTransferPolicy(
      {selectionMode: 'manual', videoNetwork: 'wifi_and_mobile', allowRoaming: true},
      {connected: true, interfaceKind: 'cellular', isMetered: true, isRoaming: false},
      {isCharging: true, batteryLevel: 1, isPowerSaveMode: false},
      {isSubtitle: false, incomingBytes: 100, currentManagedBytes: 0, availableDiskBytes: null, isSafDestination: false, mode: 'manual', route: 'p2p_relayed'},
    );
    expect(relayedFile).toMatchObject({allowed: false, pauseReason: 'waiting_wifi'});
    const directP2pFile = evaluateTransferPolicy(
      {selectionMode: 'manual', videoNetwork: 'wifi_only', allowRoaming: false},
      {connected: true, interfaceKind: 'wifi', isMetered: false, isRoaming: false},
      {isCharging: true, batteryLevel: 1, isPowerSaveMode: false},
      {isSubtitle: false, incomingBytes: 100, currentManagedBytes: 0, availableDiskBytes: null, isSafDestination: false, mode: 'manual', route: 'p2p_direct'},
    );
    expect(directP2pFile).toMatchObject({allowed: false, pauseReason: 'waiting_wifi'});
    const cellularLanFile = evaluateTransferPolicy(
      {selectionMode: 'manual', videoNetwork: 'wifi_and_mobile', allowRoaming: true},
      {connected: true, interfaceKind: 'cellular', isMetered: true, isRoaming: false},
      {isCharging: true, batteryLevel: 1, isPowerSaveMode: false},
      {isSubtitle: false, incomingBytes: 100, currentManagedBytes: 0, availableDiskBytes: null, isSafDestination: false, mode: 'manual', route: 'lan'},
    );
    expect(cellularLanFile).toMatchObject({allowed: false, pauseReason: 'waiting_wifi'});

    // Persisted cellular usage blocks manual retry with budget_exhausted.
    await repo.addNetworkUsage({periodKey, interfaceKind: 'cellular', category: 'video', direction: 'receive', bytes: 1024 * 1024, updatedAtMs: clock.now});
    const summary = summarizeMonthlyUsage(await repo.listNetworkUsage(periodKey), clock.now);
    expect(summary.mobileBytes).toBe(1024 * 1024);
    expect(summary.videoReceived).toBe(1024 * 1024);
    expect(summary.resetDateUtc).toBe('2027-01-01');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vega-sync-p2p-budget-'));
    const partPath = path.join(tmpDir, 'staging', 'dl_1.part');
    fs.mkdirSync(path.dirname(partPath), {recursive: true});
    const fileIo: SyncFileIO = {
      getStagingDir: async () => path.dirname(partPath),
      statFile: async () => ({exists: false, size: 0, modifiedMs: 0}),
      sha256File: async () => ({sha256: '0'.repeat(64), size: 0}),
      readChunk: async () => new Uint8Array(),
      writeStagingChunk: async () => undefined,
      finalizeStagedFile: async () => { throw new Error('must not finalize'); },
      deleteStagingFile: async () => undefined,
      getAvailableStorageBytes: async () => 100 * 1024 * 1024,
      isSafDestination: () => false,
    };
    const offer: RemoteFileOffer = {
      mediaKey: 'vid:budget-test',
      assetId: 'budget-test',
      title: 'Budget Test',
      showName: null,
      episodeName: null,
      seasonTitle: null,
      mediaType: 'movie',
      isSubtitle: false,
      subtitleParentKey: null,
      suggestedFileName: 'budget.mp4',
      digestSha256: 'a'.repeat(64),
      totalBytes: 2048,
      variant: null,
      updatedAtMs: clock.now,
    };
    let downloadedChunks = 0;
    const fakeSession = {
      prepareDownload: async () => ({offer, relatedSubtitles: [], missingSubtitles: [], maxChunkBytes: 1024, recommendedChunkBytes: 1024}),
      downloadChunk: async () => { downloadedChunks += 1; throw new Error('must not download past budget'); },
      close: async () => undefined,
    } as unknown as LanSyncSession;

    const settings: LanSyncSettings = {
      ...DEFAULT_LAN_SYNC_SETTINGS,
      mode: 'lan_and_internet',
      fileTransfer: {...DEFAULT_LAN_SYNC_SETTINGS.fileTransfer!, selectionMode: 'manual', videoNetwork: 'wifi_and_mobile', allowRoaming: true, minFreeSpaceMb: 0},
      internet: {signalingUrl: 'wss://sig.vega.example', stunUrls: ['stun:stun.vega.example:3478'], relayPolicy: 'library_only', historyNetwork: 'wifi_and_mobile', watchlistNetwork: 'wifi_and_mobile', mobileDataBudgetMb: 1},
    };
    const engine = createLanTransferEngine({
      repo,
      openSession: async () => ({session: fakeSession, endpoint: 'p2p://desk-1', route: 'p2p_direct'}),
      fileIo,
      getSettings: () => settings,
      getNetworkState: async () => ({connected: true, interfaceKind: 'cellular', isMetered: true, isRoaming: false}),
      registerCompletedDownload: () => undefined,
      chunkSizeBytes: 1024,
      maxChunkRetries: 0,
      now: () => clock.now,
    });
    const manualAttempt = await engine.downloadFromPeer('desk-1', offer.mediaKey, {mode: 'manual'});
    expect(manualAttempt.transfer).toMatchObject({state: 'paused', pauseReason: 'waiting_wifi'});
    expect(downloadedChunks).toBe(0);

    // LAN-first route coordinator switches back to LAN and closes prior P2P session.
    const routeCoord = new LanFirstRouteCoordinator<{name: string; closed: boolean; close(): Promise<void>}>();
    const p2pSess = {name: 'p2p', closed: false, async close() { this.closed = true; }};
    const lanSess = {name: 'lan', closed: false, async close() { this.closed = true; }};

    const r1 = await routeCoord.selectSession({
      peerDeviceId: 'desk-1',
      internetEnabled: true,
      tryLan: async () => { throw new Error('away from home wifi'); },
      tryP2p: async () => ({session: p2pSess, route: 'p2p_direct'}),
    });
    expect(r1.route).toBe('p2p_direct');
    expect(routeCoord.hasActiveInternetSession('desk-1')).toBe(true);

    const r2 = await routeCoord.selectSession({
      peerDeviceId: 'desk-1',
      internetEnabled: true,
      tryLan: async () => lanSess,
      tryP2p: async () => { throw new Error('must prefer LAN'); },
    });
    expect(r2.route).toBe('lan');
    expect(p2pSess.closed).toBe(true);
    expect(routeCoord.hasActiveInternetSession('desk-1')).toBe(false);

    // Disabling internet closes any active external session immediately.
    const p2pSess2 = {name: 'p2p2', closed: false, async close() { this.closed = true; }};
    await routeCoord.selectSession({
      peerDeviceId: 'desk-1',
      internetEnabled: true,
      tryLan: async () => { throw new Error('offline'); },
      tryP2p: async () => ({session: p2pSess2, route: 'p2p_relayed'}),
    });
    await routeCoord.closeAllInternetSessions();
    expect(p2pSess2.closed).toBe(true);

    fs.rmSync(tmpDir, {recursive: true, force: true});
    await repo.close();
  });

  it('routes control RPC and file chunks over separate DataChannels via createP2pFetch', async () => {
    const pairKey = new Uint8Array(32).fill(0x3c);
    const cryptoProvider = makeCrypto();
    const rtc = makeFakeWebRtc({
      statsMap: () => [
        {id: 'pair1', type: 'candidate-pair', selected: true, localCandidateId: 'loc1', remoteCandidateId: 'rem1'},
        {id: 'loc1', candidateType: 'relay'},
        {id: 'rem1', candidateType: 'host'},
      ],
    });
    const conn = new P2pDualChannelConnection({
      localDeviceId: 'phone-1',
      peerDeviceId: 'desk-1',
      pairKey,
      signalingUrl: 'wss://sig.vega.example',
      stunUrls: ['stun:stun.vega.example:3478'],
      relayPolicy: 'library_only',
      turnIceServers: [{urls: 'turn:relay.vega.example:3478', username: 'u', credential: 'c'}],
      cryptoProvider,
      webrtcFactory: rtc.factory,
      now: () => 1_700_000_000_000,
    });
    await conn.connectSignaling();
    conn.initPeerConnections('offerer');
    expect(await conn.refreshSelectedRoute()).toBe('p2p_relayed');

    const ctrlDc = rtc.channels.get(P2P_CONTROL_CHANNEL_LABEL)!;
    const p2pFetch = createP2pFetch(conn);

    // Control route (/health) succeeds with chunked JSON response.
    const healthPromise = p2pFetch('https://127.0.0.1/vega-sync/v2/health');
    await new Promise(resolve => setTimeout(resolve, 10));
    const sentFrame = JSON.parse(ctrlDc.sent.at(-1)!);
    const sentReq = JSON.parse(sentFrame.payload);
    expect(sentReq.method).toBe('GET');
    expect(sentReq.path).toBe('/vega-sync/v2/health');
    ctrlDc.emitMessage(encodeP2pFrame({
      streamId: 'res-1',
      kind: 'rpc',
      seq: sentFrame.seq,
      index: 0,
      total: 1,
      payload: JSON.stringify({
        id: sentReq.id,
        status: 200,
        headers: {'content-type': 'application/json'},
        bodyBase64: Buffer.from(JSON.stringify({protocolVersion: 2, deviceId: 'desk-1'})).toString('base64'),
      }),
    }));
    const healthResp = await healthPromise;
    expect(healthResp.status).toBe(200);
    expect(await healthResp.json()).toEqual({protocolVersion: 2, deviceId: 'desk-1'});

    // File chunk routes are disabled over internet P2P (Wi-Fi/LAN only).
    await expect(
      p2pFetch('https://127.0.0.1/vega-sync/v2/files/download-chunk', {method: 'POST', body: '{}'}),
    ).rejects.toThrow('File transfers run over local Wi-Fi only');
    await expect(
      p2pFetch('https://127.0.0.1/vega-sync/v2/files/upload-chunk', {method: 'POST', body: new Uint8Array([1, 2, 3])}),
    ).rejects.toThrow('File transfers run over local Wi-Fi only');

    conn.close();
  });

  it('forwards multi-peer changes via mobile P2P metadata responder and blocks file routes', async () => {
    const clock = {now: 1_700_000_000_000};
    const phoneA = makeMemoryRepo(clock);
    const hub = makeMemoryRepo(clock);
    const phoneB = makeMemoryRepo(clock);
    const pairKeyAB = new Uint8Array(32).fill(0x51);
    const pairKeyBH = new Uint8Array(32).fill(0x62);
    const cryptoProvider = makeCrypto();

    await phoneA.upsertHistory({
      entryKey: 'prov-a:show-m2m',
      titleKey: 'prov-a:show-m2m',
      playableKey: 'prov-a:ep-1',
      provider: 'prov-a',
      link: '/show/m2m',
      title: 'Mobile Forwarded Show',
      lastPlayedMs: clock.now,
      visible: true,
      progressOnly: false,
      isSeries: true,
    });
    const fromA = await phoneA.readChangesSince('history', 0);
    await hub.applyRemoteChanges('phone-a', 'history', fromA.changes, fromA.nextCursor);
    expect((await hub.getLibraryCounts()).changes).toBe(0);

    // Origin peer never receives its own change back; Phone B receives original opId/HLC.
    const backToA = await hub.readChangesSinceForPeer('phone-a', 'history', 0);
    expect(backToA.changes).toHaveLength(0);
    const toB = await hub.readChangesSinceForPeer('phone-b', 'history', 0);
    expect(toB.changes).toHaveLength(1);
    expect(toB.changes[0].opId).toBe(fromA.changes[0].opId);

    // Trusted mobile-to-mobile metadata responder serves history and blocks files/assets.
    await hub.upsertDevice({
      deviceId: 'phone-b',
      displayName: 'Phone B',
      pairingState: 'trusted',
      allowedCategories: ['history', 'assets'],
      createdAtMs: clock.now,
    });
    const responder = createMobileP2pMetadataResponder({
      repo: hub,
      getPairKey: async id => (id === 'phone-b' ? pairKeyBH : id === 'phone-a' ? pairKeyAB : null),
      getEnabledCategories: () => ['history', 'assets'],
      getDisplayName: () => 'Phone Hub',
      cryptoProvider,
    });

    const blockedFile = await responder.dispatch({
      method: 'POST',
      path: '/vega-sync/v2/files/download-chunk',
      bodyText: '{}',
    });
    expect(blockedFile.status).toBe(403);

    const health = await responder.dispatch({
      method: 'GET',
      path: '/vega-sync/v2/health',
      bodyText: '',
    });
    expect(health.status).toBe(200);

    // Authenticate Phone B over encrypted hello, confirming 'assets' is stripped.
    const clientNonce = 'cn-m2m-1';
    const hubMeta = await hub.getMeta();
    const helloKey = deriveHelloKey(pairKeyBH, 'phone-b', hubMeta.installationId, clientNonce);
    const helloEnv = await sealJson(
      cryptoProvider,
      helloKey,
      utf8ToBytes(`hello:c2s:phone-b:${clientNonce}`),
      {protocolVersion: 2, peerDeviceId: 'phone-b', categories: ['history', 'assets']},
    );
    const helloRes = await responder.dispatch({
      method: 'POST',
      path: '/vega-sync/v2/session/hello',
      bodyText: JSON.stringify({
        protocolVersion: 2,
        peerDeviceId: 'phone-b',
        clientNonce,
        envelope: helloEnv,
      }),
    });
    expect(helloRes.status).toBe(200);
    const helloBody = JSON.parse(helloRes.bodyText);
    const serverHello = await openJson<{sessionId: string; categories: string[]}>(
      cryptoProvider,
      helloKey,
      utf8ToBytes(`hello:s2c:phone-b:${clientNonce}:${helloBody.serverNonce}`),
      helloBody.envelope,
    );
    expect(serverHello.categories).toEqual(['history']);

    const sessionKey = deriveSessionKey(
      pairKeyBH,
      serverHello.sessionId,
      'phone-b',
      hubMeta.installationId,
      clientNonce,
      helloBody.serverNonce,
    );
    const pullEnv = await sealJson(
      cryptoProvider,
      sessionKey,
      utf8ToBytes(`rpc:c2s:${serverHello.sessionId}:1`),
      {type: 'pullChanges', category: 'history', afterSeq: 0},
    );
    const pullRes = await responder.dispatch({
      method: 'POST',
      path: '/vega-sync/v2/rpc',
      bodyText: JSON.stringify({sessionId: serverHello.sessionId, seq: 1, envelope: pullEnv}),
    });
    expect(pullRes.status).toBe(200);
    const pullBody = JSON.parse(pullRes.bodyText);
    const pullPayload = await openJson<{type: string; page: {changes: Array<{opId: string}>}}>(
      cryptoProvider,
      sessionKey,
      utf8ToBytes(`rpc:s2c:${serverHello.sessionId}:1`),
      pullBody.envelope,
    );
    expect(pullPayload.page.changes).toHaveLength(1);
    expect(pullPayload.page.changes[0].opId).toBe(fromA.changes[0].opId);

    // Replay seq must be rejected with 401.
    const replayRes = await responder.dispatch({
      method: 'POST',
      path: '/vega-sync/v2/rpc',
      bodyText: JSON.stringify({sessionId: serverHello.sessionId, seq: 1, envelope: pullEnv}),
    });
    expect(replayRes.status).toBe(401);

    await phoneA.close();
    await hub.close();
    await phoneB.close();
  });
});
