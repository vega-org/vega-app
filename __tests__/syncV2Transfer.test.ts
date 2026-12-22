jest.mock('../src/lib/downloadLocation', () => ({
  getSafEntryName: (uri: string) => uri.split('/').pop() || uri,
  isSafDownloadLocation: () => false,
}));

import {
  bytesToHex,
  computeMissingChunks,
  createLanTransferEngine,
  DEFAULT_LAN_SYNC_SETTINGS,
  evaluateTransferNetworkPolicy,
  fileC2sAad,
  fileS2cAad,
  openBinaryFrame,
  sealBinaryFrame,
  sha256,
  Sha256Hasher,
  SqliteSyncLibraryRepository,
  type AesGcmProvider,
  type CompletedDownloadRegistration,
  type DownloadPreparedResponse,
  type LanSyncSession,
  type LanSyncSettings,
  type NetworkTransportState,
  type RemoteFileOffer,
  type SqliteDriver,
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
      const a = c.update(plaintext);
      const b = c.final();
      const t = c.getAuthTag();
      return new Uint8Array(Buffer.concat([a, b, t]));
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

function createDiskFileIO(
  rootDir: string,
  availRef: {bytes: number | null},
): SyncFileIO {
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
      let targetDir = dest;
      for (const seg of req.relativeDirs) {
        targetDir = path.join(targetDir, seg);
      }
      fs.mkdirSync(targetDir, {recursive: true});
      const finalPath = path.join(targetDir, req.fileName);
      fs.renameSync(req.stagingPath, finalPath);
      const buf = fs.readFileSync(finalPath);
      return {uri: finalPath, displayFileName: req.fileName, size: buf.length, sha256: bytesToHex(sha256(buf))};
    },
    async deleteStagingFile(p) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    },
    async getAvailableStorageBytes() {
      return availRef.bytes;
    },
    isSafDestination() {
      return false;
    },
  };
}

describe('Phase 3 transfer policy, chunk math, and streaming SHA-256', () => {
  it('computes missing chunks across gaps and offsets past 4 GiB', () => {
    const fiveGiB = 5 * 1024 * 1024 * 1024;
    const chunks = computeMissingChunks(
      100,
      [
        {startByte: 20, endByte: 40},
        {startByte: 35, endByte: 55},
        {startByte: 80, endByte: 95},
      ],
      30,
    );
    expect(chunks).toEqual([
      {start: 0, length: 20},
      {start: 55, length: 25},
      {start: 95, length: 5},
    ]);

    const largeTail = computeMissingChunks(
      fiveGiB + 150,
      [{startByte: 0, endByte: fiveGiB}],
      100,
    );
    expect(largeTail).toEqual([
      {start: fiveGiB, length: 100},
      {start: fiveGiB + 100, length: 50},
    ]);
  });

  it('enforces independent video, subtitle, metered, and roaming policies', () => {
    const wifi: NetworkTransportState = {connected: true, interfaceKind: 'wifi', isMetered: false, isRoaming: false};
    const meteredWifi: NetworkTransportState = {connected: true, interfaceKind: 'wifi', isMetered: true, isRoaming: false};
    const cellular: NetworkTransportState = {connected: true, interfaceKind: 'cellular', isMetered: true, isRoaming: false};
    const roaming: NetworkTransportState = {connected: true, interfaceKind: 'cellular', isMetered: true, isRoaming: true};

    expect(evaluateTransferNetworkPolicy(null, wifi, false)).toEqual({allowed: true, usageInterfaceKind: 'lan'});
    expect(evaluateTransferNetworkPolicy(null, meteredWifi, false)).toEqual({
      allowed: false,
      pauseReason: 'waiting_unmetered',
      message: expect.any(String),
    });
    expect(
      evaluateTransferNetworkPolicy(
        {videoNetwork: 'wifi_only', subtitleNetwork: 'wifi_and_mobile'},
        cellular,
        false,
      ).allowed,
    ).toBe(false);
    expect(
      evaluateTransferNetworkPolicy(
        {videoNetwork: 'wifi_only', subtitleNetwork: 'wifi_and_mobile'},
        cellular,
        true,
      ),
    ).toEqual({
      allowed: false,
      pauseReason: 'waiting_wifi',
      message: expect.any(String),
    });
    expect(
      evaluateTransferNetworkPolicy({videoNetwork: 'wifi_and_mobile', allowRoaming: false}, roaming, false),
    ).toEqual({
      allowed: false,
      pauseReason: 'waiting_roaming',
      message: expect.any(String),
    });
  });

  it('matches one-shot SHA-256 across multi-chunk updates', () => {
    const data = new Uint8Array(70_000);
    for (let i = 0; i < data.length; i += 1) data[i] = (i * 13 + 7) % 256;
    const h = new Sha256Hasher();
    for (let i = 0; i < data.length; i += 777) {
      h.update(data.subarray(i, Math.min(data.length, i + 777)));
    }
    expect(h.digestHex()).toBe(bytesToHex(sha256(data)));
  });
});

describe('Phase 3 resumable transfer engine end-to-end', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vega-sync-xfer-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, {recursive: true, force: true});
  });

  it('resumes interrupted download, skips verified chunks, pairs subtitle, and honors suppression', async () => {
    const clock = {now: 1_700_000_000_000};
    const repo = createMemoryRepo(clock);
    const cryptoProvider = createNodeAesGcm();
    const sessionKey = new Uint8Array(nodeCrypto.randomBytes(32));
    const availRef = {bytes: 10 * 1024 * 1024 as number | null};
    const fileIo = createDiskFileIO(tempDir, availRef);

    const videoData = new Uint8Array(1024 * 3 + 200);
    for (let i = 0; i < videoData.length; i += 1) videoData[i] = (i * 37) % 251;
    const videoSha = bytesToHex(sha256(videoData));
    const subData = new TextEncoder().encode('1\n00:00:00,000 --> 00:00:02,000\nHi\n');
    const subSha = bytesToHex(sha256(subData));

    const videoOffer: RemoteFileOffer = {
      mediaKey: 'vid:show-1',
      assetId: 'show-1',
      title: 'Pilot',
      showName: 'My Show',
      episodeName: 'Pilot',
      seasonTitle: 'Season 1',
      mediaType: 'series',
      isSubtitle: false,
      subtitleParentKey: null,
      suggestedFileName: 'Pilot.mp4',
      digestSha256: videoSha,
      totalBytes: videoData.length,
      variant: null,
      updatedAtMs: clock.now,
    };
    const subOffer: RemoteFileOffer = {
      mediaKey: 'sub:show-1',
      assetId: 'show-1_subtitle_en',
      title: 'English',
      showName: 'My Show',
      episodeName: 'Pilot',
      seasonTitle: 'Season 1',
      mediaType: 'series',
      isSubtitle: true,
      subtitleParentKey: 'vid:show-1',
      suggestedFileName: 'Pilot.en.srt',
      digestSha256: subSha,
      totalBytes: subData.length,
      variant: null,
      updatedAtMs: clock.now,
    };

    let failOnceAtOffset = 2048;
    const fetchedOffsets: number[] = [];
    let corruptNext = false;

    const fakeSession = {
      listAvailableFiles: async () => ({
        files: [videoOffer, subOffer],
        maxChunkBytes: 4096,
        recommendedChunkBytes: 1024,
      }),
      prepareDownload: async (mk: string): Promise<DownloadPreparedResponse> => ({
        offer: mk === videoOffer.mediaKey ? videoOffer : subOffer,
        relatedSubtitles: mk === videoOffer.mediaKey ? [subOffer] : [],
        maxChunkBytes: 4096,
        recommendedChunkBytes: 1024,
      }),
      downloadChunk: async (p: {mediaKey: string; offset: number; length: number}) => {
        if (p.mediaKey === videoOffer.mediaKey && p.offset === failOnceAtOffset) {
          failOnceAtOffset = -1;
          throw new Error('simulated network drop');
        }
        const src = p.mediaKey === subOffer.mediaKey ? subData : videoData;
        const slice = src.slice(p.offset, p.offset + p.length);
        if (p.mediaKey === videoOffer.mediaKey) fetchedOffsets.push(p.offset);
        const chunkSha = bytesToHex(sha256(slice));
        const aad = fileS2cAad('s1', 1, p.mediaKey, p.offset, slice.length, chunkSha);
        const frame = await sealBinaryFrame(cryptoProvider, sessionKey, aad, slice);
        const opened = await openBinaryFrame(cryptoProvider, sessionKey, aad, frame);
        if (corruptNext) {
          opened[0] ^= 0xff;
        }
        return {offset: p.offset, length: slice.length, chunkSha256: chunkSha, bytes: opened};
      },
    } as unknown as LanSyncSession;

    const registered: CompletedDownloadRegistration[] = [];
    const settings: LanSyncSettings = {
      ...DEFAULT_LAN_SYNC_SETTINGS,
      mode: 'lan_only',
      fileTransfer: {
        ...DEFAULT_LAN_SYNC_SETTINGS.fileTransfer!,
        minFreeSpaceMb: 0,
      },
    };
    const makeEngine = () =>
      createLanTransferEngine({
        repo,
        openSession: async () => ({session: fakeSession, endpoint: 'https://127.0.0.1:47821'}),
        fileIo,
        getSettings: () => settings,
        getNetworkState: async () => ({connected: true, interfaceKind: 'wifi', isMetered: false, isRoaming: false}),
        registerCompletedDownload: item => {
          registered.push(item);
        },
        chunkSizeBytes: 1024,
        maxChunkRetries: 0,
        now: () => clock.now,
      });

    // Insufficient space pauses cleanly without false completion.
    availRef.bytes = 100;
    const pausedSpace = await makeEngine().downloadFromPeer('desk-1', videoOffer.mediaKey);
    expect(pausedSpace.transfer.state).toBe('paused');
    expect(pausedSpace.transfer.pauseReason).toBe('waiting_space');

    availRef.bytes = 10 * 1024 * 1024;
    const writeFailure = jest.spyOn(fileIo, 'writeStagingChunk').mockRejectedValueOnce(new Error('ENOSPC'));
    const fullDuringWrite = await makeEngine().downloadFromPeer('desk-1', videoOffer.mediaKey);
    writeFailure.mockRestore();
    expect(fullDuringWrite.transfer).toMatchObject({
      state: 'paused', pauseReason: 'waiting_space', verifiedBytes: 0,
    });
    expect(registered).toHaveLength(0);
    fetchedOffsets.length = 0;

    // First successful writes are at 0 and 1024, then the connection drops at 2048.
    await expect(makeEngine().downloadFromPeer('desk-1', videoOffer.mediaKey)).rejects.toThrow(
      'simulated network drop',
    );
    expect(fetchedOffsets).toEqual([0, 1024]);

    // Fresh engine instance (simulating app restart) resumes ONLY missing offsets 2048 and 3072.
    fetchedOffsets.length = 0;
    const completed = await makeEngine().downloadFromPeer('desk-1', videoOffer.mediaKey);
    expect(completed.transfer.state).toBe('completed');
    expect(completed.subtitlesTransferred).toBe(1);
    expect(fetchedOffsets).toEqual([2048, 3072]);
    expect(registered).toHaveLength(2);
    expect(bytesToHex(sha256(fs.readFileSync(completed.localUri!)))).toBe(videoSha);

    const prepare = fakeSession.prepareDownload;
    const alias = {...videoOffer, mediaKey: 'vid:alias', assetId: 'alias'};
    fakeSession.prepareDownload = async () => ({
      offer: alias, relatedSubtitles: [], maxChunkBytes: 4096, recommendedChunkBytes: 1024,
    });
    const duplicate = await makeEngine().downloadFromPeer('desk-1', alias.mediaKey);
    expect(duplicate.deduplicated).toBe(true);
    expect(registered[registered.length - 1]?.mediaKey).toBe(alias.mediaKey);
    expect((await repo.getAssetWithLocalFile!(alias.mediaKey))?.localFile?.localUri).toBe(completed.localUri);
    fakeSession.prepareDownload = prepare;
    fs.writeFileSync(completed.localUri!, Buffer.alloc(videoData.length, 42));
    expect((await makeEngine().listRemoteFiles('desk-1'))[0].localStatus).toBe('available');
    const repaired = await makeEngine().downloadFromPeer('desk-1', videoOffer.mediaKey);
    expect(repaired.deduplicated).toBe(false);
    expect(bytesToHex(sha256(fs.readFileSync(repaired.localUri!)))).toBe(videoSha);

    // Deleting local copy suppresses auto-download, while manual listing shows 'suppressed'.
    await repo.removeLocalFile(videoOffer.mediaKey);
    const autoEligible = await makeEngine().listEligibleAutoDownloads('desk-1');
    expect(autoEligible).toHaveLength(0);
    const listing = await makeEngine().listRemoteFiles('desk-1');
    expect(listing.find(f => f.mediaKey === videoOffer.mediaKey)?.localStatus).toBe('suppressed');

    // Corrupted final file fails cleanly without creating a completed entry.
    corruptNext = true;
    const corruptOffer: RemoteFileOffer = {...videoOffer, mediaKey: 'vid:corrupt', digestSha256: 'e'.repeat(64)};
    (fakeSession as any).prepareDownload = async () => ({
      offer: corruptOffer,
      relatedSubtitles: [],
      maxChunkBytes: 4096,
      recommendedChunkBytes: 1024,
    });
    await expect(makeEngine().downloadFromPeer('desk-1', corruptOffer.mediaKey)).rejects.toThrow(
      'SHA-256 verification failed',
    );

    corruptNext = false;
    const cancelledOffer = {...videoOffer, mediaKey: 'vid:cancel-during-hash', digestSha256: 'd'.repeat(64)};
    fakeSession.prepareDownload = async () => ({
      offer: cancelledOffer, relatedSubtitles: [], maxChunkBytes: 4096, recommendedChunkBytes: 1024,
    });
    const cancellingEngine = makeEngine();
    const hashStaging = jest.spyOn(fileIo, 'sha256File').mockImplementationOnce(async () => {
      const active = await repo.findActiveTransfer('desk-1', cancelledOffer.mediaKey, 'download');
      if (!active) throw new Error('Expected a download in verification');
      await cancellingEngine.cancelTransfer(active.transferId);
      return {sha256: cancelledOffer.digestSha256, size: videoData.length};
    });
    const finalize = jest.spyOn(fileIo, 'finalizeStagedFile');
    const cancelled = await cancellingEngine.downloadFromPeer('desk-1', cancelledOffer.mediaKey);
    expect(cancelled.transfer.state).toBe('cancelled');
    expect(finalize).not.toHaveBeenCalled();
    expect(await repo.getAssetWithLocalFile(cancelledOffer.mediaKey)).toBeNull();
    hashStaging.mockRestore();
    finalize.mockRestore();
  });

  it('resumes interrupted upload, deduplicates, and cancel cleans only staging .part', async () => {
    const clock = {now: 1_700_000_000_000};
    const repo = createMemoryRepo(clock);
    const cryptoProvider = createNodeAesGcm();
    const sessionKey = new Uint8Array(nodeCrypto.randomBytes(32));
    const fileIo = createDiskFileIO(tempDir, {bytes: 10 * 1024 * 1024});

    const localFile = path.join(tempDir, 'downloads', 'local.mp4');
    const data = new Uint8Array(2500);
    for (let i = 0; i < data.length; i += 1) data[i] = (i * 19 + 1) % 256;
    fs.writeFileSync(localFile, data);
    const digest = bytesToHex(sha256(data));

    await repo.upsertAsset({
      mediaKey: 'vid:up-local',
      assetId: 'up-local',
      sourceLink: 'https://cdn.invalid/video?token=PRIVATE',
      infoUrl: 'content://docs/PRIVATE',
      skipJson: JSON.stringify([{start: 1, end: 4, nested: '/storage/PRIVATE'}]),
      title: 'Local Movie',
      mediaType: 'movie',
      isSubtitle: false,
      suggestedFileName: 'local.mp4',
      totalBytes: data.length,
      completedAtMs: clock.now,
      updatedAtMs: clock.now,
    });
    await repo.upsertLocalFile({
      mediaKey: 'vid:up-local',
      localUri: localFile,
      displayFileName: 'local.mp4',
      availability: 'available',
      suppressedAutoDownload: false,
      verifiedAtMs: null,
      updatedAtMs: clock.now,
    });

    const serverRanges = new Map<string, Array<{startByte: number; endByte: number}>>();
    const sentOffsets: number[] = [];
    let serverCompletedDigest: string | null = null;
    let dropOnce = true;

    const fakeSession = {
      initUpload: async (p: any): Promise<UploadSessionResponse> => {
        expect(JSON.stringify(p)).not.toContain('PRIVATE');
        if (serverCompletedDigest === p.digestSha256) {
          return {
            transferId: p.transferId || 'up_dedup_01',
            status: 'completed',
            alreadyPresent: true,
            verifiedRanges: [{startByte: 0, endByte: p.totalBytes}],
            verifiedBytes: p.totalBytes,
            maxChunkBytes: 4096,
          };
        }
        const tid = p.transferId || 'up_sess_0001';
        const ranges = serverRanges.get(tid) || [];
        return {
          transferId: tid,
          status: 'transferring',
          alreadyPresent: false,
          verifiedRanges: ranges,
          verifiedBytes: ranges.reduce((s, r) => s + (r.endByte - r.startByte), 0),
          maxChunkBytes: 4096,
        };
      },
      uploadChunk: async (p: {transferId: string; offset: number; chunkBytes: Uint8Array; chunkSha256?: string}) => {
        if (dropOnce && p.offset === 1024) {
          dropOnce = false;
          throw new Error('upload dropped');
        }
        const aad = fileC2sAad('s1', 1, p.transferId, p.offset, p.chunkBytes.length, p.chunkSha256!);
        const frame = await sealBinaryFrame(cryptoProvider, sessionKey, aad, p.chunkBytes);
        await openBinaryFrame(cryptoProvider, sessionKey, aad, frame);
        sentOffsets.push(p.offset);
        const list = serverRanges.get(p.transferId) || [];
        list.push({startByte: p.offset, endByte: p.offset + p.chunkBytes.length});
        serverRanges.set(p.transferId, list);
        return {
          transferId: p.transferId,
          offset: p.offset,
          length: p.chunkBytes.length,
          verifiedBytes: list.reduce((s, r) => s + (r.endByte - r.startByte), 0),
        };
      },
      finalizeUpload: async (tid: string): Promise<UploadFinalizedResponse> => {
        serverCompletedDigest = digest;
        return {
          transferId: tid,
          mediaKey: 'vid:up-local',
          digestSha256: digest,
          totalBytes: data.length,
          displayFileName: 'local.mp4',
        };
      },
      cancelUpload: async (tid: string) => {
        serverRanges.delete(tid);
      },
    } as unknown as LanSyncSession;

    const engine = createLanTransferEngine({
      repo,
      openSession: async () => ({session: fakeSession, endpoint: 'https://127.0.0.1:47821'}),
      fileIo,
      getSettings: () => ({...DEFAULT_LAN_SYNC_SETTINGS, mode: 'lan_only'}),
      getNetworkState: async () => ({connected: true, interfaceKind: 'wifi', isMetered: false, isRoaming: false}),
      registerCompletedDownload: () => undefined,
      chunkSizeBytes: 1024,
      maxChunkRetries: 0,
      now: () => clock.now,
    });

    await expect(engine.uploadToPeer('desk-1', 'vid:up-local')).rejects.toThrow('upload dropped');
    expect(sentOffsets).toEqual([0]);

    sentOffsets.length = 0;
    const done = await engine.uploadToPeer('desk-1', 'vid:up-local');
    expect(done.transfer.state).toBe('completed');
    expect(done.deduplicated).toBe(false);
    expect(sentOffsets).toEqual([1024, 2048]);

    // Second upload deduplicates immediately.
    const dup = await engine.uploadToPeer('desk-1', 'vid:up-local');
    expect(dup.deduplicated).toBe(true);
    expect(dup.transfer.state).toBe('completed');

    // Cancel removes only staging .part and leaves the completed local file intact.
    const partPath = path.join(tempDir, 'staging', 'dl_cancel_01.part');
    fs.writeFileSync(partPath, new Uint8Array([1, 2, 3]));
    await repo.upsertTransfer({
      transferId: 'dl_cancel_01',
      peerDeviceId: 'desk-1',
      mediaKey: 'vid:cancel',
      digestSha256: digest,
      direction: 'download',
      destinationUri: null,
      tempUri: partPath,
      totalBytes: 100,
      verifiedBytes: 3,
      state: 'paused',
      pauseReason: 'user_paused',
      attempts: 1,
      updatedAtMs: clock.now,
    });
    await engine.cancelTransfer('dl_cancel_01');
    expect(fs.existsSync(partPath)).toBe(false);
    expect(fs.existsSync(localFile)).toBe(true);
    expect(await repo.getTransfer('dl_cancel_01')).toMatchObject({
      state: 'cancelled',
      userIntent: 'user_cancelled',
      tempUri: null,
      verifiedBytes: 0,
    });
  });

  it('recovers finalizing receipts, cancels peer transfers, enforces metered Wi-Fi, skips peer-present uploads, and reports failed subtitles', async () => {
    const clock = {now: 1_700_000_000_000};
    const repo = createMemoryRepo(clock);
    const fileIo = createDiskFileIO(tempDir, {bytes: 10 * 1024 * 1024});
    const registered: CompletedDownloadRegistration[] = [];

    // 1. reconcileFinalizingTransfers registers verified receipt on restart.
    const finalizedPath = path.join(tempDir, 'downloads', 'recovered.mp4');
    const recoveredBytes = new Uint8Array(64).fill(9);
    fs.writeFileSync(finalizedPath, recoveredBytes);
    const recoveredSha = bytesToHex(sha256(recoveredBytes));
    const recoveredOffer: RemoteFileOffer = {
      mediaKey: 'vid:rec',
      assetId: 'rec',
      title: 'Recovered',
      showName: 'Rec Show',
      episodeName: 'Ep 1',
      seasonTitle: null,
      mediaType: 'series',
      isSubtitle: false,
      subtitleParentKey: null,
      suggestedFileName: 'recovered.mp4',
      digestSha256: recoveredSha,
      totalBytes: recoveredBytes.length,
      variant: null,
      updatedAtMs: clock.now,
    };
    await repo.upsertTransfer({
      transferId: 'dl_fin_01',
      peerDeviceId: 'desk-1',
      mediaKey: 'vid:rec',
      digestSha256: recoveredSha,
      direction: 'download',
      destinationUri: finalizedPath,
      tempUri: null,
      totalBytes: recoveredBytes.length,
      verifiedBytes: recoveredBytes.length,
      state: 'finalizing',
      pauseReason: null,
      attempts: 1,
      receiptJson: JSON.stringify({
        offer: recoveredOffer,
        localUri: finalizedPath,
        displayFileName: 'recovered.mp4',
        totalBytes: recoveredBytes.length,
        digestSha256: recoveredSha,
      }),
      updatedAtMs: clock.now,
    });

    // 2. Active peer transfer gets cancelled and .part deleted on cancelAllForPeer.
    const stalePart = path.join(tempDir, 'staging', 'dl_peer_01.part');
    fs.writeFileSync(stalePart, new Uint8Array([1, 2, 3, 4]));
    await repo.upsertTransfer({
      transferId: 'dl_peer_01',
      peerDeviceId: 'desk-unpair',
      mediaKey: 'vid:unpair',
      digestSha256: recoveredSha,
      direction: 'download',
      destinationUri: null,
      tempUri: stalePart,
      totalBytes: 100,
      verifiedBytes: 4,
      state: 'paused',
      pauseReason: 'waiting_wifi',
      attempts: 1,
      updatedAtMs: clock.now,
    });

    // 3. Local asset already present on peer is skipped in to_desktop automatic cycle.
    await repo.upsertAsset({
      mediaKey: 'vid:present',
      assetId: 'present',
      title: 'Already Present',
      mediaType: 'movie',
      isSubtitle: false,
      suggestedFileName: 'present.mp4',
      digestSha256: recoveredSha,
      totalBytes: recoveredBytes.length,
      completedAtMs: clock.now + 100,
      updatedAtMs: clock.now + 100,
    });
    await repo.upsertLocalFile({
      mediaKey: 'vid:present',
      localUri: finalizedPath,
      displayFileName: 'present.mp4',
      availability: 'available',
      suppressedAutoDownload: false,
      verifiedAtMs: clock.now + 100,
      updatedAtMs: clock.now + 100,
    });

    let initUploadCalled = 0;
    const fakeSession = {
      listAvailableFiles: async () => ({
        files: [{...recoveredOffer, mediaKey: 'vid:present', assetId: 'present'}],
        maxChunkBytes: 4096,
        recommendedChunkBytes: 1024,
      }),
      prepareDownload: async () => ({
        offer: recoveredOffer,
        relatedSubtitles: [],
        missingSubtitles: ['sub:missing-on-peer'],
        maxChunkBytes: 4096,
        recommendedChunkBytes: 1024,
      }),
      initUpload: async () => {
        initUploadCalled += 1;
        throw new Error('should not upload peer-present file');
      },
    } as unknown as LanSyncSession;

    let network: NetworkTransportState = {connected: true, interfaceKind: 'wifi', isMetered: true, isRoaming: false};
    const settings: LanSyncSettings = {
      ...DEFAULT_LAN_SYNC_SETTINGS,
      mode: 'lan_only',
      fileTransfer: {
        ...DEFAULT_LAN_SYNC_SETTINGS.fileTransfer!,
        selectionMode: 'automatic',
        autoDirection: 'to_desktop',
        autoScope: 'all_existing',
        allowMeteredWifi: false,
        minFreeSpaceMb: 0,
      },
    };
    const engine = createLanTransferEngine({
      repo,
      openSession: async () => ({session: fakeSession, endpoint: 'https://127.0.0.1:47821'}),
      fileIo,
      getSettings: () => settings,
      getNetworkState: async () => network,
      registerCompletedDownload: item => {
        registered.push(item);
      },
      chunkSizeBytes: 1024,
      maxChunkRetries: 0,
      retryDelaysMs: [0, 0, 0],
      now: () => clock.now,
    });

    expect(await engine.reconcileFinalizingTransfers?.()).toBe(1);
    expect((await repo.getTransfer('dl_fin_01'))?.state).toBe('completed');
    expect(registered).toHaveLength(1);

    await engine.cancelAllForPeer?.('desk-unpair');
    expect(fs.existsSync(stalePart)).toBe(false);
    expect((await repo.getTransfer('dl_peer_01'))?.state).toBe('cancelled');

    // Metered Wi-Fi blocks download when allowMeteredWifi is false.
    const metered = await engine.downloadFromPeer('desk-1', recoveredOffer.mediaKey);
    expect(metered.transfer).toMatchObject({state: 'paused', pauseReason: 'waiting_unmetered'});

    // Unmetered Wi-Fi completes dedup download and reports missing/failed subtitle.
    network = {connected: true, interfaceKind: 'wifi', isMetered: false, isRoaming: false};
    const dlWithMissingSub = await engine.downloadFromPeer('desk-1', recoveredOffer.mediaKey);
    expect(dlWithMissingSub.transfer.state).toBe('completed');
    expect(dlWithMissingSub.failedSubtitles).toEqual([
      {mediaKey: 'sub:missing-on-peer', reason: 'missing_on_peer'},
    ]);

    // to_desktop cycle checks peer inventory and skips uploading already-present asset.
    const cycle = await engine.runAutomaticTransferCycle('desk-1');
    expect(cycle.uploaded).toBe(0);
    expect(initUploadCalled).toBe(0);
  });

  it('uses native pinned chunk streaming for downloads and uploads without calling JS readChunk/writeStagingChunk', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vega-sync-native-stream-'));
    fs.mkdirSync(path.join(tmpDir, 'staging'), {recursive: true});
    fs.mkdirSync(path.join(tmpDir, 'downloads'), {recursive: true});
    const clock = {now: 1_700_000_000_000};
    const repo = createMemoryRepo(clock);
    const baseIo = createDiskFileIO(tmpDir, {bytes: 10 * 1024 * 1024});
    const jsReads: number[] = [];
    const jsWrites: number[] = [];
    const aborted: string[] = [];
    const nativeDownloads: Array<{offset: number; length: number; stagingPath: string}> = [];
    const nativeUploads: Array<{offset: number; length: number; sourceUriOrPath: string}> = [];

    const dlPayload = Buffer.alloc(2048, 0x42);
    const dlDigest = bytesToHex(sha256(new Uint8Array(dlPayload)));
    const ulPayload = Buffer.alloc(2048, 0x55);
    const ulDigest = bytesToHex(sha256(new Uint8Array(ulPayload)));
    const localSrc = path.join(tmpDir, 'downloads', 'src.mp4');
    fs.writeFileSync(localSrc, ulPayload);

    const fileIo: SyncFileIO = {
      ...baseIo,
      async readChunk(p, o, l) {
        jsReads.push(l);
        return baseIo.readChunk(p, o, l);
      },
      async writeStagingChunk(p, o, b) {
        jsWrites.push(b.length);
        return baseIo.writeStagingChunk(p, o, b);
      },
    };

    const offer = {
      mediaKey: 'vid:native-dl',
      assetId: 'asset-native-dl',
      title: 'Native Movie',
      showName: null,
      episodeName: null,
      seasonTitle: null,
      mediaType: 'movie',
      isSubtitle: false,
      subtitleParentKey: null,
      suggestedFileName: 'native.mp4',
      digestSha256: dlDigest,
      totalBytes: dlPayload.length,
      variant: null,
      completedAtMs: clock.now,
      updatedAtMs: clock.now,
    };

    const fakeSession = {
      prepareDownload: async () => ({
        offer,
        relatedSubtitles: [],
        missingSubtitles: [],
        maxChunkBytes: 1024,
        recommendedChunkBytes: 1024,
      }),
      hasNativeChunkStreaming: () => true,
      abortNativeTransfer: (id: string) => aborted.push(id),
      downloadChunkNative: async (params: {
        offset: number;
        length: number;
        stagingPath: string;
        signal?: AbortSignal;
      }) => {
        nativeDownloads.push({offset: params.offset, length: params.length, stagingPath: params.stagingPath});
        const slice = dlPayload.subarray(params.offset, params.offset + params.length);
        await baseIo.writeStagingChunk(params.stagingPath, params.offset, new Uint8Array(slice));
        return {
          offset: params.offset,
          length: params.length,
          chunkSha256: bytesToHex(sha256(new Uint8Array(slice))),
          wireBytesReceived: params.length + 28,
        };
      },
      uploadChunkNative: async (params: {
        transferId: string;
        sourceUriOrPath: string;
        offset: number;
        length: number;
      }) => {
        nativeUploads.push({offset: params.offset, length: params.length, sourceUriOrPath: params.sourceUriOrPath});
        const slice = ulPayload.subarray(params.offset, params.offset + params.length);
        const chunkSha256 = bytesToHex(sha256(new Uint8Array(slice)));
        return {
          ack: {
            transferId: params.transferId,
            offset: params.offset,
            length: params.length,
            verifiedBytes: Math.min(ulPayload.length, params.offset + params.length),
          },
          chunkSha256,
          wireBytesSent: params.length + 28,
        };
      },
      initUpload: async () => ({
        transferId: 'up_native_01',
        status: 'transferring',
        alreadyPresent: false,
        verifiedRanges: [],
        verifiedBytes: 0,
        maxChunkBytes: 1024,
      }),
      finalizeUpload: async () => ({
        transferId: 'up_native_01',
        mediaKey: 'vid:native-ul',
        digestSha256: ulDigest,
        totalBytes: ulPayload.length,
        displayFileName: 'src.mp4',
      }),
      close: async () => undefined,
    } as unknown as LanSyncSession;

    await repo.upsertAsset({
      mediaKey: 'vid:native-ul',
      assetId: 'asset-native-ul',
      title: 'Upload Native',
      showName: null,
      episodeName: null,
      seasonTitle: null,
      mediaType: 'movie',
      isSubtitle: false,
      suggestedFileName: 'src.mp4',
      digestSha256: ulDigest,
      totalBytes: ulPayload.length,
      variant: null,
      subtitleParentKey: null,
      completedAtMs: clock.now,
      updatedAtMs: clock.now,
    });
    await repo.upsertLocalFile({
      mediaKey: 'vid:native-ul',
      localUri: localSrc,
      displayFileName: 'src.mp4',
      availability: 'available',
      suppressedAutoDownload: false,
      verifiedAtMs: clock.now + 10_000,
      updatedAtMs: clock.now,
    });

    const engine = createLanTransferEngine({
      repo,
      openSession: async () => ({session: fakeSession, endpoint: 'https://127.0.0.1:47821'}),
      fileIo,
      getSettings: () => ({
        ...DEFAULT_LAN_SYNC_SETTINGS,
        mode: 'lan_only',
        fileTransfer: {...DEFAULT_LAN_SYNC_SETTINGS.fileTransfer!, selectionMode: 'manual', minFreeSpaceMb: 0},
      }),
      getNetworkState: async () => ({connected: true, interfaceKind: 'wifi', isMetered: false, isRoaming: false}),
      registerCompletedDownload: () => undefined,
      chunkSizeBytes: 1024,
      maxChunkRetries: 0,
      retryDelaysMs: [0, 0, 0],
      now: () => clock.now,
    });

    const dl = await engine.downloadFromPeer('desk-1', 'vid:native-dl');
    expect(dl.transfer.state).toBe('completed');
    expect(nativeDownloads).toHaveLength(2);
    expect(jsWrites).toHaveLength(0);

    const ul = await engine.uploadToPeer('desk-1', 'vid:native-ul');
    expect(ul.transfer.state).toBe('completed');
    expect(nativeUploads).toHaveLength(2);
    expect(jsReads).toHaveLength(0);
    expect(aborted).toHaveLength(0);

    fs.rmSync(tmpDir, {recursive: true, force: true});
    await repo.close();
  });
});
