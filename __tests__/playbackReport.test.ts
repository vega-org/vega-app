import {playbackReport} from '../src/lib/player/playbackReport';

it('reports measured playback values and omits source URLs and free-form errors', () => {
  const secret = 'https://example.invalid/video?token=private';
  const error = {codeLabel: 'Error -11828', isNetwork: false, rawMessage: secret};
  const report = playbackReport({version: '5.6.0', server: secret, audio: secret, error,
    info: {uri: secret, format: 'dolbyVision', sourceFormat: 'hdr10', dvProfile: 8,
      width: 3840, height: 2160, route: 'loopback', codec: 'hevc', conversion: secret}});
  expect(report).toContain('3840 × 2160');
  expect(report).toContain('Dolby Vision profile: 8');
  expect(report).toContain('Error code: -11828');
  expect(report).not.toContain(secret);
});

it('leaves unavailable metadata unknown when opening fails', () => {
  const report = playbackReport({version: '5.6.0'});
  expect(report).toContain('Video format: Not reported');
  expect(report).toContain('Resolution: Not reported');
});
