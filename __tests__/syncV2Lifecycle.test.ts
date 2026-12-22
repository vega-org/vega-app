jest.mock('../src/lib/downloadLocation', () => ({
  getSafEntryName: (uri: string) => uri.split('/').pop() || uri,
  isSafDownloadLocation: () => false,
}));

import {
  bytesToHex,
  createLanTransferEngine,
  createSyncLifecycleController,
  DEFAULT_FILE_TRANSFER_SETTINGS,
  DEFAULT_LAN_SYNC_SETTINGS,
  evaluateTransferPolicy,
  fileC2sAad,
  fileS2cAad,
  filterAutoTransferCandidates,
  formatPauseReason,
  openBinaryFrame,
  sealBinaryFrame,
  sha256,
  SqliteSyncLibraryRepository,
  type AesGcmProvider,
  type DevicePowerState,
  type DownloadPreparedResponse,
  type LanSyncSession,
  type LanSyncSettings,
  type NetworkTransportState,
  type RemoteFileOffer,
  type SqliteDriver,
  type SyncBackgroundScheduler,
  type SyncFileIO,
  type UploadFinalizedResponse,
  type UploadSessionResponse,
} from '../src/lib/sync/v2';

type FsModule = {
  mkdtempSync(prefix: string): string;
  rmSync(path: string, opts?: {recursive?: boolean; force?: boolean}): void;
  existsSync(path: string): boolean;
  mkdirSync(path: string, opts?: {recursive?: boolean}): void;
  statSync(path: string): {size: number; mtimeMs: number; isFile(): boolean};
  readFileSync(path: string): Buffer;
  writeFileSync(path: string, data: Uint8Array): void;
  openSync(path: string, flags: string): number;
  readSync(fd: number, buf: Buffer, offset: number, length: number, pos: number): number;
  writeSync(fd: number, buf: Uint8Array, offset: number, length: number, pos: number): number;
  closeSync(fd: number): void;
  renameSync(oldPath: string, newPath: string): void;
  unlinkSync(path: string): void;
};
type PathModule = {join(...parts: string[]): string};
type OsModule = {tmpdir(): string};
type SqliteModule = {
  DatabaseSync: new (path: string) => {
    exec(sql: string): void;
    prepare(sql: string): {
      all(...params: unknown[]): unknown[];
      get(...params: unknown[]): unknown;
      run(...params: unknown[]): {changes: number | bigint; lastInsertRowid: number | bigint};
    };
    close(): void;
  };
};
type CryptoModule = {
  randomBytes(size: number): Uint8Array;
  createCipheriv(algo: string, key: Uint8Array, iv: Uint8Array): any;
  createDecipheriv(algo: string, key: Uint8Array, iv: Uint8Array): any;
};

const getBuiltin = <T>(name: string): T => {
  const fn = (process as unknown as {getBuiltinModule?: (m: string) => T}).getBuiltinModule;
  if (!fn) throw new Error(`process.getBuiltinModule unavailable for ${name}`);
  return fn(name);
};

const fs = getBuiltin<FsModule>('node:fs');
const path = getBuiltin<PathModule>('node:path');
const os = getBuiltin<OsModule>('node:os');
const nodeSqlite = getBuiltin<SqliteModule>('node:sqlite');
const nodeCrypto = getBuiltin<CryptoModule>('node:crypto');

function createNodeAesGcm(): AesGcmProvider {
  return {
    async randomBytes(n) {
      return new Uint8Array(nodeCrypto.randomBytes(n));
    },
    async encrypt(key, iv, aad, plaintext) {
      const c = nodeCrypto.createCipheriv('aes-256-gcm', key, iv);
      c.setAAD(aad);
      return new Uint8Array(Buffer.concat([c.update(plaintext), c.final(), c.getAuthTag()]));
    },
    async decrypt(key, iv, aad, ct) {
      const d = nodeCrypto.createDecipheriv('aes-256-gcm', key, iv);
      d.setAAD(aad);
      d.setAuthTag(ct.slice(ct.length - 16));
      return new Uint8Array(Buffer.concat([d.update(ct.slice(0, ct.length - 16)), d.final()]));
    },
  };
}

function createMemoryRepo(clockRef: {now: number}) {
  const db = new nodeSqlite.DatabaseSync(':memory:');
  const driver: SqliteDriver = {
    async exec(sql) {
      db.exec(sql);
    },
    async run(sql, params = []) {
      const r = db.prepare(sql).run(...params);
      return {changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid)};
    },
    async getAll<T>(sql: string, params: Array<string | number | null> = []): Promise<T[]> {
      return db.prepare(sql).all(...params) as T[];
    },
    async getFirst<T>(sql: string, params: Array<string | number | null> = []): Promise<T | null> {
      return (db.prepare(sql).get(...params) as T | undefined) ?? null;
    },
    async close() {
      db.close();
    },
  };
  return new SqliteSyncLibraryRepository({openDriver: async () => driver, now: () => clockRef.now});
}

function createDiskFileIO(rootDir: string): SyncFileIO {
  const staging = path.join(rootDir, 'staging');
  const dest = path.join(rootDir, 'downloads');
  fs.mkdirSync(staging, {recursive: true});
  fs.mkdirSync(dest, {recursive: true});
  return {
    async getStagingDir() {
      return staging;
    },
    async statFile(p) {
      if (!fs.existsSync(p)) return {exists: false, size: 0, modifiedMs: 0};
      const st = fs.statSync(p);
      return {exists: st.isFile(), size: st.size, modifiedMs: Math.trunc(st.mtimeMs)};
    },
    async sha256File(p) {
      const buf = fs.readFileSync(p);
      return {sha256: bytesToHex(sha256(buf)), size: buf.length};
    },
    async readChunk(p, offset, length) {
      const fd = fs.openSync(p, 'r');
      try {
        const out = Buffer.alloc(length);
        fs.readSync(fd, out, 0, length, offset);
        return new Uint8Array(out);
      } finally {
        fs.closeSync(fd);
      }
    },
    async writeStagingChunk(p, offset, bytes) {
      const flags = fs.existsSync(p) ? 'r+' : 'w+';
      const fd = fs.openSync(p, flags);
      try {
        fs.writeSync(fd, bytes, 0, bytes.length, offset);
      } finally {
        fs.closeSync(fd);
      }
    },
    async finalizeStagedFile(req) {
      let dir = dest;
      for (const seg of req.relativeDirs) dir = path.join(dir, seg);
      fs.mkdirSync(dir, {recursive: true});
      const out = path.join(dir, req.fileName);
      fs.renameSync(req.stagingPath, out);
      const buf = fs.readFileSync(out);
      return {uri: out, displayFileName: req.fileName, size: buf.length, sha256: bytesToHex(sha256(buf))};
    },
    async deleteStagingFile(p) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    },
    async getAvailableStorageBytes() {
      return 100 * 1024 * 1024;
    },
    isSafDestination() {
      return false;
    },
  };
}

describe('Phase 4 transfer policies and auto-selection filtering', () => {
  const wifi: NetworkTransportState = {connected: true, interfaceKind: 'wifi', isMetered: false, isRoaming: false};
  const meteredWifi: NetworkTransportState = {connected: true, interfaceKind: 'wifi', isMetered: true, isRoaming: false};
  const cellular: NetworkTransportState = {connected: true, interfaceKind: 'cellular', isMetered: true, isRoaming: false};
  const roaming: NetworkTransportState = {connected: true, interfaceKind: 'cellular', isMetered: true, isRoaming: true};
  const offline: NetworkTransportState = {connected: false, interfaceKind: 'none', isMetered: true, isRoaming: false};
  const onBattery: DevicePowerState = {isCharging: false, batteryLevel: 0.5, isPowerSaveMode: false};
  const charging: DevicePowerState = {isCharging: true, batteryLevel: 0.5, isPowerSaveMode: false};
  const saver: DevicePowerState = {isCharging: false, batteryLevel: 0.2, isPowerSaveMode: true};
  const baseCtx = {
    isSubtitle: false,
    incomingBytes: 1000,
    currentManagedBytes: 0,
    availableDiskBytes: 500 * 1024 * 1024,
    isSafDestination: false,
    mode: 'automatic' as const,
  };

  it('enforces all policy pause reasons consistently', () => {
    const auto = {...DEFAULT_FILE_TRANSFER_SETTINGS, selectionMode: 'automatic' as const, minFreeSpaceMb: 0};

    expect(evaluateTransferPolicy({...auto, selectionMode: 'off'}, wifi, charging, baseCtx)).toMatchObject({
      allowed: false,
      pauseReason: 'transfers_disabled',
    });
    expect(evaluateTransferPolicy({...auto, selectionMode: 'manual'}, wifi, charging, baseCtx)).toMatchObject({
      allowed: false,
      pauseReason: 'manual_only',
    });
    expect(evaluateTransferPolicy(auto, offline, charging, baseCtx)).toMatchObject({
      allowed: false,
      pauseReason: 'waiting_network',
    });
    expect(evaluateTransferPolicy(auto, cellular, charging, baseCtx)).toMatchObject({
      allowed: false,
      pauseReason: 'waiting_wifi',
    });
    expect(evaluateTransferPolicy(auto, meteredWifi, charging, baseCtx)).toMatchObject({
      allowed: false,
      pauseReason: 'waiting_unmetered',
    });
    expect(evaluateTransferPolicy({...auto, videoNetwork: 'wifi_and_mobile'}, meteredWifi, charging, baseCtx))
      .toMatchObject({allowed: false, pauseReason: 'waiting_unmetered'});
    expect(evaluateTransferPolicy({...auto, videoNetwork: 'wifi_and_mobile'}, roaming, charging, baseCtx)).toMatchObject({
      allowed: false,
      pauseReason: 'waiting_roaming',
    });
    expect(evaluateTransferPolicy({...auto, requireChargingForAuto: true}, wifi, onBattery, baseCtx)).toMatchObject({
      allowed: false,
      pauseReason: 'waiting_charging',
    });
    expect(evaluateTransferPolicy({...auto, pauseOnBatterySaver: true}, wifi, saver, baseCtx)).toMatchObject({
      allowed: false,
      pauseReason: 'waiting_battery_saver',
    });
    expect(
      evaluateTransferPolicy({...auto, maxStorageBudgetMb: 1}, wifi, charging, {
        ...baseCtx,
        currentManagedBytes: 1024 * 1024 - 100,
        incomingBytes: 200,
      }),
    ).toMatchObject({
      allowed: false,
      pauseReason: 'waiting_storage_budget',
    });
    expect(
      evaluateTransferPolicy(auto, wifi, charging, {
        ...baseCtx,
        incomingBytes: 1000,
        availableDiskBytes: 500,
      }),
    ).toMatchObject({
      allowed: false,
      pauseReason: 'waiting_space',
    });
    expect(formatPauseReason('waiting_charging')).toBe('Waiting for charger');
    expect(formatPauseReason('app_backgrounded')).toBe('Paused in background');
  });

  it('filters auto-transfer candidates by scope and suppression rules', () => {
    const items = [
      {title: 'Ep 1', showName: 'Show A', isSubtitle: false, totalBytes: 100, updatedAtMs: 1000, localStatus: 'available' as const},
      {title: 'Ep 2', showName: 'Show A', isSubtitle: false, totalBytes: 200, updatedAtMs: 5000, localStatus: 'available' as const},
      {title: 'Ep 3', showName: 'Show B', isSubtitle: false, totalBytes: 300, updatedAtMs: 6000, localStatus: 'suppressed' as const},
      {title: 'Ep 4', showName: 'Show B', isSubtitle: false, totalBytes: 400, updatedAtMs: 7000, localStatus: 'available' as const},
      {title: 'Sub', showName: 'Show B', isSubtitle: true, totalBytes: 10, updatedAtMs: 7000, localStatus: 'available' as const},
    ];

    const future = filterAutoTransferCandidates(items, {autoScope: 'future_only', autoEnabledAtMs: 4000});
    expect(future.eligible.map(i => i.title)).toEqual(['Ep 2', 'Ep 4']);
    expect(future.skippedSuppressed).toBe(1);
    expect(future.skippedScope).toBe(1);
    expect(future.totalBytes).toBe(600);

    const selected = filterAutoTransferCandidates(items, {autoScope: 'selected_shows', autoSelectedShows: ['show a']});
    expect(selected.eligible.map(i => i.title)).toEqual(['Ep 1', 'Ep 2']);
    expect(selected.totalBytes).toBe(300);

    const all = filterAutoTransferCandidates(items, {autoScope: 'all_existing'});
    expect(all.eligible.map(i => i.title)).toEqual(['Ep 1', 'Ep 2', 'Ep 4']);
    expect(all.skippedSuppressed).toBe(1);
    expect(all.totalBytes).toBe(700);
  });
});

describe('Phase 4 lifecycle controller, scheduling, and automatic cycles', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vega-sync-lc-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, {recursive: true, force: true});
  });

  function makeSchedulerMock(): SyncBackgroundScheduler & {calls: string[]} {
    const calls: string[] = [];
    return {
      calls,
      async scheduleBackgroundSync(interval, unmetered, charging) {
        calls.push(`schedule:${interval}:${unmetered}:${charging}`);
        return true;
      },
      async scheduleDeferredRetry(delay, unmetered, charging) {
        calls.push(`retry:${delay}:${unmetered}:${charging}`);
        return true;
      },
      async cancelBackgroundSync() {
        calls.push('cancel');
        return true;
      },
    };
  }

  it('reconciles restarted transfers, resumes on foreground, pauses on iOS background and network handoff', async () => {
    const clock = {now: 1_700_000_000_000};
    const repo = createMemoryRepo(clock);
    const fileIo = createDiskFileIO(tempDir);
    const cryptoProvider = createNodeAesGcm();
    const sessionKey = new Uint8Array(nodeCrypto.randomBytes(32));

    await repo.upsertDevice({
      deviceId: 'desk-1',
      displayName: 'Desktop',
      pairingState: 'trusted',
      allowedCategories: ['history', 'assets'],
      createdAtMs: clock.now,
    });

    const data = new Uint8Array(2048);
    for (let i = 0; i < data.length; i += 1) data[i] = (i * 11) % 251;
    const digest = bytesToHex(sha256(data));
    const offer: RemoteFileOffer = {
      mediaKey: 'vid:lc-1',
      assetId: 'lc-1',
      title: 'Episode 1',
      showName: 'Life Show',
      episodeName: 'Episode 1',
      seasonTitle: null,
      mediaType: 'series',
      isSubtitle: false,
      subtitleParentKey: null,
      suggestedFileName: 'ep1.mp4',
      digestSha256: digest,
      totalBytes: data.length,
      variant: null,
      updatedAtMs: clock.now,
    };

    const stalePart = path.join(tempDir, 'staging', 'dl_stale_01.part');
    fs.writeFileSync(stalePart, data.slice(0, 1024));
    await repo.upsertTransfer({
      transferId: 'dl_stale_01',
      peerDeviceId: 'desk-1',
      mediaKey: offer.mediaKey,
      digestSha256: digest,
      direction: 'download',
      destinationUri: null,
      tempUri: stalePart,
      totalBytes: data.length,
      verifiedBytes: 1024,
      state: 'transferring',
      pauseReason: null,
      attempts: 1,
      updatedAtMs: clock.now - 1000,
    });
    await repo.recordVerifiedRange({
      transferId: 'dl_stale_01',
      startByte: 0,
      endByte: 1024,
      chunkSha256: bytesToHex(sha256(data.slice(0, 1024))),
      verifiedAtMs: clock.now - 1000,
    });

    const fetchedOffsets: number[] = [];
    const fakeSession = {
      listAvailableFiles: async () => ({files: [offer], maxChunkBytes: 4096, recommendedChunkBytes: 1024}),
      prepareDownload: async () => ({offer, relatedSubtitles: [], maxChunkBytes: 4096, recommendedChunkBytes: 1024} as DownloadPreparedResponse),
      downloadChunk: async (p: {mediaKey: string; offset: number; length: number}) => {
        fetchedOffsets.push(p.offset);
        const slice = data.slice(p.offset, p.offset + p.length);
        const chunkSha = bytesToHex(sha256(slice));
        const aad = fileS2cAad('s1', 1, p.mediaKey, p.offset, slice.length, chunkSha);
        const frame = await sealBinaryFrame(cryptoProvider, sessionKey, aad, slice);
        const plain = await openBinaryFrame(cryptoProvider, sessionKey, aad, frame);
        return {offset: p.offset, length: slice.length, chunkSha256: chunkSha, bytes: plain};
      },
    } as unknown as LanSyncSession;

    let netState: NetworkTransportState = {connected: true, interfaceKind: 'wifi', isMetered: false, isRoaming: false};
    let powerState: DevicePowerState = {isCharging: true, batteryLevel: 0.9, isPowerSaveMode: false};
    const settings: LanSyncSettings = {
      ...DEFAULT_LAN_SYNC_SETTINGS,
      mode: 'lan_only',
      fileTransfer: {...DEFAULT_FILE_TRANSFER_SETTINGS, selectionMode: 'manual', minFreeSpaceMb: 0},
    };
    const engine = createLanTransferEngine({
      repo,
      openSession: async () => ({session: fakeSession, endpoint: 'https://127.0.0.1:47821'}),
      fileIo,
      getSettings: () => settings,
      getNetworkState: async () => netState,
      getPowerState: async () => powerState,
      registerCompletedDownload: () => undefined,
      chunkSizeBytes: 1024,
      maxChunkRetries: 0,
      now: () => clock.now,
    });

    const iosScheduler = makeSchedulerMock();
    const iosController = createSyncLifecycleController({
      repo,
      getSettings: () => settings,
      runLibrarySync: async () => undefined,
      transferEngine: engine,
      getNetworkState: async () => netState,
      getPowerState: async () => powerState,
      backgroundScheduler: iosScheduler,
      platformOs: 'ios',
      foregroundCooldownMs: 0,
      now: () => clock.now,
    });

    // Foreground boot reconciles stale 'transferring' row and resumes ONLY missing offset 1024.
    const fg = await iosController.onForeground({force: true});
    expect(fg.reconciledCount).toBe(1);
    expect(fg.resumedCount).toBe(1);
    expect(fetchedOffsets).toEqual([1024]);
    expect((await repo.getTransfer('dl_stale_01'))?.state).toBe('completed');
    expect(iosScheduler.calls).toEqual(['cancel']);

    // Network handoff to cellular pauses active video transfer with waiting_wifi.
    await repo.upsertTransfer({
      transferId: 'dl_active_env',
      peerDeviceId: 'desk-ios',
      mediaKey: 'vid:env',
      digestSha256: null,
      direction: 'download',
      destinationUri: null,
      tempUri: null,
      totalBytes: 1024,
      verifiedBytes: 0,
      state: 'transferring',
      pauseReason: null,
      attempts: 1,
      initiationMode: 'manual',
      userIntent: 'active',
      updatedAtMs: clock.now,
    });
    const pauseTransferSpy = jest.spyOn(engine, 'pauseTransfer');
    const pauseSpy = jest.spyOn(engine, 'pauseAllActive');
    netState = {connected: true, interfaceKind: 'cellular', isMetered: true, isRoaming: false};
    await iosController.onEnvironmentChanged(netState, powerState);
    expect(pauseTransferSpy).toHaveBeenCalledWith('dl_active_env', 'waiting_wifi');

    // iOS background pauses active transfers instead of scheduling WorkManager.
    await iosController.onBackground();
    expect(pauseSpy).toHaveBeenCalledWith('app_backgrounded');
  });

  it('runs automatic both-direction cycles, schedules Android WorkManager, and stops on battery/budget rules', async () => {
    const clock = {now: 1_700_000_000_000};
    const repo = createMemoryRepo(clock);
    const fileIo = createDiskFileIO(tempDir);
    const cryptoProvider = createNodeAesGcm();
    const sessionKey = new Uint8Array(nodeCrypto.randomBytes(32));

    await repo.upsertDevice({
      deviceId: 'desk-auto',
      displayName: 'Desktop Auto',
      pairingState: 'trusted',
      allowedCategories: ['history', 'assets'],
      createdAtMs: clock.now,
    });

    // Remote file to auto-download + suppressed remote file to skip.
    const remoteBytes = new Uint8Array(1024).fill(3);
    const remoteSha = bytesToHex(sha256(remoteBytes));
    const remoteOffer: RemoteFileOffer = {
      mediaKey: 'vid:remote-new',
      assetId: 'r-new',
      title: 'New Remote',
      showName: 'Auto Show',
      episodeName: 'Ep 2',
      seasonTitle: null,
      mediaType: 'series',
      isSubtitle: false,
      subtitleParentKey: null,
      suggestedFileName: 'ep2.mp4',
      digestSha256: remoteSha,
      totalBytes: remoteBytes.length,
      variant: null,
      updatedAtMs: clock.now + 100,
    };
    const suppressedBytes = new Uint8Array(1024).fill(9);
    const suppressedOffer: RemoteFileOffer = {
      ...remoteOffer,
      mediaKey: 'vid:remote-suppressed',
      assetId: 'r-sup',
      title: 'Suppressed Remote',
      suggestedFileName: 'ep-suppressed.mp4',
      digestSha256: bytesToHex(sha256(suppressedBytes)),
    };
    await repo.removeLocalFile(suppressedOffer.mediaKey);

    // Local file to auto-upload.
    const localPath = path.join(tempDir, 'downloads', 'local-auto.mp4');
    const localBytes = new Uint8Array(1024).fill(5);
    const localSha = bytesToHex(sha256(localBytes));
    fs.writeFileSync(localPath, localBytes);
    await repo.upsertAsset({
      mediaKey: 'vid:local-new',
      assetId: 'l-new',
      title: 'Local Auto',
      mediaType: 'movie',
      isSubtitle: false,
      suggestedFileName: 'local-auto.mp4',
      digestSha256: localSha,
      totalBytes: localBytes.length,
      completedAtMs: clock.now + 100,
      updatedAtMs: clock.now + 100,
    });
    await repo.upsertLocalFile({
      mediaKey: 'vid:local-new',
      localUri: localPath,
      displayFileName: 'local-auto.mp4',
      availability: 'available',
      suppressedAutoDownload: false,
      verifiedAtMs: clock.now + 100,
      updatedAtMs: clock.now + 100,
    });

    const fakeSession = {
      listAvailableFiles: async () => ({
        files: [remoteOffer, suppressedOffer],
        maxChunkBytes: 4096,
        recommendedChunkBytes: 1024,
      }),
      prepareDownload: async () => ({
        offer: remoteOffer,
        relatedSubtitles: [],
        maxChunkBytes: 4096,
        recommendedChunkBytes: 1024,
      }),
      downloadChunk: async (p: {mediaKey: string; offset: number; length: number}) => {
        const chunkSha = bytesToHex(sha256(remoteBytes));
        const aad = fileS2cAad('s1', 1, p.mediaKey, p.offset, p.length, chunkSha);
        const frame = await sealBinaryFrame(cryptoProvider, sessionKey, aad, remoteBytes);
        const bytes = await openBinaryFrame(cryptoProvider, sessionKey, aad, frame);
        return {offset: p.offset, length: p.length, chunkSha256: chunkSha, bytes};
      },
      initUpload: async (p: any): Promise<UploadSessionResponse> => ({
        transferId: p.transferId || 'up_auto_001',
        status: 'transferring',
        alreadyPresent: false,
        verifiedRanges: [],
        verifiedBytes: 0,
        maxChunkBytes: 4096,
      }),
      uploadChunk: async (p: {transferId: string; offset: number; chunkBytes: Uint8Array; chunkSha256?: string}) => {
        const aad = fileC2sAad('s1', 1, p.transferId, p.offset, p.chunkBytes.length, p.chunkSha256!);
        const frame = await sealBinaryFrame(cryptoProvider, sessionKey, aad, p.chunkBytes);
        await openBinaryFrame(cryptoProvider, sessionKey, aad, frame);
        return {transferId: p.transferId, offset: p.offset, length: p.chunkBytes.length, verifiedBytes: p.chunkBytes.length};
      },
      finalizeUpload: async (tid: string): Promise<UploadFinalizedResponse> => ({
        transferId: tid,
        mediaKey: 'vid:local-new',
        digestSha256: localSha,
        totalBytes: localBytes.length,
        displayFileName: 'local-auto.mp4',
      }),
    } as unknown as LanSyncSession;

    let powerState: DevicePowerState = {isCharging: false, batteryLevel: 0.4, isPowerSaveMode: false};
    const settings: LanSyncSettings = {
      ...DEFAULT_LAN_SYNC_SETTINGS,
      mode: 'lan_only',
      fileTransfer: {
        ...DEFAULT_FILE_TRANSFER_SETTINGS,
        selectionMode: 'automatic',
        autoDirection: 'both',
        autoScope: 'future_only',
        autoEnabledAtMs: clock.now,
        requireChargingForAuto: true,
        minFreeSpaceMb: 0,
        backgroundSyncEnabled: true,
        backgroundIntervalMinutes: 30,
      },
    };
    const engine = createLanTransferEngine({
      repo,
      openSession: async () => ({session: fakeSession, endpoint: 'https://127.0.0.1:47821'}),
      fileIo,
      getSettings: () => settings,
      getNetworkState: async () => ({connected: true, interfaceKind: 'wifi', isMetered: false, isRoaming: false}),
      getPowerState: async () => powerState,
      registerCompletedDownload: () => undefined,
      chunkSizeBytes: 1024,
      maxChunkRetries: 0,
      now: () => clock.now,
    });
    const androidScheduler = makeSchedulerMock();
    const controller = createSyncLifecycleController({
      repo,
      getSettings: () => settings,
      runLibrarySync: async () => undefined,
      transferEngine: engine,
      getNetworkState: async () => ({connected: true, interfaceKind: 'wifi', isMetered: false, isRoaming: false}),
      getPowerState: async () => powerState,
      backgroundScheduler: androidScheduler,
      platformOs: 'android',
      isTV: false,
      now: () => clock.now,
    });

    // While unplugged with requireChargingForAuto=true, automatic transfer pauses and schedules retry.
    const blocked = await controller.runBackgroundSyncCycle();
    expect(blocked.autoReports[0].pausedReason).toBe('waiting_charging');
    expect(blocked.autoReports[0].skippedSuppressed).toBe(1);
    expect(androidScheduler.calls).toContain('retry:300:true:true');

    const stillUnplugged = await controller.runBackgroundSyncCycle();
    expect(stillUnplugged.resumedCount).toBe(0);
    expect(stillUnplugged.autoReports[0].pausedReason).toBe('waiting_charging');

    const pending = await repo.findActiveTransfer('desk-auto', remoteOffer.mediaKey, 'download');
    if (!pending) throw new Error('Expected a pending download while unplugged');
    await engine.pauseTransfer(pending.transferId);
    powerState = {isCharging: true, batteryLevel: 0.4, isPowerSaveMode: false};
    const autoAttempt = await engine.downloadFromPeer('desk-auto', remoteOffer.mediaKey, {mode: 'automatic'});
    expect(autoAttempt.transfer).toMatchObject({state: 'paused', pauseReason: 'user_paused'});
    // A non-user pause must not overwrite user_paused intent; clear intent explicitly to resume.
    await engine.pauseTransfer(pending.transferId, 'waiting_charging');
    expect((await repo.getTransfer(pending.transferId))?.userIntent).toBe('user_paused');
    await repo.upsertTransfer({
      ...pending,
      state: 'paused',
      pauseReason: 'waiting_charging',
      userIntent: 'active',
      updatedAtMs: clock.now,
    });

    // Once plugged in, the paused remote download resumes to completion and the local file uploads.
    const ok = await controller.runBackgroundSyncCycle();
    expect(ok.resumedCount).toBe(1);
    expect(ok.autoReports[0].downloaded).toBe(0);
    expect(ok.autoReports[0].skippedSuppressed).toBe(1);
    expect(ok.autoReports[0].uploaded).toBe(1);
    expect((await repo.getAssetWithLocalFile('vid:remote-new'))?.localFile?.availability).toBe('available');

    expect(await controller.syncBackgroundSchedule()).toBe(true);
    expect(androidScheduler.calls).toContain('schedule:30:true:true');
  });

  it('skips automatic cycles and background triggers on TV devices', async () => {
    const clock = {now: 1_700_000_000_000};
    const repo = createMemoryRepo(clock);
    await repo.upsertDevice({
      deviceId: 'desk-tv',
      displayName: 'Desktop',
      pairingState: 'trusted',
      allowedCategories: ['history', 'assets'],
      createdAtMs: clock.now,
    });
    const runLibrarySync = jest.fn(async () => undefined);
    const runAutomaticTransferCycle = jest.fn(async () => ({
      downloaded: 0,
      uploaded: 0,
      skippedSuppressed: 0,
      skippedScope: 0,
      pausedReason: null,
      errors: [],
    }));
    const scheduler = makeSchedulerMock();
    const tvController = createSyncLifecycleController({
      repo,
      getSettings: () => ({
        ...DEFAULT_LAN_SYNC_SETTINGS,
        mode: 'lan_only',
        fileTransfer: {
          ...DEFAULT_FILE_TRANSFER_SETTINGS,
          selectionMode: 'automatic',
          backgroundSyncEnabled: true,
        },
      }),
      runLibrarySync,
      transferEngine: {
        listRemoteFiles: async () => [],
        listEligibleAutoDownloads: async () => [],
        downloadFromPeer: jest.fn(),
        uploadToPeer: jest.fn(),
        pauseTransfer: async () => undefined,
        pauseAllActive: async () => 0,
        resumeTransfer: jest.fn(),
        cancelTransfer: async () => undefined,
        runAutomaticTransferCycle,
      },
      getNetworkState: async () => ({connected: true, interfaceKind: 'wifi', isMetered: false, isRoaming: false}),
      getPowerState: async () => ({isCharging: true, batteryLevel: 1, isPowerSaveMode: false}),
      backgroundScheduler: scheduler,
      platformOs: 'android',
      isTV: true,
      now: () => clock.now,
    });

    await tvController.onForeground();
    const bg = await tvController.runBackgroundSyncCycle();
    expect(bg.autoReports).toEqual([]);
    expect(runLibrarySync).not.toHaveBeenCalled();
    expect(runAutomaticTransferCycle).not.toHaveBeenCalled();
    await tvController.syncBackgroundSchedule();
    expect(scheduler.calls).toContain('cancel');
    expect(scheduler.calls.some(c => c.startsWith('schedule:'))).toBe(false);
  });
});
