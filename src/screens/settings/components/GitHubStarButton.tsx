import React, {useState} from 'react';
import {Linking, Pressable, View, findNodeHandle} from 'react-native';
import {AntDesign, Feather, MaterialCommunityIcons} from '@expo/vector-icons';
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import {socialLinks} from '../../../lib/constants';
import {settingsStorage} from '../../../lib/storage';
import {useTVFocusBorderColor} from '../../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../../theme/M3PaletteContext';
import {isTV} from '../../../lib/tv';
import AppText from '../../../components/ui/Text';

const sparklePositions = [
  {top: 2, left: 4},
  {top: 4, right: 2},
  {bottom: 2, left: 6},
  {bottom: 4, right: 4},
];

interface GitHubStarButtonProps {
  primary: string;
}

const GitHubStarButton = ({primary}: GitHubStarButtonProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor(primary);
  const [celebrating, setCelebrating] = useState(false);
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{scale: scale.value}],
  }));

  const openGitHub = async () => {
    if (celebrating) {
      return;
    }

    setCelebrating(true);
    scale.value = withSequence(
      withTiming(0.96, {duration: 80}),
      withSpring(1.04),
      withSpring(1),
    );

    if (settingsStorage.isHapticFeedbackEnabled()) {
      ReactNativeHapticFeedback.trigger('impactMedium', {
        enableVibrateFallback: true,
        ignoreAndroidSystemSettings: false,
      });
    }

    await new Promise(resolve => setTimeout(resolve, 520));
    await Linking.openURL(socialLinks.github);
    setCelebrating(false);
  };

  const [isFocused, setIsFocused] = useState(false);
  const buttonRef = React.useRef<View>(null);
  const [buttonHandle, setButtonHandle] = useState<number | null>(null);

  return (
    <Pressable
      ref={isTV ? (buttonRef as any) : undefined}
      onLayout={isTV ? () => setButtonHandle(findNodeHandle(buttonRef.current)) : undefined}
      nextFocusDown={isTV ? buttonHandle ?? undefined : undefined}
      accessibilityRole="button"
      accessibilityLabel="Star Vega on GitHub"
      focusable={isTV ? true : undefined}
      isTVSelectable={isTV ? true : undefined}
      onFocus={isTV ? () => setIsFocused(true) : undefined}
      onBlur={isTV ? () => setIsFocused(false) : undefined}
      onPress={openGitHub}
      style={({pressed}) => ({
        borderColor: isTV && isFocused ? focusBorderColor : 'transparent',
        borderWidth: isTV && isFocused ? 2 : 0,
        borderRadius: 16,
        transform: [{scale: isTV && isFocused ? 1.03 : pressed ? 0.96 : 1}],
      })}>
      <Animated.View
        className="min-h-16 flex-row items-center justify-between px-4 py-3"
        style={animatedStyle}>
        <View className="flex-row items-center flex-1 mr-3">
          <View
            className="relative mr-4 h-10 w-10 items-center justify-center rounded-full"
            style={{backgroundColor: colors.secondaryContainer}}>
            <AntDesign name="github" size={21} color={colors.onSecondaryContainer} />
            {celebrating &&
              sparklePositions.map((position, index) => (
                <Animated.View
                  key={index}
                  entering={ZoomIn.delay(index * 55).springify()}
                  exiting={FadeOut.duration(140)}
                  style={{position: 'absolute', ...position}}>
                  <MaterialCommunityIcons
                    name="star-four-points"
                    size={index % 2 === 0 ? 10 : 7}
                    color={index % 2 === 0 ? '#FFD54A' : primary}
                  />
                </Animated.View>
              ))}
          </View>
          {celebrating ? (
            <Animated.Text
              key="thanks"
              entering={FadeIn.duration(180)}
              style={{color: colors.onSurface, fontSize: 16, fontWeight: '500'}}>
              You are a star!
            </Animated.Text>
          ) : (
            <AppText role="bodyLarge" style={{color: colors.onSurface}}>
              Star Vega on GitHub
            </AppText>
          )}
        </View>
        <Feather name="external-link" size={20} color={colors.onSurfaceVariant} />
      </Animated.View>
    </Pressable>
  );
};

export default GitHubStarButton;
