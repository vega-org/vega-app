type VideoInfo = {
  uri?: string; cleared?: boolean; format?: string; sourceFormat?: string;
  codec?: string; route?: string; width?: number; height?: number;
  dvProfile?: number; hdrEligible?: boolean; conversion?: string;
};

export type IOSVideoInfo = VideoInfo;

export type PlaybackDetailItem = {
  label: string;
  value: string;
};

export type PlaybackDetailsData = {
  subtitle: string;
  badges: string[];
  streamRows: PlaybackDetailItem[];
  videoRows: PlaybackDetailItem[];
  errorRows: PlaybackDetailItem[];
};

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

const routeLabels: Record<string, string> = {
  loopback: 'Local proxy',
  remoteBypass: 'Direct stream',
  direct: 'Direct',
  none: 'Standard',
};

const conversionLabels: Record<string, string> = {
  profile7To8: 'Profile 7 to 8',
  profile7To81: 'Profile 7 to 8.1',
  profile7To8_1: 'Profile 7 to 8.1',
};

const serverOptions = [
  'CF Worker',
  'CF Storage',
  'Pixeldrain',
  'GDrive (download only)',
  'Resume Cloud (Fast)',
  'Instant Download',
  'Local Video',
  'Downloaded',
];

const codecOptions = ['HEVC', 'H264', 'H.264', 'AVC', 'H265', 'AV1', 'VP9', 'MPEG4', 'hvc1', 'hev1', 'avc1'];

const audioOptions = [
  'English', 'Hindi', 'Japanese', 'French', 'German', 'Korean', 'Spanish',
  'Italian', 'Chinese', 'Russian', 'Tamil', 'Telugu', 'Malayalam', 'Bengali',
  'Portuguese', 'Arabic', 'Punjabi', 'Marathi', 'Urdu', 'Gujarati', 'Kannada',
];

const conversionOptions = ['none', 'profile7To8', 'profile7To81', 'profile7To8_1'];

const isValidDimension = (n?: number) =>
  typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 65535;

export function playbackReportDetails(args: {
  version: string;
  info?: VideoInfo;
  server?: string;
  audio?: string;
  error?: {codeLabel: string | null; isNetwork: boolean} | null;
}): PlaybackDetailsData {
  const {info, error} = args;
  const videoFormat = format(info?.format);
  const sourceFormat =
    info?.sourceFormat && info.sourceFormat !== info.format
      ? format(info.sourceFormat)
      : undefined;
  const resolution =
    isValidDimension(info?.width) && isValidDimension(info?.height)
      ? `${info!.width} × ${info!.height}`
      : undefined;
  const codec = known(info?.codec, codecOptions);
  const routeKey = known(info?.route, ['loopback', 'remoteBypass', 'direct', 'none']);
  const serverLabel = known(args.server, serverOptions) || 'Other';
  const audioLabel = known(args.audio, audioOptions);
  const dvProfile =
    info?.dvProfile && Number.isInteger(info.dvProfile) && info.dvProfile <= 10 && info.dvProfile > 0
      ? info.dvProfile
      : undefined;
  const conversionKey = info?.conversion
    ? known(info.conversion, conversionOptions)
    : undefined;

  const badges = [
    videoFormat,
    resolution,
    codec,
    dvProfile ? `DV Profile ${dvProfile}` : undefined,
  ].filter((item): item is string => Boolean(item));

  const streamRows: PlaybackDetailItem[] = [
    {label: 'Server', value: serverLabel},
    ...(routeKey ? [{label: 'Route', value: routeLabels[routeKey] || routeKey}] : []),
    ...(audioLabel ? [{label: 'Audio', value: audioLabel}] : []),
  ];

  const videoRows: PlaybackDetailItem[] = [
    ...(videoFormat ? [{label: 'Format', value: videoFormat}] : []),
    ...(sourceFormat ? [{label: 'Source', value: sourceFormat}] : []),
    ...(resolution ? [{label: 'Resolution', value: resolution}] : []),
    ...(codec ? [{label: 'Codec', value: codec}] : []),
    ...(dvProfile ? [{label: 'Dolby Vision', value: `Profile ${dvProfile}`}] : []),
    ...(typeof info?.hdrEligible === 'boolean'
      ? [{label: 'HDR display', value: info.hdrEligible ? 'Yes' : 'No'}]
      : []),
    ...(conversionKey && conversionKey !== 'none'
      ? [{label: 'DV conversion', value: conversionLabels[conversionKey] || 'Reported'}]
      : []),
  ];

  const errorCode = error?.codeLabel?.match(/^Error (-?\d{1,10})$/)?.[1];
  const errorRows: PlaybackDetailItem[] = error
    ? [
        {label: 'Category', value: error.isNetwork ? 'Network' : 'Playback'},
        ...(errorCode ? [{label: 'Code', value: errorCode}] : []),
      ]
    : [];

  return {
    subtitle: `Vega ${args.version} · iOS`,
    badges,
    streamRows,
    videoRows,
    errorRows,
  };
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
  row('Server', known(args.server, serverOptions) || 'Other');
  row('Playback route', known(info?.route, ['loopback', 'remoteBypass', 'direct', 'none']));
  row('Video format', format(info?.format));
  if (info?.sourceFormat && info.sourceFormat !== info.format) row('Source format', format(info.sourceFormat));
  row('Resolution', isValidDimension(info?.width) && isValidDimension(info?.height) ? info!.width + ' × ' + info!.height : undefined);
  row('Video codec', known(info?.codec, codecOptions));
  if (info?.dvProfile && Number.isInteger(info.dvProfile) && info.dvProfile <= 10 && info.dvProfile > 0) row('Dolby Vision profile', String(info.dvProfile));
  if (typeof info?.hdrEligible === 'boolean') row('Display HDR eligible', info.hdrEligible ? 'Yes' : 'No');
  if (info?.conversion) row('Dolby Vision conversion', known(info.conversion, conversionOptions) || 'Reported');
  row('Audio language', known(args.audio, audioOptions));
  if (error) {
    row('Error category', error.isNetwork ? 'Network' : 'Playback');
    row('Error code', error.codeLabel?.match(/^Error (-?\d{1,10})$/)?.[1]);
  }
  return lines.join('\n');
}
