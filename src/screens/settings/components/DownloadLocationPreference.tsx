import {Platform} from 'react-native';
import {iosDownloadFolder} from '../../../platform/iosFiles';
import React, {useState} from 'react';
import {View} from 'react-native';
import {Toast} from '../../../platform/feedback';
import {
  getDownloadLocationDisplayValue,
  RESTRICTED_DOWNLOAD_LOCATION_MESSAGE,
  selectDownloadLocation,
  UNREADABLE_DOWNLOAD_LOCATION_MESSAGE,
  validateDownloadLocationAccess,
} from '../../../lib/downloadLocation';
import {settingsStorage} from '../../../lib/storage';
import {syncFromSharedFolder} from '../../../lib/sync/syncService';
import SettingsRow from '../../../components/ui/SettingsRow';
import SettingsSection from '../../../components/ui/SettingsSection';
import {isTV} from '../../../lib/tv';
import {getTVDefaultDownloadLocation} from '../../../lib/downloadLocation';

type DownloadLocationPreferenceProps = {
  primary: string;
  embedded?: boolean;
};

const DownloadLocationPreference = ({
  primary: _primary,
  embedded = false,
}: DownloadLocationPreferenceProps) => {
  const [downloadLocation, setDownloadLocation] = useState(
    settingsStorage.getDownloadLocation(),
  );
  const [isPickingFolder, setIsPickingFolder] = useState(false);

  const saveDownloadLocation = (
    location: NonNullable<
      ReturnType<typeof settingsStorage.getDownloadLocationConfig>
    >,
  ) => {
    settingsStorage.setDownloadLocation(location);
    setDownloadLocation(getDownloadLocationDisplayValue(location));
    syncFromSharedFolder().catch(e =>
      console.warn('[VegaSync] Folder change sync failed:', e),
    );
    Toast.show('Download location updated', Toast.SHORT);
  };

  const pickDownloadLocation = async () => {
    if (isPickingFolder) {
      return;
    }

    setIsPickingFolder(true);
    try {
      const picked = await selectDownloadLocation();
      if (picked.status === 'selected') {
        if (!(await validateDownloadLocationAccess(picked.location))) {
          Toast.show(
            UNREADABLE_DOWNLOAD_LOCATION_MESSAGE,
            Toast.LONG,
          );
          return;
        }
        saveDownloadLocation(picked.location);
        return;
      }
      if (picked.status === 'restricted') {
        Toast.show(
          RESTRICTED_DOWNLOAD_LOCATION_MESSAGE,
          Toast.LONG,
        );
        return;
      }

      Toast.show(
        isTV
          ? 'Install a TV file manager with a folder picker to change the location'
          : 'No folder selected',
        Toast.LONG,
      );
    } catch (error) {
      console.log('Error picking download folder:', error);
      Toast.show(
        isTV
          ? 'Install a TV file manager with a folder picker to change the location'
          : 'Unable to open folder picker',
        Toast.LONG,
      );
    } finally {
      setIsPickingFolder(false);
    }
  };

  const rows = (
    <>
      <SettingsRow
        title="Download location"
        description={downloadLocation}
        divider
        icon="folder-open-outline"
        onPress={pickDownloadLocation}
      />
      <SettingsRow
        title="Reset download location"
        description={Platform.OS === 'ios' ? 'Use On My iPhone / Vega / Downloads' : isTV ? 'Use Vega app storage' : 'Choose a folder again on the next download'}
        divider={embedded}
        icon="restore"
        onPress={() => {
          settingsStorage.resetDownloadLocation();
          setDownloadLocation(
            Platform.OS === 'ios' ? iosDownloadFolder().label : isTV ? getTVDefaultDownloadLocation().label! : 'Select a download folder',
          );
          Toast.show(
            'Download location cleared',
            Toast.SHORT,
          );
        }}
      />
    </>
  );

  if (embedded) {
    return rows;
  }

  return (
    <View className="mb-6">
      <SettingsSection title="Downloads">{rows}</SettingsSection>
    </View>
  );
};

export default DownloadLocationPreference;
