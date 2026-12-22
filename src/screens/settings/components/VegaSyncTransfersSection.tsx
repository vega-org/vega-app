import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {ActivityIndicator, TextInput, View} from 'react-native';
import Button from '../../../components/ui/Button';
import SettingsSection from '../../../components/ui/SettingsSection';
import SettingsSwitchRow from '../../../components/ui/SettingsSwitchRow';
import AppText from '../../../components/ui/Text';
import {
  formatByteCount,
  formatPauseReason,
  formatUsagePeriodKey,
  getMobileSyncRepository,
  getMobileTransferEngine,
  readMobileNetworkTransportState,
  resolveFileTransferSettings,
  subscribeMobileTransferProgress,
  type DeviceRecord,
  type FailedSubtitleInfo,
  type FileTransferSettings,
  type LanSyncSettings,
  type LiveTransferProgress,
  type NetworkUsageRecord,
  type RemoteFileListingItem,
  type TransferRecord,
} from '../../../lib/sync/v2';
import {isSubtitleDownloadItem, useDownloadsStore} from '../../../lib/zustand/downloadsStore';
import {Toast} from '../../../platform/feedback';
import {useM3Colors} from '../../../theme/M3PaletteContext';

interface Props {
  settings: LanSyncSettings;
  devices: DeviceRecord[];
  onUpdateSettings: (next: LanSyncSettings) => void;
}

const LOCAL_PAGE_SIZE = 25;

export const VegaSyncTransfersSection: React.FC<Props> = ({
  settings,
  devices,
  onUpdateSettings,
}) => {
  const colors = useM3Colors();
  const transferSettings = resolveFileTransferSettings(settings.fileTransfer);
  const downloads = useDownloadsStore(s => s.downloads);
  const [transfers, setTransfers] = useState<TransferRecord[]>([]);
  const [liveMap, setLiveMap] = useState<Map<string, LiveTransferProgress>>(() => new Map());
  const [usage, setUsage] = useState<NetworkUsageRecord[]>([]);
  const [remoteFiles, setRemoteFiles] = useState<RemoteFileListingItem[]>([]);
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [localQuery, setLocalQuery] = useState('');
  const [localPage, setLocalPage] = useState(0);
  const [connType, setConnType] = useState('');
  const [failedSubs, setFailedSubs] = useState<FailedSubtitleInfo[]>([]);
  const [titleByKey, setTitleByKey] = useState<Record<string, string>>({});

  const transfersEnabled =
    settings.mode !== 'off' &&
    settings.categories.assets &&
    transferSettings.selectionMode !== 'off';
  const eligiblePeers = useMemo(
    () => devices.filter(d => d.pairingState === 'trusted' && d.allowedCategories.includes('assets')),
    [devices],
  );
  const activePeer =
    eligiblePeers.find(d => d.deviceId === selectedPeerId) ?? eligiblePeers[0] ?? null;

  const filteredLocalVideos = useMemo(() => {
    const q = localQuery.trim().toLowerCase();
    return Object.values(downloads)
      .filter(item => item.status === 'completed' && !isSubtitleDownloadItem(item))
      .filter(item => !q || item.title.toLowerCase().includes(q));
  }, [downloads, localQuery]);
  const totalPages = Math.max(1, Math.ceil(filteredLocalVideos.length / LOCAL_PAGE_SIZE));
  const clampedPage = Math.min(localPage, totalPages - 1);
  const visibleLocalVideos = filteredLocalVideos.slice(
    clampedPage * LOCAL_PAGE_SIZE,
    (clampedPage + 1) * LOCAL_PAGE_SIZE,
  );

  const refreshQueue = useCallback(async () => {
    try {
      const repo = getMobileSyncRepository();
      const [nextTransfers, nextUsage, localAssets, net] = await Promise.all([
        repo.listTransfers(),
        repo.listNetworkUsage(formatUsagePeriodKey()),
        repo.listAvailableLocalAssets().catch(() => []),
        readMobileNetworkTransportState().catch(() => null),
      ]);
      const titles: Record<string, string> = {};
      for (const a of localAssets) titles[a.asset.mediaKey] = a.asset.title;
      setTitleByKey(prev => ({...prev, ...titles}));
      setTransfers(nextTransfers);
      setUsage(nextUsage);
      if (net) setConnType(!net.connected ? 'offline' : `${net.interfaceKind}${net.isMetered ? ' (metered)' : ''}`);
    } catch {
      // Ignore while SQLite warms up.
    }
  }, []);

  useEffect(() => {
    void refreshQueue();
    const unsub = subscribeMobileTransferProgress(snap => setLiveMap(snap));
    const timer = setInterval(() => void refreshQueue(), 4000);
    return () => {
      unsub();
      clearInterval(timer);
    };
  }, [refreshQueue]);

  const updatePolicy = (patch: Partial<FileTransferSettings>) =>
    onUpdateSettings({...settings, fileTransfer: {...transferSettings, ...patch}});

  const handleBrowseRemote = async () => {
    if (!activePeer || loadingRemote) return;
    setLoadingRemote(true);
    try {
      const list = await getMobileTransferEngine().listRemoteFiles(activePeer.deviceId);
      const titles: Record<string, string> = {};
      for (const offer of list) titles[offer.mediaKey] = offer.title;
      setTitleByKey(prev => ({...prev, ...titles}));
      setRemoteFiles(list.filter(item => !item.isSubtitle));
    } catch (err) {
      Toast.show(err instanceof Error ? err.message : 'Could not load desktop downloads', Toast.LONG);
    } finally {
      setLoadingRemote(false);
    }
  };

  const handleDownloadRemote = async (mediaKey: string, title: string) => {
    if (!activePeer || busyKey) return;
    setBusyKey(`dl:${mediaKey}`);
    try {
      const res = await getMobileTransferEngine().downloadFromPeer(activePeer.deviceId, mediaKey);
      if (res.failedSubtitles && res.failedSubtitles.length > 0) setFailedSubs(res.failedSubtitles);
      await refreshQueue();
      if (res.transfer.state === 'completed') {
        Toast.show(res.deduplicated ? `${title} is already on device` : `Downloaded ${title}`, Toast.SHORT);
        void handleBrowseRemote();
      } else if (res.transfer.pauseReason) {
        Toast.show(`Paused: ${formatPauseReason(res.transfer.pauseReason)}`, Toast.LONG);
      }
    } catch (err) {
      await refreshQueue();
      Toast.show(err instanceof Error ? err.message : 'Download failed', Toast.LONG);
    } finally {
      setBusyKey(null);
    }
  };

  const handleSendLocal = async (mediaTitle: string, localAssetId: string) => {
    if (!activePeer || busyKey) return;
    setBusyKey(`up:${localAssetId}`);
    try {
      const assets = await getMobileSyncRepository().listAvailableLocalAssets();
      const match = assets.find(a => a.asset.assetId === localAssetId);
      if (!match) throw new Error('Wait a moment for download metadata to finish saving');
      const res = await getMobileTransferEngine().uploadToPeer(activePeer.deviceId, match.asset.mediaKey);
      if (res.failedSubtitles && res.failedSubtitles.length > 0) setFailedSubs(res.failedSubtitles);
      await refreshQueue();
      if (res.transfer.state === 'completed') {
        Toast.show(res.deduplicated ? `${mediaTitle} is already on desktop` : `Sent ${mediaTitle}`, Toast.SHORT);
      } else if (res.transfer.pauseReason) {
        Toast.show(`Paused: ${formatPauseReason(res.transfer.pauseReason)}`, Toast.LONG);
      }
    } catch (err) {
      await refreshQueue();
      Toast.show(err instanceof Error ? err.message : 'Send failed', Toast.LONG);
    } finally {
      setBusyKey(null);
    }
  };

  const sentBytes = usage.filter(u => u.direction === 'send').reduce((sum, u) => sum + u.bytes, 0);
  const receivedBytes = usage.filter(u => u.direction === 'receive').reduce((sum, u) => sum + u.bytes, 0);
  const videoBytes = usage.filter(u => u.category === 'video').reduce((sum, u) => sum + u.bytes, 0);
  const subBytes = usage.filter(u => u.category === 'subtitle').reduce((sum, u) => sum + u.bytes, 0);

  return (
    <>
      <SettingsSection title="File transfer rules">
        <View style={{paddingHorizontal: 16, paddingVertical: 12}}>
          <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
            Video and subtitle file transfers run over local Wi-Fi only (never over cellular data or internet P2P).
          </AppText>
        </View>
        <SettingsSwitchRow title="Include paired subtitles" description="Copy matching subtitles alongside a video" value={transferSettings.includeSubtitlesWithVideo} onValueChange={val => updatePolicy({includeSubtitlesWithVideo: val})} />
        <SettingsSwitchRow title="Allow metered Wi-Fi" description="Continue on hotspots and metered networks" value={transferSettings.allowMeteredWifi} onValueChange={val => updatePolicy({allowMeteredWifi: val})} />
        <SettingsSwitchRow title="Allow while roaming" description="Keep off to pause while roaming" value={transferSettings.allowRoaming} divider={false} onValueChange={val => updatePolicy({allowRoaming: val})} />
      </SettingsSection>

      {activePeer && transfersEnabled && (
        <SettingsSection title={`Transfer with ${activePeer.displayName}`}>
          <View style={{padding: 16, gap: 10}}>
            {eligiblePeers.length > 1 && (
              <View style={{flexDirection: 'row', gap: 8, flexWrap: 'wrap'}}>
                {eligiblePeers.map(d => (
                  <Button key={d.deviceId} variant={d.deviceId === activePeer.deviceId ? 'filled' : 'outlined'} onPress={() => setSelectedPeerId(d.deviceId)}>
                    {d.displayName}
                  </Button>
                ))}
              </View>
            )}
            <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
              {`${formatUsagePeriodKey()} · Sent ${formatByteCount(sentBytes)} · Recv ${formatByteCount(receivedBytes)} · Video ${formatByteCount(videoBytes)} · Subs ${formatByteCount(subBytes)}${connType ? ` · ${connType}` : ''}`}
            </AppText>
            <View style={{flexDirection: 'row', alignItems: 'center', gap: 10}}>
              <Button disabled={loadingRemote} onPress={() => void handleBrowseRemote()}>
                {loadingRemote ? 'Loading...' : 'Browse desktop downloads'}
              </Button>
              {loadingRemote && <ActivityIndicator size="small" color={colors.primary} />}
            </View>
            {remoteFiles.map(offer => (
              <View key={offer.mediaKey} style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingTop: 6}}>
                <View style={{flex: 1}}>
                  <AppText role="bodyMedium" style={{color: colors.onSurface}} numberOfLines={1}>{offer.title}</AppText>
                  <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                    {`${formatByteCount(offer.totalBytes)}${offer.localStatus === 'downloaded' ? ' · On device' : offer.localStatus === 'suppressed' ? ' · Suppressed' : ''}`}
                  </AppText>
                </View>
                {offer.localStatus !== 'downloaded' && (
                  <Button disabled={Boolean(busyKey)} onPress={() => void handleDownloadRemote(offer.mediaKey, offer.title)}>
                    {busyKey === `dl:${offer.mediaKey}` ? 'Working...' : 'Download'}
                  </Button>
                )}
              </View>
            ))}
            {failedSubs.length > 0 && (
              <View style={{gap: 4, paddingTop: 6}}>
                <AppText role="bodySmall" style={{color: colors.error}}>
                  {`${failedSubs.length} subtitle${failedSubs.length === 1 ? '' : 's'} failed to transfer`}
                </AppText>
                <Button variant="text" onPress={() => { const first = failedSubs[0]; setFailedSubs(s => s.slice(1)); void handleDownloadRemote(first.mediaKey, 'Subtitle'); }}>
                  Retry subtitle
                </Button>
              </View>
            )}
            <View style={{paddingTop: 10, gap: 8}}>
              <AppText role="titleSmall" style={{color: colors.onSurface}}>
                {`Send local downloads (${filteredLocalVideos.length})`}
              </AppText>
              <TextInput
                value={localQuery}
                onChangeText={t => { setLocalQuery(t); setLocalPage(0); }}
                placeholder="Search local downloads..."
                placeholderTextColor={colors.onSurfaceVariant}
                style={{borderWidth: 1, borderColor: colors.outlineVariant, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, color: colors.onSurface, backgroundColor: colors.surfaceContainerLow}}
              />
              {visibleLocalVideos.map(item => (
                <View key={item.id} style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8}}>
                  <AppText role="bodyMedium" style={{color: colors.onSurface, flex: 1}} numberOfLines={1}>{item.title}</AppText>
                  <Button variant="text" disabled={Boolean(busyKey)} onPress={() => void handleSendLocal(item.title, item.id)}>
                    {busyKey === `up:${item.id}` ? 'Sending...' : 'Send'}
                  </Button>
                </View>
              ))}
              {totalPages > 1 && (
                <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'}}>
                  <Button variant="text" disabled={clampedPage === 0} onPress={() => setLocalPage(p => Math.max(0, p - 1))}>Prev</Button>
                  <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>{`Page ${clampedPage + 1} / ${totalPages}`}</AppText>
                  <Button variant="text" disabled={clampedPage >= totalPages - 1} onPress={() => setLocalPage(p => Math.min(totalPages - 1, p + 1))}>Next</Button>
                </View>
              )}
            </View>
          </View>
        </SettingsSection>
      )}

      {transfers.length > 0 && (
        <SettingsSection title="Transfer queue">
          {transfers.map((rec, idx) => {
            const live = liveMap.get(rec.transferId);
            const verified = live && live.verifiedBytes >= rec.verifiedBytes ? live.verifiedBytes : rec.verifiedBytes;
            const state = live ? live.state : rec.state;
            const bps = live?.bytesPerSecond ?? 0;
            const pct = rec.totalBytes > 0 ? Math.min(100, Math.round((verified / rec.totalBytes) * 100)) : 0;
            const displayTitle = titleByKey[rec.mediaKey] || rec.mediaKey;
            return (
              <View key={rec.transferId} style={{padding: 16, gap: 6, borderBottomWidth: idx < transfers.length - 1 ? 1 : 0, borderBottomColor: colors.outlineVariant}}>
                <AppText role="bodyMedium" style={{color: colors.onSurface}} numberOfLines={1}>
                  {`${rec.direction === 'download' ? 'Download' : 'Upload'} · ${displayTitle}`}
                </AppText>
                <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                  {`${state}${rec.pauseReason ? ` (${formatPauseReason(rec.pauseReason)})` : ''} · ${formatByteCount(verified)} / ${formatByteCount(rec.totalBytes)} (${pct}%)${bps > 0 ? ` · ${formatByteCount(bps)}/s` : ''}${connType ? ` · ${connType}` : ''}`}
                </AppText>
                <View style={{flexDirection: 'row', gap: 10}}>
                  {(state === 'transferring' || state === 'verifying') && (
                    <Button variant="text" onPress={() => void getMobileTransferEngine().pauseTransfer(rec.transferId).then(refreshQueue)}>Pause</Button>
                  )}
                  {(state === 'paused' || state === 'failed') && transfersEnabled && (
                    <Button variant="text" onPress={() => void getMobileTransferEngine().resumeTransfer(rec.transferId).then(refreshQueue).catch(err => Toast.show(err instanceof Error ? err.message : 'Resume failed', Toast.LONG))}>Resume</Button>
                  )}
                  {state !== 'completed' && state !== 'cancelled' && (
                    <Button variant="text" onPress={() => void getMobileTransferEngine().cancelTransfer(rec.transferId).then(refreshQueue)}>Cancel</Button>
                  )}
                </View>
              </View>
            );
          })}
        </SettingsSection>
      )}
    </>
  );
};
