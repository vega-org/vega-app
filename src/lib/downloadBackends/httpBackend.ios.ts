import * as FileSystem from 'expo-file-system/legacy';
import * as RNFS from '@dr.pogodin/react-native-fs';
import useDownloadsStore from '../zustand/downloadsStore';
import {cleanupDownloadStaging} from '../downloadDestination';
import {hashDownloadId} from '../downloadId';
import {DownloadPausedError, DownloadPauseSupportError, type DownloadBackend, type DownloadBackendContext} from './types';

const stateDirectory = `${RNFS.LibraryDirectoryPath}/Application Support/VegaTransfers`;
const statePath = (id: string) => `${stateDirectory}/${hashDownloadId(id)}.json`;
type Transfer = {task: FileSystem.DownloadResumable; paused: boolean; cancelled: boolean; save?: Promise<void>};
const active = new Map<string, Transfer>();
const removeState = async (id: string) => {if (await RNFS.exists(statePath(id))) await RNFS.unlink(statePath(id));};
const headerIdentity = (headers: Record<string, string> = {}) => JSON.stringify(Object.entries(headers).sort(([a], [b]) => a.localeCompare(b)));

// Kept public for progress tests and callers of the common backend interface.
export const createDownloadProgressReporter = (report: (done: number, total: number, speed: number) => void, now = Date.now) => {
  let bytes = 0; let time = now();
  return ({bytesWritten, totalBytes}: {bytesWritten: number; totalBytes: number}) => {
    const next = now(); const elapsed = next - time;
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
    let snapshot: FileSystem.DownloadPauseState | undefined;
    try { snapshot = JSON.parse(await RNFS.readFile(statePath(record.id), 'utf8')); } catch {}
    const fileUri = destination.stagingPath.startsWith('file://') ? destination.stagingPath : `file://${destination.stagingPath}`;
    if (snapshot && (snapshot.url !== record.url || snapshot.fileUri !== fileUri || headerIdentity(snapshot.options.headers) !== headerIdentity(record.headers))) {
      snapshot = undefined; await removeState(record.id);
    }
    const report = createDownloadProgressReporter((done, total, speed) => useDownloadsStore.getState().updateProgress(record.id, done, total, speed));
    const task = FileSystem.createDownloadResumable(record.url, fileUri,
      {headers: record.headers || {}, sessionType: FileSystem.FileSystemSessionType.BACKGROUND},
      progress => report({bytesWritten: progress.totalBytesWritten, totalBytes: progress.totalBytesExpectedToWrite}), snapshot?.resumeData);
    const transfer: Transfer = {task, paused: false, cancelled: false}; active.set(record.id, transfer);
    useDownloadsStore.getState().updateDownload(record.id, {backendJobId: record.id, status: 'downloading', canPause: true, canResume: false});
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
    } finally { if (active.get(record.id) === transfer) active.delete(record.id); }
  },
  async pause(id) {
    const transfer = active.get(id);
    if (!transfer) throw new DownloadPauseSupportError('Download is no longer active');
    transfer.paused = true;
    transfer.save = (async () => {
      const snapshot = await transfer.task.pauseAsync();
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
      await transfer.task.cancelAsync();
      await transfer.save?.catch(() => undefined);
    }
    await removeState(id);
  },
  async cleanup(id) { await removeState(id); await cleanupDownloadStaging(id); },
};
