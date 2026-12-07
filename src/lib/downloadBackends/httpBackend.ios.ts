import useDownloadConnectionsStore from '../zustand/downloadConnectionsStore';
import {clearRanges, downloadRanges} from './rangeTransfer.ios';
import * as FileSystem from 'expo-file-system/legacy';
import * as RNFS from '@dr.pogodin/react-native-fs';
import useDownloadsStore from '../zustand/downloadsStore';
import {cleanupDownloadStaging} from '../downloadDestination';
import {hashDownloadId} from '../downloadId';
import {DownloadPausedError, DownloadPauseSupportError, type DownloadBackend, type DownloadBackendContext} from './types';

const stateDirectory = `${RNFS.LibraryDirectoryPath}/Application Support/VegaTransfers`;
const statePath = (id: string) => `${stateDirectory}/${hashDownloadId(id)}.json`;
type Transfer = {task?: FileSystem.DownloadResumable; controller: AbortController; finished: Promise<void>; paused: boolean; cancelled: boolean; save?: Promise<void>};
const active = new Map<string, Transfer>();
const removeState = async (id: string) => {if (await RNFS.exists(statePath(id))) await RNFS.unlink(statePath(id));};
const headerIdentity = (headers: Record<string, string> = {}) => JSON.stringify(Object.entries(headers).sort(([a], [b]) => a.localeCompare(b)));

// Kept public for progress tests and callers of the common backend interface.
export const createDownloadProgressReporter = (report: (done: number, total: number, speed: number) => void, now = Date.now) => {
  let bytes = 0; let time = now(); let seeded = false;
  return ({bytesWritten, totalBytes}: {bytesWritten: number; totalBytes: number}) => {
    const next = now();
    if (!seeded) {
      seeded = true;
      bytes = bytesWritten;
      time = next;
      if (!(totalBytes > 0 && bytesWritten >= totalBytes)) {
        report(bytesWritten, Math.max(0, totalBytes), 0);
        return;
      }
    }
    const elapsed = next - time;
    if (elapsed < 500 && !(totalBytes > 0 && bytesWritten >= totalBytes)) return;
    report(bytesWritten, Math.max(0, totalBytes), Math.max(0, bytesWritten - bytes) * 1000 / Math.max(1, elapsed));
    time = next; bytes = bytesWritten;
  };
};
export const httpDownloadBackend: DownloadBackend = {
  preserveStagingOnFailure: true,
  restartOnResume: true,
  async start({record, destination}: DownloadBackendContext) {
    if (active.has(record.id)) throw new Error('Download is still stopping. Try Resume again.');
    let finish!: () => void;
    const transfer: Transfer = {controller: new AbortController(), finished: new Promise<void>(resolve => { finish = resolve; }), paused: false, cancelled: false};
    active.set(record.id, transfer);
    try {
      let snapshot: FileSystem.DownloadPauseState | undefined;
      try { snapshot = JSON.parse(await RNFS.readFile(statePath(record.id), 'utf8')); } catch {}
      const fileUri = destination.stagingPath.startsWith('file://') ? destination.stagingPath : `file://${destination.stagingPath}`;
      if (snapshot && (snapshot.url !== record.url || snapshot.fileUri !== fileUri || headerIdentity(snapshot.options.headers) !== headerIdentity(record.headers))) {
        snapshot = undefined; await removeState(record.id);
      }
      const makeReporter = () => createDownloadProgressReporter((done, total, speed) => useDownloadsStore.getState().updateProgress(record.id, done, total, speed));
      useDownloadsStore.getState().updateDownload(record.id, {backendJobId: record.id, status: 'downloading', canPause: true, canResume: false});
      if (!snapshot?.resumeData && record.downloadConnections !== 1 && !record.isSubtitle) {
        const rangeReport = makeReporter();
        const complete = await downloadRanges({record, destination}, transfer.controller,
          (bytesWritten, totalBytes) => rangeReport({bytesWritten, totalBytes}),
          details => useDownloadConnectionsStore.getState().setDetails(record.id, details));
        useDownloadConnectionsStore.getState().clearDetails(record.id);
        if (transfer.paused) throw new DownloadPausedError();
        if (transfer.cancelled) throw new Error('Download cancelled');
        await clearRanges(record.id);
        if (complete) return;
      }
      if (transfer.paused) throw new DownloadPausedError();
      if (transfer.cancelled) throw new Error('Download cancelled');
      const fallbackReport = makeReporter();
      const task = FileSystem.createDownloadResumable(record.url, fileUri,
        {headers: record.headers || {}, sessionType: FileSystem.FileSystemSessionType.BACKGROUND},
        progress => fallbackReport({bytesWritten: progress.totalBytesWritten, totalBytes: progress.totalBytesExpectedToWrite}), snapshot?.resumeData);
      transfer.task = task;
      try {
        const result = await (snapshot?.resumeData ? task.resumeAsync() : task.downloadAsync());
        if (transfer.paused) { await transfer.save; throw new DownloadPausedError(); }
        if (transfer.cancelled || !result) throw new Error('Download cancelled');
        if (result.status < 200 || result.status >= 300) throw new Error(`Download failed with HTTP ${result.status}`);
        await removeState(record.id);
      } catch (error) {
        if (transfer.paused) { await transfer.save; throw new DownloadPausedError(); }
        // An expired native resume token must not trap every future retry.
        if (snapshot?.resumeData) await removeState(record.id);
        throw error;
      }
    } finally { useDownloadConnectionsStore.getState().clearDetails(record.id); finish(); if (active.get(record.id) === transfer) active.delete(record.id); }
  },
  async pause(id) {
    const transfer = active.get(id);
    if (!transfer) throw new DownloadPauseSupportError('Download is no longer active');
    transfer.paused = true;
    const task = transfer.task;
    if (!task) { transfer.controller.abort(); await transfer.finished; return; }
    transfer.save = (async () => {
      const snapshot = await task.pauseAsync();
      await RNFS.mkdir(stateDirectory);
      await RNFS.writeFile(statePath(id), JSON.stringify(snapshot), 'utf8');
    })();
    try { await transfer.save; } catch (error) { transfer.paused = false; throw error; }
  },
  async resume() { /* The manager requeues using the persisted native resume token. */ },
  async cancel(id) {
    const transfer = active.get(id);
    if (transfer) {
      transfer.cancelled = true; transfer.paused = false;
      transfer.controller.abort();
      await transfer.task?.cancelAsync();
      await transfer.finished;
      await transfer.save?.catch(() => undefined);
    }
    await clearRanges(id);
    await removeState(id);
  },
  async cleanup(id) { await clearRanges(id); await removeState(id); await cleanupDownloadStaging(id); },
};
