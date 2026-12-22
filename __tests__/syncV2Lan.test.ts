import fixtures from './fixtures/sync-v2-lan-fixtures.json';
import {DEFAULT_FILE_TRANSFER_SETTINGS} from '../src/lib/sync/v2/lanSettings';

jest.mock('../src/lib/downloadLocation', () => ({
  getSafEntryName: (uri: string) => uri.split('/').pop() || uri,
  isSafDownloadLocation: () => false,
}));

import {
  buildPairingUri,
  bytesToHex,
  computeConfirmationCode,
  computeDesktopFingerprint,
  computeKeyFingerprint,
  computePairProof,
  createLanSyncCoordinator,
  createMemoryCredentialStore,
  DEFAULT_LAN_SYNC_SETTINGS,
  deriveHelloKey,
  derivePairKey,
  deriveSessionKey,
  helloC2sAad,
  helloS2cAad,
  hexToBytes,
  hydrateMobileLibraryFromSyncV2,
  LAN_PROTOCOL_VERSION,
  LanSyncSession,
  openJson,
  parsePairingUri,
  rpcC2sAad,
  rpcS2cAad,
  sealJson,
  sealJsonWithIv,
  SqliteSyncLibraryRepository,
  validateLanEndpointUrl,
  type AesGcmProvider,
  type PinnedHttpsTransport,
  type SqliteDriver,
} from '../src/lib/sync/v2';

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
  createHash(algo: string): {
    update(data: Uint8Array | string): unknown;
    digest(enc?: 'hex'): string | Buffer;
  };
  generateKeyPairSync(
    type: 'ec',
    opts: {namedCurve: string},
  ): {
    privateKey: {export(opts: {type: 'pkcs8'; format: 'pem'}): string};
    publicKey: {export(opts: {type: 'spki'; format: 'der'}): Buffer};
  };
  sign(algo: 'sha256', data: Buffer, privateKeyPem: string): Buffer;
  randomBytes(size: number): Uint8Array;
  createCipheriv(
    algo: string,
    key: Uint8Array,
    iv: Uint8Array,
  ): {
    setAAD(aad: Uint8Array): void;
    update(data: Uint8Array): Uint8Array;
    final(): Uint8Array;
    getAuthTag(): Uint8Array;
  };
  createDecipheriv(
    algo: string,
    key: Uint8Array,
    iv: Uint8Array,
  ): {
    setAAD(aad: Uint8Array): void;
    setAuthTag(tag: Uint8Array): void;
    update(data: Uint8Array): Uint8Array;
    final(): Uint8Array;
  };
};

type HttpsModule = {
  createServer(
    opts: {key: string; cert: string},
    handler: (req: any, res: any) => void,
  ): {
    listen(port: number, host: string, cb: () => void): void;
    address(): {port: number; address: string};
    close(cb: (err?: Error) => void): void;
  };
  request(
    url: string,
    opts: {
      method: string;
      headers?: Record<string, string>;
      rejectUnauthorized: boolean;
      checkServerIdentity?: () => undefined;
      agent?: boolean;
      timeout?: number;
    },
    cb: (res: any) => void,
  ): {
    on(event: string, fn: (...args: any[]) => void): any;
    write(chunk: string | Buffer): void;
    end(): void;
    destroy(err?: Error): void;
    socket?: {getPeerCertificate(): {raw?: Buffer}};
  };
};

const getBuiltin = <T>(name: string): T => {
  const fn = (process as unknown as {getBuiltinModule?: (m: string) => T}).getBuiltinModule;
  if (!fn) throw new Error(`process.getBuiltinModule unavailable for ${name}`);
  return fn(name);
};

const nodeSqlite = getBuiltin<SqliteModule>('node:sqlite');
const nodeCrypto = getBuiltin<CryptoModule>('node:crypto');
const nodeHttps = getBuiltin<HttpsModule>('node:https');

function derLen(len: number): Buffer {
  if (len < 128) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
const derTlv = (tag: number, body: Buffer) => Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
const derSeq = (parts: Buffer[]) => derTlv(0x30, Buffer.concat(parts));
const derSet = (parts: Buffer[]) => derTlv(0x31, Buffer.concat(parts));
const derOid = (bytes: number[]) => derTlv(0x06, Buffer.from(bytes));
const derUtc = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yy = String(d.getUTCFullYear() % 100).padStart(2, '0');
  return derTlv(0x17, Buffer.from(`${yy}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}000000Z`));
};

function createSelfSignedTestCert(): {keyPem: string; certPem: string; certSha256: string} {
  const {privateKey, publicKey} = nodeCrypto.generateKeyPairSync('ec', {namedCurve: 'prime256v1'});
  const keyPem = privateKey.export({type: 'pkcs8', format: 'pem'});
  const spkiDer = publicKey.export({type: 'spki', format: 'der'});
  const sigAlg = derSeq([derOid([0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02])]);
  const name = derSeq([derSet([derSeq([derOid([0x55, 0x04, 0x03]), derTlv(0x0c, Buffer.from('Vega Sync Test'))])])]);
  const serial = Buffer.from(nodeCrypto.randomBytes(8));
  serial[0] &= 0x7f;
  if (serial.every(b => b === 0)) serial[7] = 1;
  const notBefore = new Date(Date.now() - 86_400_000);
  const notAfter = new Date(Date.now() + 365 * 86_400_000);
  const tbs = derSeq([
    derTlv(0xa0, derTlv(0x02, Buffer.from([2]))),
    derTlv(0x02, serial),
    sigAlg,
    name,
    derSeq([derUtc(notBefore), derUtc(notAfter)]),
    name,
    spkiDer,
  ]);
  const sig = nodeCrypto.sign('sha256', tbs, keyPem);
  const certDer = derSeq([tbs, sigAlg, derTlv(0x03, Buffer.concat([Buffer.from([0]), sig]))]);
  const certB64 = certDer.toString('base64').replace(/(.{64})/g, '$1\n');
  const certPem = `-----BEGIN CERTIFICATE-----\n${certB64}\n-----END CERTIFICATE-----\n`;
  const certSha256 = nodeCrypto.createHash('sha256').update(certDer).digest('hex') as string;
  return {keyPem, certPem, certSha256};
}

function createPinnedNodeHttpsTransport(
  intercept?: (req: Parameters<PinnedHttpsTransport['request']>[0]) => Promise<{status: number; body: string} | null>,
): PinnedHttpsTransport {
  return {
    async request(params) {
      if (intercept) {
        const overridden = await intercept(params);
        if (overridden) return overridden;
      }
      return new Promise((resolve, reject) => {
        let pinChecked = false;
        let failed = false;
        const verifyPin = (socket: any) => {
          if (pinChecked || failed) return true;
          const cert = socket?.getPeerCertificate?.();
          const raw: Buffer | undefined = cert?.raw;
          if (!raw) {
            failed = true;
            req.destroy(new Error('Server presented no TLS certificate'));
            return false;
          }
          const actualPin = (nodeCrypto.createHash('sha256').update(raw).digest('hex') as string).toLowerCase();
          if (actualPin !== params.pinnedCertSha256.trim().toLowerCase()) {
            failed = true;
            req.destroy(new Error('TLS certificate pin mismatch'));
            return false;
          }
          pinChecked = true;
          return true;
        };
        const req = nodeHttps.request(
          params.url,
          {
            method: params.method,
            headers: params.headers,
            rejectUnauthorized: false,
            checkServerIdentity: () => undefined,
            agent: false,
            timeout: params.timeoutMs,
          },
          res => {
            if (!verifyPin(res.socket ?? req.socket)) return;
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => {
              if (!pinChecked) {
                reject(new Error('TLS certificate pin was not verified'));
                return;
              }
              resolve({status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8')});
            });
            res.on('error', reject);
          },
        );
        req.on('socket', (socket: any) => {
          if (socket.authorized !== undefined && socket.getPeerCertificate?.()?.raw) {
            verifyPin(socket);
            return;
          }
          socket.on('secureConnect', () => {
            verifyPin(socket);
          });
        });
        req.on('error', reject);
        req.on('timeout', () => req.destroy(new Error('Request timed out')));
        if (params.body !== undefined) {
          req.write(params.body);
        }
        req.end();
      });
    },
  };
}

function createNodeAesGcmProvider(): AesGcmProvider {
  return {
    async randomBytes(length) {
      return new Uint8Array(nodeCrypto.randomBytes(length));
    },
    async encrypt(key, iv, aad, plaintext) {
      const cipher = nodeCrypto.createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(aad);
      const part1 = cipher.update(plaintext);
      const part2 = cipher.final();
      const tag = cipher.getAuthTag();
      const out = new Uint8Array(part1.length + part2.length + tag.length);
      out.set(part1, 0);
      out.set(part2, part1.length);
      out.set(tag, part1.length + part2.length);
      return out;
    },
    async decrypt(key, iv, aad, ciphertextWithTag) {
      const ct = ciphertextWithTag.slice(0, ciphertextWithTag.length - 16);
      const tag = ciphertextWithTag.slice(ciphertextWithTag.length - 16);
      const decipher = nodeCrypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAAD(aad);
      decipher.setAuthTag(tag);
      const part1 = decipher.update(ct);
      const part2 = decipher.final();
      const out = new Uint8Array(part1.length + part2.length);
      out.set(part1, 0);
      out.set(part2, part1.length);
      return out;
    },
  };
}

function createMemoryDriver(): SqliteDriver {
  const db = new nodeSqlite.DatabaseSync(':memory:');
  return {
    async exec(sql) {
      db.exec(sql);
    },
    async run(sql, params = []) {
      const res = db.prepare(sql).run(...params);
      return {
        changes: Number(res.changes),
        lastInsertRowId: Number(res.lastInsertRowid),
      };
    },
    async getAll<T>(sql: string, params: Array<string | number | null> = []): Promise<T[]> {
      return db.prepare(sql).all(...params) as T[];
    },
    async getFirst<T>(sql: string, params: Array<string | number | null> = []): Promise<T | null> {
      const row = db.prepare(sql).get(...params);
      return (row as T | undefined) ?? null;
    },
    async close() {
      db.close();
    },
  };
}

function createMemoryRepo(clockRef: {now: number}) {
  return new SqliteSyncLibraryRepository({
    openDriver: async () => createMemoryDriver(),
    now: () => clockRef.now,
  });
}

async function startMockDesktopLanServer(params: {
  repo: SqliteSyncLibraryRepository;
  desktopName: string;
  cryptoProvider: AesGcmProvider;
  clockRef: {now: number};
}) {
  const meta = await params.repo.getMeta();
  const desktopDeviceId = meta.installationId;
  const vault = new Map<string, Uint8Array>();
  const invites = new Map<
    string,
    {inviteId: string; inviteSecret: string; expiresAtMs: number; consumed: boolean}
  >();
  const requests = new Map<
    string,
    {
      requestId: string;
      inviteId: string;
      inviteSecret: string;
      phoneDeviceId: string;
      phoneName: string;
      phoneNonce: string;
      pairKey: Uint8Array;
      keyFingerprint: string;
      allowedCategories: string[];
      status: 'pending' | 'approved' | 'rejected';
    }
  >();
  const sessions = new Map<
    string,
    {peerDeviceId: string; sessionKey: Uint8Array; categories: string[]; lastSeq: number}
  >();

  const readJson = (req: any): Promise<any> =>
    new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        try {
          resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', reject);
    });

  const send = (res: any, status: number, body: unknown) => {
    const raw = Buffer.from(JSON.stringify(body), 'utf8');
    res.writeHead(status, {'Content-Type': 'application/json', 'Content-Length': raw.length});
    res.end(raw);
  };

  const tlsCert = createSelfSignedTestCert();
  const server = nodeHttps.createServer({key: tlsCert.keyPem, cert: tlsCert.certPem}, async (req, res) => {
    try {
      if (req.method === 'GET' && req.url === '/vega-sync/v2/health') {
        return send(res, 200, {
          protocolVersion: LAN_PROTOCOL_VERSION,
          deviceId: desktopDeviceId,
          displayName: params.desktopName,
          serverTimeMs: params.clockRef.now,
        });
      }
      if (req.method === 'POST' && req.url === '/vega-sync/v2/pair/request') {
        const body = await readJson(req);
        const inv = invites.get(body.inviteId);
        if (!inv) return send(res, 401, {code: 'invalid_invite', error: 'unknown'});
        if (inv.consumed) return send(res, 409, {code: 'invite_used', error: 'used'});
        const expected = computePairProof(
          inv.inviteSecret,
          inv.inviteId,
          body.phoneDeviceId,
          body.phoneNonce,
        );
        if (expected !== body.pairProof) {
          return send(res, 401, {code: 'invalid_proof', error: 'bad proof'});
        }
        inv.consumed = true;
        const pairKey = derivePairKey(
          inv.inviteSecret,
          desktopDeviceId,
          body.phoneDeviceId,
          inv.inviteId,
          body.phoneNonce,
        );
        const code = computeConfirmationCode(pairKey, desktopDeviceId, body.phoneDeviceId, inv.inviteId);
        const requestId = bytesToHex(await params.cryptoProvider.randomBytes(12));
        requests.set(requestId, {
          requestId,
          inviteId: inv.inviteId,
          inviteSecret: inv.inviteSecret,
          phoneDeviceId: body.phoneDeviceId,
          phoneName: body.phoneName,
          phoneNonce: body.phoneNonce,
          pairKey,
          keyFingerprint: computeKeyFingerprint(pairKey),
          allowedCategories: body.requestedCategories,
          status: 'pending',
        });
        return send(res, 200, {
          requestId,
          status: 'pending',
          confirmationCode: code,
          expiresAtMs: inv.expiresAtMs,
        });
      }
      if (req.method === 'POST' && req.url === '/vega-sync/v2/pair/cancel') {
        const body = await readJson(req);
        requests.delete(body.requestId);
        return send(res, 200, {status: 'cancelled'});
      }
      if (req.method === 'POST' && req.url === '/vega-sync/v2/pair/status') {
        const body = await readJson(req);
        const p = requests.get(body.requestId);
        if (!p) return send(res, 404, {code: 'not_found', error: 'missing'});
        if (p.status === 'approved') {
          return send(res, 200, {
            status: 'approved',
            desktopDeviceId,
            desktopName: params.desktopName,
            keyFingerprint: p.keyFingerprint,
            allowedCategories: p.allowedCategories,
          });
        }
        return send(res, 200, {
          status: p.status,
          desktopDeviceId,
          desktopName: params.desktopName,
          keyFingerprint: null,
          allowedCategories: [],
        });
      }
      if (req.method === 'POST' && req.url === '/vega-sync/v2/pair/confirm') {
        const body = await readJson(req);
        const p = requests.get(body.requestId);
        if (!p || p.status !== 'approved') return send(res, 400, {code: 'bad_request', error: 'not approved'});
        vault.set(p.phoneDeviceId, p.pairKey);
        await params.repo.upsertDevice({
          deviceId: p.phoneDeviceId,
          displayName: p.phoneName,
          publicIdentity: p.keyFingerprint,
          pairingState: 'trusted',
          allowedCategories: p.allowedCategories,
          lastContactMs: params.clockRef.now,
          createdAtMs: params.clockRef.now,
        });
        return send(res, 200, {
          status: 'confirmed',
          desktopDeviceId,
          desktopName: params.desktopName,
          keyFingerprint: p.keyFingerprint,
          allowedCategories: p.allowedCategories,
        });
      }
      if (req.method === 'POST' && req.url === '/vega-sync/v2/session/hello') {
        const body = await readJson(req);
        if (body.protocolVersion !== LAN_PROTOCOL_VERSION) {
          return send(res, 426, {code: 'version_mismatch', error: 'bad version'});
        }
        const dev = await params.repo.getDevice(body.peerDeviceId);
        const pairKey = vault.get(body.peerDeviceId);
        if (!dev || dev.pairingState !== 'trusted' || !pairKey) {
          return send(res, 401, {code: 'untrusted_device', error: 'untrusted'});
        }
        const helloKey = deriveHelloKey(
          pairKey,
          body.peerDeviceId,
          desktopDeviceId,
          body.clientNonce,
        );
        const hello = await openJson<{
          protocolVersion: number;
          peerDeviceId: string;
          categories: string[];
        }>(params.cryptoProvider, helloKey, helloC2sAad(body.peerDeviceId, body.clientNonce), body.envelope);
        const categories = hello.categories.filter(c => dev.allowedCategories.includes(c));
        if (categories.length === 0) {
          return send(res, 403, {code: 'category_forbidden', error: 'no categories'});
        }
        const sessionId = bytesToHex(await params.cryptoProvider.randomBytes(12));
        const serverNonce = bytesToHex(await params.cryptoProvider.randomBytes(12));
        const sessionKey = deriveSessionKey(
          pairKey,
          sessionId,
          body.peerDeviceId,
          desktopDeviceId,
          body.clientNonce,
          serverNonce,
        );
        sessions.set(sessionId, {
          peerDeviceId: body.peerDeviceId,
          sessionKey,
          categories,
          lastSeq: 0,
        });
        const curMeta = await params.repo.getMeta();
        const envelope = await sealJson(
          params.cryptoProvider,
          helloKey,
          helloS2cAad(body.peerDeviceId, body.clientNonce, serverNonce),
          {
            protocolVersion: LAN_PROTOCOL_VERSION,
            sessionId,
            serverNonce,
            dbGeneration: curMeta.dbGeneration,
            categories,
          },
        );
        return send(res, 200, {protocolVersion: LAN_PROTOCOL_VERSION, serverNonce, envelope});
      }
      if (req.method === 'POST' && req.url === '/vega-sync/v2/rpc') {
        const body = await readJson(req);
        const sess = sessions.get(body.sessionId);
        if (!sess) return send(res, 401, {code: 'invalid_session', error: 'missing'});
        if (body.seq <= sess.lastSeq) return send(res, 401, {code: 'replayed_seq', error: 'replay'});
        const dev = await params.repo.getDevice(sess.peerDeviceId);
        if (!dev || dev.pairingState !== 'trusted' || !vault.has(sess.peerDeviceId)) {
          sessions.delete(body.sessionId);
          return send(res, 401, {code: 'revoked', error: 'revoked'});
        }
        const rpc = await openJson<any>(
          params.cryptoProvider,
          sess.sessionKey,
          rpcC2sAad(body.sessionId, body.seq),
          body.envelope,
        );
        sess.lastSeq = body.seq;
        if (rpc.type === 'closeSession') {
          sessions.delete(body.sessionId);
          const envelope = await sealJson(
            params.cryptoProvider,
            sess.sessionKey,
            rpcS2cAad(body.sessionId, body.seq),
            {type: 'sessionClosed'},
          );
          return send(res, 200, {sessionId: body.sessionId, seq: body.seq, envelope});
        }
        if (!sess.categories.includes(rpc.category)) {
          return send(res, 403, {code: 'category_forbidden', error: 'forbidden'});
        }
        let response: unknown;
        if (rpc.type === 'getCategoryState') {
          const curMeta = await params.repo.getMeta();
          const snap = await params.repo.readSnapshotPage(rpc.category, '9:', 1);
          response = {
            type: 'categoryState',
            category: rpc.category,
            dbGeneration: curMeta.dbGeneration,
            latestSeq: snap.watermarkSeq,
          };
        } else if (rpc.type === 'snapshotPage') {
          const page = await params.repo.readSnapshotPage(
            rpc.category,
            rpc.afterKey,
            rpc.limit,
            rpc.maxBytes,
          );
          response = {type: 'snapshotPage', page};
        } else if (rpc.type === 'pullChanges') {
          const page = await params.repo.readChangesSince(
            rpc.category,
            rpc.afterSeq,
            rpc.limit,
            rpc.maxBytes,
          );
          response = {type: 'changes', page};
        } else if (rpc.type === 'pushChanges') {
          const result = await params.repo.applyRemoteChanges(
            sess.peerDeviceId,
            rpc.category,
            rpc.changes,
            rpc.nextCursor,
          );
          response = {type: 'pushResult', result};
        } else if (rpc.type === 'ackChanges') {
          await params.repo.updatePeerAck(sess.peerDeviceId, rpc.category, rpc.ackedSeq);
          await params.repo.compactChanges(rpc.category);
          response = {type: 'acked', category: rpc.category, ackedSeq: rpc.ackedSeq};
        } else {
          return send(res, 400, {code: 'bad_rpc', error: 'unknown'});
        }
        const envelope = await sealJson(
          params.cryptoProvider,
          sess.sessionKey,
          rpcS2cAad(body.sessionId, body.seq),
          response,
        );
        return send(res, 200, {sessionId: body.sessionId, seq: body.seq, envelope});
      }
      return send(res, 404, {code: 'not_found', error: 'route'});
    } catch (err) {
      return send(res, 401, {
        code: 'auth_failed',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const endpoint = `https://127.0.0.1:${port}`;

  return {
    desktopDeviceId,
    endpoint,
    tlsFingerprint: tlsCert.certSha256,
    createInvite() {
      const inviteId = bytesToHex(nodeCrypto.randomBytes(12));
      const secretBytes = nodeCrypto.randomBytes(32);
      const inviteSecret = Buffer.from(secretBytes)
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
      const expiresAtMs = params.clockRef.now + 120_000;
      invites.set(inviteId, {inviteId, inviteSecret, expiresAtMs, consumed: false});
      const fp = computeDesktopFingerprint(desktopDeviceId, inviteSecret);
      return buildPairingUri({
        inviteId,
        inviteSecret,
        desktopDeviceId,
        desktopFingerprint: fp,
        desktopName: params.desktopName,
        endpoints: [endpoint],
        expiresAtMs,
        tlsFingerprint: tlsCert.certSha256,
      });
    },
    async approvePairing(requestId: string, allowedCategories?: string[]) {
      const pending = requests.get(requestId);
      if (!pending) throw new Error('missing pending request');
      pending.allowedCategories = allowedCategories ?? pending.allowedCategories;
      pending.status = 'approved';
    },
    async revokeDevice(phoneDeviceId: string) {
      vault.delete(phoneDeviceId);
      for (const [id, sess] of sessions.entries()) {
        if (sess.peerDeviceId === phoneDeviceId) sessions.delete(id);
      }
      await params.repo.removeDevice(phoneDeviceId);
    },
    hasPendingRequest(requestId: string): boolean {
      return requests.has(requestId);
    },
    close(): Promise<void> {
      return new Promise((resolve, reject) => server.close(err => (err ? reject(err) : resolve())));
    },
  };
}

describe('syncV2 LAN crypto and URL validation', () => {
  it('matches shared golden vectors byte-for-byte', async () => {
    const {invite, pairing, session, envelopes} = fixtures;
    const fp = computeDesktopFingerprint(invite.desktopDeviceId, invite.inviteSecret);
    expect(fp).toBe(invite.desktopFingerprint);

    const uri = buildPairingUri({
      inviteId: invite.inviteId,
      inviteSecret: invite.inviteSecret,
      desktopDeviceId: invite.desktopDeviceId,
      desktopFingerprint: fp,
      desktopName: invite.desktopName,
      endpoints: invite.endpoints,
      expiresAtMs: invite.expiresAtMs,
    });
    expect(uri).toBe(invite.qrUri);

    const parsed = parsePairingUri(uri);
    expect(parsed.inviteId).toBe(invite.inviteId);
    expect(parsed.desktopName).toBe(invite.desktopName);
    expect(parsed.endpoints).toEqual(invite.endpoints);

    const proof = computePairProof(
      invite.inviteSecret,
      invite.inviteId,
      pairing.phoneDeviceId,
      pairing.phoneNonce,
    );
    expect(proof).toBe(pairing.pairProof);

    const pairKey = derivePairKey(
      invite.inviteSecret,
      invite.desktopDeviceId,
      pairing.phoneDeviceId,
      invite.inviteId,
      pairing.phoneNonce,
    );
    expect(bytesToHex(pairKey)).toBe(pairing.pairKeyHex);

    expect(
      computeConfirmationCode(pairKey, invite.desktopDeviceId, pairing.phoneDeviceId, invite.inviteId),
    ).toBe(pairing.confirmationCode);
    expect(computeKeyFingerprint(pairKey)).toBe(pairing.keyFingerprint);

    const helloKey = deriveHelloKey(
      pairKey,
      pairing.phoneDeviceId,
      invite.desktopDeviceId,
      session.clientNonce,
    );
    expect(bytesToHex(helloKey)).toBe(session.helloKeyHex);

    const sessionKey = deriveSessionKey(
      pairKey,
      session.sessionId,
      pairing.phoneDeviceId,
      invite.desktopDeviceId,
      session.clientNonce,
      session.serverNonce,
    );
    expect(bytesToHex(sessionKey)).toBe(session.sessionKeyHex);

    const provider = createNodeAesGcmProvider();
    const helloSealed = await sealJsonWithIv(
      provider,
      helloKey,
      hexToBytes(envelopes.clientHello.ivHex),
      helloC2sAad(pairing.phoneDeviceId, session.clientNonce),
      envelopes.clientHello.payload,
    );
    expect(helloSealed).toEqual(envelopes.clientHello.envelope);
    expect(
      await openJson(
        provider,
        helloKey,
        helloS2cAad(pairing.phoneDeviceId, session.clientNonce, session.serverNonce),
        envelopes.serverHello.envelope,
      ),
    ).toEqual(envelopes.serverHello.payload);
    expect(
      await openJson(
        provider,
        sessionKey,
        rpcC2sAad(session.sessionId, session.seq),
        envelopes.rpcRequest.envelope,
      ),
    ).toEqual(envelopes.rpcRequest.payload);
    expect(
      await openJson(
        provider,
        sessionKey,
        rpcS2cAad(session.sessionId, session.seq),
        envelopes.rpcResponse.envelope,
      ),
    ).toEqual(envelopes.rpcResponse.payload);
  });

  it('allows only private/loopback/local HTTPS origins and rejects plaintext HTTP', () => {
    expect(validateLanEndpointUrl('https://192.168.1.42:47821')).toBe('https://192.168.1.42:47821');
    expect(validateLanEndpointUrl('https://10.0.0.5:8080/')).toBe('https://10.0.0.5:8080');
    expect(validateLanEndpointUrl('https://172.16.5.9:9000')).toBe('https://172.16.5.9:9000');
    expect(validateLanEndpointUrl('https://127.0.0.1:47821')).toBe('https://127.0.0.1:47821');
    expect(validateLanEndpointUrl('https://[::1]:47821')).toBe('https://[::1]:47821');
    expect(validateLanEndpointUrl('https://[fd12:3456::1]:47821')).toBe('https://[fd12:3456::1]:47821');
    expect(validateLanEndpointUrl('https://living-room.local:47821')).toBe('https://living-room.local:47821');

    expect(() => validateLanEndpointUrl('http://192.168.1.42:47821')).toThrow();
    expect(() => validateLanEndpointUrl('https://user:pass@192.168.1.42:47821')).toThrow();
    expect(() => validateLanEndpointUrl('https://example.com:47821')).toThrow();
    expect(() => validateLanEndpointUrl('https://8.8.8.8:47821')).toThrow();
    expect(() => validateLanEndpointUrl('https://169.254.169.254/latest')).toThrow();
    expect(() => validateLanEndpointUrl('https://192.168.1.42:47821/admin')).toThrow();
  });
});

describe('syncV2 LAN coordinator end-to-end', () => {
  it('pairs, runs initial snapshot, converges offline conflicts, handles dbGeneration rotation, and revokes cleanly', async () => {
    const clockRef = {now: 1_700_000_000_000};
    const cryptoProvider = createNodeAesGcmProvider();
    const desktopRepo = createMemoryRepo(clockRef);
    const mobileRepo = createMemoryRepo(clockRef);
    const credentials = createMemoryCredentialStore();
    const hints = new Map<string, string[]>();

    // Seed initial desktop & mobile libraries.
    await desktopRepo.upsertHistory({
      entryKey: 'prov-a:d-ep-1',
      titleKey: 'prov-a:/show/1',
      playableKey: 'prov-a:d-ep-1',
      provider: 'prov-a',
      link: '/show/1',
      title: 'Shared Show',
      isSeries: true,
      lastPlayedMs: clockRef.now + 1000,
      visible: true,
      progressOnly: false,
    });
    await desktopRepo.upsertCollection({
      id: 'col-desk',
      name: 'Desktop List',
      icon: 'star',
      createdAtMs: clockRef.now,
      updatedAtMs: clockRef.now + 1000,
    });
    await desktopRepo.upsertWatchlist({
      link: '/movie/shared',
      title: 'Shared Movie',
      poster: '',
      provider: 'prov-a',
      updatedAtMs: clockRef.now + 1000,
    });
    await desktopRepo.addMembership('/movie/shared', 'col-desk');

    await mobileRepo.upsertProgress({
      playableKey: 'prov-a:m-ep-2',
      titleKey: 'prov-a:/show/1',
      provider: 'prov-a',
      positionMs: 30_000,
      durationMs: 90_000,
      completed: false,
      lastPlayedMs: clockRef.now + 2000,
    });
    await mobileRepo.upsertCollection({
      id: 'col-mob',
      name: 'Mobile List',
      icon: 'heart',
      createdAtMs: clockRef.now,
      updatedAtMs: clockRef.now + 2000,
    });
    await mobileRepo.addMembership('/movie/shared', 'col-mob');

    const server = await startMockDesktopLanServer({
      repo: desktopRepo,
      desktopName: 'Living Room PC',
      cryptoProvider,
      clockRef,
    });

    try {
      let filesEnabled = false;
      const coordinator = createLanSyncCoordinator({
        repo: mobileRepo,
        credentials,
        cryptoProvider,
        getDeviceName: () => 'Test Phone',
        getSettings: () => ({
          mode: 'lan_only',
          categories: {history: true, watchlist: true, assets: true},
          fileTransfer: {...DEFAULT_FILE_TRANSFER_SETTINGS, selectionMode: filesEnabled ? 'manual' : 'off'},
          endpointHints: Object.fromEntries(hints.entries()),
        }),
        saveEndpointHints: (peerId, endpoints) => hints.set(peerId, endpoints),
        clearEndpointHints: peerId => hints.delete(peerId),
        pinnedTransport: createPinnedNodeHttpsTransport(),
        now: () => clockRef.now,
      });

      const qrUri = server.createInvite();
      const attempt = await coordinator.startPairing(qrUri, ['history', 'watchlist', 'assets']);
      expect(attempt.confirmationCode).toMatch(/^\d{6}$/);
      await server.approvePairing(attempt.requestId, ['history', 'watchlist', 'assets']);
      const paired = await attempt.waitForApproval({pollIntervalMs: 10, maxWaitMs: 2000});
      expect(paired.status).toBe('approved');

      await expect(coordinator.openSessionForPeer(server.desktopDeviceId, {
        categories: ['assets'],
        forFileTransfer: true,
      })).rejects.toThrow('File transfers are turned off');
      filesEnabled = true;
      const {session: fileSession} = await coordinator.openSessionForPeer(server.desktopDeviceId, {
        categories: ['assets'],
        forFileTransfer: true,
      });
      filesEnabled = false;
      await expect(fileSession.listAvailableFiles()).rejects.toThrow('File transfers are turned off');

      // Simulate an interrupted push after the inbound snapshot was committed.
      const failedPush = jest.spyOn(LanSyncSession.prototype, 'pushChanges')
        .mockRejectedValueOnce(new Error('interrupted push'));
      await expect(coordinator.syncWithPeer(server.desktopDeviceId)).rejects.toThrow('interrupted push');
      failedPush.mockRestore();
      expect(await mobileRepo.hasPushedSnapshot(server.desktopDeviceId, 'history',
        (await desktopRepo.getMeta()).dbGeneration)).toBe(false);

      // Initial bidirectional sync uses snapshot and converges both stores.
      const firstReport = await coordinator.syncWithPeer(server.desktopDeviceId);
      expect(firstReport.categories.every(c => c.usedSnapshot)).toBe(true);
      expect((await mobileRepo.getLibraryCounts()).historyTotal).toBe(1);
      expect((await mobileRepo.getLibraryCounts()).progress).toBe(1);
      expect((await desktopRepo.getLibraryCounts()).progress).toBe(1);
      expect((await mobileRepo.readWatchlistPage()).items[0].collectionIds).toEqual([
        'col-desk',
        'col-mob',
      ]);
      expect((await desktopRepo.readWatchlistPage()).items[0].collectionIds).toEqual([
        'col-desk',
        'col-mob',
      ]);

      // Idempotent second sync transfers no snapshot.
      const secondReport = await coordinator.syncWithPeer(server.desktopDeviceId);
      expect(secondReport.categories.every(c => !c.usedSnapshot)).toBe(true);
      expect(secondReport.categories.every(c => c.pulledApplied === 0 && c.pushedApplied === 0)).toBe(
        true,
      );

      // Simulate desktop backup restore rotating dbGeneration while preserving trust entry.
      const oldDesktopMeta = await desktopRepo.getMeta();
      await desktopRepo.resetForBackupRestore();
      const newDesktopMeta = await desktopRepo.getMeta();
      expect(newDesktopMeta.dbGeneration).not.toBe(oldDesktopMeta.dbGeneration);
      await desktopRepo.upsertDevice({
        deviceId: (await mobileRepo.getMeta()).installationId,
        displayName: 'Test Phone',
        pairingState: 'trusted',
        allowedCategories: ['history', 'watchlist', 'assets'],
        createdAtMs: clockRef.now,
      });

      const recoveryReport = await coordinator.syncWithPeer(server.desktopDeviceId);
      expect(recoveryReport.categories.every(c => c.usedSnapshot)).toBe(true);
      expect((await desktopRepo.getLibraryCounts()).historyTotal).toBe(1);
      expect((await desktopRepo.getLibraryCounts()).progress).toBe(1);

      // Revocation stops further sync while keeping local rows intact.
      await server.revokeDevice((await mobileRepo.getMeta()).installationId);
      await expect(coordinator.syncWithPeer(server.desktopDeviceId)).rejects.toThrow();
      await coordinator.unpairPeer(server.desktopDeviceId);
      expect(await credentials.getPairKey(server.desktopDeviceId)).toBeNull();
      expect((await mobileRepo.getLibraryCounts()).historyTotal).toBe(1);
      expect((await desktopRepo.getLibraryCounts()).historyTotal).toBe(1);
    } finally {
      await server.close();
      await desktopRepo.close();
      await mobileRepo.close();
    }
  });

  it('defaults providers sync off and converges feed + advisory provider status without accessing extensions', async () => {
    expect(DEFAULT_LAN_SYNC_SETTINGS.categories.feed).toBe(true);
    expect(DEFAULT_LAN_SYNC_SETTINGS.categories.providers).toBe(false);

    const clockRef = {now: 1_700_000_000_000};
    const cryptoProvider = createNodeAesGcmProvider();
    const desktopRepo = createMemoryRepo(clockRef);
    const mobileRepo = createMemoryRepo(clockRef);
    const credentials = createMemoryCredentialStore();
    const hints = new Map<string, string[]>();

    await desktopRepo.upsertFeedSettings({
      showHero: true,
      showSearch: true,
      updatedAtMs: clockRef.now + 100,
    });
    await desktopRepo.upsertFeedCatalog({
      id: 'feed-trend',
      name: 'Trending',
      service: 'tmdb',
      sourceJson: JSON.stringify({kind: 'tmdb-preset', preset: 'trending-all'}),
      hidden: false,
      sortOrder: 0,
      createdAtMs: clockRef.now,
      updatedAtMs: clockRef.now + 100,
    });
    await desktopRepo.upsertProviderSource({
      author: 'ok/repo',
      url: 'https://raw.githubusercontent.com/ok/repo/main',
      name: 'OK Repo',
      isDefault: true,
      updatedAtMs: clockRef.now + 100,
    });
    await desktopRepo.upsertProviderSource({
      author: 'private/repo',
      url: 'https://raw.githubusercontent.com/private/repo/main',
      name: 'Private Repo',
      isDefault: false,
      updatedAtMs: clockRef.now + 100,
    });
    await desktopRepo.upsertProviderState({
      sourceAuthor: 'ok/repo',
      providerValue: 'alpha',
      installed: true,
      disabled: false,
      updatedAtMs: clockRef.now + 200,
    });
    await desktopRepo.upsertProviderState({
      sourceAuthor: 'ok/repo',
      providerValue: 'old-ext',
      installed: false,
      disabled: false,
      updatedAtMs: clockRef.now + 200,
    });
    await desktopRepo.upsertProviderState({
      sourceAuthor: 'private/repo',
      providerValue: 'locked',
      installed: true,
      disabled: false,
      updatedAtMs: clockRef.now + 200,
    });

    const server = await startMockDesktopLanServer({
      repo: desktopRepo,
      desktopName: 'Living Room PC',
      cryptoProvider,
      clockRef,
    });

    try {
      const coordinator = createLanSyncCoordinator({
        repo: mobileRepo,
        credentials,
        cryptoProvider,
        getDeviceName: () => 'Test Phone',
        getSettings: () => ({
          mode: 'lan_only',
          categories: {
            history: false,
            watchlist: false,
            assets: false,
            feed: true,
            providers: true,
          },
          endpointHints: Object.fromEntries(hints.entries()),
        }),
        saveEndpointHints: (peerId, endpoints) => hints.set(peerId, endpoints),
        clearEndpointHints: peerId => hints.delete(peerId),
        pinnedTransport: createPinnedNodeHttpsTransport(),
        now: () => clockRef.now,
      });

      const attempt = await coordinator.startPairing(server.createInvite(), ['feed', 'providers']);
      await server.approvePairing(attempt.requestId, ['feed', 'providers']);
      const paired = await attempt.waitForApproval({pollIntervalMs: 10, maxWaitMs: 2000});
      expect(paired.status).toBe('approved');

      const providerChangesBefore = await desktopRepo.readChangesSince('providers', 0);
      expect(providerChangesBefore.changes).toHaveLength(3);
      expect(JSON.stringify(providerChangesBefore)).not.toContain('Authorization');
      expect(JSON.stringify(providerChangesBefore)).not.toContain('modules');
      expect(JSON.stringify(providerChangesBefore)).not.toMatch(/https?:|manifestUrl|isDefault|disabled|provider_source/);

      const report = await coordinator.syncWithPeer(server.desktopDeviceId);
      expect(report.categories.map(c => c.category)).toEqual(['feed', 'providers']);

      // Acknowledged snapshot rows are compacted after sync, while the snapshot still retains all 3 states.
      const providerChangesAfter = await desktopRepo.readChangesSince('providers', 0);
      expect(providerChangesAfter.changes).toHaveLength(0);
      const snapshot = await desktopRepo.readSnapshotPage('providers');
      expect(snapshot.items).toHaveLength(3);
      expect(JSON.stringify(snapshot)).not.toMatch(/https?:|manifestUrl|isDefault|disabled|provider_source/);
      expect(await mobileRepo.readProviderSources()).toEqual([]);
      const disabled = await hydrateMobileLibraryFromSyncV2(
        mobileRepo, ['providers'],
        {applyHistory: jest.fn(), applyWatchlist: jest.fn(), applyFeed: jest.fn()},
        {allowProviderSync: false},
      );
      expect(disabled.providerMetadata).toBeUndefined();
      let hydratedFeed: {catalogs: any[]; settings: any} = {catalogs: [], settings: null};

      const hydration = await hydrateMobileLibraryFromSyncV2(
        mobileRepo,
        ['feed', 'providers'],
        {
          applyHistory: () => {},
          applyWatchlist: () => {},
          applyFeed: (catalogs, settings) => {
            hydratedFeed = {catalogs, settings};
          },
        },
        {allowProviderSync: true},
      );

      expect(hydratedFeed.catalogs).toHaveLength(1);
      expect(hydratedFeed.settings).toEqual({showHero: true, showSearch: true});
      expect(hydration.installedProviders).toEqual([]);
      expect(hydration.uninstalledProviders).toEqual([]);
      expect(hydration.providerMetadata).toEqual([
        {sourceAuthor: 'ok/repo', providerValue: 'alpha', installed: true},
        {sourceAuthor: 'ok/repo', providerValue: 'old-ext', installed: false},
        {sourceAuthor: 'private/repo', providerValue: 'locked', installed: true},
      ]);
    } finally {
      await server.close();
      await desktopRepo.close();
      await mobileRepo.close();
    }
  });

  it('cancels on two-sided reject, preserves endpoints across settings writes, skips wrong deviceId, recovers compaction gap, and splits 413 batches', async () => {
    const clockRef = {now: 1_700_000_000_000};
    const cryptoProvider = createNodeAesGcmProvider();
    const desktopRepo = createMemoryRepo(clockRef);
    const wrongDesktopRepo = createMemoryRepo(clockRef);
    const mobileRepo = createMemoryRepo(clockRef);
    const credentials = createMemoryCredentialStore();
    const hints = new Map<string, string[]>();

    const wrongServer = await startMockDesktopLanServer({
      repo: wrongDesktopRepo,
      desktopName: 'Wrong PC',
      cryptoProvider,
      clockRef,
    });
    const server = await startMockDesktopLanServer({
      repo: desktopRepo,
      desktopName: 'Right PC',
      cryptoProvider,
      clockRef,
    });

    try {
      let splitOnce = true;
      const pinnedTransport = createPinnedNodeHttpsTransport(async req => {
        if (splitOnce && req.url.endsWith('/vega-sync/v2/rpc') && typeof req.body === 'string') {
          const parsed = JSON.parse(req.body) as {seq: number};
          if (parsed.seq >= 5 && req.body.length > 350) {
            splitOnce = false;
            return {status: 413, body: JSON.stringify({code: 'payload_too_large', error: 'too big'})};
          }
        }
        return null;
      });

      const coordinator = createLanSyncCoordinator({
        repo: mobileRepo,
        credentials,
        cryptoProvider,
        getDeviceName: () => 'Test Phone',
        getSettings: () => ({
          mode: 'lan_only',
          categories: {history: true, watchlist: false, assets: false, feed: false, providers: false},
          endpointHints: Object.fromEntries(hints.entries()),
        }),
        saveEndpointHints: (peerId, endpoints) => hints.set(peerId, endpoints),
        clearEndpointHints: peerId => hints.delete(peerId),
        pinnedTransport,
        now: () => clockRef.now,
      });

      // 1. Two-sided reject cancels pending request on server and stores no pair key.
      const rejectedAttempt = await coordinator.startPairing(server.createInvite(), ['history']);
      const rejectedOutcome = await rejectedAttempt.waitForApproval({
        pollIntervalMs: 10,
        maxWaitMs: 2000,
        localConfirm: Promise.resolve(false),
      });
      expect(rejectedOutcome.status).toBe('rejected');
      expect(server.hasPendingRequest(rejectedAttempt.requestId)).toBe(false);
      expect(await credentials.getPairKey(server.desktopDeviceId)).toBeNull();

      // 2. Settings writes do not clobber endpoint hints stored in the dedicated key.
      const kv = new Map<string, string>();
      jest.isolateModules(() => {
        jest.doMock('../src/lib/storage/StorageService', () => ({
          mainStorage: {
            getString: (k: string) => kv.get(k) ?? null,
            setString: (k: string, v: string) => {
              kv.set(k, v);
            },
          },
        }));
        const ls = require('../src/lib/sync/v2/lanSettings') as typeof import('../src/lib/sync/v2/lanSettings');
        ls.updatePeerEndpointHints(server.desktopDeviceId, [server.endpoint]);
        ls.writeLanSyncSettings({...ls.DEFAULT_LAN_SYNC_SETTINGS, mode: 'lan_only', endpointHints: {}});
        expect(ls.readLanSyncSettings().endpointHints[server.desktopDeviceId]).toEqual([server.endpoint]);
        jest.dontMock('../src/lib/storage/StorageService');
      });

      // 3. Pair, put wrong desktop first in hints, verify deviceId check skips wrong host.
      const okAttempt = await coordinator.startPairing(server.createInvite(), ['history']);
      await server.approvePairing(okAttempt.requestId, ['history']);
      const paired = await okAttempt.waitForApproval({pollIntervalMs: 10, maxWaitMs: 2000});
      expect(paired.status).toBe('approved');
      hints.set(server.desktopDeviceId, [wrongServer.endpoint, server.endpoint]);

      // 4. Seed 2 mobile history entries + test 413 split on push.
      for (let i = 1; i <= 2; i += 1) {
        await mobileRepo.upsertHistory({
          entryKey: `prov-a:/show/${i}`,
          titleKey: `prov-a:/show/${i}`,
          playableKey: `prov-a:/ep/${i}`,
          provider: 'prov-a',
          link: `/show/${i}`,
          title: `Show ${i} `.repeat(20),
          isSeries: true,
          lastPlayedMs: clockRef.now + i,
          visible: true,
          progressOnly: false,
        });
      }
      const report1 = await coordinator.syncWithPeer(server.desktopDeviceId);
      expect(report1.endpoint).toBe(server.endpoint);
      expect((await desktopRepo.getLibraryCounts()).historyTotal).toBe(2);

      // 5. Simulate compaction gap on server (peer receiveCursor behind compacted_through_seq).
      await desktopRepo.upsertHistory({
        entryKey: 'prov-a:/show/after-gap',
        titleKey: 'prov-a:/show/after-gap',
        playableKey: 'prov-a:/ep/gap',
        provider: 'prov-a',
        link: '/show/after-gap',
        title: 'After Gap',
        isSeries: true,
        lastPlayedMs: clockRef.now + 50,
        visible: true,
        progressOnly: false,
      });
      const desktopChanges = await desktopRepo.readChangesSince('history', 0);
      expect(desktopChanges.nextCursor).toBeGreaterThan(0);
      await desktopRepo.updatePeerAck((await mobileRepo.getMeta()).installationId, 'history', desktopChanges.nextCursor);
      await desktopRepo.compactChanges('history');
      const report2 = await coordinator.syncWithPeer(server.desktopDeviceId);
      expect(report2.categories[0].usedSnapshot).toBe(true);
      expect((await mobileRepo.getLibraryCounts()).historyTotal).toBe(3);
      // 6. Repair endpoint verifies saved TLS pin and rejects mismatched cert; unpair clears TLS pin.
      await expect(
        coordinator.repairPeerEndpoint(server.desktopDeviceId, wrongServer.endpoint),
      ).rejects.toThrow(/TLS certificate pin mismatch/);
      const repaired = await coordinator.repairPeerEndpoint(server.desktopDeviceId, server.endpoint);
      expect(repaired.endpoint).toBe(server.endpoint);
      expect(await credentials.getTlsPin?.(server.desktopDeviceId)).toBe(server.tlsFingerprint);
      await coordinator.unpairPeer(server.desktopDeviceId);
      expect(await credentials.getTlsPin?.(server.desktopDeviceId)).toBeNull();
      expect(await credentials.getPairKey(server.desktopDeviceId)).toBeNull();

      // 7. Pairing URI missing tls pin is rejected.
      const noPinUri = server.createInvite().replace(/&tls=[0-9a-f]{64}/i, '');
      expect(() => coordinator.inspectPairingUri(noPinUri)).toThrow(/TLS certificate pin/);
    } finally {
      await wrongServer.close();
      await server.close();
      await wrongDesktopRepo.close();
      await desktopRepo.close();
      await mobileRepo.close();
    }
  });
});
