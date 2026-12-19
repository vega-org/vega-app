import Ionicons from '@expo/vector-icons/Ionicons';
import {
  View,
  Text,
  UIManager,
  findNodeHandle,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import React from 'react';
import {useState} from 'react';
import useContentStore from '../lib/zustand/contentStore';
import Animated, {FadeInRight} from 'react-native-reanimated';
import {
  NavigationProp,
  useFocusEffect,
  useNavigation,
} from '@react-navigation/native';
import {MaterialCommunityIcons} from '@expo/vector-icons';
import {settingsStorage} from '../lib/storage';
import {
  navigateToSettingsScreen,
  navigateToTabDestination,
} from '../lib/navigation/navigationTabs';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import {RootStackParamList} from '../App';
import {useM3Colors} from '../theme/M3PaletteContext';
import * as DocumentPicker from 'expo-document-picker';
import {TVFocusable} from './tv';
import {isTV} from '../lib/tv/constants';

type TutorialActionButtonProps = {
  label: string;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  onPress: () => void;
  primary?: boolean;
  buttonRef?: React.RefObject<View | null>;
  hasTVPreferredFocus?: boolean;
  focusBorderColor?: string;
  marginTop?: number;
};

const TutorialActionButton = ({
  label,
  icon,
  onPress,
  primary = false,
  buttonRef,
  hasTVPreferredFocus = false,
  focusBorderColor,
  marginTop = 0,
}: TutorialActionButtonProps) => {
  const colors = useM3Colors();
  const backgroundColor = primary ? colors.primary : colors.secondaryContainer;
  const foregroundColor = primary
    ? colors.onPrimary
    : colors.onSecondaryContainer;

  return (
    <TVFocusable
      ref={buttonRef}
      onPress={onPress}
      hasTVPreferredFocus={hasTVPreferredFocus}
      accessibilityLabel={label}
      accessibilityRole="button"
      borderRadius={12}
      focusBorderColor={focusBorderColor}
      style={{width: '100%', marginTop}}>
      <View
        className="px-6 py-3 rounded-xl w-full flex-row items-center justify-center"
        style={
          primary
            ? {backgroundColor}
            : {
                backgroundColor,
                borderColor: colors.outline,
                borderWidth: 1,
              }
        }>
        <MaterialCommunityIcons name={icon} size={20} color={foregroundColor} />
        <Text
          style={{
            color: foregroundColor,
            fontSize: 16,
            fontWeight: '600',
            marginLeft: 8,
          }}>
          {label}
        </Text>
      </View>
    </TVFocusable>
  );
};

const triggerClickHaptic = () => {
  if (settingsStorage.isHapticFeedbackEnabled()) {
    ReactNativeHapticFeedback.trigger('effectClick', {
      enableVibrateFallback: true,
      ignoreAndroidSystemSettings: false,
    });
  }
};

const Tutorial = () => {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const colors = useM3Colors();
  const {provider: currentProvider, installedProviders} = useContentStore(
    state => state,
  );
  const hasNoProvider =
    !currentProvider ||
    !currentProvider.value ||
    !installedProviders ||
    installedProviders.length === 0;
  const [showTutorial, setShowTutorial] = useState<boolean>(hasNoProvider);
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState(false);
  const installButtonRef = React.useRef<View>(null);

  // A fresh TV install can leave native focus on the full-screen React root.
  // Request focus after the tutorial button has mounted so the first D-pad
  // press starts from a real control.
  useFocusEffect(
    React.useCallback(() => {
      if (!isTV || !showTutorial) return;
      const timer = setTimeout(() => {
        const handle = findNodeHandle(installButtonRef.current);
        if (handle) {
          UIManager.dispatchViewManagerCommand(handle, 'requestTVFocus', []);
        }
      }, 450);
      return () => clearTimeout(timer);
    }, [showTutorial]),
  );

  // Handle default provider setup
  React.useEffect(() => {
    if (
      !currentProvider ||
      !currentProvider.value ||
      !installedProviders ||
      installedProviders.length === 0
    ) {
      setShowTutorial(true);
    } else {
      setShowTutorial(false);
    }
  }, [installedProviders, currentProvider]);

  const navigateToTabScreen = (
    tab: 'SettingsStack' | 'WatchListStack',
    screen: string,
  ) => {
    triggerClickHaptic();
    if (tab === 'SettingsStack') {
      navigateToSettingsScreen(navigation as any, screen);
      return;
    }
    const hidden = settingsStorage.getHiddenNavigationTabs?.();
    navigateToTabDestination(
      navigation as any,
      'WatchListStack',
      {screen, initial: false},
      hidden,
    );
  };

  const handleGoToExtensions = () => {
    navigateToTabScreen('SettingsStack', 'Extensions');
  };

  const handleImportLocalMedia = () => {
    navigateToTabScreen('WatchListStack', 'LocalContent');
  };

  const handlePlayLocalFile = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: 'video/*',
      multiple: false,
      copyToCacheDirectory: false,
    });

    if (result.canceled || !result.assets?.[0]) {
      return;
    }

    const video = result.assets[0];
    navigation.navigate('Player', {
      linkIndex: 0,
      episodeList: [
        {
          id: video.uri,
          title: video.name || 'Local video',
          link: video.uri,
        },
      ],
      directUrl: video.uri,
      type: 'mp4',
      primaryTitle: video.name || 'Local video',
      poster: {},
    });
  };

  if (!isTV && showTutorial) {
    return (
      <View
        style={{
          paddingHorizontal: 26,
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
        }}>
        <Ionicons name="tv-outline" color={colors.onBackground} size={55} />
        <Text
          style={{
            marginTop: 18,
            fontSize: 25,
            fontWeight: '700',
            color: colors.onBackground,
          }}>
          Connect a provider
        </Text>
        <Text
          style={{
            textAlign: 'center',
            color: colors.onSurfaceVariant,
            fontSize: 16,
            lineHeight: 22,
            marginTop: 10,
            marginBottom: 24,
          }}>
          {installError
            ? 'Couldn’t install MovieBox Web. Try again or open Provider Manager.'
            : 'Browse movies and shows with the MovieBox Web plugin from Zenda-Cross.'}
        </Text>
        <TouchableOpacity
          onPress={async () => {
            if (installing) return;
            setInstalling(true);
            setInstallError(false);
            try {
              const {installMovieBox} =
                await import('../lib/providers/movieBoxSetup');
              await installMovieBox();
            } catch {
              setInstallError(true);
            } finally {
              setInstalling(false);
            }
          }}
          disabled={installing}
          accessibilityRole="button"
          accessibilityLabel="Install MovieBox Web"
          style={{
            borderRadius: 26,
            backgroundColor: colors.onBackground,
            minHeight: 50,
            width: '100%',
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'row',
            gap: 8,
          }}>
          {installing && <ActivityIndicator color={colors.background} />}
          <Text
            style={{fontSize: 17, fontWeight: '700', color: colors.background}}>
            {installing ? 'Installing…' : 'Install MovieBox Web'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Install Cloud Providers"
          onPress={handleGoToExtensions}
          disabled={installing}
          style={{
            marginTop: 12,
            width: '100%',
            borderRadius: 26,
            backgroundColor: colors.surfaceContainerHigh,
            minHeight: 50,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <Text
            style={{
              fontSize: 17,
              fontWeight: '600',
              color: colors.onBackground,
            }}>
            Provider Manager
          </Text>
        </TouchableOpacity>
        <View style={{flexDirection: 'row', gap: 24, marginTop: 18}}>
          <TouchableOpacity
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Play local file"
            onPress={handlePlayLocalFile}>
            <Text style={{fontSize: 15, color: colors.onSurfaceVariant}}>
              Play local file
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Import local media"
            onPress={handleImportLocalMedia}>
            <Text style={{fontSize: 15, color: colors.onSurfaceVariant}}>
              Import local media
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return showTutorial ? (
    <View
      style={{
        flex: 1,
        width: '100%',
        height: '100%',
        backgroundColor: colors.background || '#121212',
        justifyContent: 'center',
        alignItems: 'center',
      }}
      className="z-50">
      <Animated.View
        entering={FadeInRight.duration(500)}
        className="rounded-2xl p-6 w-full max-w-sm items-center">
        <MaterialCommunityIcons
          name="package-variant-closed"
          size={64}
          color={colors.onSurfaceVariant}
          style={{marginBottom: 16}}
        />
        <Text
          style={{
            color: colors.onSurface,
            fontSize: 24,
            fontWeight: '700',
            textAlign: 'center',
            marginBottom: 16,
          }}>
          No Provider Installed
        </Text>
        <Text
          style={{
            color: colors.onSurfaceVariant,
            fontSize: 16,
            textAlign: 'center',
            marginBottom: 24,
            lineHeight: 24,
          }}>
          Connect your cloud provider to play network streams, or play and
          import local media.
        </Text>
        <TutorialActionButton
          buttonRef={installButtonRef}
          label="Install Cloud Providers"
          icon="download"
          primary
          hasTVPreferredFocus
          focusBorderColor={colors.onPrimary}
          onPress={handleGoToExtensions}
        />
        <TutorialActionButton
          label="Play local file"
          icon="play-circle-outline"
          marginTop={12}
          onPress={handlePlayLocalFile}
        />
        <TutorialActionButton
          label="Import local media"
          icon="folder-play-outline"
          marginTop={12}
          onPress={handleImportLocalMedia}
        />
      </Animated.View>
    </View>
  ) : null;
};

export default Tutorial;
