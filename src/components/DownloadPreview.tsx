import {formatDownloadBytes} from '../lib/downloadFormatting';
import React, {useEffect, useState} from 'react';
import {Text, TouchableOpacity, View} from 'react-native';
import {BottomSheetScrollView} from '@gorhom/bottom-sheet';
import type {DownloadStream} from '../lib/downloadOptions';
import {multipartMinimum, probeDownload, type RangeInfo} from '../lib/downloadRangeProbe';
import {getDownloadLocationDisplayValue} from '../lib/downloadLocation';
import {settingsStorage} from '../lib/storage';
import {formatP2pText} from '../lib/torrentStream';
import {useM3Colors} from '../theme/M3PaletteContext';

export default function DownloadPreview({stream, confirm, back}: {
  stream: DownloadStream; confirm: (connections: number) => void; back: () => void;
}) {
  const colors = useM3Colors();
  const [info, setInfo] = useState<RangeInfo | null>(null);
  const [connections, setConnections] = useState(0);
  const direct = /^https?:/i.test(stream.link) && stream.type !== 'm3u8' && !/\.m3u8(?:[?#]|$)/i.test(stream.link);
  useEffect(() => {
    const controller = new AbortController();
    setInfo(null);
    setConnections(0);
    if (direct) probeDownload(stream.link, stream.headers, controller.signal).then(result => {
      if (!controller.signal.aborted) setInfo(result);
    });
    return () => controller.abort();
  }, [stream, direct]);
  const parallel = !!(info?.ranges && (info.etag || info.lastModified) && info.size && info.size >= multipartMinimum);
  const rows = [
    ['Server', formatP2pText(stream.server || 'Unknown')],
    ...(stream.quality ? [['Quality', formatP2pText(stream.quality)]] : []),
    ...(stream.downloadOption?.audio ? [['Audio', formatP2pText(stream.downloadOption.audio)]] : []),
    ['File size', info?.size ? formatDownloadBytes(info.size) : direct && !info ? 'Checking…' : 'Unknown'],
    ['Resume support', direct && !info ? 'Checking…' : info?.ranges === undefined ? 'Unknown' : info.ranges ? 'Byte ranges supported' : 'Unavailable'],
    ['Save to', getDownloadLocationDisplayValue(settingsStorage.getDownloadLocationConfig())],
  ];
  return <BottomSheetScrollView contentContainerStyle={{paddingBottom: 40, gap: 16}}>
    <Text accessibilityRole="header" style={{fontSize: 21, fontWeight: '700', color: colors.onSurface}}>Download details</Text>
    <View style={{backgroundColor: colors.surfaceContainerHighest, borderRadius: 16, paddingHorizontal: 16}}>
    {rows.map(([label, value], index) => <View key={label} style={{minHeight: 46, paddingVertical: 10, alignItems: 'center',
      borderBottomWidth: index === rows.length - 1 ? 0 : 0.5, borderColor: colors.outlineVariant, flexDirection: 'row', justifyContent: 'space-between', gap: 12}}>
      <Text style={{color: colors.onSurfaceVariant}}>{label}</Text>
      <Text style={{color: colors.onSurface, flexShrink: 1, textAlign: 'right'}}>{value}</Text>
    </View>)}
    </View>
    {parallel && <View>
      <Text style={{color: colors.onSurfaceVariant}}>Connections{connections === 0 ? ' · Auto (up to 4)' : ''}</Text>
      <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8}}>
        {[0, 1, 2, 4, 6].map(value => <TouchableOpacity key={value} accessibilityRole="radio"
          accessibilityState={{selected: connections === value}} onPress={() => setConnections(value)}
          style={{paddingHorizontal: 12, minHeight: 44, justifyContent: 'center', borderRadius: 12,
            backgroundColor: connections === value ? colors.primaryContainer : colors.surfaceContainerHighest}}>
          <Text style={{color: connections === value ? colors.onPrimaryContainer : colors.onSurface}}>{value || 'Auto'}</Text>
        </TouchableOpacity>)}
      </View>
    </View>}
    <View style={{flexDirection: 'row', justifyContent: 'flex-end', gap: 12}}>
      <TouchableOpacity accessibilityRole="button" onPress={back} style={{padding: 14}}>
        <Text style={{color: colors.onSurface}}>Back</Text>
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" onPress={() => confirm(parallel ? connections : 1)}
        style={{flex: 1, alignItems: 'center', padding: 14, borderRadius: 14, backgroundColor: colors.primary}}>
        <Text style={{color: colors.onPrimary}}>Download</Text>
      </TouchableOpacity>
    </View>
  </BottomSheetScrollView>;
}
