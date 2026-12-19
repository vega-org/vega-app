import React from 'react';
import {Alert, Image, Pressable, View} from 'react-native';
import {useRemoteStore} from '../../lib/remote/remoteStore';
import AppText from '../ui/Text';

export const ACCESSORY_CLEARANCE = 62;
export function useRemoteAccessory() {
  return useRemoteStore(
    state =>
      Boolean(state.connectedDevice) &&
      (state.status === 'playing' || state.status === 'paused'),
  );
}

export function RemoteAccessory({
  children,
  light,
}: {
  children: React.ReactNode;
  light: boolean;
}) {
  const device = useRemoteStore(state => state.connectedDevice);
  const playing = useRemoteStore(state => state.status === 'playing');
  const canSeek = useRemoteStore(
    state => state.capabilities.canSeek && state.duration > 0,
  );
  if (!device) return null;
  // Load the remote player only while a session exists.
  const {remotePlaybackManager: player} =
    require('../../lib/remote/remotePlaybackManager') as typeof import('../../lib/remote/remotePlaybackManager');
  const Icon = (
    require('@expo/vector-icons/MaterialCommunityIcons') as typeof import('@expo/vector-icons/MaterialCommunityIcons')
  ).default;
  const media = player.getNowPlaying();
  const color = light ? '#141418' : 'white';
  const fail = () =>
    Alert.alert('Playback', 'Could not control the connected device.');
  const forward = () => {
    const {currentTime, duration} = useRemoteStore.getState();
    void player.seek(Math.min(currentTime + 15, duration)).catch(fail);
  };
  return (
    <View
      style={{
        position: 'absolute',
        top: 0,
        height: 54,
        width: '100%',
        maxWidth: 548,
        alignSelf: 'center',
        borderRadius: 27,
        overflow: 'hidden',
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        gap: 10,
        backgroundColor: light ? '#ffffff90' : '#13131780',
        borderColor: '#ffffff26',
        borderWidth: 0.5,
      }}>
      {children}
      {media?.artwork ? (
        <Image
          source={{uri: media.artwork}}
          style={{width: 36, height: 36, borderRadius: 8}}
        />
      ) : (
        <Icon name="cast-connected" size={26} color={color} />
      )}
      <View style={{flex: 1}}>
        <AppText
          numberOfLines={1}
          style={{fontSize: 15, color, fontWeight: '600'}}>
          {media?.title || 'Casting'}
        </AppText>
        <AppText numberOfLines={1} style={{fontSize: 13, color, opacity: 0.67}}>
          {device.name}
        </AppText>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playing ? 'Pause' : 'Play'}
        hitSlop={7}
        style={{padding: 6}}
        onPress={() =>
          void (playing ? player.pause() : player.play()).catch(fail)
        }>
        <Icon name={playing ? 'pause' : 'play'} size={26} color={color} />
      </Pressable>
      {canSeek && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Forward 15 seconds"
          hitSlop={7}
          style={{padding: 6}}
          onPress={forward}>
          <Icon name="fast-forward-15" size={25} color={color} />
        </Pressable>
      )}
    </View>
  );
}
