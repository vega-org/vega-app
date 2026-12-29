import {describe, expect, it} from '@jest/globals';
import {defaultDownload, downloadOptions, selectDownload} from '../src/lib/downloadOptions';
import type {DownloadOption, Stream} from '../src/lib/providers/types';

const hlsStream: Stream = {
  server: 'CDN',
  link: 'https://cdn.example/master.m3u8',
  type: 'm3u8',
  headers: {Referer: 'https://provider.example'},
};

const dashStream: Stream = {
  server: 'DASH',
  link: 'https://cdn.example/manifest.mpd',
  type: 'dash',
};

describe('downloadOptions', () => {
  it('returns empty list when downloadOptions is absent or stream uses DRM', () => {
    expect(downloadOptions(hlsStream, false)).toEqual([]);
    expect(
      downloadOptions(
        {
          ...hlsStream,
          drm: {type: 'widevine', licenseServer: 'https://license.example'},
          downloadOptions: [{id: '1080', quality: '1080p', link: 'https://cdn.example/1080.m3u8'}],
        },
        false,
      ),
    ).toEqual([]);
  });

  it('validates HLS, direct file, and DASH track options while rejecting malformed entries', () => {
    const valid: DownloadOption[] = [
      {id: 'hls-muxed', quality: '1080p', audio: 'English', link: 'https://cdn.example/1080.m3u8'},
      {id: 'hls-variant', quality: '720p', variantLink: 'https://cdn.example/720.m3u8'},
      {id: 'hls-sep-audio', quality: '720p', audio: 'Hindi', link: 'https://cdn.example/720.m3u8', audioLink: 'https://cdn.example/hi.m3u8'},
      {id: 'mp4', quality: '480p', link: 'https://cdn.example/480.mp4', type: 'mp4'},
      {
        id: 'dash-ranged',
        quality: '1080p',
        audio: 'English',
        tracks: {
          video: {
            initUrl: 'https://cdn.example/v.mp4',
            initRange: {start: 0, end: 511},
            segments: [{url: 'https://cdn.example/v.mp4', duration: 6, range: {start: 512, end: 2047}}],
          },
          audio: {
            initUrl: 'https://cdn.example/a.mp4',
            segments: [{url: 'https://cdn.example/a.m4s', duration: 6}],
          },
        },
      },
      {
        id: 'dash-no-init',
        quality: '720p',
        tracks: {
          video: {
            segments: [{url: 'https://cdn.example/v720.mp4', duration: 6}],
          },
        },
      },
    ];
    const invalid: any[] = [
      {id: '', link: 'https://cdn.example/empty-id.m3u8'},
      {id: 'hls-muxed', link: 'https://cdn.example/duplicate-id.m3u8'},
      {id: 'bad-url', link: 'file:///etc/passwd'},
      {id: 'non-hls-audio', link: 'https://cdn.example/v.mp4', type: 'mp4', audioLink: 'https://cdn.example/a.m3u8'},
      {id: 'drm-opt', link: 'https://cdn.example/v.mp4', drm: {type: 'clearkey'}},
      {id: 'bad-init-range', tracks: {video: {initRange: {start: 0, end: 10}, segments: [{url: 'https://cdn.example/s.m4s', duration: 4}]}}},
      {id: 'bad-seg-range', tracks: {video: {initUrl: 'https://cdn.example/i.mp4', segments: [{url: 'https://cdn.example/s.m4s', duration: 4, range: {start: 10, end: 5}}]}}},
      {id: 'mixed-tracks-link', link: 'https://cdn.example/a.m3u8', tracks: {video: {initUrl: 'https://cdn.example/i.mp4', segments: [{url: 'https://cdn.example/s.m4s', duration: 4}]}}},
    ];

    expect(downloadOptions({...hlsStream, downloadOptions: [...valid, ...invalid]}, false)).toEqual(valid);
  });

  it('filters unsupported HLS-split and DASH track options on iOS while keeping direct links', () => {
    const stream: Stream = {
      ...dashStream,
      downloadOptions: [
        {id: 'mp4', quality: '1080p', link: 'https://cdn.example/1080.mp4', type: 'mp4'},
        {id: 'hls-direct', quality: '720p', link: 'https://cdn.example/720.m3u8', type: 'm3u8'},
        {id: 'hls-audio', quality: '720p', link: 'https://cdn.example/720.m3u8', type: 'm3u8', audioLink: 'https://cdn.example/a.m3u8'},
        {
          id: 'dash-tracks',
          quality: '1080p',
          tracks: {video: {initUrl: 'https://cdn.example/i.mp4', segments: [{url: 'https://cdn.example/s.m4s', duration: 4}]}},
        },
      ],
    };

    expect(downloadOptions(stream, true).map(option => option.id)).toEqual(['mp4', 'hls-direct']);
    expect(downloadOptions(stream, false).map(option => option.id)).toEqual([
      'mp4',
      'hls-direct',
      'hls-audio',
      'dash-tracks',
    ]);
  });

  it('selects an option while preserving stream headers and defaulting to first option for background downloads', () => {
    const option: DownloadOption = {
      id: 'dash-1080-hi',
      quality: '1080p',
      audio: 'Hindi',
      tracks: {
        video: {initUrl: 'https://cdn.example/v-init.mp4', segments: [{url: 'https://cdn.example/v1.m4s', duration: 4}]},
        audio: {initUrl: 'https://cdn.example/a-init.mp4', segments: [{url: 'https://cdn.example/a1.m4s', duration: 4}]},
      },
    };
    const stream: Stream = {
      ...dashStream,
      headers: {Authorization: 'Bearer token'},
      downloadOptions: [option],
    };

    const selected = selectDownload(stream, option);
    expect(selected).toMatchObject({
      server: 'DASH',
      link: dashStream.link,
      type: 'm3u8',
      quality: '1080p',
      headers: {Authorization: 'Bearer token'},
      downloadOption: option,
      downloadOptions: undefined,
    });
    expect(defaultDownload(stream).downloadOption).toEqual(option);
    expect(defaultDownload(hlsStream)).toBe(hlsStream);
  });
});
