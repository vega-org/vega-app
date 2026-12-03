import {NativeModules, NativeEventEmitter} from 'react-native';
import useDownloadsStore from '../zustand/downloadsStore';
import {cleanupDownloadStaging} from '../downloadDestination';
import type {DownloadBackend, DownloadBackendContext} from './types';

const native = () => {
  if (!NativeModules.VegaHLS) throw new Error('Offline HLS needs the native iOS build.');
  return NativeModules.VegaHLS;
};
export const hlsDownloadBackend: DownloadBackend = {
  preserveStagingOnFailure: true,
  async start({record, destination}: DownloadBackendContext) {
    const module = native();
    const subscription = new NativeEventEmitter(module).addListener('VegaHLSProgress', event => {
      if (event.downloadId === record.id) useDownloadsStore.getState().updateProgress(record.id, event.progress * 100, 100, 0);
    });
    useDownloadsStore.getState().updateDownload(record.id, {backendJobId: record.id, status: 'downloading', canPause: true, canResume: false});
    try {
      const result: {uri: string; size: number} = await module.start(record.id, record.url, record.title, record.headers || {});
      // Preserve AVFoundation's package location; moving it breaks offline assets.
      destination.directFinalDocumentUri = result.uri;
      destination.nativeOutputSize = result.size;
      useDownloadsStore.getState().updateDownload(record.id, {finalDocumentUri: result.uri, totalBytes: result.size, downloadedBytes: result.size});
    } finally { subscription.remove(); }
  },
  pause: id => native().pause(id),
  resume: id => native().resume(id),
  cancel: id => native().cancel(id),
  async cleanup(id) { await native().cancel(id); await cleanupDownloadStaging(id); },
};
