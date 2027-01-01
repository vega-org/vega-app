import ExternalAppPreference from './components/ExternalAppPreference';
import DropdownField from '../../components/ui/DropdownField';
import {getPlayerControlStyleRows} from '../../components/PlayerControlStyleEditor';
import {useFocusEffect} from '@react-navigation/native';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import React, {useState, useCallback} from 'react';
import {View, BackHandler, Platform} from 'react-native';
import {Toast} from '../../platform/feedback';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type {SettingsStackParamList} from '../../App';
import {settingsStorage, PLAYER_RESIZE_MODES, SEEK_INTERVAL_OPTIONS, HORIZONTAL_SWIPE_SEEK_SECONDS_RANGE, PLAYBACK_SPEED_MIN, PLAYBACK_SPEED_MAX, PLAYBACK_SPEED_STEP} from '../../lib/storage';
import {
  readPlayerUiOptions,
  savePlayerUiOption,
  type PlayerUiOption,
} from '../../lib/player/playerUiOptions';
import {readOptions, saveValue, type Option} from '../../lib/player/extras';
import {torrentManager} from '../../lib/torrentManager';
import {isPlayStoreBuild} from '../../lib/appBuildConfig';
import {MAX_PLAYER_VOLUME} from '../../lib/playerVolume';
import {setVideoIntentsEnabled, supportsVideoIntents} from '../../lib/services/videoIntent';
import {
  setNativeCarAudioContinueWhileDriving,
  supportsCarPlayback,
} from '../../lib/car/carBridge';
import {scheduleCarCatalogSync} from '../../lib/car/carSync';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable, TVFocusGuide} from '../../components/tv';
import {isTV} from '../../lib/tv';
import AppText from '../../components/ui/Text';
import SettingsSection from '../../components/ui/SettingsSection';
import SettingsPage from '../../components/ui/SettingsPage';
import SettingsSwitchRow from '../../components/ui/SettingsSwitchRow';
import SettingsSliderRow from '../../components/ui/SettingsSliderRow';
import SettingsRow from '../../components/ui/SettingsRow';
import BufferPreference from './components/BufferPreference';

type Props = NativeStackScreenProps<SettingsStackParamList, 'PlayerSettings'>;
export default function PlayerSettings({navigation}: Props) {
  const colors = useM3Colors();
  const isPlayStore = isPlayStoreBuild();
  const [playStoreP2pUnlocked, setPlayStoreP2pUnlocked] = useState(
    () => isPlayStore && settingsStorage.hasPlayStoreP2pConsent(),
  );
  const [controlStyle, setControlStyle] = useState(() => settingsStorage.getPlayerControlStyle());
  useFocusEffect(useCallback(() => {
    if (!isTV) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      navigation.goBack(); return true;
    });
    return () => sub.remove();
  }, [navigation]));
  const [defaultResizeMode, setDefaultResizeMode] = useState(() =>
    settingsStorage.getDefaultResizeMode(),
  );
  const [autoRotate, setAutoRotate] = useState(() => settingsStorage.isPlayerAutoRotateEnabled());
  const [playbackSpeed, setPlaybackSpeed] = useState(() => settingsStorage.getPlaybackSpeed());
  const [watchedPercent, setWatchedPercent] = useState(() => settingsStorage.getWatchedPercent());
  const [showMediaControls, setShowMediaControls] = useState<boolean>(() =>
    settingsStorage.showMediaControls(),
  );

  const [hideSeekButtons, setHideSeekButtons] = useState<boolean>(() =>
    settingsStorage.hideSeekButtons(),
  );

  const [seekInterval, setSeekInterval] = useState<number>(() =>
    settingsStorage.getSeekInterval(),
  );


  const [ambientVideo, setAmbientVideo] = useState(() => settingsStorage.isAmbientVideoEnabled());
  const [ambientIntensity, setAmbientIntensity] = useState(() => Math.round(settingsStorage.getAmbientIntensity() * 100));
  const [ambientSpread, setAmbientSpread] = useState(() => Math.round(settingsStorage.getAmbientSpread() * 100));
  const [ambientResponseMs, setAmbientResponseMs] = useState(() => settingsStorage.getAmbientResponseMs());
  const [torrentEnabled, setTorrentEnabled] = useState<boolean>(() =>
    settingsStorage.isTorrentEnabled(),
  );
  const [torrentSeedingEnabled, setTorrentSeedingEnabled] = useState<boolean>(() =>
    settingsStorage.isTorrentSeedingEnabled(),
  );
  const [playerUiOptions, setPlayerUiOptions] = useState(readPlayerUiOptions);
  const setPlayerUiOption = useCallback(<K extends PlayerUiOption>(
    key: K, value: ReturnType<typeof readPlayerUiOptions>[K],
  ) => {
    setPlayerUiOptions(savePlayerUiOption(key, value));
  }, []);
  const [torrentRouteViaWarp, setTorrentRouteViaWarp] = useState<boolean>(() =>
    settingsStorage.isTorrentRouteViaWarp(),
  );
  const [torrentWarpKillSwitch, setTorrentWarpKillSwitch] = useState<boolean>(() =>
    settingsStorage.isTorrentWarpKillSwitchEnabled(),
  );
  const [playerOptions, setPlayerOptions] = useState(readOptions);
  const setPlayerOption = useCallback((key: Option, value: boolean) => {
    setPlayerOptions(current => {
      const next = {...current, [key]: value};
      saveValue('player-options', {...readOptions(), [key]: value});
      return next;
    });
  }, []);
  useFocusEffect(useCallback(() => {
    setAmbientVideo(settingsStorage.isAmbientVideoEnabled());
    setAmbientIntensity(Math.round(settingsStorage.getAmbientIntensity() * 100));
    setAmbientSpread(Math.round(settingsStorage.getAmbientSpread() * 100));
    setAmbientResponseMs(settingsStorage.getAmbientResponseMs());
    setPlayStoreP2pUnlocked(isPlayStore && settingsStorage.hasPlayStoreP2pConsent());
    setTorrentEnabled(settingsStorage.isTorrentEnabled());
    setTorrentSeedingEnabled(settingsStorage.isTorrentSeedingEnabled());
    setPlayerUiOptions(readPlayerUiOptions());
    setTorrentRouteViaWarp(settingsStorage.isTorrentRouteViaWarp());
    setTorrentWarpKillSwitch(settingsStorage.isTorrentWarpKillSwitchEnabled());
    setPlayerOptions(readOptions());
  }, [isPlayStore]));

  const [autoPlayNextEpisode, setAutoPlayNextEpisode] = useState<boolean>(() =>
    settingsStorage.isAutoPlayNextEpisodeEnabled(),
  );

  const [showTimeRemaining, setShowTimeRemaining] = useState<boolean>(() =>
    settingsStorage.isShowTimeRemaining(),
  );

  const [enableSwipeGesture, setEnableSwipeGesture] = useState<boolean>(() =>
    settingsStorage.isSwipeGestureEnabled(),
  );
  const [horizontalSwipeSeek, setHorizontalSwipeSeek] = useState(() =>
    settingsStorage.isHorizontalSwipeSeekEnabled(),
  );
  const [horizontalSwipeSeekSeconds, setHorizontalSwipeSeekSeconds] = useState(
    () => settingsStorage.getHorizontalSwipeSeekSeconds(),
  );
  const [enableVolumeBoost, setEnableVolumeBoost] = useState(() =>
    settingsStorage.isVolumeBoostEnabled(),
  );

  const [openVideosFromOtherApps, setOpenVideosFromOtherApps] = useState(() =>
    settingsStorage.isOpenVideosFromOtherAppsEnabled(),
  );
  const [carAudioContinueWhileDriving, setCarAudioContinueWhileDriving] =
    useState(() => settingsStorage.isCarAudioContinueWhileDrivingEnabled());
  const updatingVideoIntents = React.useRef(false);

  const [OpenExternalPlayer, setOpenExternalPlayer] = useState(() =>
    settingsStorage.getBool('useExternalPlayer', false),
  );
  const [externalPlayerFallback, setExternalPlayerFallback] = useState(() =>
    settingsStorage.isExternalPlayerFallbackEnabled(),
  );

  const [torrentFullDownload, setTorrentFullDownload] = useState<boolean>(() =>
    settingsStorage.isTorrentFullDownload(),
  );
  const [alwaysCastMode, setAlwaysCastMode] = useState<boolean>(() =>
    settingsStorage.isAlwaysCastMode(),
  );
  const [askLocalFileFirst, setAskLocalFileFirst] = useState<boolean>(() =>
    settingsStorage.isAskLocalFileFirst(),
  );

  return (
    <TVFocusGuide
      autoFocus={true}
      trapFocusRight={true}
      trapFocusDown={true}
      style={{flex: 1}}>
      <SettingsPage searchFallback={ambientVideo ? undefined : {
        'Ambient intensity': 'Ambient lighting',
        'Ambient spread': 'Ambient lighting',
        'Ambient responsiveness': 'Ambient lighting',
      }}>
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
              Player settings
            </AppText>
          </View>
          <AppText
            role="bodyLarge"
            className="mb-7 mt-1 text-m3-on-surface-variant">
            Playback, controls, appearance, and subtitles
          </AppText>

          <SettingsSection title="Customize player">
            <SettingsRow title="Control layout" description="Arrange, move, and hide controls"
              icon="view-dashboard-outline" divider={Platform.OS === 'android'} onPress={() => navigation.navigate('PlayerControlSettings')} />
            {Platform.OS === 'android' && (
              <SettingsRow title="Subtitle style" description="Font, colors, background, placement, and more"
                icon="subtitles-outline" divider={false} onPress={() => navigation.navigate('SubTitlesPreferences')} />
            )}
          </SettingsSection>
          <SettingsSection title="Control appearance">
            {getPlayerControlStyleRows({value: {...controlStyle, outlineOpacity: playerUiOptions.outlineOpacity}, color: colors.primary,
              onChange: next => {settingsStorage.setPlayerControlStyle(next); setControlStyle(next);},
            }).map((row, index) => <View key={'appearance:' + index} style={{paddingHorizontal: 16, paddingTop: index === 0 ? 16 : 0, paddingBottom: 12}}>{row}</View>)}
            <SettingsSliderRow
              title="Border opacity"
              description="Set to 0% to hide player control borders"
              value={Math.round(playerUiOptions.outlineOpacity * 100)}
              min={0}
              max={100}
              step={5}
              valueDisplay={`${Math.round(playerUiOptions.outlineOpacity * 100)}%`}
              widestValue="100%"
              divider={false}
              onValueChange={value => setPlayerUiOptions(current => ({...current, outlineOpacity: value / 100}))}
              onValueChangeFinished={value => setPlayerUiOption('outlineOpacity', value / 100)}
            />
          </SettingsSection>
          <SettingsSection title="Opening videos">
            {supportsVideoIntents && (
              <SettingsSwitchRow
                title="Open videos from other apps"
                description="Show Vega in Android’s Open with and video sharing options"
                value={openVideosFromOtherApps}
                onValueChange={async next => {
                  if (updatingVideoIntents.current) return;
                  updatingVideoIntents.current = true;
                  try {
                    await setVideoIntentsEnabled(next);
                    settingsStorage.setOpenVideosFromOtherAppsEnabled(next);
                    setOpenVideosFromOtherApps(next);
                  } catch {
                    Toast.show('Unable to update video opening support', Toast.SHORT);
                  } finally {
                    updatingVideoIntents.current = false;
                  }
                }}
              />
            )}
            {!isTV && (
              <SettingsSwitchRow
                title="Ask for local file first"
                description="Before loading online streams, offer to play a video file from this device"
                value={askLocalFileFirst}
                onValueChange={next => {
                  settingsStorage.setAskLocalFileFirst(next);
                  setAskLocalFileFirst(next);
                }}
              />
            )}
            {!isTV && (
              <SettingsSwitchRow
                title="Always cast mode"
                description="Stream directly to TV instead of opening the local phone player"
                value={alwaysCastMode}
                divider={false}
                onValueChange={next => {
                  settingsStorage.setAlwaysCastMode(next);
                  setAlwaysCastMode(next);
                }}
              />
            )}
          </SettingsSection>
          {supportsCarPlayback && !isTV && (
            <SettingsSection title={Platform.OS === 'ios' ? 'CarPlay' : 'Android Auto'}>
              <SettingsSwitchRow
                title="Continue as audio when driving"
                description={`Video plays when parked. When the vehicle leaves Park, hand off playback to audio-only on ${Platform.OS === 'ios' ? 'CarPlay' : 'Android Auto'}.`}
                value={carAudioContinueWhileDriving}
                divider={false}
                onValueChange={next => {
                  settingsStorage.setCarAudioContinueWhileDriving(next);
                  setCarAudioContinueWhileDriving(next);
                  setNativeCarAudioContinueWhileDriving(next).catch(() => {});
                }}
              />
            </SettingsSection>
          )}
          <SettingsSection title="Playback">
            {!isTV && (
              <SettingsSwitchRow
                title="Auto-rotate"
                description="Rotate the player when you turn your device"
                value={autoRotate}
                onValueChange={enabled => {
                  settingsStorage.setPlayerAutoRotateEnabled(enabled);
                  setAutoRotate(enabled);
                }}
              />
            )}
            <View
              className="px-4 py-3"
              style={{
                borderBottomColor: colors.outlineVariant,
                borderBottomWidth: 1,
              }}>
              <AppText role="bodyLarge" style={{color: colors.onSurface}}>
                Default video fit
              </AppText>
              <AppText
                role="bodySmall"
                style={{color: colors.onSurfaceVariant, marginTop: 3}}>
                How videos fill the screen when playback starts
              </AppText>
              <View style={{width: '100%', minHeight: 56, marginTop: 12}}>
                <DropdownField
                  placeholder="Default video fit"
                  options={PLAYER_RESIZE_MODES}
                  value={PLAYER_RESIZE_MODES.find(
                    option => option.mode === defaultResizeMode,
                  )}
                  getKey={option => option.mode}
                  getLabel={option => option.label}
                  onChange={option => {
                    settingsStorage.setDefaultResizeMode(option.mode);
                    setDefaultResizeMode(option.mode);
                  }}
                />
              </View>
            </View>
            <SettingsSliderRow title="Playback speed" value={playbackSpeed}
              min={PLAYBACK_SPEED_MIN} max={PLAYBACK_SPEED_MAX} step={PLAYBACK_SPEED_STEP}
              valueDisplay={`${playbackSpeed.toFixed(2)}x`} widestValue="2.00x"
              onValueChange={setPlaybackSpeed}
              onValueChangeFinished={speed => settingsStorage.setPlaybackSpeed(speed)} />
            <SettingsSliderRow title="Mark as watched at"
              description="Episodes past this point count as watched and Resume moves to the next one"
              value={watchedPercent} min={50} max={95} step={5}
              valueDisplay={`${watchedPercent}%`} widestValue="95%" onValueChange={setWatchedPercent}
              onValueChangeFinished={value => {
                settingsStorage.setWatchedPercent(value);
                scheduleCarCatalogSync(250);
              }} />
            {Platform.OS === 'android' && <>
            <SettingsSwitchRow title="Ambient lighting" description="Soft video colors in the black bars around the picture"
              value={ambientVideo} onValueChange={next => {settingsStorage.setAmbientVideoEnabled(next); setAmbientVideo(next);}} />
            {ambientVideo && <>
              <SettingsSliderRow title="Ambient intensity" value={ambientIntensity} min={0} max={100} step={5}
                valueDisplay={`${ambientIntensity}%`} widestValue="100%" onValueChange={setAmbientIntensity}
                onValueChangeFinished={value => settingsStorage.setAmbientIntensity(value / 100)} />
              <SettingsSliderRow title="Ambient spread" description="Above 100%, the glow retains more color at the screen edges"
                value={ambientSpread} min={10} max={300} step={5}
                valueDisplay={`${ambientSpread}%`} widestValue="300%" onValueChange={setAmbientSpread}
                onValueChangeFinished={value => settingsStorage.setAmbientSpread(value / 100)} />
              <SettingsSliderRow title="Ambient responsiveness"
                description="Lower values follow the video faster and use more power. Higher values are smoother and use less power."
                value={ambientResponseMs} min={16} max={1000} step={2}
                valueDisplay={`${ambientResponseMs} ms`} widestValue="1000 ms" onValueChange={setAmbientResponseMs}
                onValueChangeFinished={value => settingsStorage.setAmbientResponseMs(value)} />
            </>}
            </>}

            <SettingsSwitchRow
              title="External player"
              description="Open streams in your preferred video app"
              value={OpenExternalPlayer}
              onValueChange={next => {
                settingsStorage.setBool('useExternalPlayer', next);
                setOpenExternalPlayer(next);
              }}
            />
            <ExternalAppPreference kind="player" />
            <SettingsSwitchRow
              title="Fallback to external player"
              description="Open automatically in your external player if the internal player fails to play"
              value={externalPlayerFallback}
              onValueChange={next => {
                settingsStorage.setExternalPlayerFallbackEnabled(next);
                setExternalPlayerFallback(next);
              }}
            />
            <SettingsSwitchRow
              title="Notification media controls"
              value={showMediaControls}
              onValueChange={next => {
                settingsStorage.setShowMediaControls(next);
                setShowMediaControls(next);
              }}
            />
            <SettingsSwitchRow
              title="Hide seek buttons"
              value={hideSeekButtons}
              onValueChange={next => {
                settingsStorage.setHideSeekButtons(next);
                setHideSeekButtons(next);
              }}
            />
            <SettingsSliderRow
              title="Seek interval"
              description="Used by double tap, seek buttons and the TV remote"
              value={SEEK_INTERVAL_OPTIONS.indexOf(seekInterval as typeof SEEK_INTERVAL_OPTIONS[number])}
              min={0}
              max={SEEK_INTERVAL_OPTIONS.length - 1}
              step={1}
              valueDisplay={`${seekInterval} seconds`}
              widestValue="90 seconds"
              onValueChange={index => setSeekInterval(SEEK_INTERVAL_OPTIONS[index])}
              onValueChangeFinished={index => settingsStorage.setSeekInterval(SEEK_INTERVAL_OPTIONS[index])}
            />
            <SettingsSwitchRow
              title="Auto play next episode"
              description="Start the next episode after a short countdown"
              value={autoPlayNextEpisode}
              onValueChange={next => {
                settingsStorage.setAutoPlayNextEpisode(next);
                setAutoPlayNextEpisode(next);
              }}
            />
            <SettingsSwitchRow
              title="Show remaining time"
              description="Display time remaining instead of total duration on the timeline (tap time to toggle)"
              value={showTimeRemaining}
              onValueChange={next => {
                settingsStorage.setShowTimeRemaining(next);
                setShowTimeRemaining(next);
              }}
            />
            <SettingsSwitchRow
              title="Smart resume"
              description="Rewind 5 seconds after a break or 15 seconds after a day"
              value={playerOptions.smartResume}
              onValueChange={next => setPlayerOption('smartResume', next)}
            />
            <SettingsSwitchRow
              title="Undo seek"
              description="Show a button for 5 seconds to return to the previous position"
              value={playerOptions.undo}
              onValueChange={next => setPlayerOption('undo', next)}
            />
            <SettingsSwitchRow
              title="Instant replay with subtitles"
              description="Add a player menu action to replay the last 10 seconds with subtitles"
              value={playerOptions.replay}
              onValueChange={next => setPlayerOption('replay', next)}
            />
            <SettingsSwitchRow
              title="Show chapters"
              description="Show chapter markers and a chapter button on the player timeline"
              value={playerOptions.chapters}
              onValueChange={next => setPlayerOption('chapters', next)}
            />
            {Platform.OS === 'android' && playerOptions.chapters && (
              <SettingsSwitchRow
                title="Detect chapters in online videos"
                description="Read a small part of supported video files to find embedded chapters"
                value={playerOptions.onlineChapters}
                onValueChange={next => setPlayerOption('onlineChapters', next)}
              />
            )}
            <SettingsSwitchRow
              title="Swipe gestures"
              description="Adjust brightness and volume with vertical swipes over the video"
              value={enableSwipeGesture}
              onValueChange={next => {
                settingsStorage.setSwipeGestureEnabled(next);
                setEnableSwipeGesture(next);
              }}
            />
            {!isTV && (
              <SettingsSwitchRow
                title="Swipe horizontally to seek"
                description="Swipe left or right over the video to rewind or fast-forward"
                value={horizontalSwipeSeek}
                onValueChange={next => {
                  settingsStorage.setHorizontalSwipeSeekEnabled(next);
                  setHorizontalSwipeSeek(next);
                }}
              />
            )}
            {!isTV && horizontalSwipeSeek && (
              <SettingsSliderRow
                title="Swipe seek sensitivity"
                description="Seconds sought across a full-screen horizontal swipe"
                value={horizontalSwipeSeekSeconds}
                min={HORIZONTAL_SWIPE_SEEK_SECONDS_RANGE.min}
                max={HORIZONTAL_SWIPE_SEEK_SECONDS_RANGE.max}
                step={HORIZONTAL_SWIPE_SEEK_SECONDS_RANGE.step}
                valueDisplay={`${horizontalSwipeSeekSeconds}s / swipe`}
                widestValue={`${HORIZONTAL_SWIPE_SEEK_SECONDS_RANGE.max}s / swipe`}
                onValueChange={setHorizontalSwipeSeekSeconds}
                onValueChangeFinished={seconds =>
                  settingsStorage.setHorizontalSwipeSeekSeconds(seconds)
                }
              />
            )}
            {!isTV && (
              <SettingsSwitchRow
                title="Extra dimming"
                description="Allow swiping brightness below 0% with a dark overlay for night viewing"
                value={playerUiOptions.extraDim}
                divider={Platform.OS === 'android'}
                onValueChange={next => setPlayerUiOption('extraDim', next)}
              />
            )}
            {Platform.OS === 'android' && (
              <>
                <SettingsSwitchRow
                  title="Volume boost"
                  description={`Swipe up on the right side of the player to boost volume up to ${MAX_PLAYER_VOLUME * 100}%`}
                  value={enableVolumeBoost}
                  onValueChange={next => {
                    settingsStorage.setVolumeBoostEnabled(next);
                    setEnableVolumeBoost(next);
                  }}
                />
                <SettingsSwitchRow
                  title="Dialogue boost"
                  description="Make voices clearer when background music and effects are loud"
                  value={playerOptions.dialogue}
                  onValueChange={next => setPlayerOption('dialogue', next)}
                />
                <SettingsSwitchRow
                  title="Stable volume"
                  description="Balance quiet dialogue and loud explosions or music"
                  value={playerOptions.night}
                  divider={false}
                  onValueChange={next => setPlayerOption('night', next)}
                />
              </>
            )}
          </SettingsSection>

          {Platform.OS === 'android' && (!isPlayStore || playStoreP2pUnlocked) && (
            <SettingsSection title="P2P">
              <SettingsSwitchRow
                title="Enable P2P"
                description="Allow peer-to-peer streaming and downloads. Your IP address is exposed to peers unless you use a VPN."
                value={torrentEnabled}
                divider={!isPlayStore}
                onValueChange={next => {
                  settingsStorage.setTorrentEnabled(next);
                  setTorrentEnabled(next);
                  if (next) {
                    torrentManager.syncConfig().catch(() => {});
                  } else {
                    torrentManager.stopSession().catch(() => {});
                  }
                }}
              />
              {!isPlayStore && (
                <>
                  <SettingsSwitchRow
                    title="Allow P2P seeding"
                    description={
                      torrentSeedingEnabled
                        ? 'Upload pieces to peers while streaming or downloading'
                        : 'Leech-only mode: stop uploading pieces to peers while streaming or downloading'
                    }
                    value={torrentSeedingEnabled}
                    onValueChange={next => {
                      settingsStorage.setTorrentSeedingEnabled(next);
                      setTorrentSeedingEnabled(next);
                      torrentManager.syncConfig().catch(() => {});
                    }}
                  />
                  <SettingsSwitchRow
                    title="Full P2P download"
                    description={
                      torrentFullDownload
                        ? 'Keep downloading the whole video while it plays'
                        : 'Download only about 1 minute ahead of playback'
                    }
                    value={torrentFullDownload}
                    onValueChange={next => {
                      settingsStorage.setTorrentFullDownload(next);
                      setTorrentFullDownload(next);
                    }}
                  />
                  <SettingsSwitchRow
                    title="Route P2P traffic via WARP"
                    description="Route P2P connections through WARP when it is active. Port forwarding is unavailable."
                    value={torrentRouteViaWarp}
                    onValueChange={next => {
                      if (!next && torrentWarpKillSwitch) {
                        settingsStorage.setTorrentWarpKillSwitchEnabled(false);
                        setTorrentWarpKillSwitch(false);
                      }
                      settingsStorage.setTorrentRouteViaWarp(next);
                      setTorrentRouteViaWarp(next);
                      torrentManager.syncConfig().catch(() => {});
                    }}
                  />
                  <SettingsSwitchRow
                    title="P2P WARP kill switch"
                    description="Block or pause P2P activity whenever Cloudflare WARP is disconnected"
                    value={torrentWarpKillSwitch}
                    divider={false}
                    onValueChange={next => {
                      if (next && !torrentRouteViaWarp) {
                        settingsStorage.setTorrentRouteViaWarp(true);
                        setTorrentRouteViaWarp(true);
                      }
                      settingsStorage.setTorrentWarpKillSwitchEnabled(next);
                      setTorrentWarpKillSwitch(next);
                      torrentManager.syncConfig().catch(() => {});
                    }}
                  />
                </>
              )}
            </SettingsSection>
          )}

          {Platform.OS === 'android' && <BufferPreference />}

      </SettingsPage>
    </TVFocusGuide>
  );
}
