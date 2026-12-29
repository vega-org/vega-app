import {Platform} from 'react-native';
import type {DownloadByteRange, DownloadOption, DownloadTrack, Stream} from './providers/types';

export type DownloadStream = Stream & {
  downloadOption?: DownloadOption;
};

const isUrl = (value: unknown): value is string =>
  typeof value === 'string' && /^https?:\/\/[^\s/]+(?:[/?#]|$)/i.test(value);

const validRange = (range: unknown): range is DownloadByteRange =>
  Boolean(range) &&
  typeof range === 'object' &&
  Number.isSafeInteger((range as DownloadByteRange).start) &&
  Number.isSafeInteger((range as DownloadByteRange).end) &&
  (range as DownloadByteRange).start >= 0 &&
  (range as DownloadByteRange).end >= (range as DownloadByteRange).start;

const validTrack = (track: DownloadTrack) =>
  Boolean(track) &&
  (track.initUrl === undefined ? track.initRange === undefined : isUrl(track.initUrl)) &&
  (track.initRange === undefined || validRange(track.initRange)) &&
  Array.isArray(track.segments) &&
  track.segments.length > 0 &&
  track.segments.every(segment =>
    isUrl(segment?.url) &&
    Number.isFinite(segment.duration) &&
    segment.duration > 0 &&
    (segment.range === undefined || validRange(segment.range)),
  );

export function downloadOptions(stream: Stream, ios = Platform?.OS === 'ios') {
  if (stream.drm || !Array.isArray(stream.downloadOptions)) return [];
  const ids = new Set<string>();
  const choices: DownloadOption[] = [];
  for (const option of stream.downloadOptions) {
    if (!option || typeof option.id !== 'string' || !option.id.trim() ||
        ids.has(option.id) || Boolean((option as {drm?: unknown}).drm) ||
        [option.quality, option.audio].some(label =>
          label !== undefined && (typeof label !== 'string' || !label.trim()))) continue;
    const {link, variantLink, audioLink, tracks} = option;
    if (ios && (tracks || variantLink || audioLink)) continue;
    if (tracks) {
      if (link || variantLink || audioLink || option.type ||
          !validTrack(tracks.video) ||
          (tracks.audio !== undefined && !validTrack(tracks.audio))) continue;
    } else {
      const type = option.type ?? stream.type;
      if (!['m3u8', 'mp4', 'mkv'].includes(type) ||
          (!link && !variantLink && !audioLink) ||
          !isUrl(link ?? stream.link) ||
          (variantLink !== undefined && !isUrl(variantLink)) ||
          (audioLink !== undefined && !isUrl(audioLink)) ||
          (type !== 'm3u8' && (variantLink || audioLink))) continue;
    }
    ids.add(option.id);
    choices.push(option);
  }
  return choices;
}

export function selectDownload(stream: Stream, option: DownloadOption): DownloadStream {
  return {
    ...stream,
    downloadOptions: undefined,
    downloadOption: option,
    link: option.link ?? stream.link,
    type: option.tracks ? 'm3u8' : option.type ?? stream.type,
    quality: option.quality ?? stream.quality,
  };
}

// Background downloads have no picker. Prefer the first option in provider order.
export function defaultDownload(stream: Stream): DownloadStream {
  const first = downloadOptions(stream)[0];
  return first ? selectDownload(stream, first) : stream;
}
