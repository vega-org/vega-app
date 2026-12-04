type VideoInfo = {
  uri?: string; cleared?: boolean; format?: string; sourceFormat?: string;
  codec?: string; route?: string; width?: number; height?: number;
  dvProfile?: number; hdrEligible?: boolean; conversion?: string;
};

export type IOSVideoInfo = VideoInfo;

function known(value: unknown, options: string[]) {
  return typeof value === 'string'
    ? options.find(option => option.toLowerCase() === value.toLowerCase())
    : undefined;
}

const formats: Record<string, string> = {
  sdr: 'SDR', hdr10: 'HDR10', hdr10Plus: 'HDR10+', dolbyVision: 'Dolby Vision', hlg: 'HLG',
};
function format(value?: string) {
  return value && Object.prototype.hasOwnProperty.call(formats, value) ? formats[value] : undefined;
}

// Only export recognized values. Provider labels and native error descriptions
// can contain signed URLs, file paths, or request headers.
export function playbackReport(args: {
  version: string; info?: VideoInfo; server?: string; audio?: string;
  error?: {codeLabel: string | null; isNetwork: boolean} | null;
}) {
  const {info, error} = args;
  const lines = ['Vega ' + args.version + ' · iOS'];
  const row = (label: string, value?: string) => lines.push(label + ': ' + (value || 'Not reported'));
  row('Server', known(args.server, ['CF Worker', 'CF Storage', 'Pixeldrain', 'GDrive (download only)', 'Resume Cloud (Fast)', 'Instant Download', 'Local Video', 'Downloaded']) || 'Other');
  row('Playback route', known(info?.route, ['loopback', 'remoteBypass', 'direct', 'none']));
  row('Video format', format(info?.format));
  if (info?.sourceFormat && info.sourceFormat !== info.format) row('Source format', format(info.sourceFormat));
  const dimension = (n?: number) => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 65535;
  row('Resolution', dimension(info?.width) && dimension(info?.height) ? info!.width + ' × ' + info!.height : undefined);
  row('Video codec', known(info?.codec, ['HEVC','H264','H.264','AVC','H265','AV1','VP9','MPEG4','hvc1','hev1','avc1']));
  if (info?.dvProfile && Number.isInteger(info.dvProfile) && info.dvProfile <= 10 && info.dvProfile > 0) row('Dolby Vision profile', String(info.dvProfile));
  if (typeof info?.hdrEligible === 'boolean') row('Display HDR eligible', info.hdrEligible ? 'Yes' : 'No');
  if (info?.conversion) row('Dolby Vision conversion', known(info.conversion, ['none','profile7To8','profile7To81','profile7To8_1']) || 'Reported');
  row('Audio language', known(args.audio, ['English','Hindi','Japanese','French','German','Korean','Spanish','Italian','Chinese','Russian','Tamil','Telugu','Malayalam','Bengali','Portuguese','Arabic','Punjabi','Marathi','Urdu','Gujarati','Kannada']));
  if (error) {
    row('Error category', error.isNetwork ? 'Network' : 'Playback');
    row('Error code', error.codeLabel?.match(/^Error (-?\d{1,10})$/)?.[1]);
  }
  return lines.join('\n');
}
