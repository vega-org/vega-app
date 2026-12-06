import {playbackReport, playbackReportDetails} from '../src/lib/player/playbackReport';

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

it('builds structured playback detail sections without unreported video clutter', () => {
  const details = playbackReportDetails({version: '5.6.0', server: 'CF Storage'});
  expect(details.subtitle).toBe('Vega 5.6.0 · iOS');
  expect(details.badges).toEqual([]);
  expect(details.streamRows).toEqual([{label: 'Server', value: 'CF Storage'}]);
  expect(details.videoRows).toEqual([]);
  expect(details.errorRows).toEqual([]);

  const active = playbackReportDetails({
    version: '5.6.0',
    server: 'Pixeldrain',
    audio: 'English',
    info: {format: 'dolbyVision', codec: 'hevc', width: 3840, height: 2160, route: 'loopback', dvProfile: 8},
  });
  expect(active.badges).toEqual(['Dolby Vision', '3840 × 2160', 'HEVC', 'DV Profile 8']);
  expect(active.streamRows).toEqual([
    {label: 'Server', value: 'Pixeldrain'},
    {label: 'Route', value: 'Local proxy'},
    {label: 'Audio', value: 'English'},
  ]);
});
