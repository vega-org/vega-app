export const LAN_PROTOCOL_VERSION = 2;

export interface EncryptedEnvelope {
  iv: string;
  ciphertext: string;
}

export interface ParsedPairingUri {
  version: number;
  inviteId: string;
  inviteSecret: string;
  desktopDeviceId: string;
  desktopFingerprint: string;
  desktopName: string;
  endpoints: string[];
  expiresAtMs: number;
  tlsFingerprint?: string;
}

export interface AesGcmProvider {
  randomBytes(length: number): Promise<Uint8Array>;
  encrypt(key: Uint8Array, iv: Uint8Array, aad: Uint8Array, plaintext: Uint8Array): Promise<Uint8Array>;
  decrypt(key: Uint8Array, iv: Uint8Array, aad: Uint8Array, ciphertextWithTag: Uint8Array): Promise<Uint8Array>;
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function utf8ToBytes(value: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(value);
  }
  const out: number[] = [];
  for (let i = 0; i < value.length; i += 1) {
    let code = value.charCodeAt(i);
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + (((code - 0xd800) << 10) | (next - 0xdc00));
        i += 1;
        out.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f),
        );
      } else {
        out.push(0xef, 0xbf, 0xbd);
      }
    } else {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(out);
}

export function bytesToUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8', {fatal: true}).decode(bytes);
  }
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b0 = bytes[i++];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0) {
      const b1 = bytes[i++];
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
    } else if ((b0 & 0xf0) === 0xe0) {
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
    } else {
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      const offset = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (offset >> 10), 0xdc00 + (offset & 0x3ff));
    }
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (clean.length % 2 !== 0 || !/^[0-9a-f]*$/.test(clean)) {
    throw new Error('Invalid hex string');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (a << 16) | (b << 8) | c;
    out += B64_CHARS[(triplet >> 18) & 0x3f];
    out += B64_CHARS[(triplet >> 12) & 0x3f];
    out += i + 1 < bytes.length ? B64_CHARS[(triplet >> 6) & 0x3f] : '=';
    out += i + 2 < bytes.length ? B64_CHARS[triplet & 0x3f] : '=';
  }
  return out;
}

export function base64ToBytes(encoded: string): Uint8Array {
  const clean = encoded.trim().replace(/\s+/g, '');
  if (clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) {
    throw new Error('Invalid base64 string');
  }
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((clean.length / 4) * 3 - pad);
  let pos = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n0 = B64_CHARS.indexOf(clean[i]);
    const n1 = B64_CHARS.indexOf(clean[i + 1]);
    const c2 = clean[i + 2];
    const c3 = clean[i + 3];
    const n2 = c2 === '=' ? 0 : B64_CHARS.indexOf(c2);
    const n3 = c3 === '=' ? 0 : B64_CHARS.indexOf(c3);
    const triplet = (n0 << 18) | (n1 << 12) | (n2 << 6) | n3;
    out[pos++] = (triplet >> 16) & 0xff;
    if (c2 !== '=') out[pos++] = (triplet >> 8) & 0xff;
    if (c3 !== '=') out[pos++] = triplet & 0xff;
  }
  return out;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(encoded: string): Uint8Array {
  const clean = encoded.trim();
  if (!/^[A-Za-z0-9\-_]+$/.test(clean)) {
    throw new Error('Invalid base64url string');
  }
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
  return base64ToBytes(clean.replace(/-/g, '+').replace(/_/g, '/') + pad);
}

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export class Sha256Hasher {
  private h0 = 0x6a09e667;
  private h1 = 0xbb67ae85;
  private h2 = 0x3c6ef372;
  private h3 = 0xa54ff53a;
  private h4 = 0x510e527f;
  private h5 = 0x9b05688c;
  private h6 = 0x1f83d9ab;
  private h7 = 0x5be0cd19;
  private readonly block = new Uint8Array(64);
  private blockLen = 0;
  private totalBytes = 0;
  private readonly w = new Uint32Array(64);

  private processBlock(buf: Uint8Array, offset: number): void {
    const w = this.w;
    for (let i = 0; i < 16; i += 1) {
      const p = offset + i * 4;
      w[i] = ((buf[p] << 24) | (buf[p + 1] << 16) | (buf[p + 2] << 8) | buf[p + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = this.h0;
    let b = this.h1;
    let c = this.h2;
    let d = this.h3;
    let e = this.h4;
    let f = this.h5;
    let g = this.h6;
    let h = this.h7;
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    this.h0 = (this.h0 + a) >>> 0;
    this.h1 = (this.h1 + b) >>> 0;
    this.h2 = (this.h2 + c) >>> 0;
    this.h3 = (this.h3 + d) >>> 0;
    this.h4 = (this.h4 + e) >>> 0;
    this.h5 = (this.h5 + f) >>> 0;
    this.h6 = (this.h6 + g) >>> 0;
    this.h7 = (this.h7 + h) >>> 0;
  }

  update(data: Uint8Array): this {
    if (data.length === 0) return this;
    this.totalBytes += data.length;
    let pos = 0;
    if (this.blockLen > 0) {
      const take = Math.min(64 - this.blockLen, data.length);
      this.block.set(data.subarray(0, take), this.blockLen);
      this.blockLen += take;
      pos += take;
      if (this.blockLen === 64) {
        this.processBlock(this.block, 0);
        this.blockLen = 0;
      }
    }
    while (pos + 64 <= data.length) {
      this.processBlock(data, pos);
      pos += 64;
    }
    if (pos < data.length) {
      this.block.set(data.subarray(pos), 0);
      this.blockLen = data.length - pos;
    }
    return this;
  }

  digest(): Uint8Array {
    const bitLenHigh = Math.floor(this.totalBytes / 0x20000000);
    const bitLenLow = ((this.totalBytes & 0x1fffffff) * 8) >>> 0;
    const padLen = this.blockLen < 56 ? 64 - this.blockLen : 128 - this.blockLen;
    const pad = new Uint8Array(padLen);
    pad[0] = 0x80;
    const view = new DataView(pad.buffer);
    view.setUint32(padLen - 8, bitLenHigh >>> 0, false);
    view.setUint32(padLen - 4, bitLenLow, false);
    this.update(pad);
    this.totalBytes -= padLen;

    const out = new Uint8Array(32);
    const outView = new DataView(out.buffer);
    outView.setUint32(0, this.h0, false);
    outView.setUint32(4, this.h1, false);
    outView.setUint32(8, this.h2, false);
    outView.setUint32(12, this.h3, false);
    outView.setUint32(16, this.h4, false);
    outView.setUint32(20, this.h5, false);
    outView.setUint32(24, this.h6, false);
    outView.setUint32(28, this.h7, false);
    return out;
  }

  digestHex(): string {
    return bytesToHex(this.digest());
  }
}

export function sha256(data: Uint8Array): Uint8Array {
  return new Sha256Hasher().update(data).digest();
}

export function hmacSha256(key: Uint8Array, message: Uint8Array): Uint8Array {
  const blockSize = 64;
  const kBlock = new Uint8Array(blockSize);
  if (key.length > blockSize) {
    kBlock.set(sha256(key));
  } else {
    kBlock.set(key);
  }
  const inner = new Uint8Array(blockSize + message.length);
  const outer = new Uint8Array(blockSize + 32);
  for (let i = 0; i < blockSize; i += 1) {
    inner[i] = kBlock[i] ^ 0x36;
    outer[i] = kBlock[i] ^ 0x5c;
  }
  inner.set(message, blockSize);
  outer.set(sha256(inner), blockSize);
  return sha256(outer);
}

export function hkdfSha256(
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  length: number,
): Uint8Array {
  const effectiveSalt = salt.length > 0 ? salt : new Uint8Array(32);
  const prk = hmacSha256(effectiveSalt, ikm);
  const blocks = Math.ceil(length / 32);
  const out = new Uint8Array(blocks * 32);
  let prev: Uint8Array = new Uint8Array(0);
  for (let i = 1; i <= blocks; i += 1) {
    const input = new Uint8Array(prev.length + info.length + 1);
    input.set(prev, 0);
    input.set(info, prev.length);
    input[input.length - 1] = i;
    prev = hmacSha256(prk, input);
    out.set(prev, (i - 1) * 32);
  }
  return out.slice(0, length);
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function decodeInviteSecret(inviteSecret: string): Uint8Array {
  const bytes = base64UrlToBytes(inviteSecret);
  if (bytes.length !== 32) {
    throw new Error('Invite secret must decode to 32 bytes');
  }
  return bytes;
}

export function computeDesktopFingerprint(desktopDeviceId: string, inviteSecret: string): string {
  const digest = sha256(utf8ToBytes(`vega-sync-v2-fp:${desktopDeviceId}:${inviteSecret}`));
  return bytesToHex(digest.slice(0, 16));
}

export function computePairProof(
  inviteSecret: string,
  inviteId: string,
  phoneDeviceId: string,
  phoneNonce: string,
): string {
  const secret = decodeInviteSecret(inviteSecret);
  const msg = utf8ToBytes(`vega-sync-v2-pair-req:${inviteId}:${phoneDeviceId}:${phoneNonce}`);
  return bytesToHex(hmacSha256(secret, msg));
}

export function derivePairKey(
  inviteSecret: string,
  desktopDeviceId: string,
  phoneDeviceId: string,
  inviteId: string,
  phoneNonce: string,
): Uint8Array {
  const secret = decodeInviteSecret(inviteSecret);
  const salt = utf8ToBytes(`${desktopDeviceId}|${phoneDeviceId}`);
  const info = utf8ToBytes(`vega-sync-v2-pair-key:${inviteId}:${phoneNonce}`);
  return hkdfSha256(salt, secret, info, 32);
}

export function computeConfirmationCode(
  pairKey: Uint8Array,
  desktopDeviceId: string,
  phoneDeviceId: string,
  inviteId: string,
): string {
  const mac = hmacSha256(
    pairKey,
    utf8ToBytes(`vega-sync-v2-sas:${desktopDeviceId}:${phoneDeviceId}:${inviteId}`),
  );
  const view = new DataView(mac.buffer, mac.byteOffset, 4);
  return String(view.getUint32(0, false) % 1_000_000).padStart(6, '0');
}

export function computeKeyFingerprint(pairKey: Uint8Array): string {
  const prefix = utf8ToBytes('vega-sync-v2-key-fp:');
  const combined = new Uint8Array(prefix.length + pairKey.length);
  combined.set(prefix, 0);
  combined.set(pairKey, prefix.length);
  return bytesToHex(sha256(combined));
}

export function deriveHelloKey(
  pairKey: Uint8Array,
  peerDeviceId: string,
  desktopDeviceId: string,
  clientNonce: string,
): Uint8Array {
  return hkdfSha256(
    utf8ToBytes(clientNonce),
    pairKey,
    utf8ToBytes(`vega-sync-v2-hello:${peerDeviceId}:${desktopDeviceId}`),
    32,
  );
}

export function deriveSessionKey(
  pairKey: Uint8Array,
  sessionId: string,
  peerDeviceId: string,
  desktopDeviceId: string,
  clientNonce: string,
  serverNonce: string,
): Uint8Array {
  return hkdfSha256(
    utf8ToBytes(`${clientNonce}|${serverNonce}`),
    pairKey,
    utf8ToBytes(`vega-sync-v2-session:${sessionId}:${peerDeviceId}:${desktopDeviceId}`),
    32,
  );
}

export function helloC2sAad(peerDeviceId: string, clientNonce: string): Uint8Array {
  return utf8ToBytes(`hello:c2s:${peerDeviceId}:${clientNonce}`);
}

export function helloS2cAad(
  peerDeviceId: string,
  clientNonce: string,
  serverNonce: string,
): Uint8Array {
  return utf8ToBytes(`hello:s2c:${peerDeviceId}:${clientNonce}:${serverNonce}`);
}

export function rpcC2sAad(sessionId: string, seq: number): Uint8Array {
  return utf8ToBytes(`rpc:c2s:${sessionId}:${seq}`);
}

export function rpcS2cAad(sessionId: string, seq: number): Uint8Array {
  return utf8ToBytes(`rpc:s2c:${sessionId}:${seq}`);
}

export function fileC2sAad(
  sessionId: string,
  seq: number,
  transferId: string,
  offset: number,
  len: number,
  chunkSha256: string,
): Uint8Array {
  return utf8ToBytes(`file:c2s:${sessionId}:${seq}:${transferId}:${offset}:${len}:${chunkSha256}`);
}

export function fileS2cAad(
  sessionId: string,
  seq: number,
  mediaKey: string,
  offset: number,
  len: number,
  chunkSha256: string,
): Uint8Array {
  return utf8ToBytes(`file:s2c:${sessionId}:${seq}:${mediaKey}:${offset}:${len}:${chunkSha256}`);
}

export async function sealBinaryFrameWithIv(
  provider: AesGcmProvider,
  key: Uint8Array,
  iv: Uint8Array,
  aad: Uint8Array,
  plaintext: Uint8Array,
): Promise<Uint8Array> {
  if (iv.length !== 12) {
    throw new Error('Binary frame IV must be 12 bytes');
  }
  const ciphertext = await provider.encrypt(key, iv, aad, plaintext);
  const frame = new Uint8Array(12 + ciphertext.length);
  frame.set(iv, 0);
  frame.set(ciphertext, 12);
  return frame;
}

export async function sealBinaryFrame(
  provider: AesGcmProvider,
  key: Uint8Array,
  aad: Uint8Array,
  plaintext: Uint8Array,
): Promise<Uint8Array> {
  const iv = await provider.randomBytes(12);
  return sealBinaryFrameWithIv(provider, key, iv, aad, plaintext);
}

export async function openBinaryFrame(
  provider: AesGcmProvider,
  key: Uint8Array,
  aad: Uint8Array,
  frame: Uint8Array,
): Promise<Uint8Array> {
  if (frame.length < 28) {
    throw new Error('Binary frame too short');
  }
  const iv = frame.subarray(0, 12);
  const ciphertext = frame.subarray(12);
  return provider.decrypt(key, iv, aad, ciphertext);
}

export async function sealJsonWithIv(
  provider: AesGcmProvider,
  key: Uint8Array,
  iv: Uint8Array,
  aad: Uint8Array,
  payload: unknown,
): Promise<EncryptedEnvelope> {
  const plaintext = utf8ToBytes(JSON.stringify(payload));
  const ciphertext = await provider.encrypt(key, iv, aad, plaintext);
  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(ciphertext),
  };
}

export async function sealJson(
  provider: AesGcmProvider,
  key: Uint8Array,
  aad: Uint8Array,
  payload: unknown,
): Promise<EncryptedEnvelope> {
  const iv = await provider.randomBytes(12);
  return sealJsonWithIv(provider, key, iv, aad, payload);
}

export async function openJson<T>(
  provider: AesGcmProvider,
  key: Uint8Array,
  aad: Uint8Array,
  envelope: EncryptedEnvelope,
): Promise<T> {
  const iv = base64ToBytes(envelope.iv);
  if (iv.length !== 12) {
    throw new Error('Envelope IV must be 12 bytes');
  }
  const ciphertext = base64ToBytes(envelope.ciphertext);
  if (ciphertext.length < 16) {
    throw new Error('Envelope ciphertext too short');
  }
  const plaintext = await provider.decrypt(key, iv, aad, ciphertext);
  return JSON.parse(bytesToUtf8(plaintext)) as T;
}

export function buildPairingUri(params: {
  inviteId: string;
  inviteSecret: string;
  desktopDeviceId: string;
  desktopFingerprint: string;
  desktopName: string;
  endpoints: string[];
  expiresAtMs: number;
  tlsFingerprint?: string;
}): string {
  const base =
    `vega-sync://pair?v=${LAN_PROTOCOL_VERSION}` +
    `&id=${encodeURIComponent(params.inviteId)}` +
    `&s=${encodeURIComponent(params.inviteSecret)}` +
    `&d=${encodeURIComponent(params.desktopDeviceId)}` +
    `&fp=${encodeURIComponent(params.desktopFingerprint)}` +
    `&n=${encodeURIComponent(params.desktopName)}` +
    `&e=${encodeURIComponent(params.endpoints.join(','))}` +
    `&exp=${params.expiresAtMs}`;
  const tlsPin = params.tlsFingerprint?.trim().toLowerCase();
  return tlsPin ? `${base}&tls=${encodeURIComponent(tlsPin)}` : base;
}

export function parsePairingUri(uri: string): ParsedPairingUri {
  const trimmed = uri.trim();
  const prefix = 'vega-sync://pair?';
  if (!trimmed.startsWith(prefix)) {
    throw new Error('Unsupported pairing URI scheme');
  }
  const query = trimmed.slice(prefix.length);
  const fields = new Map<string, string>();
  for (const part of query.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    if (eq <= 0) {
      throw new Error('Malformed pairing URI parameter');
    }
    fields.set(part.slice(0, eq), decodeURIComponent(part.slice(eq + 1)));
  }
  const version = Number(fields.get('v'));
  if (version !== LAN_PROTOCOL_VERSION) {
    throw new Error(`Unsupported pairing protocol version: ${fields.get('v') ?? 'missing'}`);
  }
  const inviteId = fields.get('id')?.trim() ?? '';
  const inviteSecret = fields.get('s')?.trim() ?? '';
  const desktopDeviceId = fields.get('d')?.trim() ?? '';
  const desktopFingerprint = fields.get('fp')?.trim().toLowerCase() ?? '';
  const desktopName = fields.get('n') ?? 'Vega Desktop';
  const endpointsRaw = fields.get('e') ?? '';
  const expiresAtMs = Number(fields.get('exp'));

  if (!inviteId) throw new Error('Missing invite id');
  decodeInviteSecret(inviteSecret);
  if (!desktopDeviceId) throw new Error('Missing desktop device id');
  if (desktopFingerprint.length !== 32) throw new Error('Missing or invalid desktop fingerprint');
  const expectedFp = computeDesktopFingerprint(desktopDeviceId, inviteSecret);
  if (!constantTimeEqual(expectedFp, desktopFingerprint)) {
    throw new Error('Desktop fingerprint mismatch');
  }
  const endpoints = endpointsRaw
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
  if (endpoints.length === 0) throw new Error('Pairing URI contains no endpoints');
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= 0) throw new Error('Missing pairing expiry');
  const rawTls = fields.get('tls')?.trim().toLowerCase();
  if (rawTls !== undefined && !/^[0-9a-f]{64}$/.test(rawTls)) {
    throw new Error('Invalid TLS certificate fingerprint');
  }

  return {
    version,
    inviteId,
    inviteSecret,
    desktopDeviceId,
    desktopFingerprint: expectedFp,
    desktopName,
    endpoints,
    expiresAtMs,
    ...(rawTls ? {tlsFingerprint: rawTls} : {}),
  };
}

export function createExpoAesGcmProvider(): AesGcmProvider {
  const loadExpoCrypto = () =>
    require('expo-crypto') as {
      getRandomBytesAsync(byteCount: number): Promise<Uint8Array>;
      AESEncryptionKey: {
        import(bytes: Uint8Array): Promise<unknown>;
      };
      AESSealedData: {
        fromParts(iv: Uint8Array, ciphertextWithTag: Uint8Array, tagLength?: number): unknown;
      };
      aesEncryptAsync(
        plaintext: Uint8Array,
        key: unknown,
        options: {nonce: {bytes: Uint8Array}; additionalData: Uint8Array; tagLength: number},
      ): Promise<{
        ciphertext(options: {includeTag: boolean; encoding: 'bytes'}): Promise<Uint8Array>;
      }>;
      aesDecryptAsync(
        sealedData: unknown,
        key: unknown,
        options: {additionalData: Uint8Array; output: 'bytes'},
      ): Promise<Uint8Array>;
    };

  return {
    async randomBytes(length) {
      return loadExpoCrypto().getRandomBytesAsync(length);
    },
    async encrypt(key, iv, aad, plaintext) {
      const mod = loadExpoCrypto();
      const importedKey = await mod.AESEncryptionKey.import(key);
      const sealed = await mod.aesEncryptAsync(plaintext, importedKey, {
        nonce: {bytes: iv},
        additionalData: aad,
        tagLength: 16,
      });
      return sealed.ciphertext({includeTag: true, encoding: 'bytes'});
    },
    async decrypt(key, iv, aad, ciphertextWithTag) {
      const mod = loadExpoCrypto();
      const importedKey = await mod.AESEncryptionKey.import(key);
      const sealed = mod.AESSealedData.fromParts(iv, ciphertextWithTag, 16);
      return mod.aesDecryptAsync(sealed, importedKey, {
        additionalData: aad,
        output: 'bytes',
      });
    },
  };
}
