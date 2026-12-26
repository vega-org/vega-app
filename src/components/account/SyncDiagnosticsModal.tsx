import React from 'react';
import {Modal, ScrollView, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {accountSyncEngine} from '../../lib/account/syncEngine';
import useSyncStateStore from '../../lib/account/syncStateStore';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusGuide} from '../tv';
import Button from '../ui/Button';
import AppText from '../ui/Text';

interface Props {
  visible: boolean;
  onClose: () => void;
}

export default function SyncDiagnosticsModal({visible, onClose}: Props) {
  const colors = useM3Colors();
  const insets = useSafeAreaInsets();
  const conflicts = useSyncStateStore(s => s.conflicts);
  const diagnostics = useSyncStateStore(s => s.diagnostics);
  const outboxCount = useSyncStateStore(s => s.outbox.length);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end'}}>
        <TVFocusGuide
          autoFocus
          style={{
            backgroundColor: colors.surfaceContainerHigh,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            paddingTop: 20,
            paddingHorizontal: 20,
            paddingBottom: Math.max(20, insets.bottom + 12),
            maxHeight: '88%',
          }}>
          <ScrollView showsVerticalScrollIndicator={false}>
            <AppText role="titleLarge" style={{color: colors.onSurface}}>
              Sync diagnostics
            </AppText>
            <AppText role="bodySmall" style={{color: colors.onSurfaceVariant, marginTop: 4, marginBottom: 14}}>
              {`Pending uploads: ${outboxCount} • Conflicts: ${conflicts.length}`}
            </AppText>

            {conflicts.length > 0 ? (
              <View style={{gap: 10, marginBottom: 16}}>
                <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
                  Conflicts to review
                </AppText>
                {conflicts.map(c => (
                  <View
                    key={c.id}
                    style={{
                      padding: 12,
                      borderRadius: 12,
                      backgroundColor: colors.surfaceContainer,
                      gap: 8,
                    }}>
                    <AppText role="bodyMedium" style={{color: colors.onSurface}}>
                      {`${c.category} / ${c.kind} (${c.recordId})`}
                    </AppText>
                    <View style={{flexDirection: 'row', gap: 8}}>
                      <Button variant="tonal" onPress={() => accountSyncEngine.resolveConflict(c.id, 'local')}>
                        Keep local
                      </Button>
                      <Button variant="text" onPress={() => accountSyncEngine.resolveConflict(c.id, 'cloud')}>
                        Keep cloud
                      </Button>
                    </View>
                  </View>
                ))}
              </View>
            ) : null}

            <AppText role="labelLarge" style={{color: colors.onSurfaceVariant, marginBottom: 8}}>
              Recent log (redacted)
            </AppText>
            {diagnostics.length === 0 ? (
              <AppText role="bodySmall" style={{color: colors.onSurfaceVariant, marginBottom: 14}}>
                No recent sync issues.
              </AppText>
            ) : (
              <View style={{gap: 6, marginBottom: 14}}>
                {[...diagnostics].reverse().slice(0, 25).map(entry => (
                  <View
                    key={entry.id}
                    style={{
                      padding: 10,
                      borderRadius: 10,
                      backgroundColor: colors.surfaceContainer,
                    }}>
                    <AppText
                      role="labelSmall"
                      style={{color: entry.level === 'error' ? colors.error : colors.onSurfaceVariant}}>
                      {`${entry.code}${entry.category ? ` • ${entry.category}` : ''}`}
                    </AppText>
                    <AppText role="bodySmall" style={{color: colors.onSurface}}>
                      {entry.message}
                    </AppText>
                  </View>
                ))}
              </View>
            )}

            <View style={{flexDirection: 'row', justifyContent: 'space-between', gap: 10}}>
              <Button
                variant="text"
                onPress={() => useSyncStateStore.getState().clearDiagnostics()}>
                Clear log
              </Button>
              <Button onPress={onClose}>Close</Button>
            </View>
          </ScrollView>
        </TVFocusGuide>
      </View>
    </Modal>
  );
}
