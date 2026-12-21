import {animeServices, combinedSetting, setCombined} from '../../lib/tracking/combined';
import {accountKey, alwaysConfirm, animeOnly, autoUpdateToast, automaticEnabled, confirmGuesses, requireOptIn, subscribeTrackingStorage, write} from '../../lib/tracking/storage';
import type {Tracker} from '../../lib/tracking/types';
import React, {useCallback, useState, useSyncExternalStore} from 'react';
import {BackHandler, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type {SettingsStackParamList} from '../../App';
import {TVFocusable, TVFocusGuide} from '../../components/tv';
import SettingsPage from '../../components/ui/SettingsPage';
import SettingsSection from '../../components/ui/SettingsSection';
import SettingsSwitchRow from '../../components/ui/SettingsSwitchRow';
import AppText from '../../components/ui/Text';
import {
  isDiscordPresenceSupported,
  clearDiscordPresence,
  setExploringPresence,
} from '../../lib/discord/discordPresence';
import {MappingSettings} from '../../components/tracking/MappingSettings';
import {TrackingAccount} from '../../components/tracking/Account';
import {LibraryListSettings} from '../../components/tracking/LibraryListSettings';
import {trackers} from '../../lib/tracking/registry';
import {settingsStorage} from '../../lib/storage';
import {isTV} from '../../lib/tv';
import {useM3Colors} from '../../theme/M3PaletteContext';

type Props = NativeStackScreenProps<SettingsStackParamList, 'DiscordPresence'>;

export default function DiscordPresence({navigation}: Props) {
  const colors = useM3Colors();
  const combined = useSyncExternalStore(subscribeTrackingStorage, combinedSetting);
  const combinedAnimeOnly = useSyncExternalStore(subscribeTrackingStorage,
    () => animeServices.every(service => animeOnly(service)));
  const combinedAuto = useSyncExternalStore(subscribeTrackingStorage,
    () => animeServices.every(service => automaticEnabled(service)));
  const combinedOptIn = useSyncExternalStore(subscribeTrackingStorage,
    () => animeServices.every(service => requireOptIn(service)));
  const combinedConfirm = useSyncExternalStore(subscribeTrackingStorage,
    () => animeServices.every(service => confirmGuesses(service)));
  const combinedAlways = useSyncExternalStore(subscribeTrackingStorage,
    () => animeServices.every(service => alwaysConfirm(service)));
  const updateToast = useSyncExternalStore(subscribeTrackingStorage, autoUpdateToast);
  const writeBoth = (prefix: string, value: boolean) =>
    animeServices.forEach(service => write(prefix + accountKey(service), value));
  const animeConnected = useSyncExternalStore(subscribeTrackingStorage,
    () => trackers.some(service => service.animeList && service.account()));
  const [enabled, setEnabled] = useState(() =>
    settingsStorage.isDiscordPresenceEnabled(),
  );
  const [details, setDetails] = useState(() =>
    settingsStorage.isDiscordPresenceDetailsEnabled(),
  );

  useFocusEffect(
    useCallback(() => {
      setEnabled(settingsStorage.isDiscordPresenceEnabled());
      setDetails(settingsStorage.isDiscordPresenceDetailsEnabled());
      if (!isTV) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (navigation.canGoBack()) {
          navigation.goBack();
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [navigation]),
  );

  return (
    <TVFocusGuide
      autoFocus={true}
      trapFocusRight={true}
      trapFocusDown={true}
      style={{flex: 1}}>
      <SettingsPage
        searchFallback={
          enabled ? undefined : {"Show what I'm watching": 'Discord activity'}
        }>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            marginBottom: 12,
          }}>
          <TVFocusable
            hasTVPreferredFocus={isTV}
            accessibilityLabel="Go back"
            accessibilityRole="button"
            onPress={() => navigation.goBack()}
            borderRadius={22}
            style={{
              alignItems: 'center',
              height: 44,
              justifyContent: 'center',
              marginRight: 10,
              width: 44,
            }}>
            <MaterialCommunityIcons
              name="arrow-left"
              size={28}
              color={colors.onBackground}
            />
          </TVFocusable>
          <AppText
            role="headlineLargeEmphasized"
            className="text-m3-on-background">
            Social & Tracking
          </AppText>
        </View>
        {combined !== undefined && <SettingsSection title="Anime tracking">
          <SettingsSwitchRow title="Combine MAL & AniList"
            description="Match once and update both lists with shared tracking settings."
            value={combined} onValueChange={setCombined}/>
          {combined && <SettingsSwitchRow title="Only show tracking for anime"
            description="Show MAL & AniList for anime identified by providers or episode mappings."
            value={combinedAnimeOnly} divider onValueChange={value =>
              animeServices.forEach(service => write('anime-only:' + service.id, value))}/>}
          {combined && <>
            <SettingsSwitchRow title="Automatic tracking"
              description="Update MAL & AniList automatically during playback."
              value={combinedAuto} divider onValueChange={value => writeBoth('auto:', value)}/>
            <SettingsSwitchRow title="Require per-title opt-in"
              description="Only track movies and shows you enable on their Info page."
              value={combinedOptIn} onValueChange={value => writeBoth('opt-in:', value)}/>
            <SettingsSwitchRow title="Confirm guessed episodes"
              description="Ask before updating inferred episodes. When off, send complete guesses and skip missing numbers."
              value={combinedConfirm} onValueChange={value => writeBoth('confirm:', value)}/>
            <SettingsSwitchRow title="Always confirm episodes"
              description="Ask before every automatic update, even when the provider supplies the episode number."
              value={combinedAlways} onValueChange={value => writeBoth('always-confirm:', value)}/>
          </>}
        </SettingsSection>}
        {trackers.some(tracker => tracker.account()) && <SettingsSection title="Tracking">
          <SettingsSwitchRow title="Show toast on auto update"
            description="Show a short message when Vega updates a list automatically, without a dialog. Applies to all lists."
            value={updateToast} onValueChange={value => write('auto-update-toast', value)}/>
        </SettingsSection>}
        <LibraryListSettings trackers={trackers}/>
        {trackers.map(tracker => <TrackingAccount key={tracker.id} tracker={tracker}
          hideAnimeOnly={combined === true && (animeServices as readonly Tracker[]).includes(tracker)}/>)}
        {isDiscordPresenceSupported() && <SettingsSection title="Discord Rich Presence">
          <SettingsSwitchRow
            title="Discord activity"
            description="Show Exploring or what you are watching on Discord. Titles from NSFW providers are never shared."
            value={enabled}
            divider={enabled}
            onValueChange={value => {
              setEnabled(value);
              settingsStorage.setDiscordPresenceEnabled(value);
              if (value) {
                void setExploringPresence();
              } else {
                void clearDiscordPresence();
              }
            }}
          />
          {enabled ? (
            <SettingsSwitchRow
              title="Show what I'm watching"
              description="Share the title, episode, poster, and playback progress"
              value={details}
              divider={false}
              onValueChange={value => {
                setDetails(value);
                settingsStorage.setDiscordPresenceDetailsEnabled(value);
              }}
            />
          ) : null}
        </SettingsSection>}
        {animeConnected && <MappingSettings/>}
      </SettingsPage>
    </TVFocusGuide>
  );
}
