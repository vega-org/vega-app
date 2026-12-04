import React from 'react';
import {StyleSheet, View} from 'react-native';
import type {DownloadConnectionDetails} from '../../../lib/zustand/downloadConnectionsStore';

const fillWidth = (fraction: number): `${number}%` =>
  `${Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) * 100 : 0}%`;

const DownloadProgressBar = ({
  progress,
  color,
  parts,
}: {
  progress: number;
  color: string;
  parts?: DownloadConnectionDetails['parts'];
}) => {
  if (parts && parts.length > 1 && parts.every(part => part.total > 0)) {
    return (
      <View className="h-1.5 w-full flex-row overflow-hidden rounded-full" style={{gap: StyleSheet.hairlineWidth}}>
        {parts.map((part, index) => (
          <View key={index} className="h-full bg-white/10" style={{flexGrow: part.total, flexBasis: 0}}>
            <View className="h-full" style={{width: fillWidth(part.bytes / part.total), backgroundColor: color}} />
          </View>
        ))}
      </View>
    );
  }

  return (
    <View className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
      <View className="h-full rounded-full" style={{width: fillWidth(progress), backgroundColor: color}} />
    </View>
  );
};

export default DownloadProgressBar;
