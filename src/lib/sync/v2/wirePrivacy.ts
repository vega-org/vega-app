import {bytesToHex, sha256, utf8ToBytes} from './lanCrypto';
import {getDownloadMediaKey, type SyncedDownload} from '../manifest';
import type {SyncChange} from './types';

const fields = new Set('entryKey titleKey playableKey provider link title poster background episodeTitle seasonTitle episodeJson mediaType isSeries playbackRate lastPlayedMs visible progressOnly versionHlc positionMs durationMs completed sessionId sessionStartedHlc deletedAtMs watchlistLink collectionId id name icon color createdAtMs updatedAtMs externalItemJson mediaKey assetId showName episodeName isSubtitle imdbId synopsis infoUrl sourceLink suggestedFileName digestSha256 totalBytes variant subtitleParentKey skipJson completedAtMs showHero showSearch service sourceJson filtersJson hidden sortOrder scope clearedAtMs entityKind entityKey extraJson sourceAuthor providerValue installed'.split(' '));
const nested = new Set('id title link sourceLink description image seasonNumber episodeNumber skip start end startTime endTime type kind name poster background imdbId tmdbId mediaType year rating overview releaseDate preset genre genres language country sortBy order service listId query value label page provider category media_type sort_by with_genres contentType timePeriod season seasonYear tabId username target listFilter listSlug collectionId importedListId providerValue providerName providerIcon filter categoryType catalogOnly hero filterConfig customFilters key remoteId altTitle userScore status progress totalEpisodes anilistId malId logo directProvider providerLink providerItemId updatedAt'.split(' '));

export function opaqueId(value: string): string {
  return 'portable:' + bytesToHex(sha256(utf8ToBytes(value)));
}

// Retain provider-relative catalog routes. Treat other paths, absolute URLs,
// query parameters and encoded locators as private, including inside keys.
export function portable(value: string): string {
  if (/^#[a-f0-9]{3,8}$/i.test(value)) return value;
  const rest = value.replace(/(^|:)(?:\/(?:movie|show|ep|episode|src|m|tv|series|watch|anime)\/[\w.-]+)+$/i, '$1');
  return /[\\/?#]|%[0-9a-f]{2}|(?:file|content|vega-local|data|blob|https?|ph|assets-library):/i.test(rest)
    ? opaqueId(value) : value;
}

const DISPLAY_TEXT_FIELDS = new Set([
  'title', 'showName', 'episodeName', 'episodeTitle', 'seasonTitle', 'synopsis',
  'name', 'label', 'description', 'overview', 'altTitle', 'username', 'genre',
  'language', 'country', 'season', 'status',
]);

const EMBEDDED_LOCATOR_RE =
  /(?:(?:https?|ftp|file|content|data|blob|ph|assets-library):\/\/\S+|vega-local:\S+|[a-z]:\\[^\s"'<>]+|\/(?:storage|data|sdcard|Users|home|var\/mobile|private\/var)\/[^\s"'<>]+)/gi;

export function sanitizeDisplayText(value: string): string {
  return value.replace(EMBEDDED_LOCATOR_RE, match => `[redacted:${opaqueId(match).slice(9, 17)}]`);
}

// Scrub before legacy normalization can remove URL delimiters and expose query values.
// Preserve provider, edition/variant, and item ID so distinct editions never collide.
export function downloadKey(item: SyncedDownload & {variant?: string | null}): string {
  const safeId = item.id.split('_subtitle_').map(portable).join('_subtitle_');
  const legacyBase = getDownloadMediaKey({
    ...item,
    id: safeId,
    title: portable(item.title),
    showName: item.showName && portable(item.showName),
    seasonTitle: item.seasonTitle && portable(item.seasonTitle),
    imdbId: item.imdbId && portable(item.imdbId),
  });
  const providerPart = item.provider ? portable(item.provider) : '';
  const variantPart = item.variant ? portable(item.variant) : '';
  const editionBits: string[] = [];
  if (providerPart) editionBits.push(`p:${providerPart}`);
  if (variantPart) editionBits.push(`v:${variantPart}`);
  if (safeId) editionBits.push(`id:${opaqueId(safeId).slice(9, 25)}`);
  return editionBits.length > 0 ? `${legacyBase}|${editionBits.join('|')}` : legacyBase;
}

function clean(value: unknown, allowed: Set<string>, depth = 0, fieldName?: string): unknown {
  if (depth > 10) return null;
  if (typeof value === 'string') {
    return fieldName && DISPLAY_TEXT_FIELDS.has(fieldName)
      ? sanitizeDisplayText(value)
      : portable(value);
  }
  if (Array.isArray(value)) return value.map(v => clean(v, nested, depth + 1, fieldName));
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (!allowed.has(k)) continue;
    if (k.endsWith('Json') && typeof v === 'string') {
      try {
        out[k] = JSON.stringify(clean(JSON.parse(v), nested, depth + 1));
      } catch {
        out[k] = null;
      }
    } else {
      out[k] = clean(v, nested, depth + 1, k);
    }
  }
  return out;
}

export function wireRecord<T extends object>(record: T): T {
  return clean(record, fields) as T;
}

const SAFE_MEDIA_EXTENSIONS = new Set([
  'mp4', 'mkv', 'webm', 'mov', 'm4v', 'avi', 'ts', 'mp3', 'm4a', 'aac', 'flac',
  'srt', 'vtt', 'ass', 'ssa', 'sub',
]);

export function sanitizeSuggestedFileName(raw: string, fallbackExt = 'mp4'): string {
  const withoutQuery = raw.split(/[?#]/, 1)[0] ?? '';
  const base = withoutQuery.replace(/\\/g, '/').split('/').pop() ?? '';
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  const dot = cleaned.lastIndexOf('.');
  const rawExt = dot > 0 ? cleaned.slice(dot + 1).toLowerCase() : '';
  const ext = SAFE_MEDIA_EXTENSIONS.has(rawExt) ? rawExt : fallbackExt.replace(/^\./, '').toLowerCase() || 'mp4';
  const stemRaw = (dot > 0 ? cleaned.slice(0, dot) : cleaned).replace(/\.+$/g, '').trim();
  const stem = (stemRaw.length > 0 ? stemRaw : `media-${opaqueId(raw).slice(9, 21)}`).slice(0, 120);
  return `${stem}.${ext}`;
}

export function portableProviderId(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length > 0 &&
    trimmed.toLowerCase() !== 'local' &&
    !trimmed.includes('..') &&
    /^[a-z0-9._-]+(?:\/[a-z0-9._-]+)?$/i.test(trimmed) &&
    trimmed.split('/').every(seg => seg.length > 0 && seg !== '.' && seg !== '..')
  ) {
    return trimmed;
  }
  return portable(value);
}

export function wireChange(change: SyncChange): SyncChange {
  if (change.entityKind === 'provider_state') {
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(change.payloadJson) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
    const safeAuthor = portableProviderId(typeof parsed.sourceAuthor === 'string' ? parsed.sourceAuthor : '');
    const safeValue = portableProviderId(typeof parsed.providerValue === 'string' ? parsed.providerValue : '');
    const safeHlc = portable(change.versionHlc);
    const safeOpId = change.opId.startsWith('snap:provider_state:upsert:')
      ? `snap:provider_state:upsert:${safeAuthor}::${safeValue}:${safeHlc}`
      : portable(change.opId);
    return {
      ...change,
      entityKey: `${safeAuthor}::${safeValue}`,
      opId: safeOpId,
      versionHlc: safeHlc,
      payloadJson: JSON.stringify({
        sourceAuthor: safeAuthor,
        providerValue: safeValue,
        installed: parsed.installed === true,
        updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : 0,
      }),
    };
  }
  let entityKey = portable(change.entityKey);
  if (change.entityKind === 'membership') {
    try {
      const pair = JSON.parse(change.entityKey);
      if (Array.isArray(pair) && pair.length === 2 && pair.every(v => typeof v === 'string')) {
        entityKey = JSON.stringify(pair.map(portable));
      }
    } catch {
      // Invalid legacy keys still pass through portable().
    }
  }
  return {
    ...change,
    entityKey,
    entityKind: portable(change.entityKind),
    opType: portable(change.opType),
    opId: portable(change.opId),
    versionHlc: portable(change.versionHlc),
    payloadJson: JSON.stringify(clean(JSON.parse(change.payloadJson), fields)),
  };
}
