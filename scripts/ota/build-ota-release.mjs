#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

const require = createRequire(import.meta.url);
const codeSigning = require('@expo/code-signing-certificates');

const SOURCE_REPO_URL = 'https://github.com/vega-org/vega-app';
const OTA_REPO_URL = 'https://github.com/vega-org/vega-ota';
const ALLOWED_CHANNELS = new Set(['stable', 'beta', 'internal']);
const DEFAULT_CAST_SERVICE_URL = 'https://cast.vega-app.in/vega-cast/v1';

const CONTENT_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2',
  json: 'application/json',
  js: 'application/javascript',
  hbc: 'application/javascript',
};

function getContentType(ext) {
  const normalized = String(ext || '').replace(/^\./, '').toLowerCase();
  return CONTENT_TYPES[normalized] || 'application/octet-stream';
}

function hashFile(filePath) {
  const bytes = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(bytes).digest();
  const md5 = crypto.createHash('md5').update(bytes).digest('hex');
  return {
    base64url: sha256.toString('base64url'),
    hex: sha256.toString('hex'),
    md5,
  };
}

export function buildOtaRelease({
  exportDir,
  outDir,
  releaseTag,
  runtimeVersion,
  appVersion = '5.6.0',
  channel = 'stable',
  commitSha,
  runId = '',
  releaseNotes = '',
  privateKeyPem,
  publicCertPem,
  keyId = 'vega-ota-main',
}) {
  if (!releaseTag) throw new Error('releaseTag is required');
  if (!runtimeVersion) throw new Error('runtimeVersion is required');
  if (!ALLOWED_CHANNELS.has(channel)) {
    throw new Error(`Invalid channel "${channel}". Expected "stable", "beta", or "internal".`);
  }
  if (!commitSha) throw new Error('commitSha is required');
  if (!privateKeyPem) throw new Error('privateKeyPem is required');
  if (!publicCertPem) throw new Error('publicCertPem is required');

  const metadataPath = path.join(exportDir, 'metadata.json');
  if (!fs.existsSync(metadataPath)) {
    throw new Error(`Missing expo export metadata.json at ${metadataPath}`);
  }

  const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  const fileMetadata = metadata.fileMetadata || {};
  const platforms = ['android', 'ios'].filter(p => Boolean(fileMetadata[p]?.bundle));
  if (platforms.length === 0) {
    throw new Error('No android or ios bundles found in metadata.json');
  }

  const privateKey = codeSigning.convertPrivateKeyPEMToPrivateKey(privateKeyPem);
  const certificate = codeSigning.convertCertificatePEMToCertificate(publicCertPem);

  const assetsOutDir = path.join(outDir, 'assets');
  fs.mkdirSync(assetsOutDir, {recursive: true});

  const downloadBase = `${OTA_REPO_URL}/releases/download/${encodeURIComponent(releaseTag)}`;
  const shortSha = commitSha.slice(0, 7);
  const commitUrl = `${SOURCE_REPO_URL}/commit/${commitSha}`;
  const runUrl = runId ? `${SOURCE_REPO_URL}/actions/runs/${runId}` : `${SOURCE_REPO_URL}/actions`;
  const releaseUrl = `${OTA_REPO_URL}/releases/tag/${encodeURIComponent(releaseTag)}`;
  const createdAt = new Date().toISOString();

  const copiedAssets = new Set();
  const summaries = {};

  for (const platform of platforms) {
    const platformMeta = fileMetadata[platform];
    const bundleSrc = path.join(exportDir, platformMeta.bundle);
    if (!fs.existsSync(bundleSrc)) {
      throw new Error(`Missing ${platform} bundle at ${bundleSrc}`);
    }

    const bundleHashes = hashFile(bundleSrc);
    const bundleExt = path.extname(bundleSrc) || '.hbc';
    const bundleFileName = `bundle-${platform}-${bundleHashes.hex.slice(0, 16)}${bundleExt}`;
    const bundleDest = path.join(assetsOutDir, bundleFileName);
    if (!copiedAssets.has(bundleFileName)) {
      fs.copyFileSync(bundleSrc, bundleDest);
      copiedAssets.add(bundleFileName);
    }

    const manifestAssets = [];
    const seenAssetKeys = new Set();
    for (const asset of platformMeta.assets || []) {
      const assetSrc = path.join(exportDir, asset.path);
      if (!fs.existsSync(assetSrc)) {
        throw new Error(`Missing asset at ${assetSrc}`);
      }
      const hashes = hashFile(assetSrc);
      if (seenAssetKeys.has(hashes.md5)) {
        continue;
      }
      seenAssetKeys.add(hashes.md5);
      const ext = String(asset.ext || '').replace(/^\./, '');
      const fileExtension = ext ? `.${ext}` : '';
      const assetFileName = `asset-${hashes.hex.slice(0, 24)}${fileExtension}`;
      const assetDest = path.join(assetsOutDir, assetFileName);
      if (!copiedAssets.has(assetFileName)) {
        fs.copyFileSync(assetSrc, assetDest);
        copiedAssets.add(assetFileName);
      }

      manifestAssets.push({
        key: hashes.md5,
        contentType: getContentType(ext),
        fileExtension,
        url: `${downloadBase}/${assetFileName}`,
        hash: hashes.base64url,
      });
    }

    const manifest = {
      id: crypto.randomUUID(),
      createdAt,
      runtimeVersion,
      launchAsset: {
        key: bundleHashes.md5,
        contentType: 'application/javascript',
        url: `${downloadBase}/${bundleFileName}`,
        hash: bundleHashes.base64url,
      },
      assets: manifestAssets,
      metadata: {},
      extra: {
        expoClient: {
          name: 'Vega',
          slug: 'vega',
          version: appVersion,
          extra: {
            vegaCastServiceUrl: DEFAULT_CAST_SERVICE_URL,
          },
        },
        vegaOta: {
          commitSha,
          shortSha,
          commitUrl,
          runId: String(runId || ''),
          runUrl,
          releaseTag,
          releaseUrl,
          releaseNotes: String(releaseNotes || '').trim(),
          channel,
          bundleSha256: bundleHashes.hex,
        },
      },
    };

    const manifestJson = JSON.stringify(manifest);
    const manifestSha256 = crypto
      .createHash('sha256')
      .update(manifestJson, 'utf8')
      .digest('hex');
    const signature = codeSigning.signBufferRSASHA256AndVerify(
      privateKey,
      certificate,
      Buffer.from(manifestJson, 'utf8'),
    );
    const signatureHeader = `sig="${signature}", keyid="${keyId}", alg="rsa-v1_5-sha256"`;
    const pointerPayload = {
      schema: 1,
      manifest: manifestJson,
      signature: signatureHeader,
      manifestSha256,
    };

    fs.writeFileSync(path.join(outDir, `manifest-${platform}.json`), manifestJson, 'utf8');
    fs.writeFileSync(path.join(outDir, `manifest-${platform}.sig`), `${signatureHeader}\n`, 'utf8');
    fs.writeFileSync(
      path.join(outDir, `pointer-${platform}.json`),
      JSON.stringify(pointerPayload),
      'utf8',
    );

    summaries[platform] = {
      id: manifest.id,
      bundleFileName,
      bundleSha256: bundleHashes.hex,
      manifestSha256,
      assetCount: manifestAssets.length,
    };
  }

  const summary = {
    releaseTag,
    runtimeVersion,
    channel,
    commitSha,
    shortSha,
    commitUrl,
    runUrl,
    releaseUrl,
    platforms: summaries,
  };
  fs.writeFileSync(path.join(outDir, 'release-summary.json'), JSON.stringify(summary, null, 2), 'utf8');
  return summary;
}

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      i++;
    } else {
      args[key] = 'true';
    }
  }
  return args;
}

if (
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const args = parseCliArgs(process.argv.slice(2));
  const publicCertPath = args['public-cert'] || path.resolve('certs/ota-public.pem');
  const privateKeyPem = args['private-key-file']
    ? fs.readFileSync(args['private-key-file'], 'utf8')
    : process.env.OTA_CODE_SIGNING_PRIVATE_KEY;

  const summary = buildOtaRelease({
    exportDir: path.resolve(args['export-dir'] || 'dist-ota'),
    outDir: path.resolve(args['out-dir'] || 'dist-ota-release'),
    releaseTag: args['release-tag'] || process.env.OTA_RELEASE_TAG,
    runtimeVersion: args['runtime-version'] || process.env.OTA_RUNTIME_VERSION,
    appVersion: args['app-version'] || process.env.OTA_APP_VERSION || '5.6.0',
    channel: args.channel || process.env.OTA_CHANNEL || 'stable',
    commitSha: args['commit-sha'] || process.env.GITHUB_SHA,
    runId: args['run-id'] || process.env.GITHUB_RUN_ID || '',
    releaseNotes: args['release-notes'] ?? process.env.OTA_RELEASE_NOTES ?? '',
    privateKeyPem,
    publicCertPem: fs.readFileSync(publicCertPath, 'utf8'),
  });

  console.log('Built signed OTA release:', JSON.stringify(summary, null, 2));
}
