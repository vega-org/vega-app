import React, {useEffect, useState} from 'react';
import {ActivityIndicator, useWindowDimensions, View} from 'react-native';
import Button from '../../../components/ui/Button';
import MaterialDialogSurface from '../../../components/ui/MaterialDialogSurface';
import AppText from '../../../components/ui/Text';
import {
  createMobileSyncFileIO,
  formatByteCount,
  getEnabledCategories,
  getMobileLanCoordinator,
  getMobileSyncRepository,
  type LanSyncSettings,
  type LibraryCounts,
  type SyncCategory,
} from '../../../lib/sync/v2';
import {useM3Colors} from '../../../theme/M3PaletteContext';

interface VegaSyncMergePreviewModalProps {
  visible: boolean;
  peerDeviceId: string | null;
  peerName: string;
  settings: LanSyncSettings;
  onConfirmSync: () => void;
  onClose: () => void;
}

export function VegaSyncMergePreviewModal({
  visible,
  peerDeviceId,
  peerName,
  settings,
  onConfirmSync,
  onClose,
}: VegaSyncMergePreviewModalProps) {
  const colors = useM3Colors();
  const {width} = useWindowDimensions();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [counts, setCounts] = useState<LibraryCounts | null>(null);
  const [remotePending, setRemotePending] = useState<Array<{category: SyncCategory; latestSeq: number}>>([]);
  const [freeBytes, setFreeBytes] = useState<number | null>(null);

  useEffect(() => {
    if (!visible || !peerDeviceId) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    void (async () => {
      try {
        const repo = getMobileSyncRepository();
        const [localCounts, avail] = await Promise.all([
          repo.getLibraryCounts(),
          createMobileSyncFileIO().getAvailableStorageBytes().catch(() => null),
        ]);
        const categories = getEnabledCategories(settings);
        const {session} = await getMobileLanCoordinator().openSessionForPeer(peerDeviceId, {categories});
        const states: Array<{category: SyncCategory; latestSeq: number}> = [];
        try {
          for (const cat of session.categories) {
            const st = await session.getCategoryState(cat);
            states.push({category: cat, latestSeq: st.latestSeq});
          }
        } finally {
          await session.close?.().catch(() => undefined);
        }
        if (!cancelled) {
          setCounts(localCounts);
          setFreeBytes(avail);
          setRemotePending(states);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to preview merge with peer.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [peerDeviceId, settings, visible]);

  if (!visible) return null;

  return (
    <MaterialDialogSurface visible={visible} onDismiss={onClose} style={{width: Math.min(360, width - 40)}}>
      <View style={{gap: 12}}>
        <AppText role="titleLarge" style={{color: colors.onSurface}}>
          {`Preview sync with ${peerName}`}
        </AppText>
        {loading ? (
          <View style={{paddingVertical: 20, alignItems: 'center', gap: 8}}>
            <ActivityIndicator color={colors.primary} />
            <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
              Checking categories and storage...
            </AppText>
          </View>
        ) : error ? (
          <AppText role="bodyMedium" style={{color: colors.error}}>
            {error}
          </AppText>
        ) : (
          <View style={{gap: 8}}>
            {counts && (
              <AppText role="bodyMedium" style={{color: colors.onSurface}}>
                {`Local: ${counts.historyTotal} history, ${counts.watchlist} library, ${counts.feedCatalogs ?? 0} feed rows, ${counts.localFiles} local files`}
              </AppText>
            )}
            <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
              {`Remote categories (${remotePending.length}): ${remotePending
                .map(s => `${s.category} (seq ${s.latestSeq})`)
                .join(', ') || 'none'}`}
            </AppText>
            {freeBytes !== null && (
              <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                {`Available storage: ${formatByteCount(freeBytes)}`}
              </AppText>
            )}
            <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
              Sync merges metadata using timestamps. Providers are never installed or removed automatically.
            </AppText>
          </View>
        )}
        <View style={{flexDirection: 'row', justifyContent: 'flex-end', gap: 8}}>
          <Button variant="text" onPress={onClose}>
            Close
          </Button>
          <Button
            disabled={loading || Boolean(error)}
            onPress={() => {
              onClose();
              onConfirmSync();
            }}>
            Sync now
          </Button>
        </View>
      </View>
    </MaterialDialogSurface>
  );
}
